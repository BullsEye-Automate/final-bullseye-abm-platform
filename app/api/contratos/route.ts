import { NextRequest, NextResponse } from "next/server";
import { requireContratosUser } from "@/lib/contratos/access";
import { validateContrato } from "@/lib/contratos/schema";
import { diffCampos, fichaNames, listContratos, newContratoId, withHist, writeContrato } from "@/lib/contratos/store";

export const dynamic = "force-dynamic";

// Sistema → Contratos (BETA). Solo equipo interno con sesión y módulo encendido
// (lib/contratos/access.ts); al resto responde 404.
// GET ?check=1 → { allowed } (lo usa el menú).
// GET → { contratos, canEdit, fichas } (los cálculos se hacen en el navegador
// con lib/contratos/compute.ts, con la fecha de hoy en Chile).
// POST { data } → crea un contrato (solo editores).
export async function GET(req: NextRequest) {
  const check = req.nextUrl.searchParams.get("check") === "1";
  const a = await requireContratosUser();
  if (a.response) return check ? NextResponse.json({ allowed: false }) : a.response;
  if (check) return NextResponse.json({ allowed: true, canEdit: a.canEdit });
  try {
    const contratos = await listContratos();
    const fichas = await fichaNames(contratos.map((c) => String(c.data.clienteId ?? "")));
    // El historial se pide en el detalle: aquí no viaja
    const lite = contratos.map((c) => { const { _historial, ...data } = c.data as Record<string, unknown>; void _historial; return { ...c, data }; });
    return NextResponse.json({ contratos: lite, canEdit: a.canEdit, fichas });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const a = await requireContratosUser();
  if (a.response) return a.response;
  if (!a.canEdit) return NextResponse.json({ error: "Solo administración puede crear contratos" }, { status: 403 });
  const body = await req.json().catch(() => null) as { data?: Record<string, unknown> } | null;
  const { data, errors } = validateContrato(body?.data ?? {});
  if (Object.keys(errors).length) return NextResponse.json({ error: "Revisa los campos", errors }, { status: 400 });
  const id = newContratoId();
  const at = new Date().toISOString();
  const doc = {
    ...data,
    _creado: { at, by: a.email },
    _historial: withHist({}, { at, by: a.email, accion: "crear", cambios: diffCampos({}, data) }),
  };
  try {
    const r = await writeContrato({ id, data: doc, mode: "set", by: a.email });
    if (r.status !== "ok") return NextResponse.json({ error: "No se pudo crear" }, { status: 409 });
    return NextResponse.json({ ok: true, id });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
