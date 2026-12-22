// Dashboard SDR → compromisos que quedaron en las llamadas (pedido de Ingri,
// 22-dic-2026: que cada SDR reciba en la mañana lo que acordó en sus llamadas).
//
// Fuente: la sección «Próximos pasos» que Allo escribe en el resumen de cada
// llamada (ACCIÓN / RESPONSABLE / FECHA / HORA / CANAL). Sin IA: solo se lee lo
// que la nota dice. La fecha viene en texto libre («22-12-2026 a las 9:00»,
// «Lunes 21 a las 16:00», «Primera semana de enero»), así que:
//  - tiene fecha solo si el texto señala UN día exacto (o «hoy» / «mañana» /
//    «en 2 horas», contados desde la llamada),
//  - todo lo demás queda «sin fecha exacta», con las palabras de la nota,
//  - si el día de la semana no calza con la fecha, no se elige: sin fecha.
// Archivo puro (sin Node ni red): lo usan el servidor, la página y las pruebas.
import { addDays, dow } from "@/lib/celulasSdr/calendar";
import { chileDayKey } from "@/lib/timezone";
import { isPilotClient, isReconfValid, isYes, parseHour } from "@/lib/reconfirmacion/rules";

export type CommitCall = {
  id: string; date: string; duration: number; result: string | null; summary: string | null;
  phone: string; line: string; sdr: string; sdrEmail: string | null; // line = número de Allo (uno por cliente y país)
  contact: string | null; company: string | null;
};
export type CommitKind = "llamar" | "enviar" | "reunion" | "otro";
export type Commitment = {
  id: string;                    // <llamada>#<n>
  callId: string; callAt: string; callDay: string;
  sdr: string; sdrEmail: string | null;
  phone: string; line: string; contact: string | null; company: string | null;
  kind: CommitKind; action: string; channel: string | null;
  said: string | null;           // la fecha tal como quedó en la nota
  day: string | null;            // YYYY-MM-DD, solo si es exacta
  time: string | null;           // HH:MM, solo si es una hora única y sin ambigüedad
  note?: string;                 // aviso para el SDR (ej. día y fecha no calzan)
};

const norm = (s: string) => (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
// Sin correo ni teléfono del prospecto (regla del portal): se ven en la ficha
const clean = (s: string) => s.replace(/\*\*/g, "").replace(/[^\s@,;()]+@[^\s@,;()]+\.[a-z]+/gi, "su correo").replace(/\+?\d[\d .-]{7,}\d(?![-/\d])/g, (x) => (/^\d{4}-\d{2}-\d{2}|^\d{1,2}-\d{1,2}-\d{4}/.test(x.trim()) ? x : "su número")).replace(/\s+/g, " ").trim();

// ---------- fecha ----------
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const DAYS = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];
const pad = (n: number) => String(n).padStart(2, "0");
const validDay = (y: number, m: number, d: number): string | null => {
  const x = new Date(Date.UTC(y, m - 1, d, 12));
  return x.getUTCMonth() === m - 1 && x.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
};

export function parseWhen(text: string | null, callDay: string): { day: string | null; time: string | null; note?: string } {
  const none = { day: null, time: null };
  const t = norm(text ?? "").replace(/\s+/g, " ").trim();
  if (!t) return none;
  // «Sin fecha…», «No definida…», «Después del 10 de enero», «Jaqueline propuso tentativamente el martes 22»
  if (/^(sin|no|despues del?|a partir del?|desde el)\b/.test(t)) return none;
  if (/tentativ|propuso|propusiste|mencion|sugir|por definir el dia/.test(t)) return none;

  const found = new Set<string>();
  let rest = t;
  const take = (re: RegExp, f: (m: RegExpExecArray) => string | null) => {
    rest = rest.replace(re, (...a) => { const d = f(a as unknown as RegExpExecArray); if (d) found.add(d); return " "; });
  };
  take(/\b(20\d\d)-(\d{1,2})-(\d{1,2})\b/g, (m) => validDay(+m[1], +m[2], +m[3]));
  take(/\b(\d{1,2})[-/](\d{1,2})[-/](20\d\d)\b/g, (m) => validDay(+m[3], +m[2], +m[1]));
  take(new RegExp(`\\b(\\d{1,2}) de (${MONTHS.join("|")})(?: del? (20\\d\\d))?`, "g"), (m) => {
    const mo = MONTHS.indexOf(m[2]) + 1, y = m[3] ? +m[3] : +callDay.slice(0, 4);
    const d = validDay(y, mo, +m[1]);
    return d && !m[3] && d < callDay ? validDay(y + 1, mo, +m[1]) : d;
  });
  // «Lunes 21»: el próximo día que cumple las dos cosas (hasta 45 días)
  if (!found.size) take(new RegExp(`\\b(${DAYS.join("|")}),? (\\d{1,2})\\b(?!:)(?! o \\d)`, "g"), (m) => {
    for (let i = 0; i <= 45; i++) { const d = addDays(callDay, i); if (dow(d) === DAYS.indexOf(m[1]) && +d.slice(8) === +m[2]) return d; }
    return null;
  });
  if (!found.size) {
    if (/^hoy\b|^(en|aproximadamente|unos) (\d+( o \d+)?|un par de|una|media) (minutos?|horas?)\b/.test(rest) || /^\d+ (minutos?|horas?) despues/.test(rest)) found.add(callDay);
    else if (/^manana\b/.test(rest) && !/\bo la proxima\b/.test(rest)) found.add(addDays(callDay, 1));
  }
  if (found.size !== 1) return found.size ? { ...none, note: "La nota menciona más de una fecha" } : none;
  const day = [...found][0];
  const named = DAYS.filter((d) => new RegExp(`\\b${d}\\b`).test(t));
  if (named.length && !named.includes(DAYS[dow(day)])) return { ...none, note: "El día de la semana y la fecha de la nota no calzan" };

  // Hora: una sola y sin rango
  let time: string | null = null;
  const hours = [...rest.matchAll(/\b(\d{1,2}):(\d{2})(?:\s*(a|p)\.?\s?m)?/g)];
  const bare = hours.length ? [] : [...rest.matchAll(/\ba las (\d{1,2})\b(?:\s*(a|p)\.?\s?m)?/g)].map((m) => [m[0], m[1], "00", m[2]] as unknown as RegExpMatchArray);
  const all = hours.length ? hours : bare;
  if (all.length === 1 && !/\bentre\b|\bo las?\b|\bo \d|hora de |aprox|alrededor|cerca|a partir|despues de|antes de/.test(rest)) {
    let h = +all[0][1];
    const ap = all[0][3];
    if (ap === "p" && h < 12) h += 12;
    // «a la 1:30» sin a. m. / p. m.: no se adivina, queda el texto de la nota
    if (h < 24 && (ap || h >= 8)) time = `${pad(h)}:${all[0][2]}`;
  }
  return { day, time };
}

// ---------- próximos pasos ----------
export function nextStepsSection(summary: string | null): string | null {
  if (!summary) return null;
  const m = /(?:^|\n)#+\s*(?:\d+\.?\s*)?pr[oó]ximos?\s+pasos?[^\n]*\n([\s\S]*?)(?=\n#+\s|$)/i.exec(summary);
  if (!m) return null;
  // La recomendación interna la agrega la IA de Allo: no es algo que se haya acordado
  return m[1].split(/\n[-*\s]*(?:\*\*)?SEGUIMIENTO INTERNO RECOMENDADO/i)[0].trim();
}

export function kindOf(action: string, channel: string | null): CommitKind {
  const a = norm(action);
  const isCall = /^(llamar|volver|rellamar|contactar|devolver|retomar)/.test(a);
  const isConfirmMsg = /whatsapp|mensaje/.test(a) && /confirm/.test(a) && !/invitacion/.test(a);
  // La fecha de una invitación es la de la reunión, no la del envío: no es un compromiso que venza
  if (!isCall && !isConfirmMsg && (/invitacion|\bcita\b|videoconferencia|\bagendar\b|\breserv/.test(a) || /^(realizar|tener|hacer|reunion|coordinar|asistir)\b.*(reunion|demo|sesion)|^reunion/.test(a))) return "reunion";
  if (/whatsapp|correo|mail/.test(norm(channel ?? "")) && !/llam/.test(norm(channel ?? "")) && !/llam/.test(a)) return "enviar";
  if (isCall || /\bllamar|llamada|hablar|conversar/.test(a)) return "llamar";
  if (/envi|escrib|mandar|compart|whatsapp|correo/.test(a)) return "enviar";
  return "otro";
}

// ¿Le toca al SDR? («Tú», «Usted», su nombre, «ambas partes»). Si la nota no
// dice quién, se muestra; si es solo del contacto, no.
function isForSdr(who: string | null, sdr: string): boolean {
  if (!who) return true;
  const w = norm(who).split(/,? segun /)[0];
  if (/\b(tu|usted|sdr|ambas?|ambos|equipo)\b/.test(w)) return true;
  const first = norm(sdr).split(" ")[0];
  return !!first && new RegExp(`\\b${first}\\b`).test(w);
}

export function extractCommitments(c: CommitCall): Commitment[] {
  const sec = nextStepsSection(c.summary);
  if (!sec || !/ACCI[OÓ]N/i.test(sec)) return [];
  const callDay = chileDayKey(c.date);
  const out: Commitment[] = [];
  let cur: Record<string, string> | null = null;
  const items: Record<string, string>[] = [];
  for (const line of sec.split("\n")) {
    const m = /^[-*\s]*(ACCI[OÓ]N|RESPONSABLE|FECHA\s*\/?\s*(?:Y\s*)?HORA|FECHA|CANAL)\s*:\s*(.*)$/i.exec(line.replace(/\*\*/g, ""));
    if (!m) continue;
    const k = norm(m[1]);
    if (k === "accion") { cur = { a: clean(m[2]) }; items.push(cur); continue; }
    if (cur) cur[k.startsWith("fecha") ? "f" : k === "canal" ? "c" : "r"] = clean(m[2]);
  }
  items.forEach((it, i) => {
    if (!it.a || !isForSdr(it.r ?? null, c.sdr)) return;
    const kind = kindOf(it.a, it.c ?? null);
    const w = parseWhen(it.f ?? null, callDay);
    out.push({
      id: `${c.id}#${i}`, callId: c.id, callAt: c.date, callDay, sdr: c.sdr, sdrEmail: c.sdrEmail,
      phone: c.phone, line: c.line, contact: c.contact, company: c.company,
      kind, action: it.a.replace(/\.$/, ""), channel: it.c && !/^no (se )?(especific|defin|indic)/i.test(it.c) ? it.c.replace(/\.$/, "") : null,
      said: it.f?.replace(/\.$/, "") || null, ...w,
    });
  });
  return out;
}

// ---------- ¿sigue pendiente? ----------
// Datos que entrega el servidor, por teléfono (`phoneKey`) o por nombre y
// apellido (`nameKey`; muchos contactos de HubSpot no tienen el teléfono):
//  - last: última actividad registrada en HubSpot (correo, WhatsApp, llamada…),
//  - next: próxima tarea abierta del contacto, de hoy en adelante,
//  - done: tareas completadas (cuándo se crearon y se completaron),
//  - booked: ¿hay una reunión en la planilla agendada desde el día de la llamada?
export type HsActivity = { last: string | null; next: string | null; done: { created: string; completed: string }[] };
export type LaterInfo = { hubspot?: Map<string, HsActivity>; booked?: (c: Commitment) => boolean };
export type Pending = Commitment & { otherAt?: string };
export type SdrPending = { sdr: string; email: string | null; today: Pending[]; late: Pending[]; undated: Pending[]; next: Pending[]; meetings?: DayMeeting[] };

export const LATE_DAYS = 14;     // vencidos: hasta 2 semanas atrás
export const UNDATED_DAYS = 7;   // sin fecha: solo de llamadas de la última semana

export const nameKey = (n: string | null) => { const k = norm(n ?? "").replace(/[^a-z ]/g, " ").split(/\s+/).filter(Boolean); return k.length >= 2 ? `n:${k.join(" ")}` : ""; };
export const phoneKey = (p: string) => String(p ?? "").replace(/\D/g, "").slice(-9);

export function pendingBySdr(calls: CommitCall[], today: string, later: LaterInfo = {}): SdrPending[] {
  const byPhone = new Map<string, CommitCall[]>();
  for (const c of calls) { const k = phoneKey(c.phone); if (k.length >= 8) byPhone.set(k, [...(byPhone.get(k) ?? []), c]); }
  const out = new Map<string, SdrPending>();
  for (const c of calls) {
    for (const m of extractCommitments(c)) {
      if (m.kind === "reunion") continue; // las reuniones se siguen en la planilla y en «Reuniones de hoy»
      // Posteriores del mismo SDR o de la misma línea: la llamada de otro SDR para otro cliente no cuenta
      const after = (byPhone.get(phoneKey(c.phone)) ?? []).filter((x) => x.date > c.date && (x.line === c.line || (x.sdrEmail ?? x.sdr) === (c.sdrEmail ?? c.sdr)));
      // Una conversación posterior manda: sus propios próximos pasos reemplazan a estos
      if (after.some((x) => nextStepsSection(x.summary) !== null)) continue;
      if (later.booked?.(m)) continue;
      // Volvió a llamar en la fecha acordada o después: atendido, aunque no le contesten.
      // Sin fecha: cualquier llamada posterior, salvo que lo pendiente sea enviar algo.
      if (m.day ? after.some((x) => chileDayKey(x.date) >= m.day!) : m.kind !== "enviar" && after.length > 0) continue;
      const hss = [later.hubspot?.get(phoneKey(c.phone)), later.hubspot?.get(nameKey(c.contact))].filter((x): x is HsActivity => !!x);
      // El SDR ya lo cerró: completó una tarea que creó después de la llamada
      if (hss.some((h) => h.done.some((d) => d.created > c.date && d.completed > c.date && chileDayKey(d.completed) >= (m.day ?? m.callDay)))) continue;
      // Ya le puso otra fecha en HubSpot: lo recuerda la tarea, no este correo
      if (m.day !== today && !(m.day && m.day > today) && hss.some((h) => h.next && chileDayKey(h.next) >= today)) continue;
      // La última actividad de HubSpot puede ser la misma llamada: solo cuenta si no calza con ninguna de Allo
      const last = hss.map((h) => h.last ?? "").sort().pop() || null;
      const lastMs = last ? new Date(last).getTime() : 0;
      const other = lastMs > new Date(c.date).getTime() + 60_000 && !after.some((x) => Math.abs(new Date(x.date).getTime() - lastMs) < 5_000) ? last : null;
      // Quedó de enviar algo, sin fecha, y ya hubo un correo o WhatsApp después
      if (!m.day && other && m.kind === "enviar") continue;
      const p: Pending = other ? { ...m, otherAt: other } : m;
      const key = m.sdrEmail ?? m.sdr;
      const g = out.get(key) ?? { sdr: m.sdr, email: m.sdrEmail, today: [], late: [], undated: [], next: [] };
      out.set(key, g);
      if (m.day === null) { if (m.callDay >= addDays(today, -UNDATED_DAYS)) g.undated.push(p); }
      else if (m.day === today) g.today.push(p);
      else if (m.day > today) g.next.push(p);
      else if (m.day >= addDays(today, -LATE_DAYS)) g.late.push(p);
    }
  }
  const byWhen = (a: Pending, b: Pending) => `${a.day ?? ""}${a.time ?? "99"}`.localeCompare(`${b.day ?? ""}${b.time ?? "99"}`) || b.callAt.localeCompare(a.callAt);
  for (const g of out.values()) {
    g.today.sort(byWhen); g.next.sort(byWhen); g.late.sort((a, b) => byWhen(b, a)); g.undated.sort((a, b) => b.callAt.localeCompare(a.callAt));
  }
  return [...out.values()].filter((g) => g.today.length + g.late.length + g.undated.length + g.next.length).sort((a, b) => a.sdr.localeCompare(b.sdr));
}

// ---------- reuniones de hoy por confirmar ----------
// (pedido de Ingri, 22-dic-2026). Por confirmar = con fecha de hoy y «Pendiente»
// en la planilla, el mismo criterio de «Reuniones de hoy por confirmar» del
// Reporte 360. La planilla solo guarda la confirmación («Reconfirmada») de los
// clientes del piloto (Simplex): esas salen al marcarlas; en el resto no hay
// dónde ver si ya se confirmó, y el correo lo dice.
export type DayMeeting = {
  key: string; sdr: string; time: string | null; country: string | null; // hora tal como está, en la hora de ese país
  company: string; contact: string | null; title: string | null; client: string;
  pilot: boolean;                // su confirmación sí queda registrada
};
// `movedTo`: ID Reunión → para qué fecha y hora se reconfirmó en el portal
export function meetingsToConfirm(rows: Record<string, string>[], today: string, movedTo: Map<string, string | null> = new Map()): DayMeeting[] {
  const out: DayMeeting[] = [];
  for (const r of rows) {
    const d = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec((r["Fecha de la reunión"] ?? "").trim());
    if (!d || `${d[3]}-${pad(+d[2])}-${pad(+d[1])}` !== today) continue;
    if (!["", "pendiente"].includes(norm(r["Realizado"] ?? "").trim())) continue;
    const get = (k: string) => (r[k] ?? "").replace(/\s+/g, " ").trim();
    const company = get("Empresa"), client = get("Cliente"), key = get("ID Reunión"), hour = get("Hora"), pilot = isPilotClient(client);
    if (!company) continue;
    if (pilot && isYes(r["Reconfirmada"]) && isReconfValid(movedTo.get(key), today, hour)) continue;
    out.push({ key, sdr: get("Responsable de la reunión"), time: hour || null, country: get("País") || null, company, contact: get("Contacto") || null, title: get("Cargo") || null, client, pilot });
  }
  return out.sort((a, b) => (parseHour(a.time) ?? 1440) - (parseHour(b.time) ?? 1440));
}

// ---------- correo ----------
const MN = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const DN = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
export const shortDay = (d: string) => `${DN[dow(d)]} ${+d.slice(8)} ${MN[+d.slice(5, 7) - 1]}`;
const esc = (s: string) => (s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
const hhmm = (t: string) => t.replace(/^0/, "");
export const MAIL_UNDATED = 5;

const list = (x: string[]) => (x.length > 1 ? `${x.slice(0, -1).join(", ")} y ${x[x.length - 1]}` : x[0] ?? "");
export function mailSubject(p: SdrPending): string {
  const first = p.today.find((x) => x.time), m = p.meetings?.length ?? 0, one = p.today.length === 1 ? p.today[0] : null;
  const parts: string[] = [];
  if (m) parts.push(n(m, "reunión por confirmar", "reuniones por confirmar"));
  if (one?.contact) parts.push(`${one.kind === "llamar" ? "llamar a" : "pendiente con"} ${one.contact}${first ? ` a las ${hhmm(first.time!)}` : ""}`);
  else if (p.today.length) parts.push(`${n(p.today.length, "compromiso", "compromisos")}${first ? ` (el primero a las ${hhmm(first.time!)})` : ""}`);
  if (parts.length) return `Hoy: ${list([...parts, ...(p.late.length ? [n(p.late.length, "vencido", "vencidos")] : [])])}`;
  if (p.late.length) return `Tienes ${n(p.late.length, "compromiso vencido", "compromisos vencidos")} de tus llamadas`;
  return `Quedaron ${n(p.undated.length, "compromiso", "compromisos")} sin fecha en tus llamadas`;
}

// ¿Vale la pena el correo? Si solo hay compromisos sin fecha ya avisados, no se repite.
export function worthSending(p: SdrPending, prevBusinessDay: string): boolean {
  return (p.meetings?.length ?? 0) + p.today.length + p.late.length > 0 || p.undated.some((x) => x.callDay >= prevBusinessDay);
}

const itemHtml = (p: Pending, tag: string, color: string, clientOf?: (line: string) => string | null) => {
  const client = clientOf?.(p.line);
  const said = p.said && !(p.day && p.time) && !/^(no definida|sin definir|sin fecha( ni hora)?( definidas?)?|no especificada)$/i.test(p.said) ? p.said : null;
  return `<tr><td style="padding:12px 0;border-top:1px solid #ececf2">
<div style="font-size:13px;font-weight:700;color:${color}">${esc(tag)}</div>
<div style="font-size:17px;font-weight:700;color:#1d1836;margin-top:2px">${esc(p.contact ?? "Contacto sin nombre")}</div>
<div style="font-size:14px;color:#5b5870">${esc([p.company, client].filter(Boolean).join(" · "))}</div>
<div style="font-size:15px;color:#1d1836;margin-top:4px;line-height:1.4">${esc(p.action)}</div>
<div style="font-size:13px;color:#5b5870;margin-top:3px;line-height:1.4">Llamada del ${shortDay(p.callDay)}${said ? ` · La nota dice: «${esc(said)}»` : ""}${p.note ? ` · ${esc(p.note)}` : ""}${p.otherAt ? ` · En HubSpot hay actividad posterior (${shortDay(chileDayKey(p.otherAt))})` : ""}</div>
</td></tr>`;
};

const meetingHtml = (m: DayMeeting) => {
  const abroad = m.time && m.country && norm(m.country) !== "chile" ? ` (hora de ${m.country})` : "";
  return `<tr><td style="padding:12px 0;border-top:1px solid #ececf2">
<div style="font-size:13px;font-weight:700;color:#185FA5">${esc(m.time ? `${hhmm(m.time)}${abroad}` : "Sin hora en la planilla")}</div>
<div style="font-size:17px;font-weight:700;color:#1d1836;margin-top:2px">${esc(m.contact ?? "Contacto sin nombre")}</div>
<div style="font-size:14px;color:#5b5870">${esc([m.title, m.company, m.client].filter(Boolean).join(" · "))}</div>${m.pilot ? `
<div style="font-size:13px;color:#5b5870;margin-top:3px;line-height:1.4">Al confirmarla, márcala en el Registro de reuniones.</div>` : ""}
</td></tr>`;
};

export function mailHtml(p: SdrPending, today: string, opts: { link: string; clientOf?: (line: string) => string | null; banner?: string }): string {
  const sec = (title: string, color: string, rows: string[], foot = "") => (rows.length ? `<h2 style="font-size:16px;color:${color};margin:24px 0 6px">${title}</h2><table role="presentation" width="100%" style="border-collapse:collapse">${rows.join("")}</table>${foot}` : "");
  const more = p.undated.length - MAIL_UNDATED;
  const mt = p.meetings ?? [];
  const lead = mt.length || p.today.length ? `Hoy tienes ${list([...(mt.length ? [n(mt.length, "reunión por confirmar", "reuniones por confirmar")] : []), ...(p.today.length ? [n(p.today.length, "compromiso", "compromisos")] : []), ...(p.late.length ? [n(p.late.length, p.today.length ? "vencido" : "compromiso vencido", p.today.length ? "vencidos" : "compromisos vencidos")] : [])])}.` : p.late.length ? `Hoy no tienes compromisos con fecha. ${p.late.length === 1 ? "Queda 1 vencido" : `Quedan ${p.late.length} vencidos`}.` : "Hoy no tienes compromisos con fecha.";
  return `<div style="font-family:Arial,Helvetica,sans-serif;color:#1d1836;max-width:560px;margin:0 auto;padding:4px">
${opts.banner ?? ""}<p style="font-size:15px;margin:0 0 4px;color:#5b5870">Hola ${esc(p.sdr.split(" ")[0])}, ${shortDay(today)}</p>
<h1 style="font-size:20px;line-height:1.3;color:#251762;margin:0">${esc(lead)}</h1>
${sec("Reuniones de hoy por confirmar", "#185FA5", mt.map(meetingHtml), mt.some((m) => !m.pilot) ? `<p style="font-size:13px;color:#5b5870;margin:8px 0 0;line-height:1.4">Son las que siguen en «Pendiente» en la planilla de reuniones. Si ya la confirmaste, no tienes que hacer nada: la planilla no guarda ese dato${mt.some((m) => m.pilot) ? ", salvo en las que dicen márcala" : ""}.</p>` : "")}
${sec(mt.length ? "Compromisos de hoy" : "Hoy", "#0f766e", p.today.map((x) => itemHtml(x, x.time ? hhmm(x.time) : "Sin hora fija", "#0f766e", opts.clientOf)))}
${sec("Vencidos, sin una llamada posterior", "#b42318", p.late.map((x) => itemHtml(x, `Era el ${shortDay(x.day!)}${x.time ? ` a las ${hhmm(x.time)}` : ""}`, "#b42318", opts.clientOf)))}
${sec(`Sin fecha exacta (${p.undated.length})`, "#5b5870", p.undated.slice(0, MAIL_UNDATED).map((x) => itemHtml(x, "Ponle fecha", "#5b5870", opts.clientOf)), more > 0 ? `<p style="font-size:14px;color:#5b5870;margin:8px 0 0">Y ${more} más en tu Dashboard.</p>` : "")}
<p style="margin:24px 0"><a href="${opts.link}" style="display:inline-block;background:#251762;color:#fff;text-decoration:none;padding:13px 20px;border-radius:8px;font-size:15px;font-weight:700">Ver en Mi día</a></p>
<p style="font-size:12px;color:#77748a;line-height:1.5">${mt.length ? "Los compromisos salen" : "Sale"} de los «Próximos pasos» que Allo anota en tus llamadas, así que puede tener errores: ante la duda, revisa la llamada. Un compromiso sale de la lista cuando vuelves a llamar, agendas la reunión o completas o reprogramas su tarea en HubSpot. Las horas van como quedaron en la nota; en llamadas a otro país, confirma si es hora local.</p>
</div>`;
}
