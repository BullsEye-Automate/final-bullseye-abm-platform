import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { requireActiAdmin } from "@/lib/acti/admins";
import { gremioOverview, revenueShareSeries } from "@/lib/acti/gremio";
import { currentMonth } from "@/lib/acti/quota";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Administrador ACTI: resumen del mes (socios por plan, reuniones, solicitudes,
// eventos) y revenue share de ACTI mes a mes. Sin datos de prospectos.
export async function GET(req: NextRequest) {
  const auth = await requireActiAdmin();
  if (auth.response) return auth.response;
  const m = req.nextUrl.searchParams.get("month");
  const month = m && /^\d{4}-\d{2}$/.test(m) ? m : currentMonth();
  try {
    const db = supabaseAdmin();
    const [overview, series] = await Promise.all([gremioOverview(db, month), revenueShareSeries(db, 6)]);
    return NextResponse.json({ overview, series, admin: { email: auth.admin.email, name: auth.admin.name } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
