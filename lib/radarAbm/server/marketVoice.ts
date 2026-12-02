import { supabaseAdmin } from "@/lib/supabase";
import { callClaude, HAIKU_MODEL } from "@/lib/claude";
import { classifyTitle } from "../derive";
import { loadRadarConfig } from "./store";
import type { RadarConfig } from "../types";
import { CALL_SIGNAL_CATEGORIES } from "@/lib/alloCallSignals";

// Pulso ABM → Voz del mercado → «Lo que dicen los prospectos en las llamadas»
// (pedido de BullsEye 2-dic-2026: mostrar el feedback real de las
// conversaciones, no solo qué cargos buscamos). Fuente: las llamadas de Allo
// del cliente que ya leyó la IA de señales (tabla allo_call_signals: resumen
// del transcript, señales, empresas y tecnologías mencionadas; ver
// lib/alloSignalsRun.ts). Aquí cada llamada se clasifica UNA vez en un motivo
// fijo (competidor, equipo interno, sin presupuesto…) con Haiku, en tandas, y
// el informe se arma sin IA: motivos, quién los dice (área y cargo), con qué
// competidores trabajan y qué roles no se interesan.
//
// Sin migración: la clasificación se guarda por cliente en
// allo_response_cache `voz_mercado:v1:<client_id>` → { calls: { <allo_call_id>: { m, c, d } } }.
// Sin nombres, teléfonos ni correos de los prospectos.

export const REASONS = [
  { key: "interes", label: "Mostró interés / quiere avanzar", neg: false },
  { key: "competidor", label: "Trabaja con un competidor o proveedor", neg: true },
  { key: "equipo_interno", label: "Lo resuelve con su equipo interno", neg: true },
  { key: "sin_presupuesto", label: "Sin presupuesto", neg: true },
  { key: "timing", label: "No es el momento / proyecto postergado", neg: true },
  { key: "contrato_vigente", label: "Contrato vigente con otro proveedor", neg: true },
  { key: "no_responsable", label: "No es la persona responsable (deriva)", neg: true },
  { key: "no_necesidad", label: "No tiene la necesidad", neg: true },
  { key: "no_interes", label: "No le interesa (sin motivo claro)", neg: true },
  { key: "dato_incorrecto", label: "Dato incorrecto / ya no trabaja ahí", neg: false },
  { key: "otro", label: "Otro / sin información suficiente", neg: false },
] as const;
export type ReasonKey = (typeof REASONS)[number]["key"];
const REASON_KEYS = REASONS.map((r) => r.key) as string[];
const NOT_INTERESTED = new Set<ReasonKey>(["competidor", "equipo_interno", "sin_presupuesto", "timing", "contrato_vigente", "no_necesidad", "no_interes"]);

type Classified = { m: ReasonKey; c?: string; d?: string };
type VoiceDoc = { calls: Record<string, Classified>; updated_at: string };
type SignalRow = {
  allo_call_id: string; call_date: string | null; contact_company: string | null; contact_job_title: string | null;
  industry: string | null; crm_summary: string | null; recommended_action: string | null;
  signals: { categoria?: string; evidencia?: string; tipo_senal?: string }[] | null;
  mentioned_companies: { nombre?: string; contexto?: string; tipo?: string }[] | null;
};

const KEY = (clientId: string) => `voz_mercado:v1:${clientId}`;
const BATCH = 30;
const clip = (s: unknown, n: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const normName = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\b(s\.?a\.?|spa|ltda|inc|llc|sas)\b/g, "").replace(/[^a-z0-9]+/g, " ").trim();

async function loadDoc(clientId: string): Promise<VoiceDoc> {
  const { data } = await supabaseAdmin().from("allo_response_cache").select("response").eq("cache_key", KEY(clientId)).maybeSingle();
  return (data?.response as VoiceDoc) ?? { calls: {}, updated_at: "" };
}
async function saveDoc(clientId: string, doc: VoiceDoc) {
  doc.updated_at = new Date().toISOString();
  await supabaseAdmin().from("allo_response_cache").upsert(
    { cache_key: KEY(clientId), response: doc, expires_at: new Date(Date.now() + 3 * 365 * 86_400_000).toISOString() },
    { onConflict: "cache_key" }
  );
}

async function loadRows(clientId: string, days: number): Promise<SignalRow[]> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const out: SignalRow[] = [];
  for (let from = 0; from < 6000; from += 1000) {
    const { data, error } = await supabaseAdmin().from("allo_call_signals")
      .select("allo_call_id, call_date, contact_company, contact_job_title, industry, crm_summary, recommended_action, signals, mentioned_companies")
      .eq("client_id", clientId).gte("call_date", since).order("call_date", { ascending: false }).range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as SignalRow[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

// Texto de la llamada para la IA: resumen + señales + empresas mencionadas (sin datos personales)
function callText(r: SignalRow): string {
  const sig = (r.signals ?? []).map((s) => `${s.categoria ?? ""}: ${clip(s.evidencia, 180)}`).join(" | ");
  const comp = (r.mentioned_companies ?? []).map((c) => `${c.nombre} (${c.tipo})`).join(", ");
  return [`cargo: ${clip(r.contact_job_title, 60) || "s/i"}`, `resumen: ${clip(r.crm_summary, 500)}`, sig && `señales: ${sig}`, comp && `empresas mencionadas: ${comp}`, r.recommended_action && `acción: ${r.recommended_action}`]
    .filter(Boolean).join(" · ");
}

async function classifyBatch(clientId: string, rows: SignalRow[]): Promise<Record<string, Classified>> {
  const lines = rows.map((r, i) => `[${i}] ${callText(r)}`).join("\n");
  const res = await callClaude("rep_voz_mercado", {
    model: HAIKU_MODEL,
    max_tokens: 4000,
    tools: [{
      name: "clasificar",
      description: "Clasifica cada llamada de prospección según la respuesta del prospecto.",
      input_schema: {
        type: "object",
        properties: {
          llamadas: {
            type: "array",
            items: {
              type: "object",
              properties: {
                i: { type: "integer", description: "Índice de la llamada" },
                motivo: { type: "string", enum: REASON_KEYS },
                competidor: { type: "string", description: "Nombre del competidor o proveedor actual con que trabaja, si lo dice; si no, vacío" },
                detalle: { type: "string", description: "Qué dijo el prospecto, en una frase de máx. 120 caracteres, en español. Sin nombres de personas, teléfonos ni correos." },
              },
              required: ["i", "motivo", "competidor", "detalle"],
            },
          },
        },
        required: ["llamadas"],
      },
    }],
    tool_choice: { type: "tool", name: "clasificar" },
    messages: [{
      role: "user",
      content: `Llamadas de prospección B2B de BullsEye (agencia que agenda reuniones para sus clientes). Para cada una, elige el motivo principal de la respuesta del prospecto:
- interes: quiere avanzar, pidió información o reunión.
- competidor: ya trabaja con otra empresa / proveedor que hace lo mismo (anota el nombre si lo dice).
- equipo_interno: lo resuelve con su propio equipo o desarrollo interno.
- sin_presupuesto, timing (no es el momento, proyecto postergado, volver a llamar más adelante), contrato_vigente (amarrado a un contrato).
- no_responsable: no es quien decide o lo deriva a otra persona/área.
- no_necesidad: no tiene el problema o no le aplica.
- no_interes: dice que no sin dar motivo.
- dato_incorrecto: número equivocado o ya no trabaja en la empresa.
- otro: no hay información suficiente.

${lines}`,
    }],
  }, { clientId, units: rows.length });
  const tool = res.content.find((c) => c.type === "tool_use") as { input?: any } | undefined;
  const out: Record<string, Classified> = {};
  for (const x of (tool?.input?.llamadas ?? []) as any[]) {
    const r = rows[Number(x.i)];
    if (!r) continue;
    const m = (REASON_KEYS.includes(x.motivo) ? x.motivo : "otro") as ReasonKey;
    out[r.allo_call_id] = { m, ...(clip(x.competidor, 60) ? { c: clip(x.competidor, 60) } : {}), ...(clip(x.detalle, 140) ? { d: clip(x.detalle, 140) } : {}) };
  }
  return out;
}

// Clasifica las llamadas pendientes del cliente hasta `deadline` (ms epoch)
export async function classifyPending(clientId: string, deadline: number, rows?: SignalRow[]): Promise<{ classified: number; pending: number }> {
  const all = rows ?? (await loadRows(clientId, 180));
  const doc = await loadDoc(clientId);
  const pending = all.filter((r) => !doc.calls[r.allo_call_id] && (r.crm_summary || (r.signals ?? []).length));
  let done = 0;
  for (let i = 0; i < pending.length && Date.now() < deadline - 15_000; i += BATCH) {
    const batch = pending.slice(i, i + BATCH);
    try {
      Object.assign(doc.calls, await classifyBatch(clientId, batch));
      done += batch.length;
      await saveDoc(clientId, doc);
    } catch (e) {
      console.warn("[voz-mercado] Falló una tanda:", (e as Error).message);
      break;
    }
  }
  return { classified: done, pending: Math.max(0, pending.length - done) };
}

export type VoiceReport = {
  days: number; total: number; classified: number; pending: number; updatedAt: string;
  reasons: { key: ReasonKey; label: string; neg: boolean; n: number; pct: number; inds: { l: string; n: number }[]; areas: { l: string; n: number }[]; titles: { l: string; n: number }[]; examples: { d: string; emp: string; cargo: string; fecha: string }[] }[];
  competitors: { name: string; n: number; examples: string[] }[];
  roles: { area: string; total: number; notInterested: number; interested: number; noResp: number }[];
  industries: { l: string; total: number; top: string; topN: number }[];
  // Señales de interés de las llamadas (categorías de la IA de señales, sin rechazos)
  interestCalls: number;
  interest: { key: string; label: string; n: number; examples: { d: string; emp: string; cargo: string }[] }[];
};

export async function marketVoiceReport(clientId: string, days: number, budgetMs: number): Promise<VoiceReport> {
  const rows = await loadRows(clientId, days);
  // Las llamadas nuevas se clasifican al vuelo (con tope de tiempo); el cron completa el resto
  const st = budgetMs > 0 ? await classifyPending(clientId, Date.now() + budgetMs, days >= 180 ? rows : await loadRows(clientId, 180)) : { pending: 0 };
  const doc = await loadDoc(clientId);
  const cfg: RadarConfig = await loadRadarConfig();
  const items = rows.map((r) => ({ r, c: doc.calls[r.allo_call_id] })).filter((x) => x.c);
  const area = (t: string | null) => classifyTitle(t, cfg.titleRules).area;
  const top = (vals: string[], n = 5) => Object.entries(vals.reduce<Record<string, number>>((a, v) => ((a[v] = (a[v] ?? 0) + 1), a), {}))
    .sort((a, b) => b[1] - a[1]).slice(0, n).map(([l, k]) => ({ l, n: k }));

  const reasons = REASONS.map((R) => {
    const g = items.filter((x) => x.c.m === R.key);
    return {
      key: R.key, label: R.label, neg: R.neg, n: g.length, pct: items.length ? g.length / items.length : 0,
      inds: top(g.map((x) => x.r.industry || "Sin industria"), 3),
      areas: top(g.map((x) => area(x.r.contact_job_title))),
      titles: top(g.map((x) => clip(x.r.contact_job_title, 50)).filter(Boolean)),
      examples: g.filter((x) => x.c.d).slice(0, 6).map((x) => ({ d: x.c.d!, emp: clip(x.r.contact_company, 60), cargo: clip(x.r.contact_job_title, 50), fecha: (x.r.call_date ?? "").slice(0, 10) })),
    };
  }).filter((r) => r.n).sort((a, b) => b.n - a.n);

  // Competidores: lo que dijo el prospecto + empresas que la IA de señales marcó como competidor / proveedor actual
  const comp = new Map<string, { name: string; calls: Set<string>; examples: string[] }>();
  const addComp = (name: string, callId: string, ex?: string) => {
    const k = normName(name);
    if (k.length < 2) return;
    const e = comp.get(k) ?? { name: name.trim(), calls: new Set(), examples: [] };
    e.calls.add(callId);
    if (ex && e.examples.length < 3 && !e.examples.includes(ex)) e.examples.push(ex);
    comp.set(k, e);
  };
  for (const { r, c } of items) {
    if (c.c) addComp(c.c, r.allo_call_id, c.d);
    for (const m of r.mentioned_companies ?? []) if ((m.tipo === "competidor" || m.tipo === "proveedor_actual") && m.nombre) addComp(m.nombre, r.allo_call_id, clip(m.contexto, 120) || undefined);
  }
  const competitors = Array.from(comp.values()).map((e) => ({ name: e.name, n: e.calls.size, examples: e.examples })).sort((a, b) => b.n - a.n).slice(0, 15);

  // Roles: de cada área, cuántos no se interesan, cuántos sí y cuántos derivan
  const byArea = new Map<string, { total: number; notInterested: number; interested: number; noResp: number }>();
  for (const { r, c } of items) {
    if (c.m === "dato_incorrecto" || c.m === "otro") continue;
    const a = area(r.contact_job_title);
    const e = byArea.get(a) ?? { total: 0, notInterested: 0, interested: 0, noResp: 0 };
    e.total++;
    if (NOT_INTERESTED.has(c.m)) e.notInterested++;
    if (c.m === "interes") e.interested++;
    if (c.m === "no_responsable") e.noResp++;
    byArea.set(a, e);
  }
  const roles = Array.from(byArea.entries()).map(([a, e]) => ({ area: a, ...e })).filter((x) => x.total >= 3).sort((a, b) => b.total - a.total);

  const byInd = new Map<string, Classified[]>();
  for (const { r, c } of items) byInd.set(r.industry || "Sin industria", [...(byInd.get(r.industry || "Sin industria") ?? []), c]);
  const label = (k: string) => REASONS.find((x) => x.key === k)?.label ?? k;
  const industries = Array.from(byInd.entries()).filter(([, a]) => a.length >= 3).map(([l, a]) => {
    const t = top(a.filter((x) => x.m !== "otro").map((x) => x.m), 1)[0];
    return { l, total: a.length, top: t ? label(t.l) : "—", topN: t?.n ?? 0 };
  }).sort((a, b) => b.total - a.total).slice(0, 10);

  // Señales de interés: lo que la IA de señales encontró en cada llamada
  // (presupuesto, evaluación de proveedores, necesidad futura…), sin rechazos
  const labelOf = new Map(CALL_SIGNAL_CATEGORIES.map((c) => [c.value as string, c.label]));
  const sigMap = new Map<string, { calls: Set<string>; examples: { d: string; emp: string; cargo: string }[] }>();
  const withSig = new Set<string>();
  for (const r of rows) {
    for (const sg of r.signals ?? []) {
      if (!sg.categoria || sg.categoria === "rechazo_definitivo" || sg.tipo_senal === "rechazo_definitivo") continue;
      const e = sigMap.get(sg.categoria) ?? { calls: new Set(), examples: [] };
      if (!e.calls.has(r.allo_call_id) && e.examples.length < 4 && sg.evidencia) e.examples.push({ d: clip(sg.evidencia, 160), emp: clip(r.contact_company, 60), cargo: clip(r.contact_job_title, 50) });
      e.calls.add(r.allo_call_id);
      withSig.add(r.allo_call_id);
      sigMap.set(sg.categoria, e);
    }
  }
  const interest = Array.from(sigMap.entries()).map(([k, e]) => ({ key: k, label: labelOf.get(k) ?? k, n: e.calls.size, examples: e.examples })).sort((a, b) => b.n - a.n);

  return { interestCalls: withSig.size, interest, days, total: rows.length, classified: items.length, pending: st.pending, updatedAt: doc.updated_at, reasons, competitors, roles, industries };
}
