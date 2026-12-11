import type { SupabaseClient } from "@supabase/supabase-js";
import { sendMail } from "@/lib/mailer";
import { buildSlots, chileTime, freeSlots, type Slot } from "@/lib/acti/eventSlots";
import type { ActiSession } from "@/lib/acti/server";

// ACTI · Eventos y networking. Los socios ven los eventos publicados, se
// inscriben y, si el evento tiene ronda de negocios, agendan reuniones 1 a 1
// con otros socios inscritos en los horarios disponibles; el invitado
// confirma. Los asistentes se muestran solo con empresa y cargo (nunca nombres
// ni correos). Estas reuniones no consumen el cupo del plan ni se cobran.

export class ActiEventError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export type ActiEvent = {
  id: string; title: string; summary: string | null; description: string | null; agenda: string | null; news: string | null;
  modality: "presencial" | "online" | "hibrido"; location: string | null; url: string | null;
  starts_at: string; ends_at: string | null; capacity: number | null; registration_open: boolean; has_matchmaking: boolean;
  status: "borrador" | "publicado" | "cancelado";
};

type Reg = { id: string; event_id: string; client_id: string | null; company_name: string; attendee_title: string | null; attendee_email: string | null; status: string; source: string };
type Meeting = { id: string; event_id: string; slot_id: string; requester_reg: string; invitee_reg: string; message: string | null; status: string; created_at: string };

const EVENT_COLS = "id, title, summary, description, agenda, news, modality, location, url, starts_at, ends_at, capacity, registration_open, has_matchmaking, status";
const LIVE = ["solicitada", "confirmada"];
const nowIso = () => new Date().toISOString();

const FROM = process.env.ACTI_ALERTS_FROM ?? process.env.CELULAS_ALERTS_FROM ?? "alertas@notificaciones.bullseye-abm.com";
const APP = process.env.NEXT_PUBLIC_APP_URL ?? "https://portal.bullseye-abm.com";

async function notify(to: (string | null)[], subject: string, lines: string[]) {
  const list = to.filter((x): x is string => !!x && x.includes("@"));
  if (!list.length) return;
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#251762">${lines.map((l) => `<p>${l}</p>`).join("")}<p><a href="${APP}/acti/eventos" style="color:#1FA39B">Abrir Eventos y networking</a></p><p style="color:#888;font-size:12px">ACTI · Red de Negocios — Operado por BullsEye</p></div>`;
  await sendMail({ from: FROM, fromName: "ACTI · Red de Negocios", to: list, subject, html }).catch((e) => console.error("acti eventos correo:", e));
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

// ── Socio ────────────────────────────────────────────────────────────────

export type EventCard = ActiEvent & { attendees: number; myRegistration: { id: string; status: string } | null; full: boolean };

export async function listEventsForMember(db: SupabaseClient, clientId: string): Promise<EventCard[]> {
  const since = new Date(Date.now() - 45 * 86_400_000).toISOString();
  const { data } = await db.from("acti_events").select(EVENT_COLS).in("status", ["publicado", "cancelado"]).gte("starts_at", since).order("starts_at", { ascending: true }).limit(100);
  const events = (data ?? []) as ActiEvent[];
  if (!events.length) return [];
  const { data: regs } = await db.from("acti_event_registrations").select("id, event_id, client_id, status").in("event_id", events.map((e) => e.id));
  const rs = (regs ?? []) as { id: string; event_id: string; client_id: string | null; status: string }[];
  return events.map((e) => {
    const live = rs.filter((r) => r.event_id === e.id && r.status === "inscrito");
    const mine = rs.find((r) => r.event_id === e.id && r.client_id === clientId) ?? null;
    return { ...e, attendees: live.length, myRegistration: mine ? { id: mine.id, status: mine.status } : null, full: !!e.capacity && live.length >= e.capacity };
  });
}

export async function nextEventForMember(db: SupabaseClient, clientId: string) {
  const list = await listEventsForMember(db, clientId);
  return list.find((e) => e.status === "publicado" && (e.ends_at ?? e.starts_at) >= nowIso()) ?? null;
}

export type Attendee = { regId: string; company: string; title: string | null; isMember: boolean; isMe: boolean };
export type MyEventMeeting = {
  id: string; slotId: string; startsAt: string; endsAt: string; label: string | null; status: string; message: string | null;
  role: "solicitante" | "invitado"; counterpart: { company: string; title: string | null };
};

export async function eventDetailForMember(db: SupabaseClient, clientId: string, eventId: string) {
  const { data: ev } = await db.from("acti_events").select(EVENT_COLS).eq("id", eventId).in("status", ["publicado", "cancelado"]).maybeSingle();
  if (!ev) throw new ActiEventError("Evento no encontrado", 404);
  const event = ev as ActiEvent;
  const [{ data: regs }, { data: slots }, { data: meetings }] = await Promise.all([
    db.from("acti_event_registrations").select("id, event_id, client_id, company_name, attendee_title, attendee_email, status, source").eq("event_id", eventId).eq("status", "inscrito"),
    db.from("acti_event_slots").select("id, starts_at, ends_at, label").eq("event_id", eventId).order("starts_at"),
    db.from("acti_event_meetings").select("id, event_id, slot_id, requester_reg, invitee_reg, message, status, created_at").eq("event_id", eventId).in("status", [...LIVE, "rechazada"]),
  ]);
  const slotIdList = ((slots ?? []) as Slot[]).map((x) => x.id);
  const { data: busy } = slotIdList.length
    ? await db.from("acti_event_slot_busy").select("slot_id, reg_id").in("slot_id", slotIdList)
    : { data: [] };
  const rs = (regs ?? []) as Reg[];
  const me = rs.find((r) => r.client_id === clientId) ?? null;
  const { data: myAny } = me ? { data: me } : await db.from("acti_event_registrations").select("id, status").eq("event_id", eventId).eq("client_id", clientId).maybeSingle();
  const byId = new Map(rs.map((r) => [r.id, r]));
  const ss = (slots ?? []) as Slot[];
  const slotById = new Map(ss.map((s) => [s.id, s]));
  const slotIds = new Set(ss.map((s) => s.id));
  const busyByReg = new Map<string, Set<string>>();
  for (const b of (busy ?? []) as { slot_id: string; reg_id: string }[]) {
    if (!slotIds.has(b.slot_id)) continue;
    if (!busyByReg.has(b.reg_id)) busyByReg.set(b.reg_id, new Set());
    busyByReg.get(b.reg_id)!.add(b.slot_id);
  }

  // Asistentes: solo empresa y cargo (sin nombres ni correos)
  const attendees: Attendee[] = rs
    .map((r) => ({ regId: r.id, company: r.company_name, title: r.attendee_title, isMember: !!r.client_id, isMe: r.client_id === clientId }))
    .sort((a, b) => Number(b.isMe) - Number(a.isMe) || a.company.localeCompare(b.company));

  const myMeetings: MyEventMeeting[] = me
    ? ((meetings ?? []) as Meeting[])
        .filter((m) => m.requester_reg === me.id || m.invitee_reg === me.id)
        .map((m) => {
          const other = byId.get(m.requester_reg === me.id ? m.invitee_reg : m.requester_reg);
          const s = slotById.get(m.slot_id);
          return {
            id: m.id, slotId: m.slot_id, startsAt: s?.starts_at ?? "", endsAt: s?.ends_at ?? "", label: s?.label ?? null,
            status: m.status, message: m.message, role: m.requester_reg === me.id ? "solicitante" as const : "invitado" as const,
            counterpart: { company: other?.company_name ?? "Socio", title: other?.attendee_title ?? null },
          };
        })
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    : [];

  // Para agendar: con cada socio inscrito, los horarios en que ambos están libres
  const myBusy = me ? busyByReg.get(me.id) ?? new Set<string>() : new Set<string>();
  const bookable = event.has_matchmaking && me && event.status === "publicado"
    ? rs
        .filter((r) => r.client_id && r.id !== me.id)
        .map((r) => ({
          regId: r.id,
          company: r.company_name,
          title: r.attendee_title,
          slots: freeSlots(ss, myBusy, busyByReg.get(r.id) ?? new Set(), nowIso()).map((s) => ({ id: s.id, time: `${chileTime(s.starts_at)}–${chileTime(s.ends_at)}`, label: s.label })),
        }))
        .filter((r) => r.slots.length > 0)
    : [];

  return {
    event,
    myRegistration: myAny ? { id: (myAny as { id: string }).id, status: (myAny as { status: string }).status } : null,
    attendees,
    slots: ss.map((s) => ({ id: s.id, time: `${chileTime(s.starts_at)}–${chileTime(s.ends_at)}`, label: s.label, mine: myBusy.has(s.id) })),
    myMeetings: myMeetings.map((m) => ({ ...m, time: m.startsAt ? `${chileTime(m.startsAt)}–${chileTime(m.endsAt)}` : "" })),
    bookable,
  };
}

export async function registerToEvent(db: SupabaseClient, s: ActiSession, eventId: string, title: unknown) {
  const { data: ev } = await db.from("acti_events").select(EVENT_COLS).eq("id", eventId).maybeSingle();
  const event = ev as ActiEvent | null;
  if (!event || event.status !== "publicado") throw new ActiEventError("Evento no disponible", 404);
  if (!event.registration_open) throw new ActiEventError("Las inscripciones de este evento están cerradas.");
  if ((event.ends_at ?? event.starts_at) < nowIso()) throw new ActiEventError("Este evento ya pasó.");
  if (event.capacity) {
    const { count } = await db.from("acti_event_registrations").select("id", { count: "exact", head: true }).eq("event_id", eventId).eq("status", "inscrito");
    if ((count ?? 0) >= event.capacity) throw new ActiEventError("El evento no tiene cupos disponibles.");
  }
  const cargo = typeof title === "string" ? title.trim().slice(0, 120) || null : null;
  const { error } = await db.from("acti_event_registrations").upsert(
    { event_id: eventId, client_id: s.user.clientId, company_name: s.user.clientName, attendee_title: cargo, attendee_email: s.user.email, status: "inscrito", source: "socio", created_by: s.user.email },
    { onConflict: "event_id,client_id" }
  );
  if (error) throw new Error(error.message);
}

// Libera los horarios de las reuniones vivas de una inscripción y las cancela
async function cancelMeetingsOf(db: SupabaseClient, regId: string) {
  const { data } = await db.from("acti_event_meetings").select("id").or(`requester_reg.eq.${regId},invitee_reg.eq.${regId}`).in("status", LIVE);
  const ids = ((data ?? []) as { id: string }[]).map((m) => m.id);
  if (!ids.length) return;
  await db.from("acti_event_slot_busy").delete().in("meeting_id", ids);
  await db.from("acti_event_meetings").update({ status: "cancelada", responded_at: nowIso() }).in("id", ids);
}

export async function cancelRegistration(db: SupabaseClient, clientId: string, eventId: string) {
  const { data: reg } = await db.from("acti_event_registrations").select("id").eq("event_id", eventId).eq("client_id", clientId).maybeSingle();
  if (!reg) throw new ActiEventError("No estás inscrito en este evento", 404);
  await cancelMeetingsOf(db, reg.id as string);
  await db.from("acti_event_registrations").update({ status: "cancelado" }).eq("id", reg.id);
}

export async function requestEventMeeting(db: SupabaseClient, s: ActiSession, eventId: string, input: { slotId?: unknown; inviteeReg?: unknown; message?: unknown }) {
  const { data: ev } = await db.from("acti_events").select(EVENT_COLS).eq("id", eventId).maybeSingle();
  const event = ev as ActiEvent | null;
  if (!event || event.status !== "publicado") throw new ActiEventError("Evento no disponible", 404);
  if (!event.has_matchmaking) throw new ActiEventError("Este evento no tiene ronda de negocios.");
  const slotId = String(input.slotId ?? "");
  const inviteeReg = String(input.inviteeReg ?? "");
  const [{ data: me }, { data: other }, { data: slot }] = await Promise.all([
    db.from("acti_event_registrations").select("id, company_name, attendee_title").eq("event_id", eventId).eq("client_id", s.user.clientId).eq("status", "inscrito").maybeSingle(),
    db.from("acti_event_registrations").select("id, client_id, attendee_email, status").eq("id", inviteeReg).eq("event_id", eventId).maybeSingle(),
    db.from("acti_event_slots").select("id, starts_at, ends_at, label").eq("id", slotId).eq("event_id", eventId).maybeSingle(),
  ]);
  if (!me) throw new ActiEventError("Inscríbete en el evento para agendar reuniones.");
  if (!other || other.status !== "inscrito" || !other.client_id) throw new ActiEventError("Ese asistente no está disponible para la ronda.");
  if (other.id === me.id) throw new ActiEventError("No puedes agendar contigo mismo.");
  if (!slot || (slot.starts_at as string) <= nowIso()) throw new ActiEventError("Ese horario ya no está disponible.");

  const { data: mt, error } = await db
    .from("acti_event_meetings")
    .insert({ event_id: eventId, slot_id: slotId, requester_reg: me.id, invitee_reg: other.id, message: typeof input.message === "string" ? input.message.trim().slice(0, 500) || null : null, created_by: s.user.email })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  // Reserva el horario de ambos; si alguno ya estaba ocupado, se deshace
  const { error: busyErr } = await db.from("acti_event_slot_busy").insert([
    { slot_id: slotId, reg_id: me.id, meeting_id: mt.id },
    { slot_id: slotId, reg_id: other.id, meeting_id: mt.id },
  ]);
  if (busyErr) {
    await db.from("acti_event_slot_busy").delete().eq("meeting_id", mt.id);
    await db.from("acti_event_meetings").delete().eq("id", mt.id);
    throw new ActiEventError("Ese horario se acaba de ocupar. Elige otro.", 409);
  }
  await notify([other.attendee_email as string | null], `Solicitud de reunión en ${event.title}`, [
    `<b>${esc(me.company_name as string)}</b>${me.attendee_title ? ` (${esc(me.attendee_title as string)})` : ""} quiere reunirse contigo en la ronda de negocios de <b>${esc(event.title)}</b>, a las ${chileTime(slot.starts_at as string)}${slot.label ? ` · ${esc(slot.label as string)}` : ""}.`,
    "Confírmala o recházala en la plataforma.",
  ]);
  return { id: mt.id as string };
}

export async function respondEventMeeting(db: SupabaseClient, s: ActiSession, meetingId: string, action: unknown) {
  if (action !== "confirmar" && action !== "rechazar" && action !== "cancelar") throw new ActiEventError("Acción inválida");
  const { data: m } = await db.from("acti_event_meetings").select("id, event_id, slot_id, requester_reg, invitee_reg, status").eq("id", meetingId).maybeSingle();
  if (!m || !LIVE.includes(m.status as string)) throw new ActiEventError("Reunión no encontrada", 404);
  const { data: regs } = await db.from("acti_event_registrations").select("id, client_id, company_name, attendee_title, attendee_email").in("id", [m.requester_reg, m.invitee_reg]);
  const byId = new Map(((regs ?? []) as Reg[]).map((r) => [r.id, r]));
  const requester = byId.get(m.requester_reg as string);
  const invitee = byId.get(m.invitee_reg as string);
  const iAmInvitee = invitee?.client_id === s.user.clientId;
  const iAmRequester = requester?.client_id === s.user.clientId;
  if (!iAmInvitee && !iAmRequester) throw new ActiEventError("Reunión no encontrada", 404);
  if ((action === "confirmar" || action === "rechazar") && (!iAmInvitee || m.status !== "solicitada")) {
    throw new ActiEventError("Solo el invitado puede confirmar o rechazar una solicitud pendiente.");
  }
  const status = action === "confirmar" ? "confirmada" : action === "rechazar" ? "rechazada" : "cancelada";
  await db.from("acti_event_meetings").update({ status, responded_at: nowIso() }).eq("id", meetingId);
  if (status !== "confirmada") await db.from("acti_event_slot_busy").delete().eq("meeting_id", meetingId);

  const [{ data: ev }, { data: slot }] = await Promise.all([
    db.from("acti_events").select("title").eq("id", m.event_id).maybeSingle(),
    db.from("acti_event_slots").select("starts_at, label").eq("id", m.slot_id).maybeSingle(),
  ]);
  const when = slot ? `${chileTime(slot.starts_at as string)}${slot.label ? ` · ${esc(slot.label as string)}` : ""}` : "";
  const other = iAmInvitee ? requester : invitee;
  const label = status === "confirmada" ? "confirmó" : status === "rechazada" ? "no puede" : "canceló";
  await notify([other?.attendee_email ?? null], `Reunión ${status} · ${ev?.title ?? "evento ACTI"}`, [
    `<b>${esc(s.user.clientName)}</b> ${label} la reunión de la ronda de negocios de <b>${esc((ev?.title as string) ?? "")}</b> (${when}).`,
  ]);
  return { status };
}

// ── Equipo (carga de eventos, horarios y asistentes) ─────────────────────

const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const iso = (v: unknown) => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);

export function sanitizeEvent(raw: Record<string, unknown>) {
  const title = str(raw.title, 200);
  const starts = iso(raw.starts_at);
  if (!title) throw new ActiEventError("El evento necesita un título.");
  if (!starts) throw new ActiEventError("Indica la fecha y hora de inicio.");
  const ends = iso(raw.ends_at);
  if (ends && ends < starts) throw new ActiEventError("El término es anterior al inicio.");
  const cap = Number(raw.capacity);
  return {
    title,
    summary: str(raw.summary, 300),
    description: str(raw.description, 5000),
    agenda: str(raw.agenda, 5000),
    news: str(raw.news, 3000),
    modality: ["presencial", "online", "hibrido"].includes(raw.modality as string) ? (raw.modality as string) : "presencial",
    location: str(raw.location, 300),
    url: str(raw.url, 500),
    starts_at: starts,
    ends_at: ends,
    capacity: Number.isFinite(cap) && cap > 0 ? Math.round(cap) : null,
    registration_open: raw.registration_open !== false,
    has_matchmaking: raw.has_matchmaking === true,
    status: ["borrador", "publicado", "cancelado"].includes(raw.status as string) ? (raw.status as string) : "borrador",
  };
}

export async function listEventsAdmin(db: SupabaseClient) {
  const { data } = await db.from("acti_events").select(EVENT_COLS).order("starts_at", { ascending: false }).limit(200);
  const events = (data ?? []) as ActiEvent[];
  if (!events.length) return [];
  const ids = events.map((e) => e.id);
  const [{ data: regs }, { data: slots }, { data: meetings }] = await Promise.all([
    db.from("acti_event_registrations").select("event_id, status").in("event_id", ids),
    db.from("acti_event_slots").select("event_id").in("event_id", ids),
    db.from("acti_event_meetings").select("event_id, status").in("event_id", ids),
  ]);
  const count = <T extends { event_id: string }>(rows: T[] | null, id: string, f: (r: T) => boolean = () => true) => (rows ?? []).filter((r) => r.event_id === id && f(r)).length;
  return events.map((e) => ({
    ...e,
    attendees: count(regs as { event_id: string; status: string }[], e.id, (r) => r.status === "inscrito"),
    slots: count(slots as { event_id: string }[], e.id),
    meetingsConfirmed: count(meetings as { event_id: string; status: string }[], e.id, (r) => r.status === "confirmada"),
    meetingsPending: count(meetings as { event_id: string; status: string }[], e.id, (r) => r.status === "solicitada"),
  }));
}

export async function saveEvent(db: SupabaseClient, raw: Record<string, unknown>, by: string) {
  const row = sanitizeEvent(raw);
  const id = typeof raw.id === "string" && raw.id ? raw.id : null;
  if (id) {
    const { error } = await db.from("acti_events").update({ ...row, updated_by: by }).eq("id", id);
    if (error) throw new Error(error.message);
    return { id };
  }
  const { data, error } = await db.from("acti_events").insert({ ...row, created_by: by, updated_by: by }).select("id").single();
  if (error) throw new Error(error.message);
  return { id: data.id as string };
}

export async function eventAdminDetail(db: SupabaseClient, eventId: string) {
  const [{ data: ev }, { data: regs }, { data: slots }, { data: meetings }] = await Promise.all([
    db.from("acti_events").select(EVENT_COLS).eq("id", eventId).maybeSingle(),
    db.from("acti_event_registrations").select("id, client_id, company_name, attendee_title, attendee_email, status, source, created_at").eq("event_id", eventId).order("created_at"),
    db.from("acti_event_slots").select("id, starts_at, ends_at, label").eq("event_id", eventId).order("starts_at"),
    db.from("acti_event_meetings").select("id, slot_id, requester_reg, invitee_reg, status").eq("event_id", eventId),
  ]);
  if (!ev) throw new ActiEventError("Evento no encontrado", 404);
  return {
    event: ev as ActiEvent,
    registrations: regs ?? [],
    slots: ((slots ?? []) as Slot[]).map((s) => ({ ...s, time: `${chileTime(s.starts_at)}–${chileTime(s.ends_at)}` })),
    meetings: meetings ?? [],
  };
}

export async function addSlots(db: SupabaseClient, eventId: string, startIso: unknown, endIso: unknown, minutes: unknown, label: unknown) {
  const list = buildSlots(String(startIso ?? ""), String(endIso ?? ""), Number(minutes));
  if (!list.length) throw new ActiEventError("Revisa el inicio, el término y la duración de los bloques (mínimo 5 minutos).");
  const lbl = str(label, 60);
  const { error } = await db.from("acti_event_slots").upsert(list.map((s) => ({ ...s, event_id: eventId, label: lbl })), { onConflict: "event_id,starts_at", ignoreDuplicates: true });
  if (error) throw new Error(error.message);
  return { added: list.length };
}

export async function deleteSlot(db: SupabaseClient, eventId: string, slotId: string) {
  const { count } = await db.from("acti_event_meetings").select("id", { count: "exact", head: true }).eq("slot_id", slotId).in("status", LIVE);
  if ((count ?? 0) > 0) throw new ActiEventError("Ese horario tiene reuniones agendadas.");
  await db.from("acti_event_slots").delete().eq("id", slotId).eq("event_id", eventId);
}

export async function addExternalAttendee(db: SupabaseClient, eventId: string, company: unknown, title: unknown, by: string) {
  const c = str(company, 200);
  if (!c) throw new ActiEventError("Indica la empresa del asistente.");
  const { error } = await db.from("acti_event_registrations").insert({ event_id: eventId, client_id: null, company_name: c, attendee_title: str(title, 120), status: "inscrito", source: "equipo", created_by: by });
  if (error) throw new Error(error.message);
}

export async function removeAttendee(db: SupabaseClient, eventId: string, regId: string) {
  await cancelMeetingsOf(db, regId);
  await db.from("acti_event_registrations").update({ status: "cancelado" }).eq("id", regId).eq("event_id", eventId);
}
