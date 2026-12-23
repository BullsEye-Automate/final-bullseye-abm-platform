import { NextRequest, NextResponse } from "next/server";
import { currentUserEmail } from "@/lib/academiaSdr/server/client";
import { puedeVer } from "@/lib/gestionComercial/access";
import { carteraSdr } from "@/lib/gestionComercial/carteraSdrServer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Gestión Comercial → Cartera SDR, con sesión y solo lectura (?fresh=1 relee HubSpot)
export async function GET(req: NextRequest) {
  try {
    if (!puedeVer(await currentUserEmail())) return NextResponse.json({ error: "No tienes acceso a Gestión Comercial." }, { status: 403 });
    return NextResponse.json(await carteraSdr(req.nextUrl.searchParams.get("fresh") === "1"));
  } catch (err) {
    console.error("Error en /api/gestion-comercial/cartera-sdr:", err);
    return NextResponse.json({ error: "No se pudo leer HubSpot. Inténtalo de nuevo en unos minutos." }, { status: 502 });
  }
}
