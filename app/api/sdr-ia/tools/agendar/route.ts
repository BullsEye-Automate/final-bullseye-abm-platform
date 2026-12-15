import { NextRequest, NextResponse } from "next/server";
import { bookMeeting, EMAIL_RE, explainCalendarError, freeSlots, pickTwo } from "@/lib/sdrIa/calendar";
import { logBooking } from "@/lib/sdrIa/calendarTools";
import { toolContext } from "../shared";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Herramienta `agendar_reunion` del agente SDR IA:
// body { inicio, nombre, correo, empresa, cargo?, invitados?, notas? }
// → { ok, etiqueta, invitacion_enviada, link? } | { ok: false, motivo: "ocupado", proponer }
export async function POST(req: NextRequest) {
  const ctx = await toolContext(req);
  if (!ctx.ok) return ctx.res;
  const body = await req.json().catch(() => ({}));
  const str = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
  const correo = str(body.correo, 120).toLowerCase().replace(/\s+/g, "");
  const nombre = str(body.nombre, 80);
  const inicio = str(body.inicio, 40);
  if (!nombre) return NextResponse.json({ ok: false, error: "Falta el nombre del prospecto." });
  if (!EMAIL_RE.test(correo)) return NextResponse.json({ ok: false, error: "El correo no es válido: pídeselo de nuevo y deletréalo." });
  if (!inicio) return NextResponse.json({ ok: false, error: "Falta el horario: usa el `inicio` de una opción de consultar_disponibilidad." });
  const invitados = str(body.invitados, 400).split(/[,;\s]+/).map((x) => x.toLowerCase()).filter((x) => EMAIL_RE.test(x)).slice(0, 5);
  try {
    const r = await bookMeeting(ctx.cfg, {
      inicio, nombre, correo, invitados,
      empresa: str(body.empresa, 100),
      cargo: str(body.cargo, 120),
      notas: str(body.notas, 600),
      clientName: ctx.client.name,
    });
    await logBooking(ctx.client.id, {
      at: new Date().toISOString(), inicio, etiqueta: r.etiqueta, nombre,
      empresa: str(body.empresa, 100), cargo: str(body.cargo, 120), eventId: r.eventId, mailed: r.mailed,
    }).catch((e) => console.warn("[sdr-ia] logBooking:", (e as Error).message));
    return NextResponse.json({
      ok: true,
      etiqueta: r.etiqueta,
      invitacion_enviada: r.mailed,
      link_en_invitacion: !!ctx.cfg.meetingLink,
      ...(!r.mailed ? { nota: "La reunión quedó en la agenda, pero la invitación por correo falló: dile que le llegará la confirmación del equipo." } : {}),
    });
  } catch (e) {
    if ((e as Error).message === "ocupado") {
      const proponer = pickTwo(await freeSlots(ctx.cfg).catch(() => [])).map((s) => ({ inicio: s.inicio, etiqueta: s.etiqueta }));
      return NextResponse.json({ ok: false, motivo: "ocupado", proponer });
    }
    console.warn("[sdr-ia] agendar:", (e as Error).message);
    return NextResponse.json({ ok: false, error: "No se pudo agendar ahora. Anota el horario que prefiere y dile que le confirmarán por correo.", detalle: explainCalendarError(e) });
  }
}
