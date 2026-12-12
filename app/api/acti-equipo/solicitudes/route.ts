import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { requireInternalUser } from "@/lib/acti/server";
import { loadTeamRequests } from "@/lib/acti/demand";
import { currentMonth } from "@/lib/acti/quota";

export const dynamic = "force-dynamic";

// Equipo: solicitudes ACTI del mes con plan, prioridad, estado en la prospección y alta demanda
export async function GET(req: NextRequest) {
  const auth = await requireInternalUser();
  if (auth.response) return auth.response;
  const m = req.nextUrl.searchParams.get("month");
  try {
    return NextResponse.json(await loadTeamRequests(supabaseAdmin(), m && /^\d{4}-\d{2}$/.test(m) ? m : currentMonth()));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
