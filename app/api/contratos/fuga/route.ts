import { NextResponse } from "next/server";
import { requireContratosUser } from "@/lib/contratos/access";
import type { FugaCliente } from "@/lib/contratos/fuga";
import { canSeeOperaciones } from "@/lib/operaciones/access";
import { buildOperaciones, todayChile } from "@/lib/operaciones/server";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// GET → { allowed, clientes: FugaCliente[], generatedAt } con la alerta de fuga
// del Tablero de Operaciones del mes en curso (usa su caché de 10 min). Solo
// para quien ve el Tablero o edita contratos; al resto { allowed: false }.
export async function GET() {
  const a = await requireContratosUser();
  if (a.response) return a.response;
  if (!a.canEdit && !canSeeOperaciones(a.email)) return NextResponse.json({ allowed: false, clientes: [] });
  try {
    const p = await buildOperaciones(todayChile().slice(0, 7));
    const clientes: FugaCliente[] = p.clients.map((c) => ({ cliente: c.cliente, fuga: c.fuga, cumplAnterior: c.cumplAnterior, estado: c.estado, pctProy: c.pctProy }));
    return NextResponse.json({ allowed: true, clientes, generatedAt: p.generatedAt, reuniones: p.sources.reuniones });
  } catch (e) {
    return NextResponse.json({ allowed: true, clientes: [], error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
