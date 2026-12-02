import { NextRequest, NextResponse } from "next/server";
import { currentUserEmail } from "@/lib/academiaSdr/server/client";
import { assignCompanies, assignLog, canAssign, listKamAccounts, loadKamUniverse } from "@/lib/dashboardSdr/kam";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Asignación de cuentas (lib/dashboardSdr/kam.ts).
//   GET                         → clientes activos (cuentas) y si quien entra puede asignar
//   GET ?client_id=&sub=        → universo de empresas del cliente en vivo de HubSpot + SDR posibles + historial
//   POST { client_id, sub, ids, sdr } → asigna el SDR (KAM, prospectoras y líderes)

async function accountFor(clientId: string, sub: string | null) {
  const acc = (await listKamAccounts()).find((a) => a.id === clientId && (a.sub ?? null) === sub);
  if (!acc) throw Object.assign(new Error("Cliente no activo o cuenta no encontrada."), { status: 404 });
  return acc;
}

export async function GET(req: NextRequest) {
  try {
    const email = await currentUserEmail();
    if (!email) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
    const q = req.nextUrl.searchParams;
    const clientId = q.get("client_id");
    if (!clientId) return NextResponse.json({ accounts: await listKamAccounts(), canAssign: canAssign(email) });
    const acc = await accountFor(clientId, q.get("sub") || null);
    const [u, log] = await Promise.all([loadKamUniverse(acc), assignLog(acc)]);
    return NextResponse.json({ ...u, log: log.slice(-30).reverse(), canAssign: canAssign(email) && acc.writable });
  } catch (err) {
    const e = err as Error & { status?: number };
    return NextResponse.json({ error: e.message || "Error interno" }, { status: e.status ?? 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const email = await currentUserEmail();
    if (!email) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
    if (!canAssign(email)) return NextResponse.json({ error: "Solo los KAM, las prospectoras y las líderes de célula asignan cuentas." }, { status: 403 });
    const b = await req.json().catch(() => null);
    const acc = await accountFor(String(b?.client_id ?? ""), b?.sub ? String(b.sub) : null);
    const ids = (Array.isArray(b?.ids) ? b.ids : []).map(String);
    return NextResponse.json({ ok: true, ...(await assignCompanies(acc, ids, String(b?.sdr ?? ""), email)) });
  } catch (err) {
    const e = err as Error & { status?: number };
    console.error("Error en /api/sdr/asignacion:", e);
    return NextResponse.json({ error: e.message || "Error interno" }, { status: e.status ?? 500 });
  }
}
