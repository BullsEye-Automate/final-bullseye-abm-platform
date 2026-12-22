import { NextRequest, NextResponse } from "next/server";
import { requirePortalUser } from "@/lib/portalAuth";
import { liveFollowupIds } from "@/lib/radarAbm/server/liveFollowups";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Portal del cliente → Pulso ABM → Seguimientos: mismo cruce que la vista
// interna; el client_id sale siempre de la sesión. Solo devuelve ids.
export async function POST(req: NextRequest) {
  const { user, response } = await requirePortalUser();
  if (!user) return response;
  const body = await req.json().catch(() => ({}));
  if (!Array.isArray(body?.ids)) return NextResponse.json({ error: "Faltan datos" }, { status: 400 });
  try {
    const r = await liveFollowupIds(user.clientId, body.ids.map(String));
    return NextResponse.json({ marked: r?.marked ?? null });
  } catch (err) {
    console.error("Seguimientos en vivo (portal):", err);
    return NextResponse.json({ error: "No se pudo leer HubSpot" }, { status: 500 });
  }
}
