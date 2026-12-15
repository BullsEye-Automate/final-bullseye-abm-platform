import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { requireInternalUser } from "@/lib/acti/server";
import { socioRows } from "@/lib/acti/gremio";
import { currentMonth } from "@/lib/acti/quota";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Equipo: avance de cada socio contra su garantía del mes
export async function GET(req: NextRequest) {
  const auth = await requireInternalUser();
  if (auth.response) return auth.response;
  const m = req.nextUrl.searchParams.get("month");
  try {
    return NextResponse.json({ rows: await socioRows(supabaseAdmin(), m && /^\d{4}-\d{2}$/.test(m) ? m : currentMonth()) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
