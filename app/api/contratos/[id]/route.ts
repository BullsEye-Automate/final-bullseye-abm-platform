import { NextRequest, NextResponse } from "next/server";
import { requireContratosUser } from "@/lib/contratos/access";
import { calcular, hoyChile } from "@/lib/contratos/compute";
import { validateContrato } from "@/lib/contratos/schema";
import { diffCampos, fichaNames, getContrato, newContratoId, withHist, writeContrato } from "@/lib/contratos/store";
import { isDocId } from "@/lib/centroProspeccion/store";

export const dynamic = "force-dynamic";

// GET → { contrato (con _historial), canEdit, ficha }
// PATCH { version, data } → edita (solo editores; si otra persona lo cambió
//   antes, 409 con la versión actual).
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
  const fichas = cid ? await fichaNames([cid]) : {};
  return NextResponse.json({ contrato: c, canEdit: a.canEdit, ficha: cid ? { id: cid, nombre: fichas[cid] ?? null } : null });
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const a = await requireContratosUser();
  if (a.response) return a.response;
  if (!a.canEdit) return NextResponse.json({ error: "Solo administración puede editar contratos" }, { status: 403 });
  if (!isDocId(params.id)) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  const body = await req.json().catch(() => null) as { version?: number; data?: Record<string, unknown> } | null;
  if (!body || typeof body.version !== "number") return NextResponse.json({ error: "Falta la versión" }, { status: 400 });
  const { data, errors } = validateContrato(body.data ?? {}, { partial: true });
  if (Object.keys(errors).length) return NextResponse.json({ error: "Revisa los campos", errors }, { status: 400 });
  const cur = await getContrato(params.id);
  if (!cur) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  if (cur.version !== body.version) return NextResponse.json({ error: "Otra persona cambió este contrato. Recarga para ver la versión actual.", version: cur.version }, { status: 409 });
  const cambios = diffCampos(cur.data, data);
  if (!cambios.length) return NextResponse.json({ ok: true, version: cur.version, cambios: 0 });
  const at = new Date().toISOString();
  const patch = { ...data, _historial: withHist(cur.data, { at, by: a.email, accion: "editar", cambios }) };
  const r = await writeContrato({ id: params.id, data: patch, mode: "update", ifVersion: cur.version, by: a.email });
  if (r.status === "conflict") return NextResponse.json({ error: "Otra persona cambió este contrato. Recarga para ver la versión actual.", version: r.version }, { status: 409 });
  if (r.status !== "ok") return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  return NextResponse.json({ ok: true, version: r.version, cambios: cambios.length });
}

// Campos que pasan al contrato de la renovación
const CARRY = ["cliente", "razonSocial", "tipoServicio", "servicios", "duracionMeses", "moneda", "valorMensual",
  "renovacionAutomatica", "diasAviso", "condicionesPago", "clausulas", "responsable", "kam", "control", "contactoCliente", "clienteId"];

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
  const newData = { ...clean, clienteId: cur.data.clienteId ?? null, contratoAnterior: params.id };
  const id = newContratoId();
  const w1 = await writeContrato({ id, by: a.email, mode: "set", data: {
    ...newData, _creado: { at, by: a.email },
    _historial: withHist({}, { at, by: a.email, accion: "renovar", cambios: [{ campo: "contratoAnterior", antes: null, despues: params.id }] }),
  } });
  if (w1.status !== "ok") return NextResponse.json({ error: "No se pudo crear la renovación" }, { status: 500 });
  const fin = { estado: "Terminado", etapa: "Terminado", contratoSiguiente: id };
  const cambios = diffCampos(cur.data, fin).concat([{ campo: "contratoSiguiente", antes: null, despues: id }]);
  const w2 = await writeContrato({ id: params.id, mode: "update", ifVersion: cur.version, by: a.email,
    data: { ...fin, _historial: withHist(cur.data, { at, by: a.email, accion: "renovar", cambios }) } });
  if (w2.status !== "ok") return NextResponse.json({ error: "Se creó la renovación, pero no se pudo terminar el contrato anterior: hazlo a mano.", id }, { status: 409 });
  return NextResponse.json({ ok: true, id });
}
