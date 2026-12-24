import { NextRequest, NextResponse } from "next/server";
import { currentUserEmail } from "@/lib/academiaSdr/server/client";
import { shiftMonth } from "@/lib/celulasSdr/calendar";
import { puedeVer } from "@/lib/gestionComercial/access";
import { verLlamadas, verResultados } from "@/lib/gestionComercial/resultadosServer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Gestión Comercial → Resultados, con sesión y solo lectura:
//   GET ?desde=AAAA-MM&hasta=AAAA-MM → reuniones, propuestas y cierres
//   …&llamadas=1 → score de llamadas (Allo)
export async function GET(req: NextRequest) {
  try {
    if (!puedeVer(await currentUserEmail())) return NextResponse.json({ error: "No tienes acceso a Gestión Comercial." }, { status: 403 });
    const q = req.nextUrl.searchParams, desde = q.get("desde") ?? "", hasta = q.get("hasta") ?? "", mes = /^\d{4}-(0[1-9]|1[0-2])$/;
    if (!mes.test(desde) || !mes.test(hasta) || desde > hasta || hasta > shiftMonth(desde, 2)) return NextResponse.json({ error: "Elige un período de hasta 3 meses." }, { status: 400 });
    return NextResponse.json(q.get("llamadas") ? await verLlamadas(desde, hasta) : await verResultados(desde, hasta));
  } catch (err) {
    console.error("Error en /api/gestion-comercial/resultados:", err);
    return NextResponse.json({ error: "No se pudieron cargar los datos. Inténtalo de nuevo." }, { status: 502 });
  }
}
