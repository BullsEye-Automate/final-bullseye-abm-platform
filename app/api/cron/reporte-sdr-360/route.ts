import { NextRequest, NextResponse } from "next/server";
import {
  sendReport360, markReport360Sent, wasReport360Sent, markReport360Failure, lastReport360Failure, sendReport360FailureNotice,
} from "@/lib/reporte360/send";
import { isBusinessDay } from "@/lib/celulasSdr/calendar";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Vercel Cron: Reporte SDR 360 a las 8:30 de Chile, lunes a viernes hábiles
// (solo jefatura y líderes de célula; lib/reporte360). vercel.json dispara
// cada 15 min entre 11:00 y 13:45 UTC (cubre 8:30 en verano UTC-3 e
// invierno UTC-4); la ruta mira la hora real de Chile y, entre 8:30 y 10:30
// (WINDOW_MIN), lo envía si hoy aún no quedó registrado. Si un intento
// falla se guarda el motivo y el envío posterior lleva el aviso de atraso;
// si falla también el último intento, avisa a los destinatarios.
// ?force=1 (con CRON_SECRET) se salta la hora, el día hábil y el registro.
const CUT_MIN = 8 * 60 + 30;
const WINDOW_MIN = 120;
const STEP_MIN = 15;
const ON_TIME_MIN = 10;

function chileNow(now = new Date()): { day: string; minutes: number; hhmm: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { day: `${get("year")}-${get("month")}-${get("day")}`, minutes: Number(get("hour")) * 60 + Number(get("minute")), hhmm: `${get("hour")}:${get("minute")}` };
}

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && (req.headers.get("authorization") ?? "") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const force = req.nextUrl.searchParams.get("force") === "1";
  const cl = chileNow();
  const since = cl.minutes - CUT_MIN;
  if (!force) {
    if (since < 0 || since >= WINDOW_MIN) return NextResponse.json({ skipped: `Fuera de la ventana de las 8:30 (${since} min)` });
    if (!isBusinessDay(cl.day)) return NextResponse.json({ skipped: `No es día hábil (${cl.day})` });
    if (await wasReport360Sent(cl.day)) return NextResponse.json({ skipped: "El reporte de hoy ya se envió" });
  }
  const prev = since >= ON_TIME_MIN ? await lastReport360Failure(cl.day) : null;
  const notice = prev ? `Enviado a las ${cl.hhmm} por una falla en ${/allo/i.test(prev) ? "la API de Allo" : "la generación del reporte"} en el horario habitual (8:30).` : undefined;
  try {
    const sent = await sendReport360({ notice });
    await markReport360Sent(cl.day);
    return NextResponse.json({ sent, late: !!notice });
  } catch (err) {
    const reason = (err as Error).message || "Error interno";
    console.error(`Error en /api/cron/reporte-sdr-360 (${since} min):`, err);
    if (!force) {
      await markReport360Failure(cl.day, reason);
      if (since >= WINDOW_MIN - STEP_MIN) {
        await sendReport360FailureNotice(reason).catch((e) => console.error("No se pudo enviar el aviso de falla:", e));
      }
    }
    return NextResponse.json({ error: reason, minutesSinceCut: since }, { status: 500 });
  }
}
