import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { selectMeetingsInRange } from "@/lib/meetingsSelect";
import { currentUserEmail } from "@/lib/academiaSdr/server/client";
import { loadBillingMarks, PULSO_BILLING_PREFIX, setBillingMark } from "@/lib/dashboardSdr/billing";
import { canMarkFinanzas, canSeeFinanzas } from "@/lib/finanzas/access";
import { compactName, simplexUf, tariffFor, TARIFFS } from "@/lib/finanzas/tarifas";
import { loadAllDatasets } from "@/lib/radarAbm/server/store";

export const dynamic = "force-dynamic";

// Sistema → Reuniones a facturar, solo para canSeeFinanzas (lib/finanzas/access.ts).
// Esas mismas personas marcan aquí comisionables y por facturar, una o varias
// a la vez (POST; canMarkFinanzas).
// GET ?check=1 → { allowed } (lo usa el menú para mostrar o no el ítem).
// GET ?month=YYYY-MM → reuniones del mes (por fecha de la reunión) de todos
// los clientes con sus dos marcas: comisionable (Dashboard SDR) y por
// facturar (Pulso ABM), con quién y cuándo. Nunca teléfono ni correo del prospecto.
// Nombre del cliente = el del registro de clientes de la app (pedido de
// Ingri, dic-2026), salvo Nisum, que va separado por cuenta: «Nisum Chile /
// Colombia / Perú» según la columna Cliente de la planilla o, si no está, el
// país de la reunión (sin país = Nisum Chile, como en Pulso ABM). CChC y sus
// cuentas (ej. CChC - Valle) quedan agrupadas bajo el nombre de la app.
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
function clientLabel(appName: string | undefined, sheetName: string | null, pais: string | null): string {
  const base = appName || sheetName || "Sin cliente";
  if (!fold(base).startsWith("nisum") && !fold(sheetName ?? "").startsWith("nisum")) return base;
  const sheet = fold(sheetName ?? "");
  // Otra cuenta dentro del HubSpot de Nisum (ej. KI Technologies): su propio nombre
  if (sheet && !sheet.startsWith("nisum")) return sheetName as string;
  if (/colombia/.test(sheet)) return "Nisum Colombia";
  if (/peru/.test(sheet)) return "Nisum Perú";
  if (/chile/.test(sheet)) return "Nisum Chile";
  const c = fold(pais ?? "");
  if (c.includes("colombia")) return "Nisum Colombia";
  if (c.includes("peru")) return "Nisum Perú";
  return "Nisum Chile";
}

// Datos del cobro guardados en allo_response_cache (sin migración):
// finanzas_simplex_uf:<meetings.id> → { uf, by, at } (UF elegida a mano para una reunión de Simplex)
// finanzas_extras:<YYYY-MM>:<tarifa> → { qty, by, at } (extras ingresados a mano en el mes)
const SX_PREFIX = "finanzas_simplex_uf:";
const EX_PREFIX = "finanzas_extras:";
const TTL_MS = 5 * 365 * 86_400_000;
async function loadPrefix<T>(prefix: string): Promise<Map<string, T>> {
  const out = new Map<string, T>();
  const db = supabaseAdmin();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("allo_response_cache").select("cache_key, response").like("cache_key", `${prefix}%`).range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const r of data ?? []) out.set(String(r.cache_key).slice(prefix.length), r.response as T);
    if (!data || data.length < 1000) break;
  }
  return out;
}
async function saveKey(key: string, value: unknown) {
  const { error } = await supabaseAdmin().from("allo_response_cache").upsert(
    { cache_key: key, response: value, expires_at: new Date(Date.now() + TTL_MS).toISOString() }, { onConflict: "cache_key" });
  if (error) throw new Error(error.message);
}

// Tramo SII de las empresas de Simplex, desde el informe de Pulso ABM:
// por id de reunión (la reunión calza con una empresa del universo) y por
// nombre de empresa compacto como respaldo.
async function simplexTramos(clientIds: string[]): Promise<{ byMeeting: Map<string, string>; byName: Map<string, string> }> {
  const byMeeting = new Map<string, string>(), byName = new Map<string, string>();
  for (const id of clientIds) {
    try {
      for (const { dataset } of await loadAllDatasets(id)) {
        const coTramo = new Map<string, string>();
        for (const c of dataset.client.companies ?? []) if (c.tramo) { coTramo.set(String(c.id), c.tramo); byName.set(compactName(c.n), c.tramo); }
        for (const m of dataset.client.meetings ?? []) { const t = coTramo.get(String(m.co)); if (t) byMeeting.set(String(m.id).replace(/@\d+$/, ""), t); }
      }
    } catch (e) { console.warn("[finanzas] No se pudo leer el informe de Pulso de Simplex:", e); }
  }
  return { byMeeting, byName };
}

export async function GET(req: NextRequest) {
  try {
    const email = await currentUserEmail();
    const allowed = canSeeFinanzas(email);
    if (req.nextUrl.searchParams.get("check")) return NextResponse.json({ allowed });
    if (!allowed) return NextResponse.json({ error: "Vista solo para Colomba, Cote, Ingri, Robin y las líderes de célula." }, { status: 403 });
    const month = req.nextUrl.searchParams.get("month") ?? "";
    if (!/^\d{4}-\d{2}$/.test(month)) return NextResponse.json({ error: "month inválido (YYYY-MM)" }, { status: 400 });
    const [y, m] = month.split("-").map(Number);
    const from = `${month}-01`;
    const to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    const db = supabaseAdmin();
    const base = ["id", "client_id", "cliente_nombre", "fecha_reunion", "hora", "empresa", "contacto_nombre", "contacto_cargo", "responsable", "sdr_nombre", "realizado", "propuesta_oportunidad", "origen", "pais"];
    const [clients, res, com, fac, sxMarks, extras] = await Promise.all([
      db.from("clients").select("id, name"),
      selectMeetingsInRange(db, base, from, to),
      loadBillingMarks(),
      loadBillingMarks(PULSO_BILLING_PREFIX),
      loadPrefix<{ uf: number; by: string; at: string }>(SX_PREFIX),
      loadPrefix<{ qty: number; by: string; at: string }>(`${EX_PREFIX}${month}:`),
    ]);
    const clientRows = (clients.data ?? []) as { id: string; name: string }[];
    const nameOf = new Map(clientRows.map((c) => [c.id, c.name]));
    // Simplex: tramo SII de sus empresas (Pulso ABM) para la tarifa por reunión
    const simplexIds = clientRows.filter((c) => tariffFor(c.name)?.variable === "simplex").map((c) => c.id);
    const tramos = res.some((r) => simplexIds.includes(String(r.client_id))) ? await simplexTramos(simplexIds) : { byMeeting: new Map<string, string>(), byName: new Map<string, string>() };
    const rows = res.map((r) => {
      const id = String(r.id);
      const c = com.get(id), f = fac.get(id);
      return {
        id,
        cliente: clientLabel(nameOf.get(String(r.client_id)), r.cliente_nombre as string | null, r.pais as string | null),
        fecha: r.fecha_reunion as string, hora: ((r.hora as string) || "").slice(0, 5),
        empresa: (r.empresa as string) || "", contacto: (r.contacto_nombre as string) || "", cargo: (r.contacto_cargo as string) || "",
        sdr: String(r.responsable || r.sdr_nombre || ""), realizado: (r.realizado as string) || "",
        oportunidad: (r.propuesta_oportunidad as string) || "", origen: (r.origen as string) || "",
        com: !!c?.value, comBy: c?.by ?? null, comAt: c?.at ?? null,
        fac: !!f?.value, facBy: f?.by ?? null, facAt: f?.at ?? null,
      };
    }).map((row) => {
      // Simplex: UF sugerida por tramo + cargo (México = tramo 13) y la elegida a mano
      if (tariffFor(row.cliente)?.variable !== "simplex") return row;
      const raw = res.find((r) => String(r.id) === row.id);
      const tramo = tramos.byMeeting.get(row.id) ?? tramos.byName.get(compactName(row.empresa)) ?? null;
      const sug = simplexUf(row.cargo, String(raw?.pais ?? ""), tramo);
      const man = sxMarks.get(row.id);
      return { ...row, sx: { tramo, pais: String(raw?.pais ?? ""), sug: sug.uf, why: sug.why, man: man?.uf ?? null, manBy: man?.by ?? null, manAt: man?.at ?? null } };
    });
    const tariffs = TARIFFS.map((t) => ({ ...t, extrasQty: extras.get(t.key)?.qty ?? 0, extrasBy: extras.get(t.key)?.by ?? null, extrasAt: extras.get(t.key)?.at ?? null }));
    const canCom = canMarkFinanzas(email), canFac = canMarkFinanzas(email);
    return NextResponse.json({ month, rows, canCom, canFac, tariffs });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message || "Error interno" }, { status: 500 });
  }
}

// POST { ids: string[], kind: "com" | "fac", value: boolean } → marca varias
// reuniones a la vez. com = «Reunión comisionable» (misma clave del Dashboard
// SDR), fac = «Por facturar» (misma clave de Pulso ABM). Devuelve las marcas.
export async function POST(req: NextRequest) {
  try {
    const email = await currentUserEmail();
    if (!email) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
    if (!canSeeFinanzas(email)) return NextResponse.json({ error: "Vista solo para Colomba, Cote, Ingri, Robin y las líderes de célula." }, { status: 403 });
    const b = await req.json().catch(() => null);
    if (!canMarkFinanzas(email)) return NextResponse.json({ error: "No puedes editar el cobro." }, { status: 403 });
    // Extras del mes de un cliente: { action: "extras", month, key, qty }
    if (b?.action === "extras") {
      const month = String(b?.month ?? "");
      const t = TARIFFS.find((x) => x.key === b?.key);
      const qty = Number(b?.qty);
      if (!/^\d{4}-\d{2}$/.test(month) || !t?.extra || !Number.isFinite(qty) || qty < 0 || qty > 1000) return NextResponse.json({ error: "Datos inválidos" }, { status: 400 });
      const v = { qty: Math.round(qty * 100) / 100, by: email, at: new Date().toISOString() };
      await saveKey(`${EX_PREFIX}${month}:${t.key}`, v);
      return NextResponse.json({ ok: true, key: t.key, ...v });
    }
    // UF de una reunión de Simplex elegida a mano: { action: "simplex", id, uf } (uf null = volver a la sugerida)
    if (b?.action === "simplex") {
      const id = String(b?.id ?? "");
      const uf = b?.uf === null ? null : Number(b?.uf);
      if (!id || (uf !== null && ![1, 1.5, 2, 0].includes(uf))) return NextResponse.json({ error: "Datos inválidos" }, { status: 400 });
      const v = { uf, by: email, at: new Date().toISOString() };
      if (uf === null) {
        const { error } = await supabaseAdmin().from("allo_response_cache").delete().eq("cache_key", `${SX_PREFIX}${id}`);
        if (error) throw new Error(error.message);
      } else await saveKey(`${SX_PREFIX}${id}`, v);
      return NextResponse.json({ ok: true, id, ...v });
    }
    const kind = b?.kind === "fac" ? "fac" : b?.kind === "com" ? "com" : null;
    if (!kind) return NextResponse.json({ error: "kind inválido" }, { status: 400 });
    const ok = canMarkFinanzas(email);
    if (!ok) return NextResponse.json({ error: kind === "com" ? "No puedes marcar reuniones comisionables." : "No puedes marcar reuniones por facturar." }, { status: 403 });
    const ids: string[] = Array.from(new Set<string>((Array.isArray(b?.ids) ? b.ids : []).map((x: unknown) => String(x)).filter(Boolean)));
    if (!ids.length) return NextResponse.json({ error: "Faltan reuniones" }, { status: 400 });
    if (ids.length > 500) return NextResponse.json({ error: "Máximo 500 reuniones por vez" }, { status: 400 });
    const value = b?.value === true;
    const marks: Record<string, { value: boolean; by: string; at: string }> = {};
    for (let i = 0; i < ids.length; i += 20) {
      const part = ids.slice(i, i + 20);
      const res = await Promise.all(part.map((id) => setBillingMark(id, value, email, kind === "fac" ? PULSO_BILLING_PREFIX : undefined)));
      part.forEach((id, k) => { marks[id] = res[k]; });
    }
    return NextResponse.json({ ok: true, kind, marks });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message || "Error interno" }, { status: 500 });
  }
}
