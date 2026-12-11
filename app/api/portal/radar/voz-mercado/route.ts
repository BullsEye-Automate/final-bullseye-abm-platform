import { NextRequest, NextResponse } from "next/server";
import { requirePortalUser } from "@/lib/portalAuth";
import { marketVoiceReport } from "@/lib/radarAbm/server/marketVoice";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Portal del cliente → Pulso ABM → Voz del mercado: lo que dicen los
// prospectos en las llamadas (mismo informe que la vista interna; el
// client_id sale siempre de la sesión). Sin nombres, teléfonos ni correos.
export async function GET(req: NextRequest) {
  const { user, response } = await requirePortalUser();
  if (!user) return response;
  const days = [30, 90, 180].includes(Number(req.nextUrl.searchParams.get("days"))) ? Number(req.nextUrl.searchParams.get("days")) : 90;
  try {
    return NextResponse.json(await marketVoiceReport(user.clientId, days, 35_000));
  } catch (err) {
    console.error("Voz del mercado (portal):", err);
    return NextResponse.json({ error: "No se pudo cargar" }, { status: 500 });
  }
}
