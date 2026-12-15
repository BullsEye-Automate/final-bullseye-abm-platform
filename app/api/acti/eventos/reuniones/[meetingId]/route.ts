import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { requireActiUser } from "@/lib/acti/server";
import { ActiEventError, respondEventMeeting } from "@/lib/acti/events";

export const dynamic = "force-dynamic";

// POST { action: "confirmar" | "rechazar" | "cancelar" } sobre una reunión de la ronda
export async function POST(req: NextRequest, { params }: { params: { meetingId: string } }) {
  const { s, response } = await requireActiUser();
  if (response) return response;
  const body = await req.json().catch(() => ({}));
  try {
    return NextResponse.json({ ok: true, ...(await respondEventMeeting(supabaseAdmin(), s, params.meetingId, body.action)) });
  } catch (e) {
    if (e instanceof ActiEventError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("acti eventos reunión:", e);
    return NextResponse.json({ error: "No se pudo completar" }, { status: 500 });
  }
}
