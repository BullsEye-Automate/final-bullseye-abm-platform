// Modo Demo → fetch del Dashboard SDR. Con el Demo encendido (localStorage
// "bullseye_demo_mode" = "1", ver lib/clientContext.tsx) las llamadas a
// /api/sdr/dashboard/* y /api/analisis/* (Análisis SDR) se responden con datos de ejemplo en el navegador y
// nunca llegan al servidor (ni a HubSpot, Allo, Gmail o la planilla). Las
// escrituras responden un aviso. Fuera del Demo es el fetch de siempre.
import { demoAnalisisResponse } from "./analisisSdr";
import { demoFicha, demoIcpFit, demoSdrDashboard, demoSdrStatuses, demoSdrTasks } from "./sdr";

export function demoModeOn(): boolean {
  try { return typeof window !== "undefined" && localStorage.getItem("bullseye_demo_mode") === "1"; } catch { return false; }
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const DEMO_WRITE = "Modo Demo: son datos de ejemplo y los cambios no se guardan.";

function demoResponse(url: URL, init?: RequestInit): Response {
  const method = (init?.method ?? "GET").toUpperCase();
  const p = url.pathname;
  const q = url.searchParams;
  const body = (() => { try { return typeof init?.body === "string" ? JSON.parse(init.body) : {}; } catch { return {}; } })();
  if (p === "/api/sdr/dashboard" && method === "GET") return json(demoSdrDashboard(q.get("sdr"), q.get("month")));
  if (p === "/api/sdr/dashboard/vivo") {
    if (method === "POST") return json({ at: new Date().toISOString(), contacts: [], errors: {} });
    if (q.get("contactos") === "status") return json(demoSdrStatuses(q.get("sdr") ?? ""));
    return json({ at: new Date().toISOString(), clients: {} });
  }
  if (p === "/api/sdr/dashboard/dia" && method === "GET") return json(demoSdrTasks(q.get("sdr") ?? ""));
  if (p === "/api/sdr/dashboard/icp-fit") {
    const items = (body.items ?? {}) as Record<string, string[]>;
    const fits: Record<string, Record<string, { fit: number; why: string }>> = {};
    for (const [id, ts] of Object.entries(items)) fits[id] = Object.fromEntries(ts.map((t) => [t, demoIcpFit(t)]));
    return json({ fits });
  }
  if (p === "/api/sdr/dashboard/reuniones-previas") {
    const names = (body.names ?? []) as string[];
    return json({ prev: Object.fromEntries(names.map((n) => [n, []])) });
  }
  if (p === "/api/sdr/dashboard/ficha" && method === "GET") {
    if (q.get("details")) return json({ details: [], canEdit: false });
    const f = demoFicha(q.get("hs") ?? "");
    return f ? json(f) : json({ error: "Empresa de ejemplo no encontrada." }, 404);
  }
  if (p === "/api/sdr/dashboard/status" && method === "GET") return json({ writable: false, reason: DEMO_WRITE, company: null, contact: null });
  if (p === "/api/sdr/dashboard/comisionables-editores" && method === "GET") return json({ emails: [] });
  if (p === "/api/sdr/dashboard/facturacion") return json({ rows: [] });
  if (method === "GET") {
    const r = demoAnalisisResponse(p, q);
    if (r !== null) return json(r);
  }
  return json({ error: DEMO_WRITE }, 403);
}

export function sdrFetch(input: string, init?: RequestInit): Promise<Response> {
  if (demoModeOn()) {
    const url = new URL(input, "https://demo.local");
    if (url.pathname.startsWith("/api/")) return Promise.resolve(demoResponse(url, init));
  }
  return fetch(input, init);
}
