import { supabaseAdmin } from "@/lib/supabase";
import { readDoc, writeDoc } from "@/lib/centroProspeccion/store";
import { loadClientLinks, type PortalClient } from "@/lib/centroProspeccion/portalLink";
import { auditCompany, loadAuditContext, prefetchLive } from "@/lib/centroProspeccion/recoAudit";
import { TIPO_LISTADO, normEmp } from "@/lib/centroProspeccion/solicitudInstantanea";
import { normalizeDomain } from "@/lib/hubspotPool";
import { getClientIcpText } from "@/lib/wishlist";
import { scoreCompanies, type FitCandidate } from "@/lib/wishlistFit";
import { canActForClient } from "@/lib/clientProxy";
import type { LotTag } from "@/lib/wishlistLotes";
import { mapColumns, type ColMap } from "@/lib/centroProspeccion/proponerCols";

// Proponer al cliente las empresas de una solicitud de investigación (dic-2026,
// pedido de BullsEye). Solo solicitudes «Listado de empresas» con resultado.
// Las empresas elegidas entran a la wishlist del cliente como propuesta de
// BullsEye (origin bullseye, status proposed, sin Lemlist): el cliente las ve
// en Pulso ABM → Cuentas objetivo → Pendientes de aprobación, ordenadas por fit.
// Antes de enviar se revisa cada fila con la misma auditoría de las
// recomendaciones (wishlist, exclusiones, HubSpot del cliente vía Pulso ABM,
// cuentas e historial del Centro): las seguras no se envían, las parecidas
// quedan «por revisar» y sin marcar. El fit se toma de la columna «Calce ICP»
// si viene; si no, se calcula con la misma IA de Empresas (con caché).
// Pueden enviar las prospectoras y la líder (canActForClient).

export const PROPOSE_BATCH = 30;
export const MIN_FIT = 60;

export type RowEstado = "nueva" | "revisar" | "bloqueada" | "en_wishlist";
export type PreviewRow = {
  idx: number; empresa: string; web: string | null; linkedin: string | null; pais: string; industria: string;
  fit: number | null; porque: string; estado: RowEstado; motivo: string;
};

type Ctx = {
  id: string; titulo: string; creado: string; version: number; data: Record<string, unknown>;
  client: PortalClient; cols: ColMap; rows: string[][];
};

const cell = (r: string[], i: number) => (i >= 0 ? String(r?.[i] ?? "").trim() : "");
const isUrl = (v: string) => /^https?:\/\//i.test(v) || /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/|$)/i.test(v);
const notFound = (v: string) => !v || /^no encontrad|^n\/a$|^-$/i.test(v);

function webOf(r: string[], c: ColMap): string | null {
  const v = cell(r, c.web).replace(/\s*\(.*\)\s*$/, "");
  return notFound(v) || !isUrl(v) ? null : v;
}
function linkedinOf(r: string[], c: ColMap): string | null {
  const v = cell(r, c.linkedin);
  return /linkedin\.com\/(company|school|showcase)\//i.test(v) ? v : null;
}
function fitOf(r: string[], c: ColMap): number | null {
  const n = Number(cell(r, c.fit).replace("%", "").replace(",", "."));
  return Number.isFinite(n) && n > 0 && n <= 100 ? Math.round(n) : null;
}

async function loadCtx(id: string): Promise<Ctx> {
  const sol = await readDoc("solicitudes", id);
  if (!sol) throw new HttpError(404, "La solicitud no existe");
  const s = sol.data;
  if (s.tipo !== TIPO_LISTADO) throw new HttpError(400, "Solo los «Listado de empresas» se pueden proponer al cliente");
  const res = await readDoc("resultados", id);
  const rows = ((res?.data.filas as string[][]) ?? []).filter((r) => Array.isArray(r));
  if (!rows.length) throw new HttpError(400, "La solicitud aún no tiene resultado");
  const links = await loadClientLinks();
  const client = links.byFicha.get(String(s.clienteId ?? ""));
  if (!client) throw new HttpError(400, "La ficha no está vinculada a un cliente del portal");
  return {
    id, titulo: String(s.titulo ?? "Investigación"), creado: String(s.creado ?? ""), version: sol.version, data: s,
    client, cols: mapColumns((res?.data.columnas as string[]) ?? []), rows,
  };
}

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function classify(ctx: Ctx): Promise<PreviewRow[]> {
  const db = supabaseAdmin();
  const audit = await loadAuditContext(db, ctx.client.id, { pending: false, historialBefore: ctx.creado.slice(0, 10) || undefined });
  await prefetchLive(audit, ctx.rows.map((r) => webOf(r, ctx.cols)));
  const seen = new Set<string>();
  return ctx.rows.map((r, idx) => {
    const empresa = cell(r, ctx.cols.empresa);
    const web = webOf(r, ctx.cols);
    const base = {
      idx, empresa, web, linkedin: linkedinOf(r, ctx.cols), pais: cell(r, ctx.cols.pais), industria: cell(r, ctx.cols.industria),
      fit: fitOf(r, ctx.cols), porque: cell(r, ctx.cols.porque).slice(0, 600),
    };
    const key = normEmp(empresa);
    if (!key) return { ...base, estado: "bloqueada" as const, motivo: "Fila sin nombre de empresa" };
    if (seen.has(key)) return { ...base, estado: "bloqueada" as const, motivo: "Repetida en el resultado" };
    seen.add(key);
    const a = auditCompany(audit, empresa, normalizeDomain(web));
    if (a.level === "block") {
      const inWl = a.reasons.some((x) => x.includes("wishlist del cliente"));
      return { ...base, estado: inWl ? "en_wishlist" as const : "bloqueada" as const, motivo: a.reasons.join(" · ") };
    }
    if (a.level === "note") return { ...base, estado: "revisar" as const, motivo: a.reasons.join(" · ") };
    return { ...base, estado: "nueva" as const, motivo: "" };
  });
}

export type Propuesta = { enviadas: number; ultima?: { at: string; por: string; n: number }; lote: string };
const propuestaOf = (d: Record<string, unknown>) => (d.propuestaCliente ?? null) as Propuesta | null;

export async function previewProposal(id: string, email: string) {
  const ctx = await loadCtx(id);
  const rows = await classify(ctx);
  const count = (e: RowEstado) => rows.filter((r) => r.estado === e).length;
  return {
    cliente: ctx.client.name,
    puede: canActForClient(email),
    minFit: MIN_FIT,
    resumen: { total: rows.length, nuevas: count("nueva"), revisar: count("revisar"), bloqueadas: count("bloqueada"), enWishlist: count("en_wishlist") },
    propuesta: propuestaOf(ctx.data),
    filas: rows,
  };
}

export type SendResult = {
  enviadas: { idx: number; empresa: string; fit: number | null }[];
  omitidas: { idx: number; empresa: string; motivo: string }[];
};

/** Envía una tanda (máx. PROPOSE_BATCH filas) como propuestas de BullsEye. */
export async function sendProposal(id: string, email: string, idxs: number[], opts: { includeLowFit?: boolean } = {}): Promise<SendResult> {
  if (!canActForClient(email)) throw new HttpError(403, "Solo las prospectoras y la líder de prospección pueden proponer empresas al cliente");
  const want = Array.from(new Set(idxs.filter((n) => Number.isInteger(n) && n >= 0))).slice(0, PROPOSE_BATCH);
  if (!want.length) throw new HttpError(400, "Elige al menos una empresa");
  const ctx = await loadCtx(id);
  const all = await classify(ctx);
  const byIdx = new Map(all.map((r) => [r.idx, r]));
  const out: SendResult = { enviadas: [], omitidas: [] };
  const sel: PreviewRow[] = [];
  for (const i of want) {
    const r = byIdx.get(i);
    if (!r) continue;
    // «Por revisar» se puede mandar si la prospectora la marcó a mano; las seguras nunca
    if (r.estado === "bloqueada" || r.estado === "en_wishlist") out.omitidas.push({ idx: i, empresa: r.empresa, motivo: r.motivo || "No se puede proponer" });
    else sel.push(r);
  }

  // Fit: el de la columna «Calce ICP» o, si no viene, el de la IA de Empresas (con caché)
  const db = supabaseAdmin();
  const fits = new Map<number, { fit: number; reason: string; existing?: boolean }>();
  const missing = sel.filter((r) => r.fit == null);
  if (missing.length) {
    const icpText = await getClientIcpText(db, ctx.client.id);
    if (!icpText) throw new HttpError(400, "El cliente no tiene ICP en el portal: no se puede calcular el fit");
    const keyOf = (r: PreviewRow) => `sol:${normalizeDomain(r.web) ?? normEmp(r.empresa)}`;
    const cands: FitCandidate[] = missing.map((r) => ({
      key: keyOf(r), name: r.empresa,
      summary: [r.web && `Sitio: ${r.web}`, r.pais && `País: ${r.pais}`, r.industria && `Industria: ${r.industria}`, r.porque && `Investigación: ${r.porque}`].filter(Boolean).join(". "),
    }));
    const scored = await scoreCompanies(db, { clientId: ctx.client.id, icpText, source: "centro_solicitud", candidates: cands });
    for (const r of missing) {
      const f = scored.get(keyOf(r));
      if (f) fits.set(r.idx, { fit: f.fit_score, reason: f.fit_reason, existing: f.existing_client });
    }
  }

  const nowIso = new Date().toISOString();
  const fecha = nowIso.slice(0, 10).split("-").reverse().join("-");
  const lot: LotTag = { id: `sol-${id}`, kind: "equipo", name: `Investigación · ${ctx.titulo.slice(0, 60)} · ${fecha}`, by: email, at: nowIso };
  for (const r of sel) {
    const ai = fits.get(r.idx);
    const fit = r.fit ?? ai?.fit ?? null;
    if (ai?.existing) { out.omitidas.push({ idx: r.idx, empresa: r.empresa, motivo: "El ICP la nombra como cliente actual o pasado" }); continue; }
    if (fit == null) { out.omitidas.push({ idx: r.idx, empresa: r.empresa, motivo: "No se pudo calcular el fit" }); continue; }
    if (fit < MIN_FIT && !opts.includeLowFit) { out.omitidas.push({ idx: r.idx, empresa: r.empresa, motivo: `Calce con el ICP bajo (${fit}%)` }); continue; }
    const reason = (r.fit != null && r.porque ? r.porque : ai?.reason ?? r.porque).slice(0, 1000);
    const facts = [
      r.pais && { label: "País", value: r.pais },
      r.industria && { label: "Industria", value: r.industria },
      { label: "Origen", value: "Investigación del Centro de prospección" },
    ].filter(Boolean) as { label: string; value: string }[];
    const { error } = await db.from("client_wishlist").insert({
      client_id: ctx.client.id,
      company_name: r.empresa.slice(0, 300),
      domain: normalizeDomain(r.web),
      linkedin_url: r.linkedin,
      source: "manual",
      source_ref: null,
      mode: "manual",
      fit_score: fit,
      fit_reason: reason || null,
      snapshot: { facts, batch: lot, centro_solicitud: id },
      status: "proposed",
      origin: "bullseye",
      lemlist_status: null,
      requested_by_email: email,
    });
    if (error) out.omitidas.push({ idx: r.idx, empresa: r.empresa, motivo: error.code === "23505" ? "Ya está en la wishlist del cliente" : error.message });
    else out.enviadas.push({ idx: r.idx, empresa: r.empresa, fit });
  }

  if (out.enviadas.length) await markSolicitud(id, email, out.enviadas.length, lot.name ?? "");
  return out;
}

// Deja en la solicitud cuántas se propusieron, quién y cuándo (reintenta si otra escritura ganó)
async function markSolicitud(id: string, email: string, n: number, lote: string) {
  for (let i = 0; i < 3; i++) {
    const cur = await readDoc("solicitudes", id);
    if (!cur) return;
    const prev = propuestaOf(cur.data);
    const at = new Date().toISOString();
    const r = await writeDoc({
      collection: "solicitudes", docId: id, mode: "update", ifVersion: cur.version, by: email, source: "portal",
      data: { propuestaCliente: { enviadas: (prev?.enviadas ?? 0) + n, ultima: { at, por: email, n }, lote }, actualizado: at },
    });
    if (r.status !== "conflict") return;
  }
}
