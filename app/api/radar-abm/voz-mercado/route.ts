import { NextRequest, NextResponse } from "next/server";
import { currentUserEmail } from "@/lib/academiaSdr/server/client";
import { marketVoiceReport } from "@/lib/radarAbm/server/marketVoice";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Pulso ABM (vista interna) → Voz del mercado → lo que dicen los prospectos
// en las llamadas de Allo (lib/radarAbm/server/marketVoice.ts). Clasifica al
// vuelo las llamadas nuevas (hasta ~35 s) y el resto lo completa el cron.
// GET ?client_id=&days=30|90|180
export async function GET(req: NextRequest) {
  if (!(await currentUserEmail())) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
  const clientId = req.nextUrl.searchParams.get("client_id");
  if (!clientId) return NextResponse.json({ error: "Falta client_id" }, { status: 400 });
  const days = [30, 90, 180].includes(Number(req.nextUrl.searchParams.get("days"))) ? Number(req.nextUrl.searchParams.get("days")) : 90;
  try {
    return NextResponse.json(await marketVoiceReport(clientId, days, 35_000));
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
