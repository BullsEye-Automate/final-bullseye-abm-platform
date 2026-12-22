import { NextRequest, NextResponse } from "next/server";
import { requireContratosUser } from "@/lib/contratos/access";
import { CAMPOS_FECHA, EVENTOS, FRECUENCIAS, MODOS, ROLES, type Modo, type Persona } from "@/lib/contratos/alertas";
import { borrarRegla, construirAlertas, enviarAlertas, guardarModo, guardarPersonas, guardarRegla, leerDia, TAB_ALERTAS } from "@/lib/contratos/alertasServer";
import { sheetId, sheetUrl } from "@/lib/contratos/sheet";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Contratos (BETA) → Alertas por correo.
// GET  → reglas, personas, modo, lo que se enviaría hoy (con «ya enviada») y el último envío.
// POST (solo quienes editan contratos):
//   { action: "probar" }                       → manda a quien pide todo lo de hoy (no registra nada)
//   { action: "guardar_regla", fila?, regla }  → escribe la regla en la pestaña «Alertas»
//   { action: "borrar_regla", fila }
//   { action: "modo", modo, correoPrueba? }
//   { action: "personas", personas }
export async function GET() {
  const a = await requireContratosUser();
  if (a.response) return a.response;
  try {
    const r = await construirAlertas();
    const id = sheetId();
    return NextResponse.json({
      canEdit: a.canEdit, hoy: r.hoy, modo: r.modo, correoPrueba: r.correoPrueba,
      reglas: r.config.reglas, personas: r.config.personas, errores: r.config.errores, avisos: r.avisos,
      disparos: r.disparos.map((d) => ({ regla: d.regla.nombre, contratoId: d.contratoId, cliente: d.cliente, detalle: d.detalle, para: d.para, copia: d.copia, sinCorreo: d.sinCorreo, yaEnviada: d.yaEnviada })),
      ultimoEnvio: await leerDia(r.hoy).catch(() => null),
      opciones: { eventos: EVENTOS, campos: CAMPOS_FECHA, frecuencias: FRECUENCIAS, roles: ROLES, modos: MODOS },
      planillaUrl: id ? `${sheetUrl(id)}#gid=7001` : null, pestana: TAB_ALERTAS,
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const a = await requireContratosUser();
  if (a.response) return a.response;
  if (!a.canEdit) return NextResponse.json({ error: "Solo administración y gestión editan las alertas." }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  try {
    switch (body.action) {
      case "probar":
        return NextResponse.json(await enviarAlertas({ soloA: a.email }));
      case "guardar_regla": {
        const fila = body.fila == null ? null : Number(body.fila);
        const r = await guardarRegla(Number.isInteger(fila) ? fila : null, body.regla ?? {});
        return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: 400 });
      }
      case "borrar_regla":
        await borrarRegla(Number(body.fila));
        return NextResponse.json({ ok: true });
      case "modo": {
        const modo = MODOS.find((m) => m === body.modo) as Modo | undefined;
        if (!modo) return NextResponse.json({ error: "Modo no válido" }, { status: 400 });
        const correo = typeof body.correoPrueba === "string" && /@/.test(body.correoPrueba) ? body.correoPrueba.trim() : undefined;
        await guardarModo(modo, correo);
        return NextResponse.json({ ok: true });
      }
      case "personas":
        await guardarPersonas(Array.isArray(body.personas) ? (body.personas as Persona[]) : []);
        return NextResponse.json({ ok: true });
      default:
        return NextResponse.json({ error: "Acción no válida" }, { status: 400 });
    }
  } catch (e) {
    const msg = (e as Error).message;
    return NextResponse.json({ error: /permission|403/i.test(msg) ? "La cuenta de servicio no tiene permiso de edición en la planilla." : msg }, { status: 500 });
  }
}
