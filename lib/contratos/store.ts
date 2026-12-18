import { supabaseAdmin } from "@/lib/supabase";
import { FIELDS, type Contrato, type ContratoData } from "./schema";

// Contratos (BETA): lectura y escritura de la colección "contratos" de
// centro_docs con la misma función versionada del Centro (centro_docs_write:
// control de versión + bitácora centro_docs_log con quién y cuándo). Además,
// cada documento guarda su propio historial de cambios por campo en
// `_historial` (quién, cuándo, campo, antes y después), como las bitácoras
// por documento de otros módulos (ej. Insights KAM).
export const COLLECTION = "contratos";
const HIST_MAX = 300;

export type Cambio = { campo: string; antes: unknown; despues: unknown };
export type HistEntry = { at: string; by: string; accion: "crear" | "editar" | "carga" | "renovar" | "planilla"; cambios: Cambio[] };

type Row = { doc_id: string; data: Record<string, unknown>; version: number; updated_at: string };
const toContrato = (r: Row): Contrato => ({ id: r.doc_id, version: r.version, updatedAt: r.updated_at, data: r.data as ContratoData });

export async function listContratos(): Promise<Contrato[]> {
  const db = supabaseAdmin();
  const out: Contrato[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("centro_docs").select("doc_id, data, version, updated_at")
      .eq("collection", COLLECTION).order("doc_id").range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as Row[]).map(toContrato));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export async function getContrato(id: string): Promise<Contrato | null> {
  const { data, error } = await supabaseAdmin().from("centro_docs").select("doc_id, data, version, updated_at")
    .eq("collection", COLLECTION).eq("doc_id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? toContrato(data as Row) : null;
}

// Campos que cambian entre el documento actual y los nuevos valores
export function diffCampos(prev: Record<string, unknown>, next: Record<string, unknown>): Cambio[] {
  const out: Cambio[] = [];
  for (const f of [...FIELDS.map((x) => x.key), "clienteId", "clienteMaestra"]) {
    if (!(f in next)) continue;
    const a = prev[f] ?? null, b = next[f] ?? null;
    if (JSON.stringify(a) !== JSON.stringify(b)) out.push({ campo: f, antes: a, despues: b });
  }
  return out;
}

export function withHist(prev: Record<string, unknown>, entry: HistEntry): HistEntry[] {
  const h = Array.isArray(prev._historial) ? (prev._historial as HistEntry[]) : [];
  return [entry, ...h].slice(0, HIST_MAX);
}

export type WriteStatus = { status: "ok" | "conflict" | "not_found"; version?: number | null };

export async function writeContrato(p: {
  id: string; data: Record<string, unknown>; mode: "set" | "update"; ifVersion?: number | null; by: string; source?: "portal" | "migration";
}): Promise<WriteStatus> {
  const { data, error } = await supabaseAdmin().rpc("centro_docs_write", {
    p_collection: COLLECTION, p_doc_id: p.id, p_data: p.data, p_mode: p.mode,
    p_if_version: p.ifVersion ?? null, p_by: p.by, p_source: p.source ?? "portal",
  });
  if (error) throw new Error(error.message);
  return data as WriteStatus;
}

// Id correlativo como los de la planilla (CTR-001…): el siguiente al mayor
export function nextContratoId(existentes: string[]): string {
  let max = 0;
  for (const id of existentes) { const m = /^CTR-(\d+)$/.exec(id); if (m) max = Math.max(max, Number(m[1])); }
  return `CTR-${String(max + 1).padStart(3, "0")}`;
}

export function newContratoId(): string {
  const a = "abcdefghijklmnopqrstuvwxyz0123456789";
  let s = "ctr-";
  for (const b of crypto.getRandomValues(new Uint8Array(14))) s += a[b % a.length];
  return s;
}

// Nombre del cliente en la app (tabla clients) de cada clienteId. El
// clienteId es el «ID Cliente» de la Maestra (= id del cliente en la app).
export async function clientNames(ids: string[]): Promise<Record<string, string>> {
  const uniq = [...new Set(ids.filter((x) => /^[0-9a-f-]{36}$/i.test(x)))];
  if (!uniq.length) return {};
  const { data, error } = await supabaseAdmin().from("clients").select("id, name").in("id", uniq);
  if (error) return {};
  const out: Record<string, string> = {};
  for (const r of data ?? []) out[r.id as string] = String(r.name ?? r.id);
  return out;
}
