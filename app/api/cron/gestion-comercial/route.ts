import { NextRequest, NextResponse } from "next/server";
import { leerCorreo } from "@/lib/gestionComercial/sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Lee el correo de Consuelo y deja propuestas por revisar (lib/gestionComercial/sync.ts).
// Sin Gmail conectado no hace nada.
export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || (req.headers.get("authorization") ?? "") !== `Bearer ${cronSecret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    return NextResponse.json(await leerCorreo());
  } catch (err) {
    console.error("Error en /api/cron/gestion-comercial:", err);
    return NextResponse.json({ error: (err as Error).message || "Error interno" }, { status: 500 });
  }
}
