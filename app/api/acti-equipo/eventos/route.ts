import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { requireInternalUser } from "@/lib/acti/server";
import { canEditEvents } from "@/lib/acti/permissions";
import { ActiEventError, listEventsAdmin, saveEvent } from "@/lib/acti/events";

export const dynamic = "force-dynamic";

const MIGRATION = "Falta correr la migración supabase/20261211_acti_fase4_migration.sql";

// Eventos de ACTI (equipo): los ve todo el equipo; los cargan las personas de EVENT_EDITORS
export async function GET() {
  const auth = await requireInternalUser();
  if (auth.response) return auth.response;
  try {
    return NextResponse.json({ events: await listEventsAdmin(supabaseAdmin()), canEdit: canEditEvents(auth.email) });
  } catch (e) {
    return NextResponse.json({ error: /acti_events|does not exist|relation/i.test((e as Error).message) ? MIGRATION : (e as Error).message }, { status: 500 });
  }
}

// POST { event: {...} } crea o actualiza (con id)
export async function POST(req: NextRequest) {
  const auth = await requireInternalUser();
  if (auth.response) return auth.response;
  if (!canEditEvents(auth.email)) return NextResponse.json({ error: "No tienes permiso para cargar eventos" }, { status: 403 });
  const body = await req.json().catch(() => null);
  if (!body?.event || typeof body.event !== "object") return NextResponse.json({ error: "Datos inválidos" }, { status: 400 });
  try {
    return NextResponse.json(await saveEvent(supabaseAdmin(), body.event, auth.email));
  } catch (e) {
    if (e instanceof ActiEventError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: /acti_events|does not exist|relation/i.test((e as Error).message) ? MIGRATION : (e as Error).message }, { status: 500 });
  }
}
