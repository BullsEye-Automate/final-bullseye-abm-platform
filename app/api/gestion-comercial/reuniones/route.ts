import { NextRequest, NextResponse } from "next/server";
import { currentUserEmail } from "@/lib/academiaSdr/server/client";
import { puedeVer } from "@/lib/gestionComercial/access";
import { analisis, reuniones } from "@/lib/gestionComercial/reunionesServer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Gestión Comercial → Reuniones, con sesión y solo lectura:
//   GET → reuniones con la nota de Peitho · GET ?id=<reunión de Peitho> → su análisis
export async function GET(req: NextRequest) {
  try {
    if (!puedeVer(await currentUserEmail())) return NextResponse.json({ error: "No tienes acceso a Gestión Comercial." }, { status: 403 });
    const id = req.nextUrl.searchParams.get("id");
    return NextResponse.json(id ? { analisis: await analisis(id) } : await reuniones());
  } catch (err) {
    console.error("Error en /api/gestion-comercial/reuniones:", err);
    return NextResponse.json({ error: "No se pudieron cargar los datos. Inténtalo de nuevo." }, { status: 502 });
  }
}
