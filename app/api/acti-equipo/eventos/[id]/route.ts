import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { requireInternalUser } from "@/lib/acti/server";
import { canEditEvents } from "@/lib/acti/permissions";
import { ActiEventError, addExternalAttendee, addSlots, deleteSlot, eventAdminDetail, removeAttendee } from "@/lib/acti/events";

export const dynamic = "force-dynamic";

// Detalle del evento para el equipo: inscritos (con correo, solo interno), horarios y reuniones
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireInternalUser();
  if (auth.response) return auth.response;
  try {
    return NextResponse.json({ ...(await eventAdminDetail(supabaseAdmin(), params.id)), canEdit: canEditEvents(auth.email) });
  } catch (e) {
    if (e instanceof ActiEventError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

// POST { action: "horarios", start, end, minutes, label } | { action: "borrar_horario", slotId }
//    | { action: "asistente", company, title } | { action: "quitar_asistente", regId }
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireInternalUser();
  if (auth.response) return auth.response;
  if (!canEditEvents(auth.email)) return NextResponse.json({ error: "No tienes permiso para editar eventos" }, { status: 403 });
  const b = await req.json().catch(() => ({}));
  const db = supabaseAdmin();
  try {
    if (b.action === "horarios") return NextResponse.json(await addSlots(db, params.id, b.start, b.end, b.minutes, b.label));
    if (b.action === "borrar_horario") await deleteSlot(db, params.id, String(b.slotId ?? ""));
    else if (b.action === "asistente") await addExternalAttendee(db, params.id, b.company, b.title, auth.email);
    else if (b.action === "quitar_asistente") await removeAttendee(db, params.id, String(b.regId ?? ""));
    else return NextResponse.json({ error: "Acción inválida" }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof ActiEventError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
