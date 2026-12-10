// Agenda real del cliente para el SDR IA (dic-2026, pedido de jkarmy@): el
// agente propone días y horas según la disponibilidad real de quien recibe la
// reunión (piloto: Mario Ojeda, CEO de Simplex) y la agenda en su calendario.
//
// Cómo se conecta (decisión de jkarmy@: «Compartir su Google Calendar»): el
// cliente comparte su Google Calendar con la cuenta de servicio de BullsEye
// (client_email de GOOGLE_SERVICE_ACCOUNT_JSON) con el permiso «Hacer cambios
// en eventos». No usa delegación de dominio (eso solo sirve para
// @bullseye-abm.com): la cuenta de servicio entra con su propia identidad.
//
// Límite de Google: sin delegación de dominio una cuenta de servicio no puede
// invitar asistentes (forbiddenForServiceAccounts). Por eso el evento se crea
// en el calendario del cliente sin invitados (bloquea el horario, con los
// datos del prospecto en la descripción) y la invitación al prospecto va por
// correo con un .ics (Resend, mismo remitente de las alertas).
//
// Requisito una sola vez: «Google Calendar API» habilitada en el proyecto de
// Google Cloud de la cuenta de servicio.
import { google, type calendar_v3 } from "googleapis";
import { isBusinessDay } from "@/lib/celulasSdr/calendar";
import { sendMail } from "@/lib/mailer";

export const TZ = "America/Santiago";
const SCOPES = ["https://www.googleapis.com/auth/calendar"];

export type CalendarConfig = {
  calendarId: string;      // correo del calendario compartido (ej. el de Mario)
  hostName: string;        // quien recibe la reunión, ej. "Mario Ojeda"
  hostEmail: string;       // copia del correo de invitación (por defecto el calendario)
  durationMin: number;     // 20–60
  meetingLink: string;     // link fijo de Meet / Zoom / Teams (opcional)
  daysAhead: number;       // días hábiles que se ofrecen (desde mañana)
  startHour: number;       // primera hora de inicio (hora de Chile)
  endHour: number;         // la reunión debe terminar a esta hora
  updatedAt?: string;
  updatedBy?: string;
};

export const CALENDAR_DEFAULTS: Omit<CalendarConfig, "calendarId" | "hostName" | "hostEmail"> = {
  durationMin: 30,
  meetingLink: "",
  daysAhead: 6,
  startHour: 9,
  endHour: 18,
};

export function normalizeCalendarConfig(raw: Partial<CalendarConfig>): CalendarConfig {
  const calendarId = String(raw.calendarId ?? "").trim().toLowerCase();
  const num = (v: unknown, def: number, lo: number, hi: number) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(Math.max(n, lo), hi) : def;
  };
  const startHour = num(raw.startHour, CALENDAR_DEFAULTS.startHour, 7, 20);
  return {
    calendarId,
    hostName: String(raw.hostName ?? "").trim().slice(0, 80),
    hostEmail: String(raw.hostEmail ?? "").trim().toLowerCase() || (calendarId.includes("@") ? calendarId : ""),
    durationMin: num(raw.durationMin, CALENDAR_DEFAULTS.durationMin, 15, 60),
    meetingLink: /^https:\/\//i.test(String(raw.meetingLink ?? "").trim()) ? String(raw.meetingLink).trim().slice(0, 300) : "",
    daysAhead: num(raw.daysAhead, CALENDAR_DEFAULTS.daysAhead, 2, 15),
    startHour,
    endHour: Math.max(num(raw.endHour, CALENDAR_DEFAULTS.endHour, 8, 22), startHour + 1),
    updatedAt: raw.updatedAt,
    updatedBy: raw.updatedBy,
  };
}

function credentials(): { client_email: string; private_key: string } {
  const json = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!json) throw new Error("Falta GOOGLE_SERVICE_ACCOUNT_JSON en Vercel.");
  const c = JSON.parse(json);
  return { client_email: c.client_email, private_key: c.private_key };
}

// Correo de la cuenta de servicio con que el cliente debe compartir su calendario
export function serviceAccountEmail(): string | null {
  try { return credentials().client_email ?? null; } catch { return null; }
}

function api(): calendar_v3.Calendar {
  const c = credentials();
  // Sin `subject`: entra la cuenta de servicio con su identidad (no delegación)
  const auth = new google.auth.JWT({ email: c.client_email, key: c.private_key, scopes: SCOPES });
  return google.calendar({ version: "v3", auth });
}

export function explainCalendarError(e: unknown): string {
  const msg = String((e as { message?: string })?.message ?? e);
  if (/has not been used|is disabled|accessNotConfigured|SERVICE_DISABLED/i.test(msg)) {
    return "La Google Calendar API no está habilitada en el proyecto de Google Cloud de la cuenta de servicio.";
  }
  if (/notFound|Not Found|404/i.test(msg)) {
    return "No se encontró el calendario o aún no está compartido con la cuenta de servicio.";
  }
  if (/forbidden|insufficient|403|writer access/i.test(msg)) {
    return "El calendario está compartido sin permiso para crear eventos: debe ser «Hacer cambios en eventos».";
  }
  return `Google Calendar: ${msg.slice(0, 300)}`;
}

// ── Hora de Chile ──────────────────────────────────────────────────────────
// Chile cambia de horario (UTC-3 en verano, UTC-4 en invierno): se calcula con
// Intl y no con un desfase fijo.
function zoneParts(d: Date): { y: number; m: number; d: number; h: number; mi: number } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(d).map((x) => [x.type, x.value])
  );
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute };
}

function offsetMin(d: Date): number {
  const p = zoneParts(d);
  return Math.round((Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi) - Math.floor(d.getTime() / 60_000) * 60_000) / 60_000);
}

// "2026-12-15", 10, 30 (hora de Chile) → Date
export function chileToUtc(day: string, h: number, mi: number): Date {
  const [y, m, d] = day.split("-").map(Number);
  const naive = Date.UTC(y, m - 1, d, h, mi);
  let t = naive - offsetMin(new Date(naive)) * 60_000;
  const off2 = offsetMin(new Date(t));
  t = naive - off2 * 60_000;
  return new Date(t);
}

export function chileDay(d = new Date()): string {
  const p = zoneParts(d);
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

function nextDay(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

const fmtLong = new Intl.DateTimeFormat("es-CL", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" });
const fmtHour = new Intl.DateTimeFormat("es-CL", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

// "martes 15 de diciembre a las 10:30" (así lo dice el agente)
export function slotLabel(d: Date): string {
  return `${fmtLong.format(d)} a las ${fmtHour.format(d)}`;
}

// ── Disponibilidad ─────────────────────────────────────────────────────────
export type Slot = { inicio: string; etiqueta: string; dia: string; franja: "mañana" | "tarde" };

async function busyRanges(cfg: CalendarConfig, from: Date, to: Date): Promise<{ s: number; e: number }[]> {
  const r = await api().freebusy.query({ requestBody: { timeMin: from.toISOString(), timeMax: to.toISOString(), timeZone: TZ, items: [{ id: cfg.calendarId }] } });
  const cal = r.data.calendars?.[cfg.calendarId];
  if (cal?.errors?.length) {
    const reason = cal.errors.map((x) => x.reason).join(", ");
    throw new Error(reason === "notFound" ? "notFound" : `freebusy: ${reason}`);
  }
  return (cal?.busy ?? []).map((b) => ({ s: Date.parse(b.start!), e: Date.parse(b.end!) }));
}

// Horarios libres: días hábiles de Chile desde mañana (nunca el mismo día),
// entre startHour y endHour, cada `durationMin`, sin chocar con nada del
// calendario (con 10 min de margen antes y después).
export async function freeSlots(cfg: CalendarConfig, now = new Date()): Promise<Slot[]> {
  const days: string[] = [];
  let d = chileDay(now);
  for (let i = 0; i < 40 && days.length < cfg.daysAhead; i++) {
    d = nextDay(d);
    if (isBusinessDay(d)) days.push(d);
  }
  if (!days.length) return [];
  const from = chileToUtc(days[0], 0, 0);
  const to = chileToUtc(nextDay(days[days.length - 1]), 0, 0);
  const busy = await busyRanges(cfg, from, to);
  const pad = 10 * 60_000;
  const dur = cfg.durationMin * 60_000;
  const out: Slot[] = [];
  for (const day of days) {
    for (let min = cfg.startHour * 60; min + cfg.durationMin <= cfg.endHour * 60; min += cfg.durationMin) {
      const s = chileToUtc(day, Math.floor(min / 60), min % 60).getTime();
      const e = s + dur;
      if (busy.some((b) => b.s < e + pad && b.e > s - pad)) continue;
      const start = new Date(s);
      out.push({ inicio: start.toISOString(), etiqueta: slotLabel(start), dia: day, franja: zoneParts(start).h < 13 ? "mañana" : "tarde" });
    }
  }
  return out;
}

// Dos opciones para proponer: una de mañana y una de tarde, en días distintos
// (las primeras disponibles). Si no hay de ambas franjas, las dos primeras de
// días distintos.
export function pickTwo(slots: Slot[]): Slot[] {
  const am = slots.find((s) => s.franja === "mañana");
  const pm = slots.find((s) => s.franja === "tarde" && s.dia !== am?.dia);
  if (am && pm) return [am, pm].sort((a, b) => a.inicio.localeCompare(b.inicio));
  const first = slots[0];
  if (!first) return [];
  const second = slots.find((s) => s.dia !== first.dia) ?? slots[1];
  return second ? [first, second] : [first];
}

// Resumen corto de las opciones por día (máx. 3 por día) para que el agente
// pueda ofrecer otra si las dos primeras no le sirven al prospecto
export function compactSlots(slots: Slot[], perDay = 3): Slot[] {
  const days = Array.from(new Set(slots.map((s) => s.dia)));
  return days.flatMap((day) => {
    const am = slots.filter((s) => s.dia === day && s.franja === "mañana");
    const pm = slots.filter((s) => s.dia === day && s.franja === "tarde");
    const picks = [am[0], pm[0], am[1] ?? pm[1], pm[2] ?? am[2]].filter((x): x is Slot => !!x);
    return Array.from(new Set(picks)).slice(0, perDay).sort((a, b) => a.inicio.localeCompare(b.inicio));
  });
}

// ── Agendar ────────────────────────────────────────────────────────────────
export type BookInput = {
  inicio: string;
  nombre: string;
  correo: string;
  empresa: string;
  cargo: string;
  notas: string;
  invitados: string[];
  clientName: string;
};

export type BookResult = { ok: true; eventId: string; etiqueta: string; mailed: boolean; mailError: string | null };

const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const icsDate = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

function buildIcs(o: { uid: string; start: Date; end: Date; title: string; description: string; location: string; organizer: string }): string {
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//BullsEye//SDR IA//ES", "METHOD:PUBLISH", "BEGIN:VEVENT",
    `UID:${o.uid}@portal.bullseye-abm.com`, `DTSTAMP:${icsDate(new Date())}`,
    `DTSTART:${icsDate(o.start)}`, `DTEND:${icsDate(o.end)}`,
    `SUMMARY:${icsText(o.title)}`, `DESCRIPTION:${icsText(o.description)}`,
    ...(o.location ? [`LOCATION:${icsText(o.location)}`, `URL:${o.location}`] : []),
    ...(o.organizer ? [`ORGANIZER:mailto:${o.organizer}`] : []),
    "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsText(o.title)}`, "TRIGGER:-PT15M", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

export async function bookMeeting(cfg: CalendarConfig, b: BookInput): Promise<BookResult> {
  const start = new Date(b.inicio);
  if (!Number.isFinite(start.getTime())) throw new Error("Horario no válido");
  // Solo se agenda un horario que hoy sigue libre y dentro de la ventana
  const slots = await freeSlots(cfg);
  const slot = slots.find((s) => Math.abs(Date.parse(s.inicio) - start.getTime()) < 60_000);
  if (!slot) throw new Error("ocupado");
  const end = new Date(start.getTime() + cfg.durationMin * 60_000);
  const host = cfg.hostName || b.clientName;
  const title = `Reunión ${b.clientName} × ${b.empresa || b.nombre}`;
  const lines = [
    `Reunión agendada por teléfono por el SDR IA de BullsEye para ${b.clientName}.`,
    "",
    `Contacto: ${b.nombre}${b.cargo ? ` (${b.cargo})` : ""}`,
    `Empresa: ${b.empresa || "—"}`,
    `Correo: ${b.correo}`,
    ...(b.invitados.length ? [`Invitados adicionales: ${b.invitados.join(", ")}`] : []),
    ...(b.notas ? ["", `Lo que contó en la llamada: ${b.notas}`] : []),
    ...(cfg.meetingLink ? ["", `Link de la reunión: ${cfg.meetingLink}`] : []),
    "",
    "El prospecto recibió la invitación por correo (BullsEye).",
  ];
  const ev = await api().events.insert({
    calendarId: cfg.calendarId,
    requestBody: {
      summary: title,
      description: lines.join("\n"),
      location: cfg.meetingLink || undefined,
      start: { dateTime: start.toISOString(), timeZone: TZ },
      end: { dateTime: end.toISOString(), timeZone: TZ },
      reminders: { useDefault: true },
    },
  });

  // Invitación al prospecto (y a quien sumó) con .ics; copia a quien recibe la reunión
  let mailed = false;
  let mailError: string | null = null;
  try {
    const when = slotLabel(start);
    const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1f1b2e;max-width:560px">
<p>Hola ${escHtml(b.nombre.split(" ")[0] || b.nombre)},</p>
<p>Gracias por tu tiempo en la llamada. Te confirmo la reunión con <b>${escHtml(host)}</b> de <b>${escHtml(b.clientName)}</b> para contarte un poco más sobre cómo podemos ayudar a ${escHtml(b.empresa || "tu empresa")}.</p>
<table style="border-collapse:collapse;font-size:14px;margin:12px 0">
<tr><td style="padding:3px 12px 3px 0;color:#6b6580">Cuándo</td><td style="padding:3px 0"><b>${escHtml(when)}</b> (hora de Chile)</td></tr>
<tr><td style="padding:3px 12px 3px 0;color:#6b6580">Duración</td><td style="padding:3px 0">${cfg.durationMin} minutos</td></tr>
${cfg.meetingLink ? `<tr><td style="padding:3px 12px 3px 0;color:#6b6580">Link</td><td style="padding:3px 0"><a href="${escHtml(cfg.meetingLink)}">${escHtml(cfg.meetingLink)}</a></td></tr>` : ""}
</table>
<p>Adjuntamos la invitación (.ics) para agregarla a tu calendario. Si necesitas cambiar el horario, responde este correo.</p>
<p style="color:#6b6580;font-size:12px">Esta reunión la coordinó por teléfono un asistente de inteligencia artificial que trabaja con ${escHtml(b.clientName)}.</p>
</div>`;
    const from = process.env.SDR_IA_MAIL_FROM || process.env.CELULAS_ALERTS_FROM || "alertas@notificaciones.bullseye-abm.com";
    const to = Array.from(new Set([b.correo, ...b.invitados].map((x) => x.toLowerCase())));
    await sendMail({
      from,
      fromName: `${b.clientName} · Reuniones`,
      to,
      cc: cfg.hostEmail && !to.includes(cfg.hostEmail) ? [cfg.hostEmail] : undefined,
      replyTo: cfg.hostEmail ? [cfg.hostEmail] : undefined,
      subject: `Reunión con ${b.clientName}: ${when}`,
      html,
      attachments: [{
        filename: "reunion.ics",
        contentType: "text/calendar; charset=utf-8",
        content: Buffer.from(buildIcs({ uid: ev.data.id || `${Date.now()}`, start, end, title, description: lines.join("\n"), location: cfg.meetingLink, organizer: cfg.hostEmail })),
      }],
    });
    mailed = true;
  } catch (e) {
    mailError = (e as Error).message.slice(0, 300);
    console.warn("[sdr-ia] No se pudo enviar la invitación:", mailError);
  }
  return { ok: true, eventId: ev.data.id ?? "", etiqueta: slotLabel(start), mailed, mailError };
}
