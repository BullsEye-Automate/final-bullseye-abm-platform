import { supabaseAdmin } from "@/lib/supabase";
import { searchAlloCalls, getAlloCallDetail, fetchAlloConnectedCallIds } from "@/lib/allo";
import { searchHSContactsByPhones } from "@/lib/hubspot";
import { getClientModel } from "@/lib/claude";
import { analyzeCallTranscript, topRelevance } from "@/lib/alloCallSignals";
import { readMonthCache, writeMonthCache } from "@/lib/celulasSdr/cache";

// Análisis de señales de las llamadas de Allo (lo usa el cron cada 4 h y el
// botón interno). Corrección de la auditoría del 30-nov-2026:
//  · la revisión de "ya analizada" se hacía con una sola consulta con todos los
//    ids de la ventana: en clientes con muchas llamadas fallaba (sin revisar el
//    error) y la IA volvía a analizar llamadas ya guardadas (análisis a la 1:00
//    y 5:00 de la madrugada, ~1/3 del costo). Ahora va en tandas de 100 y, si la
//    consulta falla, el cliente se salta (no se gasta IA a ciegas).
//  · el guardado no revisaba el error: ahora se revisa, se ignoran duplicados y
//    se limpian la acción y la fecha cuando la IA las devuelve mal formadas.
//  · llamada conectada = etapa "Conversación" de Allo O contestada ≥ 60 s (antes,
//    si Allo devolvía la etapa "Conversación" incompleta, las demás se perdían).
//  · cada corrida deja su resumen en allo_response_cache (allo_signals:last_run)
//    para ver si funciona sin mirar los registros del servidor.

const LOOKBACK_DAYS = 3;
const RUN_KEY = "allo_signals:last_run";
const ACTIONS = ["seguimiento_fecha", "seguimiento_condicionado", "investigacion_adicional", "cambio_interlocutor", "descalificacion", "ninguna_accion"] as const;

export type ClientRunStats = {
  name: string; calls: number; connected: number; viaConversation: number; pending: number;
  analyzed: number; noTranscript: number; errors: number; skippedByTime: number; error?: string; samples?: string[];
};
export type RunSummary = { startedAt: string; finishedAt: string; trigger: string; window: string; conversationData: boolean | null; clients: ClientRunStats[]; outOfTime: boolean };

const dateParam = (d: Date) => d.toISOString().slice(0, 10);
const cleanAction = (a: unknown) => {
  const s = String(a ?? "").split("<")[0].trim();
  return (ACTIONS as readonly string[]).includes(s) ? s : "ninguna_accion";
};
const cleanDate = (d: unknown) => {
  const s = String(d ?? "").trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : null;
};
const connectedFallback = (c: { duration: number; result: string | null }) =>
  (c.result === "ANSWERED" || c.result === "TRANSFERRED") && c.duration >= 60;

async function existingIds(ids: string[]): Promise<Set<string>> {
  const db = supabaseAdmin();
  const out = new Set<string>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await db.from("allo_call_signals").select("allo_call_id").in("allo_call_id", ids.slice(i, i + 100));
    if (error) throw new Error(`No se pudo revisar qué llamadas ya estaban analizadas: ${error.message}`);
    for (const r of (data ?? []) as { allo_call_id: string }[]) out.add(r.allo_call_id);
  }
  return out;
}

async function saveRow(row: Record<string, unknown>): Promise<string | null> {
  const { error } = await supabaseAdmin().from("allo_call_signals").upsert(row, { onConflict: "allo_call_id", ignoreDuplicates: true });
  return error ? error.message : null;
}

export async function runAlloSignals(opts: { deadline: number; clientId?: string; trigger: string }): Promise<RunSummary> {
  const db = supabaseAdmin();
  const now = new Date();
  const dateFrom = dateParam(new Date(now.getTime() - LOOKBACK_DAYS * 86400000));
  const dateTo = dateParam(now);
  const summary: RunSummary = { startedAt: now.toISOString(), finishedAt: "", trigger: opts.trigger, window: `${dateFrom}..${dateTo}`, conversationData: null, clients: [], outOfTime: false };

  const { data: assignments, error: assignErr } = await db.from("client_allo_numbers").select("client_id, allo_number");
  if (assignErr) throw new Error(assignErr.message);
  const numbersByClient = new Map<string, string[]>();
  for (const row of (assignments ?? []) as { client_id: string; allo_number: string }[]) {
    if (opts.clientId && row.client_id !== opts.clientId) continue;
    numbersByClient.set(row.client_id, [...(numbersByClient.get(row.client_id) ?? []), row.allo_number]);
  }
  const { data: cl } = await db.from("clients").select("id, name").in("id", Array.from(numbersByClient.keys()));
  const nameOf = new Map(((cl ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name]));

  for (const [clientId, numbers] of Array.from(numbersByClient.entries())) {
    const st: ClientRunStats = { name: nameOf.get(clientId) ?? clientId, calls: 0, connected: 0, viaConversation: 0, pending: 0, analyzed: 0, noTranscript: 0, errors: 0, skippedByTime: 0 };
    summary.clients.push(st);
    if (Date.now() > opts.deadline) { summary.outOfTime = true; st.error = "Sin tiempo en esta corrida (sigue en la próxima)"; continue; }
    const fail = (msg: string) => { st.errors++; if ((st.samples ??= []).length < 3) st.samples.push(msg.slice(0, 200)); };
    try {
      const { data: ctxRows } = await db.from("client_ai_context").select("content").eq("client_id", clientId);
      const icpContext = ((ctxRows ?? []) as { content: string | null }[]).map((r) => r.content).filter(Boolean).join("\n\n---\n\n");
      if (!icpContext.trim()) { st.error = "Sin contexto IA (ICP) cargado"; continue; }

      const [callsByNumber, connectedIds] = await Promise.all([
        Promise.all(numbers.map((n) => searchAlloCalls({ allo_number: n, date_from: dateFrom, date_to: dateTo, direction: "OUTBOUND" }))),
        fetchAlloConnectedCallIds({ allo_numbers: numbers, date_from: dateFrom, date_to: dateTo }),
      ]);
      if (connectedIds) summary.conversationData = true; else if (summary.conversationData === null) summary.conversationData = false;
      const seen = new Set<string>();
      // Solo la ventana de los últimos días (Allo devolvía el historial completo)
      const since = new Date(now.getTime() - LOOKBACK_DAYS * 86400000).toISOString();
      const all = callsByNumber.flat().filter((c) => String(c.date) >= since && (seen.has(c.id) ? false : (seen.add(c.id), true)));
      st.calls = all.length;
      const calls = all.filter((c) => {
        const conv = !!connectedIds?.has(c.id);
        if (conv) st.viaConversation++;
        return conv || connectedFallback(c);
      });
      st.connected = calls.length;
      if (!calls.length) continue;

      const done = await existingIds(calls.map((c) => c.id));
      const pending = calls.filter((c) => !done.has(c.id)).sort((a, b) => String(b.date).localeCompare(String(a.date)));
      st.pending = pending.length;
      if (!pending.length) continue;

      const model = await getClientModel(db, clientId);
      const hsMatches = await searchHSContactsByPhones(Array.from(new Set(pending.map((c) => c.contact_number)))).catch(() => new Map());

      // 4 llamadas a la vez (cada una ~8 s entre Allo y la IA): así una corrida alcanza para todos los clientes
      const queue = [...pending];
      const worker = async () => {
      while (queue.length) {
        if (Date.now() > opts.deadline) { st.skippedByTime = queue.length; summary.outOfTime = true; return; }
        const call = queue.shift()!;
        try {
          const detail = await getAlloCallDetail(call.id);
          const hs = hsMatches.get(call.contact_number);
          const base = {
            client_id: clientId, allo_call_id: call.id, allo_number: call.allo_number, contact_number: call.contact_number,
            contact_name: hs?.name ?? detail.extracted_contact.name,
            contact_job_title: hs?.job_title ?? detail.extracted_contact.job_title,
            call_date: call.date, call_duration: call.duration,
          };
          if (!detail.transcript || detail.transcript.length === 0) {
            // Igual se guarda (allo_call_id único) para no reintentarla en cada corrida
            const err = await saveRow({ ...base, contact_company: hs?.company_name ?? detail.extracted_contact.company, signals: [], mentioned_companies: [], top_relevance: null, recommended_action: "ninguna_accion", crm_summary: null });
            if (err) fail(err); else st.noTranscript++;
            continue;
          }
          const transcriptText = detail.transcript.map((t) => `${t.speaker}: ${t.text}`).join("\n");
          const result = await analyzeCallTranscript(transcriptText, icpContext, model, clientId);
          const err = await saveRow({
            ...base,
            contact_company: hs?.company_name ?? detail.extracted_contact.company ?? (result.empresa_prospecto || null),
            model, signals: result.senales, mentioned_companies: result.empresas_mencionadas,
            mentioned_technologies: result.tecnologias_mencionadas, industry: result.industria_prospecto || null,
            top_relevance: topRelevance(result.senales), recommended_action: cleanAction(result.accion_sugerida),
            follow_up_date: cleanDate(result.fecha_seguimiento), crm_summary: result.resumen_crm || null,
          });
          if (err) fail(err); else st.analyzed++;
        } catch (e) {
          fail((e as Error).message ?? String(e));
        }
      }
      };
      await Promise.all(Array.from({ length: Math.min(4, pending.length) }, worker));
    } catch (e) {
      st.error = ((e as Error).message ?? String(e)).slice(0, 300);
    }
  }
  summary.finishedAt = new Date().toISOString();
  // Últimas 30 corridas, para el seguimiento
  const prev = (await readMonthCache<RunSummary[]>(RUN_KEY).catch(() => undefined)) ?? [];
  await writeMonthCache(RUN_KEY, [summary, ...prev].slice(0, 30), 30 * 86400_000).catch(() => {});
  return summary;
}

export async function lastAlloSignalRuns(): Promise<RunSummary[]> {
  return (await readMonthCache<RunSummary[]>(RUN_KEY).catch(() => undefined)) ?? [];
}
