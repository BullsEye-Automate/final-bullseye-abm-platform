import { NextRequest, NextResponse } from "next/server";
import { RETRY_MIN, SEND_MIN, sendDaily } from "@/lib/dashboardSdr/compromisosMail";
import { toChileParts } from "@/lib/timezone";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Correo diario de compromisos a cada SDR (lib/dashboardSdr/compromisosMail.ts).
// Vercel Cron cada 15 min de 11 a 13 UTC, lunes a viernes: corre solo entre las
// 8:30 y las 9:29 de Chile (verano e invierno). Los intentos siguientes
// solo completan lo que falló. No envía nada mientras el modo esté «apagado».
export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || (req.headers.get("authorization") ?? "") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const t = toChileParts(new Date()), min = t.getUTCHours() * 60 + t.getUTCMinutes();
  if (min < SEND_MIN || min >= SEND_MIN + RETRY_MIN) return NextResponse.json({ skipped: "Fuera de horario" });
  try {
    const r = await sendDaily();
    return NextResponse.json(r, { status: r.errors.length ? 500 : 200 });
  } catch (err) {
    console.error("Error en /api/cron/compromisos-sdr:", err);
    return NextResponse.json({ error: (err as Error).message || "Error interno" }, { status: 500 });
  }
}
