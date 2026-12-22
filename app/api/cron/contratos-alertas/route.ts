import { NextRequest, NextResponse } from "next/server";
import { contratosEnabled } from "@/lib/contratos/access";
import { enviarAlertas, leerDia, marcarDia } from "@/lib/contratos/alertasServer";
import { hoyChile } from "@/lib/contratos/compute";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Vercel Cron: alertas de contratos de lunes a viernes a las 8:30 de Chile.
// vercel.json dispara a las 11:40, 12:40 y 13:40 UTC (Chile cambia de horario)
// y acá se envía solo cuando en Chile son las 8:xx, con reintento a las 9:xx si
// el envío del día no quedó registrado. ?force=1 (con CRON_SECRET) lo fuerza.
function chileHour(now = new Date()): number {
  return Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", hour: "2-digit", hourCycle: "h23" }).format(now));
}

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!(await contratosEnabled())) return NextResponse.json({ skipped: "Módulo Contratos apagado" });
  const force = req.nextUrl.searchParams.get("force") === "1";
  const day = hoyChile();
  const hour = chileHour();
  if (!force) {
    const w = new Date(`${day}T12:00:00Z`).getUTCDay();
    if (w === 0 || w === 6) return NextResponse.json({ skipped: `Fin de semana (${day})` });
    if (hour !== 8 && hour !== 9) return NextResponse.json({ skipped: `Hora de Chile ${hour}:xx` });
    if (await leerDia(day)) return NextResponse.json({ skipped: "Las alertas de hoy ya se enviaron" });
  }
  try {
    const r = await enviarAlertas();
    const fallas = r.enviados.filter((e) => e.error);
    if (!fallas.length || r.enviados.length > fallas.length) await marcarDia(day, { modo: r.modo, correos: r.enviados.length, fallas: fallas.length });
    return NextResponse.json(r, { status: fallas.length && fallas.length === r.enviados.length ? 500 : 200 });
  } catch (e) {
    console.error("Error en /api/cron/contratos-alertas:", e);
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
