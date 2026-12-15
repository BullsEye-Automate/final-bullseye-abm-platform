import { NextRequest, NextResponse } from "next/server";
import { currentUserEmail } from "@/lib/academiaSdr/server/client";
import { loadSdrDashboard } from "@/lib/dashboardSdr/server";
import { liveCompanies, liveContactStatuses, liveContacts } from "@/lib/dashboardSdr/live";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Dashboard SDR → «Mis listas»: empresas del SDR leídas en vivo de HubSpot
// (lib/dashboardSdr/live.ts). GET ?sdr=<clave>. Con sesión; todos ven todo.
export async function GET(req: NextRequest) {
  try {
    const email = await currentUserEmail();
    if (!email) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
    const sdr = req.nextUrl.searchParams.get("sdr");
    if (!sdr) return NextResponse.json({ error: "Falta sdr" }, { status: 400 });
    const slice = (await loadSdrDashboard({ sdr, email })).sdr;
    if (!slice) return NextResponse.json({ error: "SDR sin cartera" }, { status: 404 });
    // ?contactos=status → status de asignación de cada contacto del informe, en vivo
    if (req.nextUrl.searchParams.get("contactos") === "status") return NextResponse.json(await liveContactStatuses(slice.accts ?? {}, slice.contacts ?? []));
    return NextResponse.json(await liveCompanies(slice.key, slice.accts ?? {}));
  } catch (err) {
    console.error("Error en /api/sdr/dashboard/vivo:", err);
    return NextResponse.json({ error: (err as Error).message || "Error interno" }, { status: 500 });
  }
}

// POST { sdr, companies: { <cliente>: [{ hs, n, id }] } } → contactos leídos en
// vivo de las empresas que aún no están en el informe de Pulso (máx. 150).
export async function POST(req: NextRequest) {
  try {
    const email = await currentUserEmail();
    if (!email) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
    const b = await req.json().catch(() => null);
    const sdr = typeof b?.sdr === "string" ? b.sdr : "";
    if (!sdr) return NextResponse.json({ error: "Falta sdr" }, { status: 400 });
    const slice = (await loadSdrDashboard({ sdr, email })).sdr;
    if (!slice) return NextResponse.json({ error: "SDR sin cartera" }, { status: 404 });
    const wanted: Record<string, { hs: string; n: string; id: string }[]> = {};
    for (const [c, arr] of Object.entries((b?.companies ?? {}) as Record<string, unknown>)) {
      if (!Array.isArray(arr) || !slice.accts?.[c]) continue;
      wanted[c] = arr.filter((x) => x && typeof x.hs === "string" && /^\d+$/.test(x.hs)).map((x) => ({ hs: String(x.hs), n: String(x.n ?? ""), id: String(x.id ?? "") }));
    }
    return NextResponse.json(await liveContacts(slice.accts ?? {}, wanted));
  } catch (err) {
    console.error("Error en POST /api/sdr/dashboard/vivo:", err);
    return NextResponse.json({ error: (err as Error).message || "Error interno" }, { status: 500 });
  }
}
