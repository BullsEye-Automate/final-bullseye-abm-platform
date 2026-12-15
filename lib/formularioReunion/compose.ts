import type { SourcedText, SummaryAi } from "./summary";

// Arma el mensaje de una reunión agendada en dos versiones (dic-2026, pedido
// de BullsEye con el ejemplo de Caja Arequipa / Ki): WhatsApp (texto plano con
// emojis; las fuentes como link corto) y correo (asunto + HTML con las fuentes
// como links con el nombre del sitio). Sin Node: lo usa la página de
// Oportunidades → Resumen de reunión. El formulario de los SDR tiene su propia
// copia en content/formulario-reunion/bridge.js (mismo formato).

export type MeetingData = {
  cliente: string;
  empresa: string;
  pais: string;
  contacto: string;
  cargo: string;
  linkedin?: string;
  fecha: string; // "2026-12-18" o "18/12/2026"
  hora?: string; // "10:45"
  correo?: string;
  telefono?: string;
};

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const DAYS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

function dmy(fecha: string): { d: string; m: string; y: string } | null {
  const s = String(fecha || "").trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return { d: m[3], m: m[2], y: m[1] };
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) return { d: m[1].padStart(2, "0"), m: m[2].padStart(2, "0"), y: m[3] };
  return null;
}

export function dateLabel(fecha: string, weekday = false): string {
  const p = dmy(fecha);
  if (!p) return fecha || "-";
  const base = `${p.d}/${p.m}/${p.y}`;
  if (!weekday) return base;
  return `${DAYS[new Date(+p.y, +p.m - 1, +p.d).getDay()]} ${base}`;
}

export function horaLabel(h?: string): string {
  const s = String(h || "").trim();
  if (!s) return "";
  if (/[ap]\.?\s*m/i.test(s)) return s.toUpperCase();
  const p = s.split(":").map(Number);
  if (isNaN(p[0])) return s;
  const suf = p[0] < 12 ? "AM" : "PM";
  const h12 = p[0] > 12 ? p[0] - 12 : p[0] === 0 ? 12 : p[0];
  return `${String(h12).padStart(2, "0")}:${String(p[1] || 0).padStart(2, "0")} ${suf}`;
}

const isChile = (pais: string) => fold(pais) === "chile";

// Fecha y hora con la aclaración del país si no es Chile
function when(d: MeetingData, sep: string, weekday: boolean): string {
  let w = dateLabel(d.fecha, weekday);
  const h = horaLabel(d.hora);
  if (h) w += sep + h + (d.pais && !isChile(d.pais) ? ` (hora de ${d.pais})` : "");
  return w;
}

// Chile +56 9 XXXX XXXX · Perú +51 (9XX) XXX XXX · Colombia +57 (3XX) XXX XXXX
export function phoneLabel(t: string | undefined, pais: string): string {
  const raw = String(t || "").trim();
  let d = raw.replace(/\D/g, "");
  const c = fold(pais);
  if (/^9\d{8}$/.test(d) && c === "chile") d = "56" + d;
  if (/^9\d{8}$/.test(d) && c === "peru") d = "51" + d;
  if (/^3\d{9}$/.test(d) && c === "colombia") d = "57" + d;
  if (/^569\d{8}$/.test(d)) return `+56 9 ${d.slice(3, 7)} ${d.slice(7)}`;
  if (/^519\d{8}$/.test(d)) return `+51 (${d.slice(2, 5)}) ${d.slice(5, 8)} ${d.slice(8)}`;
  if (/^573\d{9}$/.test(d)) return `+57 (${d.slice(2, 5)}) ${d.slice(5, 8)} ${d.slice(8)}`;
  return raw;
}

export function linkedinUrl(url?: string): string {
  let u = String(url || "").trim();
  if (!u) return "";
  if (!/^https?:\/\//i.test(u)) u = "https://" + u.replace(/^\/+/, "");
  return u.split(/[?#]/)[0].replace(/\/+$/, "");
}

const shortUrl = (u: string) => u.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/+$/, "");
// "https://www.elbuho.pe/?p=1" → "elbuho"
export function siteName(u: string): string {
  const host = shortUrl(u).split("/")[0].toLowerCase();
  const parts = host.split(".");
  const generic = new Set(["com", "pe", "cl", "co", "mx", "ar", "org", "net", "gob", "gov", "edu", "es", "io", "news"]);
  while (parts.length > 1 && generic.has(parts[parts.length - 1])) parts.pop();
  return parts[parts.length - 1] || host;
}

export function emailSubject(d: MeetingData, ai?: Partial<SummaryAi> | null): string {
  const who = [d.cliente, ai?.empresa || d.empresa].filter((x) => x && String(x).trim()).join(" / ");
  return `Nueva reunión agendada: ${who} – ${when(d, ", ", true)}`;
}

function wspSourced(t: SourcedText | undefined): string {
  if (!t?.texto) return "";
  return t.texto + (t.fuentes?.length ? ` (${t.fuentes.map(shortUrl).join(" · ")})` : "");
}

// Título de lo que el SDR averiguó en el contacto: «Lo que nos contó Juan».
export function talkTitle(d: MeetingData, ai?: Partial<SummaryAi> | null): string {
  const first = String(ai?.contacto || d.contacto || "").trim().split(/\s+/)[0];
  return first ? `Lo que nos contó ${first}` : "Lo que nos contó el contacto";
}

export function whatsappText(d: MeetingData, ai?: SummaryAi | null, comentario?: string): string {
  const L: string[] = [`🎯 ¡Nueva reunión agendada para ${d.cliente || "el cliente"}!`, ""];
  L.push(`🏢 Empresa: ${ai?.empresa || d.empresa || "-"}`);
  L.push(`🌎 País: ${d.pais || "-"}`);
  L.push(`👤 Contacto: ${ai?.contacto || d.contacto || "-"}`);
  L.push(`💼 Cargo: ${ai?.cargo || d.cargo || "-"}`);
  const li = linkedinUrl(d.linkedin);
  if (li) L.push(`🔗 LinkedIn: ${li}`);
  L.push(`📅 Fecha: ${when(d, " — ", false)}`);
  if (d.correo?.trim()) L.push(`✉️ ${d.correo.trim()}`);
  if (d.telefono?.trim()) L.push(`📞 ${phoneLabel(d.telefono, d.pais)}`);
  if (!ai) {
    if (comentario?.trim()) L.push("", "Comentario", comentario.trim());
    return L.join("\n");
  }
  if (ai.lo_que_conto?.length) {
    L.push("", talkTitle(d, ai));
    for (const t of ai.lo_que_conto) L.push(`• ${t}`);
  }
  const emp = wspSourced(ai.sobre_empresa);
  if (emp) L.push("", "Sobre la empresa", emp);
  if (ai.contexto?.length) {
    L.push("", ai.contexto_titulo || "Contexto de la cuenta");
    for (const b of ai.contexto) L.push(`• ${wspSourced(b)}`);
  }
  const ct = wspSourced(ai.sobre_contacto);
  if (ct) L.push("", "Sobre el contacto", ct);
  if (ai.por_que_encaja) L.push("", `Por qué encaja con ${d.cliente || "el cliente"}`, ai.por_que_encaja);
  return L.join("\n");
}

const esc = (s: string) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const link = (u: string, text: string) => `<a href="${esc(u)}">${esc(text)}</a>`;

function htmlSourced(t: SourcedText | undefined): string {
  if (!t?.texto) return "";
  const src = (t.fuentes ?? []).map((u) => link(u, siteName(u))).join(" ");
  return esc(t.texto) + (src ? ` ${src}` : "");
}

export function emailHtml(d: MeetingData, ai?: SummaryAi | null, comentario?: string): string {
  const H: string[] = [];
  const line = (emoji: string, label: string, value: string) =>
    H.push(`<div>${emoji} ${label ? `<b>${esc(label)}:</b> ` : ""}${value}</div>`);
  H.push(`<p><b>🎯 ¡Nueva reunión agendada para ${esc(d.cliente || "el cliente")}!</b></p>`);
  line("🏢", "Empresa", esc(ai?.empresa || d.empresa || "-"));
  line("🌎", "País", esc(d.pais || "-"));
  line("👤", "Contacto", esc(ai?.contacto || d.contacto || "-"));
  line("💼", "Cargo", esc(ai?.cargo || d.cargo || "-"));
  const li = linkedinUrl(d.linkedin);
  if (li) line("🔗", "LinkedIn", link(li, "Ver perfil"));
  line("📅", "Fecha", esc(when(d, " — ", false)));
  if (d.correo?.trim()) line("✉️", "", link(`mailto:${d.correo.trim()}`, d.correo.trim()));
  if (d.telefono?.trim()) line("📞", "", esc(phoneLabel(d.telefono, d.pais)));
  const title = (t: string) => H.push(`<p style="margin:16px 0 4px"><b>${esc(t)}</b></p>`);
  if (!ai) {
    if (comentario?.trim()) { title("Comentario"); H.push(`<p style="margin:0">${esc(comentario.trim())}</p>`); }
    return H.join("\n");
  }
  if (ai.lo_que_conto?.length) {
    title(talkTitle(d, ai));
    H.push(`<ul style="margin:0;padding-left:20px">${ai.lo_que_conto.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`);
  }
  const emp = htmlSourced(ai.sobre_empresa);
  if (emp) { title("Sobre la empresa"); H.push(`<p style="margin:0">${emp}</p>`); }
  if (ai.contexto?.length) {
    title(ai.contexto_titulo || "Contexto de la cuenta");
    H.push(`<ul style="margin:0;padding-left:20px">${ai.contexto.map((b) => `<li>${htmlSourced(b)}</li>`).join("")}</ul>`);
  }
  const ct = htmlSourced(ai.sobre_contacto);
  if (ct) { title("Sobre el contacto"); H.push(`<p style="margin:0">${ct}</p>`); }
  if (ai.por_que_encaja) { title(`Por qué encaja con ${d.cliente || "el cliente"}`); H.push(`<p style="margin:0">${esc(ai.por_que_encaja)}</p>`); }
  return H.join("\n");
}
