import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { currentUserEmail } from "@/lib/academiaSdr/server/client";
import { loadBillingMarks, PULSO_BILLING_PREFIX } from "@/lib/dashboardSdr/billing";
import { canSeeFinanzas } from "@/lib/finanzas/access";

export const dynamic = "force-dynamic";

// Sistema → Reuniones a facturar. Solo lectura y solo para canSeeFinanzas.
// GET ?check=1 → { allowed } (lo usa el menú para mostrar o no el ítem).
// GET ?month=YYYY-MM → reuniones del mes (por fecha de la reunión) de todos
// los clientes con sus dos marcas: comisionable (Dashboard SDR) y por
// facturar (Pulso ABM), con quién y cuándo. Nunca teléfono ni correo del prospecto.
export async function GET(req: NextRequest) {
  try {
    const allowed = canSeeFinanzas(await currentUserEmail());
    if (req.nextUrl.searchParams.get("check")) return NextResponse.json({ allowed });
    if (!allowed) return NextResponse.json({ error: "Vista solo para Colomba, Cote e Ingri." }, { status: 403 });
    const month = req.nextUrl.searchParams.get("month") ?? "";
    if (!/^\d{4}-\d{2}$/.test(month)) return NextResponse.json({ error: "month inválido (YYYY-MM)" }, { status: 400 });
    const [y, m] = month.split("-").map(Number);
    const from = `${month}-01`;
    const to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    const db = supabaseAdmin();
    const base = "id, client_id, cliente_nombre, fecha_reunion, hora, empresa, contacto_nombre, contacto_cargo, responsable, sdr_nombre, realizado, propuesta_oportunidad, origen";
    const [clients, res, com, fac] = await Promise.all([
      db.from("clients").select("id, name"),
      db.from("meetings").select(base).gte("fecha_reunion", from).lte("fecha_reunion", to).order("fecha_reunion").limit(5000),
      loadBillingMarks(),
      loadBillingMarks(PULSO_BILLING_PREFIX),
    ]);
    if (res.error) throw new Error(res.error.message);
    const nameOf = new Map(((clients.data ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name]));
    const rows = ((res.data ?? []) as unknown as Record<string, unknown>[]).map((r) => {
      const id = String(r.id);
      const c = com.get(id), f = fac.get(id);
      return {
        id,
        cliente: String(r.cliente_nombre || nameOf.get(String(r.client_id)) || "Sin cliente"),
        fecha: r.fecha_reunion as string, hora: ((r.hora as string) || "").slice(0, 5),
        empresa: (r.empresa as string) || "", contacto: (r.contacto_nombre as string) || "", cargo: (r.contacto_cargo as string) || "",
        sdr: String(r.responsable || r.sdr_nombre || ""), realizado: (r.realizado as string) || "",
        oportunidad: (r.propuesta_oportunidad as string) || "", origen: (r.origen as string) || "",
        com: !!c?.value, comBy: c?.by ?? null, comAt: c?.at ?? null,
        fac: !!f?.value, facBy: f?.by ?? null, facAt: f?.at ?? null,
      };
    });
    return NextResponse.json({ month, rows });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message || "Error interno" }, { status: 500 });
  }
}
