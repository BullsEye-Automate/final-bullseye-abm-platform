import { hsFetchWithRetry, hsHeaders } from "@/lib/hubspot";

// Listas de empresas por SDR en el HubSpot propio de un cliente (ej. Simplex:
// «Empresas - Ignacio»). Las usan Asignación de cuentas (kam.ts) y Mis listas en vivo (live.ts).
// ── Listas «Empresas - <SDR>» (HubSpot propio del cliente, ej. Simplex) ─────
export const HS = "https://api.hubapi.com";
export const normTxt = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
export type SdrList = { listId: string; name: string; who: string; processingType: string };
// null = no se pudieron leer (falta crm.lists.read)
export async function sdrCompanyLists(token?: string): Promise<SdrList[] | null> {
  const out: SdrList[] = [];
  for (let offset = 0, i = 0; i < 10; i++) {
    const r = await hsFetchWithRetry(`${HS}/crm/lists/2026-09/search`, { method: "POST", headers: hsHeaders(token), body: JSON.stringify({ query: "Empresas", count: 100, offset }) });
    if (!r.ok) return null;
    const j = await r.json();
    for (const l of (j.lists ?? []) as { listId: string; name: string; objectTypeId: string; processingType?: string }[]) {
      const m = /^\s*empresas\s*-\s*(.+?)\s*$/i.exec(l.name ?? "");
      if (m && l.objectTypeId === "0-2") out.push({ listId: String(l.listId), name: l.name, who: m[1], processingType: l.processingType ?? "" });
    }
    if (!j.hasMore) break;
    offset = j.offset;
  }
  return out;
}
export async function listMembers(listId: string, token?: string): Promise<string[] | null> {
  const ids: string[] = [];
  let after: string | undefined;
  for (let i = 0; i < 40; i++) {
    const u = new URL(`${HS}/crm/lists/2026-09/${listId}/memberships`);
    u.searchParams.set("limit", "250");
    if (after) u.searchParams.set("after", after);
    const r = await hsFetchWithRetry(u.toString(), { headers: hsHeaders(token) });
    if (!r.ok) return null;
    const j = await r.json();
    for (const m of (j.results ?? []) as { recordId: string }[]) ids.push(String(m.recordId));
    after = j.paging?.next?.after;
    if (!after) break;
  }
  return ids;
}
// ¿La lista es de este SDR? nombre completo o primer nombre
export function listMatches(l: SdrList, label: string): boolean {
  const w = normTxt(l.who), full = normTxt(label);
  return !!w && (w === full || w === full.split(" ")[0] || full.startsWith(w + " "));
}

