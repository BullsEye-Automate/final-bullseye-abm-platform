import { NextRequest, NextResponse } from "next/server";
import { correr } from "@/lib/envioClientes/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Envío de reuniones agendadas a los clientes (lib/envioClientes/server.ts).
// Vercel Cron cada 10 min; corre solo en días hábiles de 8:00 a 20:00 de Chile y
// no envía nada a clientes en modo «apagado» ni «prueba» (así parte).
export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || (req.headers.get("authorization") ?? "") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const r = await correr();
    return NextResponse.json(r, { status: r.errores.length ? 500 : 200 });
  } catch (err) {
    console.error("Error en /api/cron/envio-clientes:", err);
    return NextResponse.json({ error: (err as Error).message || "Error interno" }, { status: 500 });
  }
}
