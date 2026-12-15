import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { requireActiUser } from "@/lib/acti/server";
import { ActiEventError, cancelRegistration, eventDetailForMember, registerToEvent, requestEventMeeting } from "@/lib/acti/events";

export const dynamic = "force-dynamic";

const fail = (e: unknown) => {
  if (e instanceof ActiEventError) return NextResponse.json({ error: e.message }, { status: e.status });
  console.error("acti eventos:", e);
  return NextResponse.json({ error: "No se pudo completar" }, { status: 500 });
};

// Detalle: agenda, asistentes (empresa y cargo), horarios y mis reuniones de la ronda
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const { s, response } = await requireActiUser();
  if (response) return response;
  try {
    return NextResponse.json(await eventDetailForMember(supabaseAdmin(), s.user.clientId, params.id));
  } catch (e) { return fail(e); }
}

// POST { action: "inscribir", title } | { action: "cancelar" } | { action: "agendar", slotId, inviteeReg, message }
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const { s, response } = await requireActiUser();
  if (response) return response;
  const body = await req.json().catch(() => ({}));
  const db = supabaseAdmin();
  try {
    if (body.action === "inscribir") await registerToEvent(db, s, params.id, body.title);
    else if (body.action === "cancelar") await cancelRegistration(db, s.user.clientId, params.id);
    else if (body.action === "agendar") await requestEventMeeting(db, s, params.id, body);
    else return NextResponse.json({ error: "Acción inválida" }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (e) { return fail(e); }
}
