import { compactName } from "@/lib/academiaSdr/catalog";
import { emailHtml, emailSubject, dateLabel, horaLabel, linkedinUrl, whatsappText, type MeetingData } from "@/lib/formularioReunion/compose";
import type { SummaryAi } from "@/lib/formularioReunion/summary";

// Envío de reuniones agendadas a los clientes (22-dic-2026, pedido de Ingri:
// Robin las mandaba a mano y sale de vacaciones). Reglas puras, sin red.
// Los destinatarios y asuntos son los que Robin dejó por correo el 22-dic-2026:
// un cliente que no está en DESTINOS nunca recibe nada.
// Ver CLAUDE.md → "Envío de reuniones a clientes".

export type Destino = {
  id: string;
  nombre: string;          // como se muestra en el panel
  alias: string[];         // "Cliente" de la planilla, compactado (compactName)
  canal: "correo" | "whatsapp";
  para: string[];
  copia: string[];
  saludo: string;
  asunto: (d: MeetingData, ai: SummaryAi | null) => string;
  pideRut?: boolean;       // suma razón social y RUT de la empresa agendada
  muestraSdr?: boolean;    // suma quién agendó
  revisarEmpresa?: { patron: RegExp; motivo: string };
};

const ROBIN = "rarredondo@bullseye-abm.com";
const JOSE = "jalvarez@bullseye-abm.com";
const nisum = (u: string) => `${u}@nisum.com`;
const empresaDe = (d: MeetingData, ai: SummaryAi | null) => ai?.empresa || d.empresa;
const estandar = (cliente: string) => (d: MeetingData, ai: SummaryAi | null) => emailSubject({ ...d, cliente }, ai);
const estrategica = (cliente: string) => (d: MeetingData, ai: SummaryAi | null) => `Reunión (Cuenta Estratégica) ${empresaDe(d, ai)} <> ${cliente} - BullsEye`;

export const DESTINOS: Destino[] = [
  {
    id: "td-synnex", nombre: "TD Synnex", alias: ["tdsynnex"], canal: "correo",
    para: ["benjamin.herrera@tdsynnex.com"], copia: ["daniel.lagarini@tdsynnex.com", ROBIN],
    saludo: "Hola Benjamin ¿Cómo estás?", asunto: estandar("TD Synnex"),
  },
  {
    id: "noventiq", nombre: "Noventiq", alias: ["noventiq"], canal: "correo",
    para: ["lina.alba@noventiq.com"], copia: ["jesus.beltran@noventiq.com", ROBIN],
    saludo: "Hola Lina ¿Cómo estás?", asunto: estandar("Noventiq"), pideRut: true,
  },
  {
    id: "sr-soluciones", nombre: "SR Soluciones", alias: ["srsoluciones", "srsolucionesdigitales"], canal: "correo",
    para: ["Juan.calfunao@sr-consultores.com"], copia: ["ricardo.aracena@sr-consultores.com", ROBIN],
    saludo: "Hola Juan Carlos ¿Cómo estás?", asunto: estandar("SR Soluciones"),
  },
  {
    id: "gtalent", nombre: "GTalent", alias: ["gtalent"], canal: "whatsapp",
    para: [], copia: [], saludo: "", asunto: estandar("GTalent"), muestraSdr: true,
  },
  {
    id: "nisum-chile", nombre: "Nisum Chile", alias: ["nisum", "nisumchile"], canal: "correo",
    para: [nisum("clow")], copia: [nisum("ipedrozo"), nisum("czamora"), nisum("smartinez"), nisum("gaguirre"), ROBIN],
    saludo: "Hola Carolina ¿Cómo estás?", asunto: estrategica("Nisum Chile"),
    // Nisum pidió en octubre no recibir cajas ni cooperativas
    revisarEmpresa: { patron: /\b(caja|cooperativa|coop\w*)\b/i, motivo: "Nisum pidió no recibir cajas ni cooperativas" },
  },
  {
    id: "nisum-peru", nombre: "Nisum Perú", alias: ["nisumperu"], canal: "correo",
    para: [nisum("imigone")], copia: [nisum("ipedrozo"), nisum("mbecerra"), nisum("gaguirre"), nisum("czamora"), JOSE, ROBIN],
    saludo: "Hola ¿Cómo estás?", asunto: estrategica("Nisum Perú"),
  },
  {
    id: "nisum-colombia", nombre: "Nisum Colombia", alias: ["nisumcolombia"], canal: "correo",
    para: [nisum("afonnegra"), nisum("ipedrozo"), nisum("czamora"), nisum("tcaviedes"), nisum("gaguirre"), JOSE, ROBIN], copia: [],
    saludo: "Hola a todos ¿Cómo están?", asunto: estrategica("Nisum Colombia"),
  },
  {
    id: "ki", nombre: "KI Technologies", alias: ["ki", "kitechnologies"], canal: "correo",
    para: ["aespinosa@kitechnologies.com", nisum("ipedrozo"), nisum("czamora"), nisum("gaguirre"), "rsionchez@kitechnologies.com", JOSE, ROBIN], copia: [],
    saludo: "Hola a todos ¿Cómo están?", asunto: (d, ai) => `Reunión ${empresaDe(d, ai)} <> KI - BullsEye`,
  },
];

export function destinoDe(cliente: string): Destino | null {
  const k = compactName(cliente);
  return k ? DESTINOS.find((d) => d.alias.includes(k)) ?? null : null;
}

// ---------- fila de la planilla ----------
export type Fila = Record<string, string>;
export type Reunion = MeetingData & {
  id: string;            // «ID Reunión»: el mismo aunque la reunión se mueva
  fecha: string;         // AAAA-MM-DD ("" si no se entiende)
  estado: string;        // Realizado
  sdr: string;
  origen: string;
  industria: string;
  comentario: string;
  agendada: string;      // AAAA-MM-DD
};

const txt = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();

export function fechaIso(v: string): string {
  const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(txt(v));
  const iso = m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : /^\d{4}-\d{2}-\d{2}$/.test(txt(v)) ? txt(v) : "";
  if (!iso) return "";
  const d = new Date(`${iso}T12:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : "";
}
export function horaHM(v: string): string {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(txt(v));
  return m && +m[1] < 24 && +m[2] < 60 ? `${m[1].padStart(2, "0")}:${m[2]}` : "";
}

// «+56 9 9640 7895» queda en la planilla como fórmula y se ve «#ERROR!», y
// «+56-9-…» como una resta negativa: en esos casos vale lo que se escribió
// (la fórmula). Si no queda un teléfono creíble, va vacío: nunca se inventa.
export function telefonoReal(valor: string, formula?: string): string {
  const v = txt(valor), roto = /^#/.test(v) || /^-/.test(v);
  const s = (roto ? txt(formula) : v).replace(/^[='"]+/, "").trim();
  const n = s.replace(/\D/g, "").length;
  return /^\+?[\d\s().-]+$/.test(s) && n >= 8 && n <= 15 ? s : "";
}
const linkedinReal = (v: string) => (/linkedin\.com\/\S+/i.test(txt(v)) && !/\s/.test(txt(v)) ? linkedinUrl(txt(v)) : "");
const correoReal = (v: string) => (/^[^\s@<>,;]+@[^\s@<>,;]+\.[a-z]{2,}$/i.test(txt(v)) ? txt(v) : "");

export function leerFila(r: Fila, formulaTelefono?: string): Reunion {
  return {
    id: txt(r["ID Reunión"]),
    cliente: txt(r["Cliente"]), empresa: txt(r["Empresa"]), contacto: txt(r["Contacto"]), cargo: txt(r["Cargo"]),
    pais: txt(r["País"]), fecha: fechaIso(r["Fecha de la reunión"] ?? ""), hora: horaHM(r["Hora"] ?? ""),
    correo: correoReal(r["Correo"] ?? ""), telefono: telefonoReal(r["Teléfono"] ?? "", formulaTelefono),
    linkedin: linkedinReal(r["URL Linkedin"] ?? ""),
    estado: txt(r["Realizado"]) || "Pendiente", sdr: txt(r["Responsable de la reunión"]), origen: txt(r["Origen"]),
    industria: txt(r["Industria"]), comentario: String(r["Comentario de la reunión"] ?? "").trim(),
    agendada: fechaIso(r["Fecha de agendamiento"] ?? ""),
  };
}

// ---------- qué toca con cada reunión ----------
export type Cuando = { fecha: string; hora: string };
export type Tipo = "nueva" | "reagendada";
export type Toca = { tipo: Tipo; antes: Cuando | null; dudaHora: boolean } | null;

// previa = lo último que se le informó al cliente (o lo que había en la
// planilla al encender el envío). Una reunión solo se informa mientras está
// Pendiente y a futuro: «Reagendar» significa que aún no hay fecha nueva.
export function queToca(m: Reunion, previa: Cuando | null, hoy: string): Toca {
  if (m.estado.toLowerCase() !== "pendiente") return null;
  if (m.fecha && m.fecha < hoy) return null;
  if (!previa) return { tipo: "nueva", antes: null, dudaHora: false };
  if (m.fecha !== previa.fecha) return { tipo: "reagendada", antes: previa, dudaHora: false };
  // Mismo día: al editar otra cosa la planilla a veces pierde la hora
  if (!m.hora || m.hora === previa.hora) return null;
  return { tipo: "reagendada", antes: previa, dudaHora: !previa.hora };
}

export const mismoContenido = (m: Reunion) => [m.cliente, m.empresa, m.contacto, m.cargo, m.pais, m.fecha, m.hora, m.correo, m.telefono, m.comentario].join("|");

// ---------- RUT ----------
export type Sociedad = { razon: string; rut: string };
export function rutValido(v: string): string | null {
  const s = v.replace(/[.\s]/g, "").toUpperCase().replace(/-/g, "");
  if (!/^\d{7,8}[\dK]$/.test(s)) return null;
  const n = s.slice(0, -1);
  let suma = 0, f = 2;
  for (const c of [...n].reverse()) { suma += +c * f; f = f === 7 ? 2 : f + 1; }
  const r = 11 - (suma % 11), dv = r === 11 ? "0" : r === 10 ? "K" : String(r);
  return dv === s.slice(-1) ? `${n.replace(/\B(?=(\d{3})+$)/g, ".")}-${dv}` : null;
}

// ---------- informe ----------
// El informe puede traer notas internas («El SDR no dejó información de la
// conversación»): esa viñeta se quita, y si está en otro párrafo se revisa.
const INTERNO = /\b(sdr|bullseye)\b|no (dej|registr|entreg|detall)\w* (informaci|comentario|detalle)|sin informaci[oó]n (de|del|sobre) (la conversaci|el contacto|contacto)/i;
export function informeLimpio(ai: SummaryAi | null, omitir: string[] = []): { ai: SummaryAi | null; interno: string[] } {
  if (!ai) return { ai: null, interno: [] };
  const vacio = { texto: "", fuentes: [] };
  const out: SummaryAi = {
    ...ai,
    lo_que_conto: omitir.includes("lo_que_conto") ? [] : (ai.lo_que_conto ?? []).filter((t) => !INTERNO.test(t)),
    sobre_empresa: omitir.includes("sobre_empresa") ? vacio : ai.sobre_empresa,
    contexto: omitir.includes("contexto") ? [] : ai.contexto ?? [],
    sobre_contacto: omitir.includes("sobre_contacto") ? vacio : ai.sobre_contacto,
    por_que_encaja: omitir.includes("por_que_encaja") ? "" : ai.por_que_encaja,
  };
  const interno = [out.sobre_empresa?.texto, ...out.contexto.map((c) => c.texto), out.sobre_contacto?.texto, out.por_que_encaja]
    .filter((t): t is string => !!t && INTERNO.test(t));
  return { ai: out, interno };
}

// ---------- revisión ----------
// falta = no se puede enviar hasta corregirlo · duda = se puede, si Ingri lo aprueba
export type Revision = { falta: string[]; duda: string[] };
export function revisar(o: {
  m: Reunion; destino: Destino; toca: NonNullable<Toca>; ai: SummaryAi | null; interno: string[];
  sociedad: Sociedad | null; nota?: string; hoy: string; otras: Reunion[];
}): Revision {
  const { m, destino, toca } = o, falta: string[] = [], duda: string[] = [];
  const campos: [string, string | undefined][] = [["la empresa", m.empresa], ["el contacto", m.contacto], ["el cargo", m.cargo], ["el país", m.pais], ["la fecha", m.fecha], ["la hora", m.hora]];
  for (const [n, v] of campos) if (!v) falta.push(`Falta ${n}`);
  if (!o.ai) falta.push("Falta el informe de la empresa");
  if (destino.pideRut && !o.sociedad) falta.push("Falta la razón social y el RUT de la empresa");
  if (m.fecha === o.hoy) duda.push("La reunión es hoy");
  if (!m.correo && !m.telefono) duda.push("No hay correo ni teléfono del contacto");
  else if (!m.correo) duda.push("No hay correo del contacto");
  if (o.interno.length) duda.push("El informe trae un comentario interno");
  // Robin agregaba la dirección a mano en las presenciales
  if (/presencial/i.test(m.comentario) && !o.nota) duda.push("Es presencial: agrega la dirección");
  if (toca.dudaHora) duda.push("La planilla no tenía la hora antes: confirma si es un cambio");
  if (destino.revisarEmpresa?.patron.test(`${m.empresa} ${o.ai?.empresa ?? ""}`)) duda.push(destino.revisarEmpresa.motivo);
  const doble = o.otras.find((x) => x.id !== m.id && destinoDe(x.cliente)?.id === destino.id && compactName(x.contacto) === compactName(m.contacto)
    && compactName(x.empresa) === compactName(m.empresa) && x.estado.toLowerCase() === "pendiente" && x.fecha >= o.hoy);
  if (toca.tipo === "nueva" && doble) duda.push(`Hay otra reunión pendiente con el mismo contacto (${dateLabel(doble.fecha)})`);
  return { falta, duda };
}

// ---------- mensaje ----------
export type Mensaje = { asunto: string; html: string; texto: string; para: string[]; copia: string[] };
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fechaHora = (c: Cuando) => [dateLabel(c.fecha, true), horaLabel(c.hora)].filter(Boolean).join(", ");

export function armarMensaje(o: { m: Reunion; destino: Destino; toca: NonNullable<Toca>; ai: SummaryAi | null; sociedad: Sociedad | null; nota?: string; firma: string }): Mensaje {
  const { m, destino, toca, ai } = o, movida = toca.tipo === "reagendada";
  const zona = m.pais && compactName(m.pais) !== "chile" ? ` (hora de ${m.pais})` : "";
  const asunto = destino.asunto(m, ai);
  const extra = [
    destino.pideRut && o.sociedad ? `🖥️ ${o.sociedad.razon}, RUT ${o.sociedad.rut}` : "",
    o.nota ? `📍 ${o.nota}` : "",
    destino.muestraSdr && m.sdr ? `🙋 SDR que agendó: ${m.sdr}` : "",
  ].filter(Boolean);
  const aviso = movida ? `Esta reunión con ${empresaDe(m, ai)} se reagenda para el ${fechaHora({ fecha: m.fecha, hora: m.hora ?? "" }).replace(/^./, (c) => c.toLowerCase())}${zona}. Te dejo la información actualizada.` : "";
  const T0 = "¡Nueva reunión agendada para", T1 = "¡Reunión reagendada para";
  // Los datos extra van al final de la ficha, antes del informe
  const conExtra = (cuerpo: string, corte: string, linea: (x: string) => string, sep: string) => {
    if (!extra.length) return cuerpo;
    const i = cuerpo.indexOf(corte), bloque = extra.map(linea).join(sep);
    return i < 0 ? `${cuerpo}${sep}${bloque}` : `${cuerpo.slice(0, i)}${sep}${bloque}${cuerpo.slice(i)}`;
  };
  let html = conExtra(emailHtml(m, ai), '\n<p style="margin:16px 0 4px">', (x) => `<div>${esc(x)}</div>`, "\n");
  let texto = conExtra(whatsappText(m, ai), "\n\n" + (ai?.lo_que_conto?.length ? "Lo que nos contó" : "Sobre la empresa"), (x) => x, "\n");
  if (movida) { html = html.replace(T0, T1); texto = texto.replace(T0, T1); }
  const parrafos = [destino.saludo, aviso].filter(Boolean).map((p) => `<p>${esc(p)}</p>`).join("\n");
  return {
    asunto: movida ? asunto.replace(/^Nueva reunión agendada/, "Reunión reagendada").replace(/^Reunión (?!reagendada)/, "Reunión reagendada ") : asunto,
    html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#222">\n${parrafos}\n${html}\n<p>Saludos.<br>${esc(o.firma)}</p>\n</div>`,
    texto: [aviso, texto].filter(Boolean).join("\n\n"),
    para: destino.para, copia: destino.copia,
  };
}
