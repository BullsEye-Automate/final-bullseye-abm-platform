import { NextResponse } from "next/server";
import { buildReport360Pdf, buildReport360Png, sendReport360, report360Recipients, markReport360Sent, wasReport360Sent, lastReport360Failure } from "@/lib/reporte360/send";
import { chileToday } from "@/lib/celulasSdr/calendar";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Vista previa y envío manual del Reporte SDR 360 (requiere sesión del
// equipo: no está en la lista pública de middleware.ts).
// GET  /api/reporte-sdr-360            → PDF con los datos de ahora (lo que va adjunto).
// GET  /api/reporte-sdr-360?formato=png → la misma información en una sola imagen.
// GET  /api/reporte-sdr-360?estado=1   → si hoy ya se envió y la última falla.
// POST /api/reporte-sdr-360            → lo envía ya a los destinatarios.
export async function GET(req: Request) {
  const url = new URL(req.url);
  if (url.searchParams.get("estado") === "1") {
    const day = chileToday();
    return NextResponse.json({ day, sent: await wasReport360Sent(day), lastFailure: await lastReport360Failure(day), recipients: await report360Recipients() });
  }
  try {
    if (url.searchParams.get("formato") !== "png") {
      const { pdf, filename } = await buildReport360Pdf();
      return new NextResponse(new Uint8Array(pdf), {
        headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${filename}"`, "Cache-Control": "no-store" },
      });
    }
    const { png, filename } = await buildReport360Png();
    return new NextResponse(new Uint8Array(png), {
      headers: { "Content-Type": "image/png", "Content-Disposition": `inline; filename="${filename}"`, "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error("Error en GET /api/reporte-sdr-360:", err);
    return NextResponse.json({ error: (err as Error).message || "Error interno" }, { status: 500 });
  }
}

export async function POST() {
  try {
    const sent = await sendReport360();
    // Un envío manual cuenta como el de hoy: el cron de las 8:30 no lo repite.
    await markReport360Sent(chileToday());
    return NextResponse.json({ sent });
  } catch (err) {
    console.error("Error en POST /api/reporte-sdr-360:", err);
    return NextResponse.json({ error: (err as Error).message || "Error interno" }, { status: 500 });
  }
}
