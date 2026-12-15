import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { requireActiUser } from "@/lib/acti/server";
import { listEventsForMember } from "@/lib/acti/events";

export const dynamic = "force-dynamic";

// Eventos de ACTI publicados (próximos y de las últimas semanas)
export async function GET() {
  const { s, response } = await requireActiUser();
  if (response) return response;
  return NextResponse.json({ events: await listEventsForMember(supabaseAdmin(), s.user.clientId) });
}
