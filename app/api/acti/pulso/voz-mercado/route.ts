import { NextRequest, NextResponse } from "next/server";
import { requireActiUser } from "@/lib/acti/server";
import { canSeePulsoView } from "@/lib/acti/plans";
import { marketVoiceReport } from "@/lib/radarAbm/server/marketVoice";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// ACTI · Pulso ABM → Voz del mercado (solo planes con esa vista). Mismo
// informe que el portal; sin nombres, teléfonos ni correos.
export async function GET(req: NextRequest) {
  const { s, response } = await requireActiUser();
  if (!s) return response;
  if (!canSeePulsoView(s.plan, "voz-mercado")) return NextResponse.json({ error: "Tu plan no incluye Voz del mercado" }, { status: 403 });
  const days = [30, 90, 180].includes(Number(req.nextUrl.searchParams.get("days"))) ? Number(req.nextUrl.searchParams.get("days")) : 90;
  try {
    return NextResponse.json(await marketVoiceReport(s.user.clientId, days, 35_000));
  } catch (err) {
    console.error("ACTI Voz del mercado:", err);
    return NextResponse.json({ error: "No se pudo cargar" }, { status: 500 });
  }
}
