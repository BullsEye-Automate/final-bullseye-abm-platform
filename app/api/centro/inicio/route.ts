import { NextResponse } from "next/server";
import { requireCentroUser } from "@/lib/centroProspeccion/access";
import { readDocs } from "@/lib/centroProspeccion/store";
import { loadClientLinks } from "@/lib/centroProspeccion/portalLink";
import { chileDate } from "@/lib/centroProspeccion/intel/run";
import { supabaseAdmin } from "@/lib/supabase";

export const dynamic = "force-dynamic";

// Tablero de Inicio del Centro de prospección (dic-2026, estilo del panel de
// instrumentos de Pulso ABM): la semana en curso del Plan semanal (meta y
// logrado por prospectora y por cliente), el «combustible» de cada cliente
// (empresas aprobadas que esperan búsqueda de contactos) y lo que está esperando.

const NAMES: Record<string, string> = {
  "gcondori@bullseye-abm.com": "Gianella Condori",
  "jnazar@bullseye-abm.com": "Javiera Nazar",
  "nmoreno@bullseye-abm.com": "Nasly Moreno",
};
const DAY = 86400_000;

function currentMonday(): string {
  const t = new Date(`${chileDate()}T12:00:00Z`);
  const w = t.getUTCDay();
  return new Date(t.getTime() - ((w + 6) % 7) * DAY).toISOString().slice(0, 10);
}

export async function GET() {
  const u = await requireCentroUser();
  if (u.response) return u.response;
  const semana = currentMonday();
  const db = supabaseAdmin();
  const weekAgo = new Date(Date.now() - 7 * DAY).toISOString();
  const [docs, links, wl, sugg, proposed] = await Promise.all([
    readDocs(["plan", "solicitudes"]),
    loadClientLinks(),
    db.from("client_wishlist").select("client_id, contacts_status").in("status", ["new", "in_lemlist", "in_progress"]).limit(20_000),
    db.from("wishlist_contacts").select("client_id", { count: "exact", head: true }).eq("status", "suggested"),
    db.from("client_wishlist").select("client_id", { count: "exact", head: true }).eq("status", "proposed").lt("created_at", weekAgo),
  ]);

  // Plan de la semana en curso (las filas «propuesta» no cuentan: no las ven las prospectoras)
  const fichaName = new Map(links.fichas.map((f) => [f.id, String(f.data.nombre ?? f.id)]));
  const rows = docs.filter((d) => d.collection === "plan" && String(d.data?.semana ?? "") === semana && String(d.data?.estado ?? "") !== "propuesta")
    .map((d) => {
      const x = d.data ?? {};
      const estado = String(x.estado ?? "planificada");
      return {
        email: String(x.email ?? "").toLowerCase(),
        fichaId: String(x.clienteId ?? ""),
        meta: Number(x.meta) || 0,
        logrado: estado === "entregada" ? Number(x.empresas) || 0 : Number(x.avance) || 0,
        estado,
      };
    })
    .filter((r) => r.email && r.fichaId);

  const byPerson = new Map<string, { email: string; nombre: string; meta: number; logrado: number; clientes: number; sinGestion: number; entregados: number }>();
  for (const r of rows) {
    const p = byPerson.get(r.email) ?? { email: r.email, nombre: NAMES[r.email] ?? r.email.split("@")[0], meta: 0, logrado: 0, clientes: 0, sinGestion: 0, entregados: 0 };
    p.meta += r.meta; p.logrado += r.logrado; p.clientes++;
    if (r.estado === "sin_gestion") p.sinGestion++;
    if (r.estado === "entregada") p.entregados++;
    byPerson.set(r.email, p);
  }

  // Combustible: empresas aprobadas por cliente que aún esperan contactos
  const fuel = new Map<string, { pendientes: number; pocos: number }>();
  for (const w of (wl.data ?? []) as { client_id: string; contacts_status: string }[]) {
    const f = fuel.get(w.client_id) ?? { pendientes: 0, pocos: 0 };
    if (w.contacts_status === "pending") f.pendientes++;
    else if (w.contacts_status === "few_contacts") f.pocos++;
    fuel.set(w.client_id, f);
  }
  const byFicha = new Map<string, { fichaId: string; nombre: string; meta: number; logrado: number; pendientes: number; pocos: number }>();
  for (const r of rows) {
    const c = byFicha.get(r.fichaId) ?? (() => {
      const pc = links.byFicha.get(r.fichaId);
      const f = pc ? fuel.get(pc.id) : undefined;
      return { fichaId: r.fichaId, nombre: fichaName.get(r.fichaId) ?? r.fichaId, meta: 0, logrado: 0, pendientes: f?.pendientes ?? 0, pocos: f?.pocos ?? 0 };
    })();
    c.meta += r.meta; c.logrado += r.logrado;
    byFicha.set(r.fichaId, c);
  }

  const sol = docs.filter((d) => d.collection === "solicitudes").map((d) => String(d.data?.estado ?? ""));
  return NextResponse.json({
    semana,
    prospectoras: Array.from(byPerson.values()).sort((a, b) => a.nombre.localeCompare(b.nombre, "es")),
    clientes: Array.from(byFicha.values()).sort((a, b) => b.meta - a.meta),
    alertas: {
      solicitudesEnCola: sol.filter((e) => e === "pendiente" || e === "en_proceso").length,
      solicitudesPorAprobar: sol.filter((e) => e === "revision").length,
      contactosPorRevisar: sugg.count ?? 0,
      propuestasSinRespuesta: proposed.count ?? 0,
    },
  }, { headers: { "Cache-Control": "no-store" } });
}
