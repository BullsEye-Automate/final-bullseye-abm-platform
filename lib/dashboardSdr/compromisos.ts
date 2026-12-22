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
const clean = (s: string) => s.replace(/\*\*/g, "").replace(/[^\s@,;()]+@[^\s@,;()]+\.[a-z]+/gi, "su correo").replace(/\+?\d[\d .-]{7,}\d(?![-/\d])/g, (x) => (/^\d{4}-\d{2}-\d{2}|^\d{1,2}-\d{1,2}-\d{4}/.test(x.trim()) ? x : "su número")).replace(/\b(correo|mail|email|e-mail)( electr[oó]nico)? a su correo\b/gi, "$1$2").replace(/\s+/g, " ").trim();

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
  if (!isCall && !isConfirmMsg && (/invitacion|\bcita\b|videoconferencia|\bagendar\b|\breserv/.test(a) || /^(realizar|tener|hacer|reunion|coordinar|asistir)\b.*(reunion|demo|sesion)|^(reunion|reunirse|reunirte|juntarse|conectarse)\b/.test(a))) return "reunion";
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
export const MAIL_LATE = 5;      // vencidos en el correo; el resto, en Mi día

const list = (x: string[]) => (x.length > 1 ? `${x.slice(0, -1).join(", ")} y ${x[x.length - 1]}` : x[0] ?? "");
// «1 reunión por confirmar», «2 llamadas», «1 pendiente»
const todayParts = (p: SdrPending): string[] => {
  const m = p.meetings?.length ?? 0, calls = p.today.filter((x) => x.kind === "llamar").length, rest = p.today.length - calls;
  return [...(m ? [n(m, "reunión por confirmar", "reuniones por confirmar")] : []), ...(calls ? [n(calls, "llamada", "llamadas")] : []), ...(rest ? [n(rest, "pendiente", "pendientes")] : [])];
};
const lateText = (k: number) => n(k, "vencido", "vencidos");
export function mailSubject(p: SdrPending): string {
  const one = p.today.length === 1 && !p.meetings?.length ? p.today[0] : null;
  const parts = one?.contact ? [`${one.kind === "llamar" ? "llamar a" : "pendiente con"} ${one.contact}${one.time ? ` a las ${hhmm(one.time)}` : ""}`] : todayParts(p);
  if (parts.length) return `Hoy: ${list([...parts, ...(p.late.length ? [lateText(p.late.length)] : [])])}`;
  if (p.late.length) return `Tienes ${n(p.late.length, "compromiso vencido", "compromisos vencidos")} de tus llamadas`;
  return `Quedaron ${n(p.undated.length, "compromiso", "compromisos")} sin fecha en tus llamadas`;
}

// ¿Vale la pena el correo? Si solo hay compromisos sin fecha ya avisados, no se repite.
export function worthSending(p: SdrPending, prevBusinessDay: string): boolean {
  return (p.meetings?.length ?? 0) + p.today.length + p.late.length > 0 || p.undated.some((x) => x.callDay >= prevBusinessDay);
}

// Para ordenar el día: la hora de la planilla es la del país de la reunión. Solo
// ordena; en el correo la hora va tal como está, con su país al lado.
const ZONES: Record<string, string> = { peru: "America/Lima", colombia: "America/Bogota", ecuador: "America/Guayaquil", panama: "America/Panama", mexico: "America/Mexico_City", argentina: "America/Argentina/Buenos_Aires", bolivia: "America/La_Paz", "costa rica": "America/Costa_Rica", guatemala: "America/Guatemala", "el salvador": "America/El_Salvador", "republica dominicana": "America/Santo_Domingo" };
const zoneMin = (day: string, tz: string) => {
  const at = new Date(`${day}T15:00:00Z`), f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);
  return +f.slice(0, 2) * 60 + +f.slice(3, 5);
};
const chileMin = (time: string | null, country: string | null, day: string): number => {
  const m = parseHour(time), tz = ZONES[norm(country ?? "").trim()];
  return m === null ? 1e6 : tz ? m + zoneMin(day, "America/Santiago") - zoneMin(day, tz) : m;
};

// Reuniones que aún no empiezan (nowMin = minutos del día en Chile). Sin hora: se quedan.
export const notStarted = (m: DayMeeting, today: string, nowMin: number) => chileMin(m.time, m.country, today) >= nowMin;

// «Llamar a Ana» no agrega nada a «Llamar»; «Llamar para confirmar el correo» sí
const plainCall = (a: string) => /^([a-z]+ )?(volver a |volvera a |re)?llamar(le)?( a [a-z]+( [a-z]+){0,3})?$/.test(norm(a)) && !/ para | por | con | cuando | si /.test(norm(a));

// Colores del portal (tailwind.config.ts). Los fondos oscuros van también como
// degradado: Gmail en modo oscuro invierte los colores planos, no las imágenes.
const C = { deep: "#251762", accent: "#62E0D8", canvas: "#F4F2FB", ink: "#1A1733", muted: "#6B6884", line: "#E5E2F0", brand: "#3D2878", tint: "#EEEDFE", ok: "#0F6E56", okBg: "#E1F5EE", bad: "#993C1D", badBg: "#FAECE7" };
const solid = (c: string) => `background-color:${c};background-image:linear-gradient(${c},${c})`;
// Allo a veces deja el nombre en minúsculas: «Blanca jaramillo» → «Blanca Jaramillo»
const nameCase = (s: string | null) => (s ? s.split(" ").map((w) => (/^(de|del|la|las|los|y|e|da|do|dos|van|von)$/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(" ") : "Contacto sin nombre");
type Row = { big: string; small?: string; name: string; org: string; todo: string; extra?: string; fg: string; bg: string; cls: string };
const rowHtml = (r: Row) => `<tr><td width="76" valign="top" style="padding:10px 0;width:76px;vertical-align:top"><table role="presentation" width="76" cellpadding="0" cellspacing="0" style="width:76px;border-collapse:separate;border-spacing:0"><tr><td class="${r.cls}" align="center" bgcolor="${r.bg}" style="background:${r.bg};color:${r.fg};border-radius:8px;padding:9px 4px;text-align:center;font-size:${r.big.length > 6 ? 14 : 18}px;line-height:1.2;font-weight:700">${esc(r.big)}${r.small ? `<div style="font-size:12px;font-weight:400;line-height:1.25;padding-top:2px">${esc(r.small)}</div>` : ""}</td></tr></table></td>
<td valign="top" style="padding:10px 0 10px 14px;line-height:1.35;vertical-align:top"><div class="k" style="font-size:16px;font-weight:700;color:${C.ink}">${esc(r.name)}</div>${r.org ? `<div class="m" style="font-size:14px;color:${C.muted}">${esc(r.org)}</div>` : ""}<div class="t-${r.cls}" style="font-size:14px;font-weight:700;color:${r.fg};padding-top:2px">${esc(r.todo)}</div>${r.extra ? `<div class="m" style="font-size:13px;color:${C.muted}">${esc(r.extra)}</div>` : ""}</td></tr>`;

const meetingRow = (m: DayMeeting): Row => ({
  big: m.time ? hhmm(m.time) : "Sin hora", small: m.time && m.country && norm(m.country) !== "chile" ? `hora de ${m.country}` : undefined,
  name: nameCase(m.contact), org: [m.company, m.client].filter(Boolean).join(" · "),
  todo: m.pilot ? "Confirmar reunión y marcarla en el Registro" : "Confirmar reunión", fg: C.ok, bg: C.okBg, cls: "ok",
});
const undatedRow = (p: Pending, clientOf?: (line: string) => string | null): Row => ({
  ...commitRow({ ...p, day: p.callDay, time: null }, false, clientOf), big: "Sin fecha", small: undefined,
  extra: `Llamada del ${shortDay(p.callDay)}${p.said ? ` · La nota dice: «${p.said}»` : ""}`,
});
const commitRow = (p: Pending, late: boolean, clientOf?: (line: string) => string | null): Row => {
  const call = p.kind === "llamar" && plainCall(p.action), d = p.day!, abroad = p.time && /^\+?\d/.test(p.phone) && !/^\+?56/.test(p.phone);
  return {
    big: late ? `${+d.slice(8)} ${MN[+d.slice(5, 7) - 1]}` : p.time ? hhmm(p.time) : "Hoy",
    small: late ? DN[dow(d)] : p.time ? (abroad ? "según la nota" : undefined) : "sin hora",
    name: nameCase(p.contact), org: [p.company, clientOf?.(p.line)].filter(Boolean).join(" · "),
    todo: call ? "Llamar" : p.action, extra: p.otherAt ? "Hay actividad posterior en HubSpot: revisa si ya quedó" : undefined,
    fg: late ? C.bad : C.brand, bg: late ? C.badBg : C.tint, cls: late ? "bad" : "call",
  };
};

// Quién confirmó el correo del día: primero quienes faltan (por nombre), luego
// quienes confirmaron, por hora.
export type ReceiptRow = { name: string; email: string; at: string | null };
export function receiptRows(sent: string[], got: Map<string, string>, nameOf: (email: string) => string | null): ReceiptRow[] {
  return [...new Set(sent)].map((email) => ({ email, name: nameOf(email) ?? email, at: got.get(email) ?? null }))
    .sort((a, b) => (a.at && b.at ? a.at.localeCompare(b.at) : Number(!!a.at) - Number(!!b.at)) || a.name.localeCompare(b.name, "es"));
}

export type MailOpts = { receipt?: string; link: string; logo?: string; clientOf?: (line: string) => string | null; banner?: string; full?: boolean }; // full = quien no tiene Mi día: todo en el correo, sin botón
export function mailBody(p: SdrPending, today: string, opts: MailOpts): string {
  const mt = p.meetings ?? [], parts = todayParts(p), late = opts.full ? p.late : p.late.slice(0, MAIL_LATE), more = p.late.length - late.length, u = p.undated.length;
  const rows = [
    ...mt.map((m) => ({ at: chileMin(m.time, m.country, today), r: meetingRow(m) })),
    ...p.today.map((x) => ({ at: x.time ? parseHour(x.time)! : 1e6, r: commitRow(x, false, opts.clientOf) })),
  ].sort((a, b) => a.at - b.at).map((x) => x.r);
  const title = parts.length ? `Hoy tienes ${list(parts)}` : p.late.length ? `Tienes ${n(p.late.length, "compromiso vencido", "compromisos vencidos")}` : `Tienes ${n(u, "compromiso", "compromisos")} sin fecha`;
  const sec = (label: string, rs: Row[], foot = "") => (rs.length ? `<tr><td style="padding:18px 20px 0"><div class="k" style="font-size:15px;font-weight:700;color:${C.ink};border-bottom:1px solid ${C.line};padding-bottom:6px">${label}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;border-spacing:0">${rs.map(rowHtml).join("")}</table>${foot}</td></tr>` : "");
  const btn = `<a href="${opts.link}" style="display:inline-block;${solid(C.deep)};color:#ffffff;text-decoration:none;padding:12px 18px;border-radius:8px;font-size:15px;font-weight:700">${u > 1 ? `Ver los ${u} en Mi día` : "Ver en Mi día"}</a>`;
  const foot = [
    mt.some((m) => !m.pilot) ? `Las reuniones por confirmar son las que siguen en «Pendiente» en la planilla, que no indica si ya se confirmaron${mt.some((m) => m.pilot) ? " (salvo Simplex)" : ""}.` : "",
    p.today.length + p.late.length + u ? "Los compromisos salen de las notas de Allo y pueden tener errores: ante la duda, revisa la llamada." : "",
  ].filter(Boolean).join(" ");
  return `<div style="max-width:560px;margin:0 auto"><table role="presentation" class="card" width="100%" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="width:100%;border-spacing:0;background:#ffffff;border-radius:12px;font-family:Outfit,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<tr><td bgcolor="${C.deep}" style="${solid(C.deep)};padding:8px 20px;border-bottom:4px solid ${C.accent};border-radius:12px 12px 0 0"><img src="${opts.logo ?? ""}" width="130" height="39" alt="BullsEye" style="display:block;width:130px;height:39px;border:0;color:#ffffff;font-size:20px;font-weight:700"></td></tr>
<tr><td style="padding:20px 20px 0">${opts.banner ?? ""}<div class="m" style="font-size:14px;color:${C.muted}">Hola ${esc(p.sdr.split(" ")[0])}, ${shortDay(today)}</div><div class="k" role="heading" aria-level="1" style="font-size:22px;line-height:1.25;font-weight:700;color:${C.deep};padding-top:2px">${esc(title)}</div></td></tr>
${sec("Hoy", rows)}${sec("Vencidos", late.map((x) => commitRow(x, true, opts.clientOf)), more > 0 ? `<div class="m" style="font-size:14px;color:${C.muted}">Y ${more} más en Mi día.</div>` : "")}
${opts.full ? sec("Sin fecha exacta", p.undated.map((x) => undatedRow(x, opts.clientOf))) : `<tr><td style="padding:16px 20px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;border-spacing:0"><tr><td class="box" bgcolor="${C.canvas}" style="background:${C.canvas};border-radius:10px;padding:16px">${u ? `<div class="k" style="font-size:15px;color:${C.ink};padding-bottom:12px"><b>${u}</b> ${u === 1 ? "compromiso quedó" : "compromisos quedaron"} sin fecha exacta.</div>` : ""}${btn}</td></tr></table></td></tr>`}
${opts.receipt ? `<tr><td style="padding:16px 20px 0"><a href="${opts.receipt}" style="display:inline-block;${solid(C.accent)};color:${C.deep};text-decoration:none;padding:12px 22px;border-radius:8px;font-size:15px;font-weight:700">Recibido</a><div class="m" style="font-size:13px;color:${C.muted};padding-top:6px">Se abre el portal y confirmas ahí con un clic.</div></td></tr>` : ""}
<tr><td class="m" style="padding:14px 20px 20px;font-size:12px;line-height:1.45;color:${C.muted}">${foot}</td></tr>
</table></div>`;
}

// Documento completo. Gmail aplica su propio modo oscuro; el <style> es para
// los que respetan el del correo (Apple Mail, Outlook en Mac).
export const MAIL_DARK = `body,.bg{background:#14102B!important}.card{background:#1E1839!important}.k{color:#F4F2FB!important;border-color:#3A3260!important}.m{color:#B9B4CC!important}.box{background:#2A2350!important}.ok{background:#123F36!important;color:#A5EBD6!important}.t-ok{color:#8FE3CB!important}.call{background:#372C6B!important;color:#DAD6FF!important}.t-call{color:#C9C3FF!important}.bad{background:#4C2418!important;color:#FFC9B5!important}.t-bad{color:#FFB59B!important}`;
export function mailHtml(p: SdrPending, today: string, opts: MailOpts): string {
  const peek = [...(p.meetings ?? []).map((m) => m.contact), ...p.today.map((x) => x.contact), ...p.late.map((x) => x.contact)].filter((x): x is string => !!x).slice(0, 4).join(", ");
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${esc(mailSubject(p))}</title><style>@media (prefers-color-scheme:dark){${MAIL_DARK}}</style></head>
<body style="margin:0;padding:0;background:${C.canvas}"><div style="display:none;max-height:0;overflow:hidden">${esc(peek)}</div><table role="presentation" class="bg" width="100%" cellpadding="0" cellspacing="0" bgcolor="${C.canvas}" style="width:100%;background:${C.canvas}"><tr><td align="center" style="padding:16px 8px;text-align:left">${mailBody(p, today, opts)}</td></tr></table></body></html>`;
}
