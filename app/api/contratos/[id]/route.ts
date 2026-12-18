import { NextRequest, NextResponse } from "next/server";
import { requireContratosUser } from "@/lib/contratos/access";
import { calcular, hoyChile } from "@/lib/contratos/compute";
import { validateContrato } from "@/lib/contratos/schema";
import { resolverMaestra } from "@/lib/contratos/maestra";
import { asegurarSincronizado, escribirEnPlanilla, leerEstado, sincronizarDesdePlanilla } from "@/lib/contratos/sheet";
import { clientNames, diffCampos, getContrato, listContratos, nextContratoId, withHist, writeContrato } from "@/lib/contratos/store";
import { isDocId } from "@/lib/centroProspeccion/store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET → { contrato (con _historial), canEdit, cliente }
// PATCH { version, data, clienteMaestra? } → edita (solo editores): primero
//   escribe en la planilla de Google y después en el portal. Si otra persona
//   lo cambió antes (en el portal o en la planilla), 409.
// POST { action: "renovar", version } → registra la renovación: crea un
//   contrato nuevo (Renovación, N° + 1, inicio = día siguiente al término,
//   etapa Por confirmar) y deja el anterior en estado y etapa Terminado.
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const a = await requireContratosUser();
  if (a.response) return a.response;
  if (!isDocId(params.id)) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  const c = await getContrato(params.id);
  if (!c) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  const cid = String(c.data.clienteId ?? "");
  const names = cid ? await clientNames([cid]) : {};
  return NextResponse.json({ contrato: c, canEdit: a.canEdit, cliente: cid && names[cid] ? { id: cid, nombre: names[cid] } : null });
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const a = await requireContratosUser();
  if (a.response) return a.response;
  if (!a.canEdit) return NextResponse.json({ error: "Solo administración puede editar contratos" }, { status: 403 });
  if (!isDocId(params.id)) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  const body = await req.json().catch(() => null) as { version?: number; data?: Record<string, unknown>; clienteMaestra?: unknown } | null;
  if (!body || typeof body.version !== "number") return NextResponse.json({ error: "Falta la versión" }, { status: 400 });
  const { data, errors } = validateContrato(body.data ?? {}, { partial: true });
  const extra: Record<string, unknown> = {};
  if ("clienteMaestra" in body) {
    const m = await resolverMaestra(body.clienteMaestra).catch((e) => ({ error: `No se pudo leer la Maestra: ${(e as Error).message}` }));
    if ("error" in m) errors.clienteMaestra = m.error; else Object.assign(extra, m);
  }
  if (Object.keys(errors).length) return NextResponse.json({ error: "Revisa los campos", errors }, { status: 400 });
  const cur = await getContrato(params.id);
  if (!cur) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  if (cur.version !== body.version) return NextResponse.json({ error: "Otra persona cambió este contrato. Recarga para ver la versión actual.", version: cur.version }, { status: 409 });
  const nuevos = { ...data, ...extra };
  const cambios = diffCampos(cur.data, nuevos);
  if (!cambios.length) return NextResponse.json({ ok: true, version: cur.version, cambios: 0 });
  const w = await escribirEnPlanilla(params.id, { ...cur.data, ...nuevos }, cur.data);
  if (!w.ok) {
    if (w.reason === "conflict") {
      await sincronizarDesdePlanilla(a.email);
      return NextResponse.json({ error: `Este contrato cambió en la planilla (${w.campos.join(", ")}). Ya se trajo el cambio: recarga, revisa y vuelve a guardar.` }, { status: 409 });
    }
    return NextResponse.json({ error: `No se pudo guardar en la planilla: ${w.detalle}` }, { status: 502 });
  }
  const at = new Date().toISOString();
  const patch = { ...nuevos, _historial: withHist(cur.data, { at, by: a.email, accion: "editar", cambios }) };
  const r = await writeContrato({ id: params.id, data: patch, mode: "update", ifVersion: cur.version, by: a.email });
  if (r.status === "conflict") return NextResponse.json({ error: "Otra persona cambió este contrato. Recarga para ver la versión actual.", version: r.version }, { status: 409 });
  if (r.status !== "ok") return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  return NextResponse.json({ ok: true, version: r.version, cambios: cambios.length });
}

// Campos que pasan al contrato de la renovación
const CARRY = ["cliente", "razonSocial", "tipoServicio", "servicios", "duracionMeses", "moneda", "valorMensual",
  "renovacionAutomatica", "diasAviso", "condicionesPago", "clausulas", "responsable", "kam", "control", "contactoCliente"];

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const a = await requireContratosUser();
  if (a.response) return a.response;
  if (!a.canEdit) return NextResponse.json({ error: "Solo administración puede registrar renovaciones" }, { status: 403 });
  if (!isDocId(params.id)) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  const body = await req.json().catch(() => null) as { action?: string; version?: number } | null;
  if (body?.action !== "renovar" || typeof body.version !== "number") return NextResponse.json({ error: "Acción no válida" }, { status: 400 });
  const cur = await getContrato(params.id);
  if (!cur) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  if (cur.version !== body.version) return NextResponse.json({ error: "Otra persona cambió este contrato. Recarga.", version: cur.version }, { status: 409 });
  if (cur.data.estado === "Terminado") return NextResponse.json({ error: "El contrato ya está terminado" }, { status: 400 });

  const at = new Date().toISOString();
  const calc = calcular(cur.data, hoyChile());
  const next: Record<string, unknown> = {};
  for (const k of CARRY) if (cur.data[k] != null && cur.data[k] !== "") next[k] = cur.data[k];
  const prevN = typeof cur.data.numeroRenovacion === "number" ? cur.data.numeroRenovacion : 0;
  Object.assign(next, {
    tipoContrato: "Renovación", numeroRenovacion: prevN + 1, etapa: "Por confirmar", estado: "En negociación",
    fechaInicio: calc.fechaTermino ? new Date(Date.parse(calc.fechaTermino) + 86_400_000).toISOString().slice(0, 10) : null,
  });
  const { data: clean } = validateContrato(next);
  const newData = { ...clean, clienteId: cur.data.clienteId ?? null, clienteMaestra: cur.data.clienteMaestra ?? null, contratoAnterior: params.id };
  await asegurarSincronizado(a.email).catch(() => null);
  const estado = await leerEstado();
  const id = nextContratoId([...(await listContratos()).map((c) => c.id), ...(estado?.errores ?? []).map((e) => e.id ?? "")]);
  const fin = { estado: "Terminado", etapa: "Terminado", contratoSiguiente: id };
  // Planilla primero: la fila nueva y el cierre del anterior
  const p1 = await escribirEnPlanilla(params.id, { ...cur.data, ...fin }, cur.data);
  if (!p1.ok) {
    if (p1.reason === "conflict") {
      await sincronizarDesdePlanilla(a.email);
      return NextResponse.json({ error: `Este contrato cambió en la planilla (${p1.campos.join(", ")}). Recarga y vuelve a intentar.` }, { status: 409 });
    }
    return NextResponse.json({ error: `No se pudo guardar en la planilla: ${p1.detalle}` }, { status: 502 });
  }
  const p2 = await escribirEnPlanilla(id, newData, null);
  if (!p2.ok) return NextResponse.json({ error: `El contrato anterior quedó terminado en la planilla, pero no se pudo agregar la renovación: ${p2.reason === "error" ? p2.detalle : "conflicto"}. Agrégala a mano.` }, { status: 502 });
  const w1 = await writeContrato({ id, by: a.email, mode: "set", data: {
    ...newData, _creado: { at, by: a.email },
    _historial: withHist({}, { at, by: a.email, accion: "renovar", cambios: [{ campo: "contratoAnterior", antes: null, despues: params.id }] }),
  } });
  if (w1.status !== "ok") return NextResponse.json({ error: "Quedó en la planilla, pero no se pudo crear la renovación en el portal: sincroniza." }, { status: 500 });
  const cambios = diffCampos(cur.data, fin).concat([{ campo: "contratoSiguiente", antes: null, despues: id }]);
  const w2 = await writeContrato({ id: params.id, mode: "update", ifVersion: cur.version, by: a.email,
    data: { ...fin, _historial: withHist(cur.data, { at, by: a.email, accion: "renovar", cambios }) } });
  if (w2.status !== "ok") return NextResponse.json({ error: "Se creó la renovación, pero no se pudo terminar el contrato anterior en el portal: sincroniza.", id }, { status: 409 });
  return NextResponse.json({ ok: true, id });
}
