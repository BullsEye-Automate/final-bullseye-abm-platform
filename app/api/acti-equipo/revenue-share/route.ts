import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { requireInternalUser } from "@/lib/acti/server";
import { revenueShareSeries } from "@/lib/acti/gremio";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Equipo: revenue share de ACTI de los últimos 6 meses (el actual en vivo)
export async function GET() {
  const auth = await requireInternalUser();
  if (auth.response) return auth.response;
  try {
    return NextResponse.json({ series: await revenueShareSeries(supabaseAdmin(), 6) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
