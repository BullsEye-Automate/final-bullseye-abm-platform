import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { selectMeetingsInRange } from "@/lib/meetingsSelect";
import { currentUserEmail } from "@/lib/academiaSdr/server/client";
import { canMarkBilling, canMarkComisionable, loadBillingMarks, PULSO_BILLING_PREFIX, setBillingMark } from "@/lib/dashboardSdr/billing";
import { canSeeFinanzas } from "@/lib/finanzas/access";

export const dynamic = "force-dynamic";

// Sistema → Reuniones a facturar, solo para canSeeFinanzas. Además, quien
// puede marcar (comisionable: canMarkComisionable; por facturar:
// canMarkBilling) marca desde aquí, una o varias a la vez (POST).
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

export async function GET(req: NextRequest) {
  try {
    const email = await currentUserEmail();
    const allowed = canSeeFinanzas(email);
    if (req.nextUrl.searchParams.get("check")) return NextResponse.json({ allowed });
    if (!allowed) return NextResponse.json({ error: "Vista solo para Colomba, Cote e Ingri." }, { status: 403 });
    const month = req.nextUrl.searchParams.get("month") ?? "";
    if (!/^\d{4}-\d{2}$/.test(month)) return NextResponse.json({ error: "month inválido (YYYY-MM)" }, { status: 400 });
    const [y, m] = month.split("-").map(Number);
    const from = `${month}-01`;
    const to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    const db = supabaseAdmin();
    const base = ["id", "client_id", "cliente_nombre", "fecha_reunion", "hora", "empresa", "contacto_nombre", "contacto_cargo", "responsable", "sdr_nombre", "realizado", "propuesta_oportunidad", "origen", "pais"];
    const [clients, res, com, fac] = await Promise.all([
      db.from("clients").select("id, name"),
      selectMeetingsInRange(db, base, from, to),
      loadBillingMarks(),
      loadBillingMarks(PULSO_BILLING_PREFIX),
    ]);
    const nameOf = new Map(((clients.data ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name]));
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
    });
    const [canCom, canFac] = [await canMarkComisionable(email), canMarkBilling(email)];
    return NextResponse.json({ month, rows, canCom, canFac });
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
    if (!canSeeFinanzas(email)) return NextResponse.json({ error: "Vista solo para Colomba, Cote e Ingri." }, { status: 403 });
    const b = await req.json().catch(() => null);
    const kind = b?.kind === "fac" ? "fac" : b?.kind === "com" ? "com" : null;
    if (!kind) return NextResponse.json({ error: "kind inválido" }, { status: 400 });
    const ok = kind === "com" ? await canMarkComisionable(email) : canMarkBilling(email);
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
