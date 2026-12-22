import { NextRequest, NextResponse } from "next/server";
import { currentUserEmail } from "@/lib/academiaSdr/server/client";
import { esDuena, puedeAprobar, puedeVer } from "@/lib/envioClientes/access";
import {
  cambiarModo, cambiarRemitente, conservarFrases, descartar, detalle, enviarUna, guardarNota, guardarRut, informeUna, MODOS, omitir, panel, probarUna, resolverIncierto, type Modo,
} from "@/lib/envioClientes/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Panel de envío de reuniones a clientes, con sesión:
//   GET  ?check=1   → { allowed } (menú)
//   GET             → modo, reuniones por enviar y enviadas
//   GET  ?id=<ID Reunión> → el mensaje tal como saldría
//   POST { action, … } → ver abajo. Aprueba Ingri (o ENVIO_CLIENTES_APRUEBAN);
//                        el modo y el remitente los cambia solo Ingri.
const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function GET(req: NextRequest) {
  try {
    const email = await currentUserEmail(), q = req.nextUrl.searchParams;
    if (q.get("check") === "1") return NextResponse.json({ allowed: puedeVer(email) });
    if (!email) return fail("Sin sesión", 401);
    if (!puedeVer(email)) return fail("No tienes acceso a este panel.", 403);
    const id = q.get("id");
    if (id) return NextResponse.json(await detalle(id));
    return NextResponse.json({ ...(await panel()), puede: { aprobar: puedeAprobar(email), modo: esDuena(email) } });
  } catch (err) {
    console.error("Error en /api/oportunidades/envio-clientes:", err);
    return fail((err as Error).message || "Error interno", 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const email = await currentUserEmail();
    if (!email) return fail("Sin sesión", 401);
    if (!puedeAprobar(email)) return fail("Solo Ingri aprueba estos envíos.", 403);
    const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const id = String(b?.id ?? "");
    switch (b?.action) {
      case "modo":
        if (!esDuena(email)) return fail("Solo Ingri cambia el modo.", 403);
        if (!MODOS.includes(b.modo as Modo)) return fail("Modo no válido", 400);
        await cambiarModo(b.modo as Modo, email); break;
      case "remitente":
        if (!esDuena(email)) return fail("Solo Ingri cambia el remitente.", 403);
        if (b.remitente !== "gmail" && b.remitente !== "alertas") return fail("Remitente no válido", 400);
        await cambiarRemitente(b.remitente, email); break;
      case "rut": await guardarRut(String(b.empresa ?? ""), String(b.razon ?? ""), String(b.rut ?? "")); break;
      case "enviar": await enviarUna(id, String(b.huella ?? ""), email); break;
      case "probar": await probarUna(id); break;
      case "descartar": await descartar(id, email); break;
      case "omitir": await omitir(id, Array.isArray(b.secciones) ? b.secciones.map(String) : []); break;
      case "conservar": await conservarFrases(id, Array.isArray(b.frases) ? b.frases.map(String) : []); break;
      case "nota": await guardarNota(id, String(b.nota ?? "")); break;
      case "informe": await informeUna(id); break;
      case "resolver": await resolverIncierto(id, b.salio === true, email); break;
      default: return fail("Acción inválida", 400);
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Error en /api/oportunidades/envio-clientes:", err);
    return fail((err as Error).message || "Error interno", 500);
  }
}
