import { NextRequest, NextResponse } from "next/server";
import { currentUserEmail } from "@/lib/academiaSdr/server/client";
import { canAssign } from "@/lib/dashboardSdr/kam";
import { lastAlloHsRuns, runAlloHsCallsSync } from "@/lib/dashboardSdr/alloHsCalls";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Llamadas de Allo → HubSpot propio del cliente (Simplex).
// GET = últimas corridas por cliente (con sesión).
// POST = «Subir llamadas ahora» (quien puede asignar cuentas: Ingri, Robin,
// prospectoras y líderes). ?client_id= uno solo.
export async function GET() {
  const email = await currentUserEmail();
  if (!email) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
  return NextResponse.json({ clients: await lastAlloHsRuns(), canRun: canAssign(email) });
}

export async function POST(req: NextRequest) {
  const email = await currentUserEmail();
  if (!email) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
  if (!canAssign(email)) return NextResponse.json({ error: "Sin permiso para subir llamadas" }, { status: 403 });
  try {
    return NextResponse.json({ runs: await runAlloHsCallsSync({ clientId: req.nextUrl.searchParams.get("client_id") ?? undefined }) });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message || "Error interno" }, { status: 500 });
  }
}
