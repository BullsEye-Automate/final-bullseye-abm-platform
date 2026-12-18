import { NextRequest, NextResponse } from "next/server";
import { requireContratosUser } from "@/lib/contratos/access";
import { maestraClientes, resolverMaestra } from "@/lib/contratos/maestra";
import { validateContrato } from "@/lib/contratos/schema";
import { asegurarSincronizado, escribirEnPlanilla, leerEstado, sheetId, sheetUrl } from "@/lib/contratos/sheet";
import { clientNames, diffCampos, listContratos, nextContratoId, withHist, writeContrato } from "@/lib/contratos/store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Sistema → Contratos (BETA). Solo equipo interno con sesión y módulo encendido
// (lib/contratos/access.ts); al resto responde 404.
// GET ?check=1 → { allowed } (lo usa el menú). GET ?maestra=1 → clientes de la Maestra (formulario).
// GET → { contratos, canEdit, clientes, maestra, planilla } (antes lee la
//   planilla de Google si la última lectura tiene más de 2 min; los cálculos
//   se hacen en el navegador con lib/contratos/compute.ts).
// POST { action: "sincronizar" } → lee la planilla ahora.
// POST { data, clienteMaestra } → crea un contrato (solo editores): primero
//   en la planilla y después en el portal.
export async function GET(req: NextRequest) {
  const check = req.nextUrl.searchParams.get("check") === "1";
  const a = await requireContratosUser();
  if (a.response) return check ? NextResponse.json({ allowed: false }) : a.response;
  if (check) return NextResponse.json({ allowed: true, canEdit: a.canEdit });
  if (req.nextUrl.searchParams.get("maestra") === "1") {
    const maestra = await maestraClientes().catch(() => null);
    return NextResponse.json({ maestra: maestra ?? [], maestraError: maestra ? null : "No se pudo leer la Maestra" });
  }
  try {
    const planilla = await asegurarSincronizado(a.email).catch(() => leerEstado());
    const contratos = await listContratos();
    const [clientes, maestra] = await Promise.all([
      clientNames(contratos.map((c) => String(c.data.clienteId ?? ""))),
      maestraClientes().catch(() => []),
    ]);
    // El historial se pide en el detalle: aquí no viaja
    const lite = contratos.map((c) => { const { _historial, ...data } = c.data as Record<string, unknown>; void _historial; return { ...c, data }; });
    const id = sheetId();
    return NextResponse.json({ contratos: lite, canEdit: a.canEdit, clientes, maestra, planilla, planillaUrl: id ? sheetUrl(id) : null });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const a = await requireContratosUser();
  if (a.response) return a.response;
  const body = await req.json().catch(() => null) as { action?: string; data?: Record<string, unknown>; clienteMaestra?: unknown } | null;
  if (body?.action === "sincronizar") {
    const planilla = await asegurarSincronizado(a.email, true);
    return NextResponse.json({ ok: !!planilla?.ok, planilla });
  }
  if (!a.canEdit) return NextResponse.json({ error: "Solo administración puede crear contratos" }, { status: 403 });
  const { data, errors } = validateContrato(body?.data ?? {});
  const m = await resolverMaestra(body?.clienteMaestra).catch((e) => ({ error: `No se pudo leer la Maestra: ${(e as Error).message}` }));
  if ("error" in m) errors.clienteMaestra = m.error;
  if (Object.keys(errors).length) return NextResponse.json({ error: "Revisa los campos", errors }, { status: 400 });
  const full = { ...data, ...(m as { clienteMaestra: string | null; clienteId: string | null }) };
  try {
    await asegurarSincronizado(a.email).catch(() => null);
    const estado = await leerEstado();
    const id = nextContratoId([...(await listContratos()).map((c) => c.id), ...(estado?.errores ?? []).map((e) => e.id ?? "")]);
    const w = await escribirEnPlanilla(id, full, null);
    if (!w.ok) return NextResponse.json({ error: `No se pudo guardar en la planilla: ${w.reason === "error" ? w.detalle : "conflicto"}` }, { status: 502 });
    const at = new Date().toISOString();
    const r = await writeContrato({ id, mode: "set", by: a.email, data: {
      ...full, _creado: { at, by: a.email },
      _historial: withHist({}, { at, by: a.email, accion: "crear", cambios: diffCampos({}, full) }),
    } });
    if (r.status !== "ok") return NextResponse.json({ error: "Quedó en la planilla, pero no se pudo crear en el portal: sincroniza." }, { status: 409 });
    return NextResponse.json({ ok: true, id });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
