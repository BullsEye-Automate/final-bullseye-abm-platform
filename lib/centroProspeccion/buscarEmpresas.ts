import type { SupabaseClient } from "@supabase/supabase-js";
import { getClientOwnLemlistKey } from "@/lib/lemlistDatabase";
import { icpToUnifiedFilters, scoreCompanies } from "@/lib/wishlistFit";
import { cardSummary, getClientExclusions, getClientIcpText } from "@/lib/wishlist";
import {
  buildFilterCatalog, FIRST_CURSOR, parseCursor, runUnifiedSearch, sanitizeUnifiedFilters,
} from "@/lib/unifiedSearch";
import type { UnifiedFilters } from "@/lib/unifiedFilterDefs";
import { auditCompany, loadAuditContext, prefetchLive } from "@/lib/centroProspeccion/recoAudit";
import { companyMinFit } from "@/lib/centroProspeccion/prioritarios";

// Búsqueda estructurada de empresas para las Solicitudes de investigación
// (dic-2026, pedido de BullsEye: los listados por búsqueda web rendían poco y
// repetían marcas ya trabajadas). Mismo motor que «Recomendadas por IA»:
// 1) nuestra base de empresas de HubSpot y 2) la base de empresas de Lemlist,
// con filtros sacados del ICP + los criterios de la solicitud, la revisión de
// ya trabajadas (recoAudit) y el calce con el ICP (misma caché de fit: una
// empresa ya evaluada no se vuelve a cobrar). No guarda recomendaciones: la
// tarea programada entrega el listado y lo suma al historial del cliente.
// La búsqueda web queda solo para completar datos o casos que la base no cubre.

export const BUSCAR_MIN_FIT = 60;
const PAGE = 30;

export type FoundCompany = {
  empresa: string; sitio_web: string | null; linkedin: string | null;
  datos: Record<string, string>; fit: number; por_que: string; fuente: string; revisar?: string;
};

type Cursor = { f: UnifiedFilters; c: ReturnType<typeof parseCursor> };
const enc = (c: Cursor) => Buffer.from(JSON.stringify(c)).toString("base64url");
const dec = (s: string): Cursor | null => {
  try {
    const o = JSON.parse(Buffer.from(s, "base64url").toString("utf8"));
    return { f: sanitizeUnifiedFilters(o.f), c: parseCursor(o.c) };
  } catch { return null; }
};

export async function buscarEmpresas(db: SupabaseClient, clientId: string, opts: {
  cantidad: number; criterios?: string; parecidasA?: string[]; cursor?: string | null; deadline: number;
}) {
  const icpText = await getClientIcpText(db, clientId);
  if (!icpText.trim()) throw new Error("El cliente no tiene ICP cargado en el portal");
  const want = Math.max(1, Math.min(60, Math.round(opts.cantidad || 30)));
  // Para buscar en la base de Lemlist se usa la key del cliente o, si no tiene, la de
  // BullsEye: buscar en la base no gasta créditos (OpenAPI de Lemlist)
  const [exclusions, ownKey, audit] = await Promise.all([
    getClientExclusions(db, clientId),
    getClientOwnLemlistKey(db, clientId),
    loadAuditContext(db, clientId),
  ]);
  const lemlistKey = ownKey ?? process.env.LEMLIST_API_KEY ?? null;

  let state = opts.cursor ? dec(opts.cursor) : null;
  if (!state) {
    const extra = [
      opts.criterios?.trim() ? `CRITERIOS DE ESTA SOLICITUD (mandan sobre el ICP si chocan): ${opts.criterios.trim()}` : "",
      opts.parecidasA?.length ? `EMPRESAS DE REFERENCIA (buscar parecidas, no estas mismas): ${opts.parecidasA.slice(0, 40).join(", ")}` : "",
    ].filter(Boolean).join("\n");
    const catalog = await buildFilterCatalog(db, lemlistKey, clientId);
    const f = await icpToUnifiedFilters(db, clientId, extra ? `${icpText}\n\n${extra}` : icpText, catalog);
    state = { f, c: { ...FIRST_CURSOR } };
  }
  // Las empresas de referencia no se proponen
  for (const n of opts.parecidasA ?? []) audit.add(n, null, "está en la lista de referencia");

  const minFit = await companyMinFit(db, clientId, BUSCAR_MIN_FIT);
  const found: FoundCompany[] = [];
  let scanned = 0, blocked = 0, lowFit = 0, existing = 0;
  let errorFuente: string | null = null;
  while (found.length < want && state.c.phase !== "done" && Date.now() < opts.deadline - 25_000) {
    const r = await runUnifiedSearch(db, {
      filters: state.f, cursor: state.c, pageSize: PAGE, exclusions, lemlistKey, clientId,
      catalog: { industryTaxonomy: lemlistKey ? "lemlist" : "hubspot" }, lenient: true,
    });
    state = { f: state.f, c: r.next };
    await prefetchLive(audit, r.cards.map((c) => c.domain));
    const cand = [];
    for (const c of r.cards) {
      const v = auditCompany(audit, c.name, c.domain);
      if (v.level === "block") { blocked++; continue; }
      audit.add(c.name, c.domain, "repetida en esta búsqueda");
      cand.push({ c, note: v.level === "note" ? v.reasons.join(" · ") : undefined });
    }
    scanned += cand.length;
    const scores = await scoreCompanies(db, {
      clientId, icpText, source: "unified",
      candidates: cand.map(({ c }) => ({ key: `${c.source}:${c.key}`, name: c.name, summary: cardSummary(c) })),
    });
    for (const { c, note } of cand) {
      const sc = scores.get(`${c.source}:${c.key}`);
      if (sc?.existing_client) { existing++; continue; }
      if (!sc || sc.fit_score < minFit) { lowFit++; continue; }
      found.push({
        empresa: c.name,
        sitio_web: c.domain ? `https://${c.domain}` : null,
        linkedin: c.linkedin_url,
        datos: Object.fromEntries(c.facts.filter((x) => !x.label.startsWith("__")).map((x) => [x.label, x.value])),
        fit: sc.fit_score,
        por_que: sc.fit_reason,
        fuente: c.source === "hubspot" ? "Base BullsEye (HubSpot)" : "Base de empresas Lemlist",
        ...(note ? { revisar: note } : {}),
      });
    }
    if (r.sourceError) { errorFuente = r.sourceError; break; }
    if (!r.cards.length && r.next.phase === "done") break;
  }
  const agotado = state.c.phase === "done";
  return {
    empresas: found.sort((a, b) => b.fit - a.fit).slice(0, want),
    revisadas: scanned, ocultas_ya_trabajadas: blocked, bajo_calce: lowFit, ya_clientes: existing,
    agotado,
    ...(errorFuente ? { error_fuente: errorFuente } : {}),
    cursor: agotado ? null : enc(state),
    filtros_usados: state.f,
  };
}
