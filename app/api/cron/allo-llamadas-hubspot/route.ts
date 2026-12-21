import { NextRequest, NextResponse } from "next/server";
import { chileHour, runAlloHsCallsSync } from "@/lib/dashboardSdr/alloHsCalls";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Llamadas de Allo → HubSpot propio del cliente (lib/dashboardSdr/alloHsCalls.ts).
// Vercel agenda en UTC y Chile cambia de horario: vercel.json dispara en las
// horas UTC posibles y aquí solo se corre cuando en Chile son las 14:xx o 20:xx.
// ?force=1 (con CRON_SECRET) se salta el chequeo de hora; ?client_id= uno solo.
export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && (req.headers.get("authorization") ?? "") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const force = req.nextUrl.searchParams.get("force") === "1";
  const h = chileHour();
  if (!force && h !== 14 && h !== 20) return NextResponse.json({ skipped: `En Chile son las ${h}:xx` });
  try {
    return NextResponse.json({ runs: await runAlloHsCallsSync({ clientId: req.nextUrl.searchParams.get("client_id") ?? undefined }) });
  } catch (err) {
    console.error("Error en /api/cron/allo-llamadas-hubspot:", err);
    return NextResponse.json({ error: (err as Error).message || "Error interno" }, { status: 500 });
  }
}
