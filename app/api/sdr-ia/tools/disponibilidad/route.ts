import { NextRequest, NextResponse } from "next/server";
import { compactSlots, explainCalendarError, freeSlots, pickTwo } from "@/lib/sdrIa/calendar";
import { toolContext } from "../shared";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Herramienta `consultar_disponibilidad` del agente SDR IA:
// body { dia?: "AAAA-MM-DD", franja?: "mañana" | "tarde" }
// → { ok, zona, duracion_min, anfitrion, proponer: [{inicio, etiqueta}], otras }
export async function POST(req: NextRequest) {
  const ctx = await toolContext(req);
  if (!ctx.ok) return ctx.res;
  const body = await req.json().catch(() => ({}));
  const dia = /^\d{4}-\d{2}-\d{2}$/.test(String(body.dia ?? "")) ? String(body.dia) : "";
  const f = String(body.franja ?? "").toLowerCase();
  const franja = f.startsWith("ma") ? "mañana" : f.startsWith("ta") ? "tarde" : "";
  try {
    const all = await freeSlots(ctx.cfg);
    let slots = all.filter((s) => (!dia || s.dia === dia) && (!franja || s.franja === franja));
    let nota = "";
    if (!slots.length && (dia || franja)) {
      nota = "No hay horarios libres con esa preferencia; estas son las opciones más cercanas.";
      slots = all;
    }
    const proponer = pickTwo(slots);
    const otras = compactSlots(slots).filter((s) => !proponer.includes(s)).slice(0, 10);
    const out = (s: { inicio: string; etiqueta: string }) => ({ inicio: s.inicio, etiqueta: s.etiqueta });
    return NextResponse.json({
      ok: true,
      zona: "hora de Chile",
      duracion_min: ctx.cfg.durationMin,
      anfitrion: ctx.cfg.hostName || ctx.client.name,
      proponer: proponer.map(out),
      otras: otras.map(out),
      ...(nota ? { nota } : {}),
      ...(!all.length ? { nota: "No hay horarios libres en los próximos días: ofrece que le escriban por correo para coordinar." } : {}),
    });
  } catch (e) {
    console.warn("[sdr-ia] disponibilidad:", (e as Error).message);
    return NextResponse.json({ ok: false, error: "No se pudo revisar la agenda ahora. Pregunta qué día y franja le acomoda y dile que le confirmarán por correo.", detalle: explainCalendarError(e) });
  }
}
