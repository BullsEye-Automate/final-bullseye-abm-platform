import { NextRequest, NextResponse } from "next/server";
import { currentUserEmail } from "@/lib/academiaSdr/server/client";
import { liveFollowupIds } from "@/lib/radarAbm/server/liveFollowups";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Pulso ABM (vista interna) → Seguimientos: contactos con «Hacer Seguimiento»
// marcado hoy en HubSpot (lib/radarAbm/server/liveFollowups.ts).
// POST { client_id, ids: string[] } → { marked } | { marked: null }
export async function POST(req: NextRequest) {
  if (!(await currentUserEmail())) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  if (!body?.client_id || !Array.isArray(body.ids)) return NextResponse.json({ error: "Faltan datos" }, { status: 400 });
  try {
    const r = await liveFollowupIds(String(body.client_id), body.ids.map(String));
    return NextResponse.json({ marked: r?.marked ?? null });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
