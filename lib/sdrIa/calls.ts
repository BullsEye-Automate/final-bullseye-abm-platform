import { supabaseAdmin } from "@/lib/supabase";
import { getAlloCallDetail, searchAlloCalls, type AlloCallItem } from "@/lib/allo";
import { parseCallScoreCard } from "@/lib/callScoreCard";
import { readKey, writeKey } from "@/lib/sdrIa/store";

// Llamadas de Allo del cliente que sirven de ejemplo para el agente:
// salientes, conectadas (contestada ≥ 60 s) y, de preferencia, con el «Score
// de Desempeño SDR» que Allo escribe en el summary (lib/callScoreCard.ts).
// Solo una parte de las llamadas trae ese puntaje, así que también se listan
// las conectadas más largas sin puntaje, para elegir a mano.

export type ScoredCall = {
  id: string;
  date: string;
  duration: number;
  sdr: string;
  cargo: string | null;
  empresa: string | null;
  score: number | null;
  nivel: string | null;
  fortaleza: string | null;
  // El resumen de Allo menciona una reunión agendada
  meeting: boolean;
};

const MEETING_RE = /reuni[oó]n (agendada|confirmada|coordinada)|agend(ó|amos|ar) (una )?reuni[oó]n|qued(ó|amos|aron) (agendad|para (el|la) )/i;
const dayStr = (d: Date) => d.toISOString().slice(0, 10);

export async function clientAlloNumbers(clientId: string): Promise<string[]> {
  const { data, error } = await supabaseAdmin().from("client_allo_numbers").select("allo_number").eq("client_id", clientId);
  if (error) throw new Error(`client_allo_numbers: ${error.message}`);
  return (data ?? []).map((r: { allo_number: string }) => r.allo_number).filter(Boolean);
}

function toScored(c: AlloCallItem): ScoredCall {
  const card = parseCallScoreCard(c.summary);
  return {
    id: c.id,
    date: c.date,
    duration: c.duration,
    sdr: c.user?.name ?? "—",
    cargo: c.extracted_contact.job_title,
    empresa: c.extracted_contact.company,
    score: card?.puntajeTotal ?? null,
    nivel: card?.nivel ?? null,
    fortaleza: card?.fortalezaPrincipal ? card.fortalezaPrincipal.slice(0, 280) : null,
    meeting: MEETING_RE.test(c.summary ?? ""),
  };
}

export type CallList = { calls: ScoredCall[]; numbers: number; total: number; readAt: string };

// Lista guardada por cliente y período: se lee de Allo solo la primera vez o con
// «Releer Allo» (pedido de jkarmy@ 10-dic-2026: al recargar la página volvía a
// leer todo Allo). Leer Allo no usa IA, pero tarda hasta un minuto.
const callsKey = (clientId: string, days: number) => `sdr_ia:calls:v2:${clientId}:${days}`;
const CALLS_TTL = 365 * 86_400_000;

export async function cachedClientCalls(clientId: string, days: number): Promise<CallList | null> {
  const hit = await readKey<CallList>(callsKey(clientId, days));
  if (hit) return hit;
  // Lista de hoy con el formato anterior (por día, 6 h): se reutiliza y se
  // guarda en el nuevo para no volver a leer Allo
  const old = await readKey<Omit<CallList, "readAt">>(`sdr_ia:calls:${clientId}:${days}:${dayStr(new Date())}`);
  if (!old) return null;
  const moved: CallList = { ...old, readAt: new Date().toISOString() };
  await writeKey(callsKey(clientId, days), moved, CALLS_TTL);
  return moved;
}

export async function listClientCalls(clientId: string, days: number, fresh = false): Promise<CallList> {
  if (!fresh) {
    const hit = await cachedClientCalls(clientId, days);
    if (hit) return hit;
  }
  const today = dayStr(new Date());
  const numbers = await clientAlloNumbers(clientId);
  const from = dayStr(new Date(Date.now() - days * 86_400_000));
  const all: AlloCallItem[] = [];
  for (const n of numbers) {
    const items = await searchAlloCalls({ allo_number: n, date_from: from, date_to: today, direction: "OUTBOUND", maxItems: 4000 });
    for (const c of items) if (c.date.slice(0, 10) >= from) all.push(c);
  }
  const connected = all.filter((c) => (c.result === "ANSWERED" || c.result === "TRANSFERRED" || !c.result) && c.duration >= 60);
  const scored = connected.map(toScored);
  // Primero las con puntaje (mayor a menor), luego las que agendaron, luego las más largas
  scored.sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || Number(b.meeting) - Number(a.meeting) || b.duration - a.duration);
  const out: CallList = { calls: scored.slice(0, 150), numbers: numbers.length, total: all.length, readAt: new Date().toISOString() };
  await writeKey(callsKey(clientId, days), out, CALLS_TTL);
  return out;
}

// Transcripción de las llamadas elegidas, como texto compacto para la IA.
// Se corta cada una para no pasar el contexto (las mejores llamadas duran
// 3–10 min: 12 mil caracteres alcanzan de sobra).
export async function loadTranscripts(ids: string[]): Promise<{ id: string; text: string; score: number | null; meeting: boolean }[]> {
  const out: { id: string; text: string; score: number | null; meeting: boolean }[] = [];
  for (let i = 0; i < ids.length; i += 4) {
    const chunk = await Promise.all(ids.slice(i, i + 4).map(async (id) => {
      try {
        const d = await getAlloCallDetail(id);
        const lines = (d.transcript ?? []).map((t) => `${t.speaker === "SDR" ? "SDR" : "PROSPECTO"}: ${t.text}`).join("\n");
        if (!lines.trim()) return null;
        const card = parseCallScoreCard(d.summary);
        return { id, text: lines.slice(0, 12_000), score: card?.puntajeTotal ?? null, meeting: MEETING_RE.test(d.summary ?? "") };
      } catch (e) {
        console.warn(`[sdr-ia] Sin transcripción de ${id}:`, (e as Error).message);
        return null;
      }
    }));
    for (const c of chunk) if (c) out.push(c);
  }
  return out;
}
