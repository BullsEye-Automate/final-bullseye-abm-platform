// Modo Demo → fetch del Dashboard SDR. Con el Demo encendido (localStorage
// "bullseye_demo_mode" = "1", ver lib/clientContext.tsx) las llamadas a
// /api/sdr/dashboard/* y /api/analisis/* (Análisis SDR) se responden con datos de ejemplo en el navegador y
// nunca llegan al servidor (ni a HubSpot, Allo, Gmail o la planilla). La
// excepción es el mapa de horarios, que usa el agregado real (ver abajo). Las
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

// "Mejores horarios para conectar" en el Demo muestra el patrón real de
// BullsEye: pide a la API real el agregado de todos los clientes (solo
// conteos por día y hora, sin nombres de clientes ni números) y borra la
// lista de clientes del filtro. Si la API falla, cae a los datos de ejemplo.
async function demoHorariosReales(url: URL, init?: RequestInit): Promise<Response> {
  const q = new URLSearchParams(url.search);
  q.set("client_id", "__all__");
  q.delete("cliente_ids");
  try {
    const r = await fetch(`/api/analisis/horarios?${q}`, init);
    if (r.ok) {
      const body = await r.json();
      return json({ heatmap: body.heatmap ?? [], total_llamadas: body.total_llamadas ?? 0, all_clientes: [], all_paises: body.all_paises ?? [] });
    }
  } catch {
    // se usa el ejemplo de abajo
  }
  return demoResponse(url, init);
}

export function sdrFetch(input: string, init?: RequestInit): Promise<Response> {
  if (demoModeOn()) {
    const url = new URL(input, "https://demo.local");
    const method = (init?.method ?? "GET").toUpperCase();
    if (url.pathname === "/api/analisis/horarios" && method === "GET") return demoHorariosReales(url, init);
    if (url.pathname.startsWith("/api/")) return Promise.resolve(demoResponse(url, init));
  }
  return fetch(input, init);
}
