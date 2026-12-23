import { NextRequest, NextResponse } from "next/server";
import { currentUserEmail } from "@/lib/academiaSdr/server/client";
import { esDuena, puedeModerar, puedeVer } from "@/lib/gestionComercial/access";
import * as s from "@/lib/gestionComercial/server";
import { traerInicial } from "@/lib/gestionComercial/inicial";
import { conectarRespaldo, cuentaServicio, leerPestanaInicial, respaldar } from "@/lib/gestionComercial/respaldo";
import { leerConexion, leerLectura, leerRespaldo, quitarConexion } from "@/lib/gestionComercial/store";
import { leerCorreo } from "@/lib/gestionComercial/sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Comercial → Gestión Comercial, con sesión (lib/gestionComercial/access.ts):
//   GET ?check=1 → { allowed } (menú)
//   GET          → cartera, propuestas por revisar y estado del correo
//   POST { action, … }: «proponer» quien ve el módulo; «desconectar» solo
//   Consuelo; el resto, quien modera.
const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function GET(req: NextRequest) {
  try {
    const email = await currentUserEmail();
    if (req.nextUrl.searchParams.get("check") === "1") return NextResponse.json({ allowed: puedeVer(email) });
    if (!puedeVer(email)) return fail("No tienes acceso a Gestión Comercial.", 403);
    await traerInicial().catch((e) => console.error("[gestion-comercial] carga inicial:", (e as Error).message)); // solo la primera vez
    const [p, conexion, l, r] = await Promise.all([s.panel(), leerConexion(), leerLectura(), leerRespaldo()]);
    // Lo leído del correo de Consuelo lo ven solo quienes moderan; el resto ve lo que propuso
    if (!puedeModerar(email)) p.propuestas = p.propuestas.filter((x) => x.por === email);
    return NextResponse.json({
      ...p, puede: { moderar: puedeModerar(email), conectar: esDuena(email) },
      respaldo: puedeModerar(email) ? { id: r?.id ?? null, ok: r?.ok ?? null, error: r?.error ?? null, cuenta: cuentaServicio() } : null,
      correo: { conectado: !!conexion, desde: conexion?.at ?? null, ultima: l?.ultima ?? null, error: l?.error ?? null, faltan: l?.faltan ?? 0 },
    });
  } catch (err) {
    console.error("Error en /api/gestion-comercial:", err);
    return fail((err as Error).message || "Error interno", 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const email = await currentUserEmail();
    if (!email || !puedeVer(email)) return fail("No tienes acceso a Gestión Comercial.", 403);
    const b = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const id = String(b.id ?? ""), v = Number(b.v), nota = typeof b.nota === "string" ? b.nota : "", datos = (b.datos ?? {}) as Record<string, unknown>;
    if (b.action === "proponer") { await s.proponer(id || null, datos, nota, email); return NextResponse.json({ ok: true }); }
    if (b.action === "desconectar") {
      if (!esDuena(email)) return fail("Solo Consuelo puede desconectar su Gmail.", 403);
      await quitarConexion(); return NextResponse.json({ ok: true });
    }
    if (!puedeModerar(email)) return fail("Puedes proponer seguimientos; Consuelo, Ingri o Cote los aprueban.", 403);
    switch (b.action) {
      case "guardar": { const r = await s.guardar(id || null, v, datos, nota, email); await respaldar(); return NextResponse.json({ ok: true, ...r }); }
      case "comentar": await s.comentar(id, v, nota, email); break;
      case "probabilidades": await s.probabilidades(b.prob); break;
      case "listo": await s.listo(id, v, nota, datos, email); break;
      case "mover": await s.mover(id, v, datos, email); break;
      case "cerrar": await s.cerrar(id, v, String(b.cierre ?? ""), nota, email); break;
      case "reabrir": await s.reabrir(id, v, email); break;
      case "deshacer": await s.deshacer(id, v, email); break;
      case "aprobar": await s.aprobar(id, datos, email); break;
      case "descartar": await s.descartar(id, email); break;
      case "importar": { const r = await s.importar(String(b.contenido ?? ""), email); await respaldar(); return NextResponse.json({ ok: true, ...r }); }
      case "inicial": {
        const x = await leerPestanaInicial();
        if ("error" in x) return fail(x.error, 409);
        const r = await s.cargarInicial(x.celdas, email); await respaldar(); return NextResponse.json({ ok: true, ...r });
      }
      case "respaldo": { const r = await conectarRespaldo(String(b.link ?? ""), email); return "error" in r ? fail(r.error, 409) : NextResponse.json({ ok: true, ...r }); }
      case "respaldar": { const r = await respaldar(); return r && !r.error ? NextResponse.json({ ok: true }) : fail(r?.error ?? "No se pudo respaldar.", 409); }
      case "leer": { const r = await leerCorreo(); return r.ok ? NextResponse.json(r) : fail(r.motivo ?? "No se pudo leer el correo", 409); }
      default: return fail("Acción no válida", 400);
    }
    await respaldar();
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof s.Aviso) return fail(err.message, err.status);
    console.error("Error en /api/gestion-comercial:", err);
    return fail((err as Error).message || "Error interno", 500);
  }
}
