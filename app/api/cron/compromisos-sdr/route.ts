import { NextRequest, NextResponse } from "next/server";
import { SEND_HOUR, sendDaily } from "@/lib/dashboardSdr/compromisosMail";
import { toChileParts } from "@/lib/timezone";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Correo diario de compromisos a cada SDR (lib/dashboardSdr/compromisosMail.ts).
// Vercel Cron cada 15 min a las 11 y 12 UTC, lunes a viernes: corre solo cuando
// en Chile son las 8:xx (verano 11 UTC, invierno 12 UTC). Los intentos siguientes
// solo completan lo que falló. No envía nada mientras el modo esté «apagado».
export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || (req.headers.get("authorization") ?? "") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const h = toChileParts(new Date()).getUTCHours();
  if (h !== SEND_HOUR) return NextResponse.json({ skipped: `Fuera de horario (${h}:00 en Chile)` });
  try {
    const r = await sendDaily();
    return NextResponse.json(r, { status: r.errors.length ? 500 : 200 });
  } catch (err) {
    console.error("Error en /api/cron/compromisos-sdr:", err);
    return NextResponse.json({ error: (err as Error).message || "Error interno" }, { status: 500 });
  }
}
