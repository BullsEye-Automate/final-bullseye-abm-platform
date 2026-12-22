import { G, CO_G, CO_DEFS, CO_ORDER, CT_DEFS, CT_G, CT_ORDER, PAUSA, PEND, POS, REJ, MIN_N } from "./dictionaries";
import { SCORE_CARD_CATEGORIES } from "../callScoreCard";
import {
  type Model, esc, by, cnt, sum, div, P, N, F1, USD, dmy, addDays,
  seg, segCo, barrier, objectionPattern, insights, learnings, recsBE, recsCli, CHANNELS, inBucket,
} from "./engine";

// Pulso ABM — render de las secciones (§1 a §34 y A1 a A4) como HTML.
// Port del render() del prototipo: mismos textos, misma lógica y mismas
// clases (con prefijo ra- en el CSS del módulo, ver components/radar/radar.css,
// donde todo vive bajo .ra-root). Todo dato que viene de HubSpot pasa por
// esc() antes de entrar al HTML.


/* ---------- estructura del informe ---------- */

// Estado de la reunión como lo usa la planilla: "Reprogramada" interno se muestra como "Reagendar" (pedido de BullsEye)
const mtStLabel = (st: string): string => (st === "Reprogramada" ? "Reagendar" : st);
export type Part = [string, string, [number | string, string, string][]];
export const PARTS: Part[] = [
  ["I", "Visión ejecutiva", [[1, "resumen", "Resumen ejecutivo"], [2, "health", "KPIs principales"], [3, "kpis", "Contexto operativo"]]],
  ["II", "Cuentas objetivo", [[4, "cobertura", "Cobertura de cuentas"], [5, "wishlist", "Wishlist y propuestas de BullsEye"]]],
  ["III", "Avance en cuentas", [[6, "funnel", "Funnel ABM"], [7, "profundidad", "Profundidad ABM"], [8, "est-emp", "Estados de empresas"], [9, "est-ct", "Estados de contactos"], [10, "contactab", "Contactabilidad"], [11, "conv", "Conversaciones"], [12, "seguimientos", "Seguimientos"]]],
  ["IV", "Reuniones", [[13, "reuniones", "Reuniones agendadas vs realizadas"], [14, "reuniones-detalle", "Detalle de reuniones"]]],
  ["V", "Feedback", [[15, "feedback-form", "Completar feedback"], [16, "feedback", "Feedback del cliente"], [17, "calidad", "Calidad de reuniones"]]],
  ["VI", "Peitho", [["P", "peitho", "Peitho · feedback automático de reuniones"]]],
  ["VII", "Voz del mercado", [["V", "voz-llamadas", "Lo que dicen los prospectos en las llamadas"], [18, "objeciones", "Objeciones"], [19, "senales", "Señales de interés"]]], // Score SDR, descartadas y ajuste al ICP se quitaron (pedido de BullsEye 2-dic-2026)
  ["VIII", "ICP del proyecto", [[23, "icp-vigente", "ICP y buyer persona vigentes"], [24, "icp-trabajo", "Lo que estamos trabajando"]]],
  ["IX", "Segmentos", [[25, "rol", "Análisis por rol"], [26, "industria", "Análisis por industria"], [27, "pais", "Análisis por país"], [28, "sdr", "Análisis por SDR"]]],
  ["X", "Recomendaciones", [[29, "rec-be", "Recomendaciones BullsEye"], [30, "rec-cli", "Recomendaciones para el cliente"]]],
  ["XI", "Inteligencia (KAM)", [["K", "kam-insights", "Insights de feedback y Peitho · conversaciones con el cliente"], [31, "inteligencia", "Inteligencia comercial"], [32, "aprendizajes", "Lo que aprendimos del mercado"], [33, "oportunidades", "Oportunidades detectadas"]]],
  ["XII", "Tablas maestras", [[34, "tm-emp", "Tabla maestra de empresas"], [35, "tm-ct", "Tabla maestra de contactos"]]],
  ["A", "Anexo · Validación de datos", [["A1", "datos-prop", "Propiedades y mapeo HubSpot"], ["A2", "datos-metr", "Qué se puede calcular"], ["A3", "datos-inc", "Inconsistencias detectadas"], ["A4", "datos-nuevas", "Propiedades a registrar"]]],
];

// Slug de cada vista (URLs del portal: /portal/radar?vista=<slug>)
export const PART_SLUGS = [
  "vision-ejecutiva", "cuentas-objetivo", "avance-cuentas", "reuniones", "feedback-manual", "peitho", "voz-mercado",
  "icp-proyecto", "segmentos", "recomendaciones", "inteligencia", "tablas-maestras", "validacion-datos",
];
// Vistas solo para el equipo BullsEye (no se muestran en el portal)
export const INTERNAL_PARTS = new Set(["segmentos", "recomendaciones", "inteligencia", "tablas-maestras", "validacion-datos"]);
// Slugs anteriores (links ya compartidos) → vista actual
const SLUG_ALIASES: Record<string, string> = {
  "feedback-comercial": "feedback-manual", "evolucion-stock": "recomendaciones", "resumen-feedback": "feedback-manual",
  "cuentas-contactos": "avance-cuentas", "contacto-conversacion": "avance-cuentas", potencial: "avance-cuentas", "descarte-icp": "voz-mercado",
};
export const partIndex = (slug: string | null | undefined) => Math.max(0, PART_SLUGS.indexOf(SLUG_ALIASES[slug ?? ""] ?? slug ?? ""));
// Vista Feedback: dos botones internos (completar / resumen) que muestran sus secciones
export const FEEDBACK_TABS: { key: "form" | "resumen"; label: string; ids: string[] }[] = [
  { key: "form", label: "Completar feedback", ids: ["feedback-form"] },
  { key: "resumen", label: "Resumen del feedback", ids: ["feedback", "calidad"] },
];
// Secciones que arma React (no salen del HTML generado)
export const REACT_SECTIONS = new Set(["voz-llamadas", "objeciones", "senales", "kam-insights", "wishlist", "feedback-form", "peitho", "icp-vigente", "tm-emp", "tm-ct"]);

export const LEADS: Record<string, string> = {
  resumen: "Qué pasó con las cuentas, hasta dónde llegamos dentro de ellas y qué potencial queda abierto.",
  health: "Indicadores principales de la cuenta en el período.",
  kpis: "Indicadores de resultado arriba; actividad operativa abajo, solo como contexto.",
  cobertura: "¿Qué porcentaje del universo estamos trabajando?",
  profundidad: "¿Qué tan profundamente estamos penetrando cada empresa?",
  multi: "Cuántas cuentas tienen más de un interlocutor real y si eso se asocia a más reuniones.",
  funnel: "Según el Status de la asignación de cada empresa: asignada → en gestión → respuesta → interés → reunión → oportunidad. Clic en una etapa para ver sus empresas.",
  "est-emp": "Status de la asignación - SDR, con su grupo analítico. Ningún grupo es falla automática del SDR.",
  "est-ct": "Asignación BullsEye por Llamar, con su grupo analítico.",
  contactab: "¿Qué tan fácil es llegar a los interlocutores?",
  conv: "¿Qué ocurre cuando logramos hablar con alguien?",
  reuniones: "Agendadas ≠ realizadas. Reunión ≠ oportunidad.",
  calidad: "Clasificación solo cuando hay información suficiente.",
  wishlist: "Las cuentas que el cliente quiere trabajar: propuestas de BullsEye para aprobar, listado de empresas subido por el cliente y la lista de exclusión.",
  "reuniones-detalle": "Todas las reuniones del período tal como están en la planilla de reuniones.",
  feedback: "Lo que el cliente nos dice de cada reunión realizada: si la empresa y el contacto calificaban, la propuesta y la probabilidad de cierre.",
  "feedback-form": "Reuniones realizadas que esperan tu evaluación.",
  peitho: "Feedback automático de cada reunión: preparación, análisis de la conversación y fit con el ICP.",
  "score-sdr": "Calidad de las conversaciones según el Score de Desempeño SDR que la IA de Allo asigna a las llamadas conectadas.",
  "icp-vigente": "El perfil de empresa y de contacto con el que estamos prospectando.",
  "icp-trabajo": "Cómo se ve, en los hechos, la base que estamos trabajando frente a ese ICP.",
  seguimientos: "Empresas y contactos en seguimiento.",
  referrals: "Contactos que nos derivan al decisor: una señal de penetración ABM.",
  objeciones: "Por qué dicen que no en las llamadas, quién lo dice y en qué industrias se concentra.",
  "voz-llamadas": "Lo que responden los prospectos cuando logramos hablar con ellos, agrupado por motivo: con qué competidor trabajan, si lo resuelven internamente, qué roles no se interesan.",
  senales: "Qué tipo de interés aparece y qué perfil lo muestra.",
  descartadas: "Por qué salen las cuentas: cada motivo es un problema distinto.",
  icp: "Descarte por ICP: cuánto de la base no calza con el perfil de cliente ideal.",
  rol: "Qué cargos responden, convierten, rechazan o derivan.",
  industria: "Resultados por industria en tasas comparables.",
  pais: "Cada mercado se lee por separado.",
  sdr: "Resultados y disciplina operativa, sin penalizar problemas estructurales de la base.",
  evolucion: "Tendencia mensual del periodo.",
  "stock-op": "¿Cuánto trabajo pendiente existe?",
  "stock-opp": "¿Cuánto potencial comercial está vivo?",
  recuperables: "Cuentas que no deben considerarse perdidas.",
  "kam-insights": "La IA lee el feedback que el cliente dejó de cada reunión y el análisis de Peitho, detecta patrones y propone conversaciones para tener con el cliente. Marca cada una cuando la converses y anota lo que respondió.",
  inteligencia: "Patrones detectados en los datos. Cada uno indica el dato que lo sustenta y la interpretación por separado.",
  aprendizajes: "Lo que el mercado nos está diciendo, más allá de los KPIs.",
  oportunidades: "Cuentas priorizadas por fit, interés, profundidad y avance.",
  "rec-be": "Qué cambiar en la operación de BullsEye. Cada recomendación se activa por un umbral en los datos.",
  "rec-cli": "Qué debería ajustar el cliente en su propuesta y argumentos.",
  "tm-emp": "Una fila por empresa.", "tm-ct": "Una fila por contacto.",
  "datos-prop": "Pasos 1 a 3: estructura de datos y propiedades.", "datos-metr": "Pasos 4 y 5.",
  "datos-inc": "Paso 6: chequeos automáticos sobre los datos del cliente seleccionado.", "datos-nuevas": "Paso 7: qué empezar a registrar para mejorar el reporting.",
};

/* ---------- componentes visuales ---------- */
type BarItem = { l: string; v: number; c?: string; r?: string | null; tip?: string };
// Cobertura de una industria a la vez: desplegable + panel por industria
// (RadarReport alterna los paneles con el atributo data-ra-pick)
// Lista de empresas que se abre al hacer clic (funnel, descartadas, cobertura)
// Barra de buscador + filtros por columna de una tabla ordenable (dentro de .ra-sortlist;
// la maneja onFilter en RadarReport). q = columnas donde busca el texto.
function listBar(ph: string, q: number[], filters: { col: number; all: string; vals: string[] }[], unit = "empresas") {
  const opts = (vals: string[]) => Array.from(new Set(vals.filter(Boolean))).sort((a, b) => a.localeCompare(b, "es")).map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join("");
  return `<div class="ra-listbar"><input type="search" class="ra-in" data-ra-q="${q.join(",")}" placeholder="${esc(ph)}" aria-label="${esc(ph)}">
    ${filters.map((f) => `<select class="ra-in" data-ra-colf="${f.col}" aria-label="${esc(f.all)}"><option value="">${esc(f.all)}</option>${opts(f.vals)}</select>`).join("")}
    <span class="ra-listcount" data-ra-count="${unit}"></span><span class="ra-listhint">Clic en un encabezado para ordenar</span></div>`;
}
// Lista de empresas con buscador, filtros por Status / SDR y orden por columna
function coListHtml(A: any[]) {
  const lastMt = (c: any) => c.M.reduce((m: string, x: any) => (x.fecha > m ? x.fecha : m), "");
  const bar = A.length > 5 ? listBar("Buscar empresa…", [0], [{ col: 1, all: "Todos los status", vals: A.map((c) => c.st) }, { col: 2, all: "Todos los SDR", vals: A.map((c) => c.sdr) }]) : "";
  return `<div class="ra-sortlist">${bar}` + table([
    { h: "Empresa", f: (c) => esc(c.n) }, { h: "Status", s: 1, f: (c) => esc(c.st) }, { h: "SDR", s: 1, f: (c) => esc(c.sdr) },
    { h: "Contactos efectivos", n: 1, f: (c) => c.effK.length }, { h: "R. agendadas", n: 1, f: (c) => c.M.length }, { h: "R. realizadas", n: 1, f: (c) => c.mheld || 0 },
    { h: "Última reunión", f: (c) => dmy(lastMt(c) || null), v: (c) => lastMt(c) },
  ], [...A].sort((a, b) => b.M.length - a.M.length || a.n.localeCompare(b.n)).slice(0, 500), { sort: true }) + `</div>` + (A.length > 500 ? `<p class="note">Se muestran 500 de ${N(A.length)}; la lista completa está en Tablas maestras.</p>` : "");
}
// Botones "Ver …" + listas ocultas (los alterna RadarReport: data-ra-stage / data-ra-stage-list dentro de la .rcard)
function companyLists(prefix: string, groups: { l: string; A: any[] }[]) {
  const g = groups.filter((x) => x.A.length);
  if (!g.length) return "";
  return `<div class="ra-lists">${g.map((x, i) => `<button type="button" class="ra-link" data-ra-stage="${prefix}${i}">Ver ${esc(x.l.toLowerCase())} (${N(x.A.length)})</button>`).join("")}</div>`
    + g.map((x, i) => `<div class="fco-list" data-ra-stage-list="${prefix}${i}" hidden><h4>${esc(x.l)} · ${N(x.A.length)} empresas</h4>${coListHtml(x.A)}</div>`).join("");
}

function industryPicker(rows: any[], companiesOf?: (key: string) => any[]) {
  if (!rows.length) return `<p class="note">Sin información disponible.</p>`;
  // Primera opción (por defecto): todas las industrias en una tabla; clic en
  // una fila abre esa industria (data-ra-goto, lo maneja RadarReport)
  const totCo = sum(rows, (x: any) => x.co), totW = sum(rows, (x: any) => x.worked);
  const all = `<div data-ra-panel="all">
    ${stack([{ l: "Trabajadas", v: totW, c: "var(--accent)" }, { l: "Asignadas sin gestión", v: totCo - totW, c: "var(--g-pend)" }])}
    <div class="tw" style="margin-top:12px"><table><thead><tr><th>Industria</th><th class="n">Empresas</th><th class="n">Trabajadas</th><th class="n">Cobertura</th><th class="n">Con reunión</th><th class="n">Reuniones</th><th class="n">Contactabilidad</th></tr></thead><tbody>
    ${rows.map((x: any, i: number) => `<tr class="ra-goto" data-ra-goto="${i}" title="Ver ${esc(x.key)}"><td><span class="ra-link">${esc(x.key)}</span></td><td class="n">${N(x.co)}</td><td class="n">${N(x.worked)}</td><td class="n">${P(x.cov)}</td><td class="n">${N(x.coMt)}</td><td class="n">${N(x.mt)}</td><td class="n">${P(x.cr)}</td></tr>`).join("")}
    </tbody></table></div><p class="note">Haz clic en una industria (o elígela arriba) para ver su detalle y sus empresas.</p></div>`;
  const panel = (x: any, i: number) => `<div data-ra-panel="${i}" hidden>
    ${stack([{ l: "Trabajadas", v: x.worked, c: "var(--accent)" }, { l: "Asignadas sin gestión", v: x.co - x.worked, c: "var(--g-pend)" }])}
    ${companiesOf ? ((A: any[]) => companyLists(`ci${i}-`, [{ l: "Trabajadas", A: A.filter((c) => c.worked) }, { l: "Asignadas sin gestión", A: A.filter((c) => !c.worked) }]))(companiesOf(x.key)) : ""}
    <div class="tiles" style="margin-top:12px">${tile("Cobertura", P(x.cov), `${N(x.worked)} de ${N(x.co)} empresas trabajadas`)}${tile("Con reunión", N(x.coMt), `${N(x.mt)} reuniones`)}${tile("Contactabilidad", P(x.cr), `${N(x.eff)} contactos efectivos`)}</div></div>`;
  return `<select class="ra-select" data-ra-pick aria-label="Industria" style="margin-bottom:12px"><option value="all">Todas las industrias (${N(totCo)})</option>${rows.map((x, i) => `<option value="${i}">${esc(x.key)} (${N(x.co)})</option>`).join("")}</select>${all}${rows.map(panel).join("")}`;
}
export function bars(items: BarItem[], opt: { max?: number; pct?: boolean | number } = {}) {
  const max = opt.max || Math.max(1, ...items.map((i) => i.v));
  return `<div class="bars">${items.map((i) => `<div class="bar" data-tip="${esc(i.tip || (i.l + ": " + (opt.pct ? P(i.v, 1) : N(i.v))))}">
    <div class="l">${i.c ? `<span class="dot" style="background:${i.c}"></span>` : ""}${esc(i.l)}</div>
    <div class="t"><i style="width:${(i.v / max * 100).toFixed(2)}%;background:${i.c || "var(--s1)"}"></i></div>
    <div class="r">${opt.pct ? P(i.v, 0) : N(i.v)}${i.r != null ? ` <em>${i.r}</em>` : ""}</div></div>`).join("")}</div>`;
}
// Evolución mes a mes (pedido de BullsEye nov-2026): agendadas por fecha de
// agendamiento y realizadas por fecha de la reunión, siempre por mes
const MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
// Panel de instrumentos de Reuniones (estilo tablero, pedido de BullsEye nov-2026):
// solo dos gráficos (19-nov-2026, se quitaron los anillos de oportunidad /
// feedback y la calificación): velocímetro = tasa de realización (realizadas /
// con fecha pasada: realizadas + no-show + canceladas) y barras = realizadas de
// los últimos 6 meses. Tarjeta oscura en los dos temas.
function meetingPanel(M: any, realization: number | null) {
  const held: any[] = M.held, past = M.held.length + M.noshow.length + M.canc.length;
  // «Reagendar» de la planilla (Reprogramada) va aparte de las pendientes
  const reag = M.agM.filter((m: any) => m.st === "Reprogramada").length, pendOnly = M.agM.filter((m: any) => m.st === "Pendiente").length;
  const pct = realization == null ? null : Math.max(0, Math.min(1, realization));
  // Velocímetro: arco de 240° (de 150° a 390°), ticks cada 10%
  const cx = 110, cy = 112, r = 86, a0 = 150, span = 240;
  const pt = (deg: number, rr: number) => { const t = (deg * Math.PI) / 180; return [cx + rr * Math.cos(t), cy + rr * Math.sin(t)]; };
  const arc = (from: number, to: number, rr: number) => { const [x1, y1] = pt(from, rr), [x2, y2] = pt(to, rr); return `M${x1.toFixed(1)} ${y1.toFixed(1)} A${rr} ${rr} 0 ${to - from > 180 ? 1 : 0} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`; };
  let ticks = "";
  for (let i = 0; i <= 10; i++) {
    const d = a0 + (span * i) / 10, [x1, y1] = pt(d, r - 4), [x2, y2] = pt(d, r - (i % 5 ? 12 : 18)), [tx, ty] = pt(d, r - 30);
    ticks += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#cfe9ff" stroke-width="${i % 5 ? 1.2 : 2}" opacity=".8"/>`;
    if (i % 2 === 0) ticks += `<text x="${tx.toFixed(1)}" y="${(ty + 4).toFixed(1)}" text-anchor="middle" font-size="10" fill="#cfe9ff" opacity=".85">${i * 10}</text>`;
  }
  const nd = a0 + span * (pct ?? 0), [nx, ny] = pt(nd, r - 22);
  const gauge = `<svg viewBox="0 0 220 200" class="ra-ip-gauge" role="img" aria-label="Tasa de realización ${pct == null ? "sin datos" : P(pct)}">
    <path d="${arc(a0, a0 + span, r + 8)}" fill="none" stroke="#62E0D8" stroke-opacity=".18" stroke-width="3"/>
    <path d="${arc(a0, a0 + span, r)}" fill="none" stroke="#1d3a7a" stroke-width="10" stroke-linecap="round"/>
    <path d="${arc(a0, a0 + span * 0.5, r)}" fill="none" stroke="#ff5a6e" stroke-opacity=".45" stroke-width="10"/>
    ${pct ? `<path d="${arc(a0, a0 + span * pct, r)}" fill="none" stroke="#62E0D8" stroke-width="10" stroke-linecap="round"/>` : ""}
    ${ticks}
    ${pct == null ? "" : `<line x1="${cx}" y1="${cy}" x2="${nx.toFixed(1)}" y2="${ny.toFixed(1)}" stroke="#ffb547" stroke-width="3.5" stroke-linecap="round"/>`}
    <circle cx="${cx}" cy="${cy}" r="8" fill="#0b1640" stroke="#62E0D8" stroke-width="2.5"/>
    <rect x="${cx - 34}" y="${cy + 34}" width="68" height="28" rx="6" fill="#0b1640" stroke="#62E0D8" stroke-opacity=".5"/>
    <text x="${cx}" y="${cy + 54}" text-anchor="middle" font-size="17" font-weight="700" fill="#fff">${pct == null ? "—" : P(pct)}</text>
  </svg>`;
  // Barras: realizadas por mes (últimos 6 meses con datos; 8 en el Modo Demo)
  const byMonth = new Map<string, number>();
  for (const m of held) if (m.fecha) byMonth.set(m.fecha.slice(0, 7), (byMonth.get(m.fecha.slice(0, 7)) ?? 0) + 1);
  const months = [...byMonth.keys()].sort().slice(M.source === "demo" ? -8 : -6), maxB = Math.max(1, ...months.map((k) => byMonth.get(k) ?? 0));
  const bw = 26, gap = 12, bh = 92;
  const barsSvg = months.length ? `<svg viewBox="0 0 ${months.length * (bw + gap)} ${bh + 30}" class="ra-ip-bars">${months.map((k, i) => {
    const v = byMonth.get(k) ?? 0, h = Math.max(3, (v / maxB) * bh), x = i * (bw + gap);
    return `<rect x="${x}" y="${bh - h + 14}" width="${bw}" height="${h}" rx="3" fill="#62E0D8" fill-opacity="${0.45 + 0.55 * (i + 1) / months.length}"><title>${MES[Number(k.slice(5)) - 1]} ${k.slice(0, 4)}: ${v} realizadas</title></rect><text x="${x + bw / 2}" y="${bh - h + 10}" text-anchor="middle" font-size="10" fill="#fff">${v}</text><text x="${x + bw / 2}" y="${bh + 27}" text-anchor="middle" font-size="9.5" fill="#cfe9ff">${MES[Number(k.slice(5)) - 1]}</text>`;
  }).join("")}</svg>` : `<p class="ra-ip-sub">Sin reuniones realizadas aún.</p>`;
  return `<div class="ra-ip"><div class="ra-ip-head"><b>Panel de instrumentos · Reuniones</b><span>${N(M.agM.length)} agendadas · ${N(held.length)} realizadas · ${N(pendOnly)} pendientes · ${N(reag)} por reagendar${M.noshow.length ? ` · ${N(M.noshow.length)} no-show` : ""}</span></div>
  <div class="ra-ip-grid">
    <div class="ra-ip-cell ra-ip-g"><span class="ra-ip-lbl">Tasa de realización</span>${gauge}<span class="ra-ip-sub">${N(held.length)} de ${N(past)} con fecha pasada</span></div>
    <div class="ra-ip-cell ra-ip-b"><span class="ra-ip-lbl">Realizadas por mes</span>${barsSvg}</div>
  </div></div>`;
}
function meetingMonthly(A: any[]) {
  const ag = new Map<string, number>(), he = new Map<string, number>();
  for (const m of A) {
    if (m.agendada) ag.set(m.agendada.slice(0, 7), (ag.get(m.agendada.slice(0, 7)) ?? 0) + 1);
    if (m.st === "Realizada" && m.fecha) he.set(m.fecha.slice(0, 7), (he.get(m.fecha.slice(0, 7)) ?? 0) + 1);
  }
  const keys = [...ag.keys(), ...he.keys()].sort();
  if (!keys.length) return "";
  const months: string[] = [];
  for (let [y, mo] = keys[0].split("-").map(Number); `${y}-${String(mo).padStart(2, "0")}` <= keys[keys.length - 1]; mo === 12 ? (y++, mo = 1) : mo++) months.push(`${y}-${String(mo).padStart(2, "0")}`);
  if (months.length < 2) return "";
  const labels = months.map((k) => `${MES[Number(k.slice(5)) - 1]} ${k.slice(2, 4)}`);
  return `<div class="rcard" style="margin-top:14px"><h4>Evolución mes a mes</h4>${lineChart([{ n: "Agendadas", c: "var(--s1)", v: months.map((k) => ag.get(k) ?? 0) }, { n: "Realizadas", c: "var(--s2)", v: months.map((k) => he.get(k) ?? 0) }], labels)}<p class="note">Agendadas por fecha de agendamiento; realizadas por fecha de la reunión.</p></div>`;
}
// Reuniones por país / industria / origen (barras con realizadas) y mapa día × hora
function meetingDistribution(A: any[]) {
  if (!A.length) return "";
  const group = (key: (m: any) => string, top = 10) => {
    const g = new Map<string, { n: number; held: number }>();
    for (const m of A) { const k = key(m) || "Sin información"; const x = g.get(k) ?? { n: 0, held: 0 }; x.n++; if (m.st === "Realizada") x.held++; g.set(k, x); }
    const rows = Array.from(g.entries()).sort((a, b) => b[1].n - a[1].n);
    const shown = rows.slice(0, top), rest = rows.slice(top);
    if (rest.length) shown.push([`Otros (${rest.length})`, rest.reduce((t, [, x]) => ({ n: t.n + x.n, held: t.held + x.held }), { n: 0, held: 0 })]);
    return bars(shown.map(([l, x]) => ({ l, v: x.n, r: `${N(x.held)} ${x.held === 1 ? "realizada" : "realizadas"}`, tip: `${l}: ${N(x.n)} reuniones, ${N(x.held)} realizadas (${P(div(x.held, x.n))})` })));
  };
  const card = (t: string, body: string) => `<div class="rcard"><h4>${t}</h4>${body}</div>`;
  // Día × hora (lunes a sábado, 7 a 20 h)
  const DAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
  const grid = DAYS.map(() => new Array(14).fill(0));
  let withHour = 0;
  for (const m of A) {
    if (!m.fecha || !m.hora) continue;
    const d = new Date(m.fecha + "T12:00:00").getDay(), h = parseInt(String(m.hora).split(":")[0], 10);
    if (d < 1 || d > 6 || !(h >= 7 && h <= 20)) continue;
    grid[d - 1][h - 7]++; withHour++;
  }
  const max = Math.max(1, ...grid.flat());
  const heat = withHour ? `<div class="tw" style="border:0;box-shadow:none;padding:0"><table class="ra-heat"><thead><tr><th></th>${Array.from({ length: 14 }, (_, i) => `<th class="n">${i + 7}</th>`).join("")}</tr></thead><tbody>${DAYS.map((d, i) => `<tr><th>${d}</th>${grid[i].map((v, j) => `<td class="n" style="background:${v ? `color-mix(in srgb, var(--accent) ${Math.round(15 + 85 * v / max)}%, transparent)` : "transparent"};${v / max > 0.55 ? "color:#fff;" : ""}" data-tip="${d} ${j + 7}:00 · ${N(v)} reuniones">${v || ""}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
    <p class="note">${N(withHour)} de ${N(A.length)} reuniones con hora en la planilla.</p>` : `<p class="note">La planilla no trae la hora de estas reuniones (se verá tras la próxima sincronización).</p>`;
  return `<h4 class="subh" style="margin-top:18px">Distribución de las reuniones</h4>
  <div class="grid2">${card("Reuniones por país", group((m) => m.c?.pais || m.pais))}${card("Reuniones por industria", group((m) => m.c?.ind || m.indp))}</div>
  <div class="grid2" style="margin-top:14px">${card("Reuniones por origen", group((m) => m.org))}${card("Día y hora de las reuniones", heat)}</div>`;
}
export function stack(items: { l: string; v: number; c: string }[]) {
  const tot = sum(items, (i) => i.v) || 1;
  return `<div class="stack">${items.filter((i) => i.v).map((i) => `<i style="width:${i.v / tot * 100}%;background:${i.c}" data-tip="${esc(i.l)}: ${N(i.v)} (${P(i.v / tot)})"></i>`).join("")}</div>
  <div class="legend">${items.filter((i) => i.v).map((i) => `<span><span class="dot" style="background:${i.c}"></span>${esc(i.l)} <b class="num">${N(i.v)}</b> <span class="num" style="color:var(--muted)">${P(i.v / tot)}</span></span>`).join("")}</div>`;
}
const IP: Record<string, string> = {
  target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>',
  cal: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
  check: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>',
  msg: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
  split: '<path d="M16 3h5v5"/><path d="M8 3H3v5"/><path d="M12 22v-8.3a4 4 0 0 0-1.172-2.872L3 3"/><path d="m15 9 6-6"/>',
  star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  alert: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
};
export const ic = (n: string, s = 18) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IP[n] || ""}</svg>`;
export function tile(k: string, v: string, d?: string, ctx?: string | number, ico?: string, sm?: string) {
  const cls = ctx === "hl" ? " hl" : ctx ? " ctx" : "";
  return `<div class="tile${cls}"><span class="k">${ico ? `<span class="kic ${sm || ""}">${ic(ico, 15)}</span>` : ""}<span>${k}</span></span><span class="v">${v}</span>${d ? `<span class="d">${d}</span>` : ""}</div>`;
}
export type Col = { h: string; f: (r: any) => any; n?: number | boolean; s?: number | boolean; v?: (r: any) => string | number };
// opt.sort: encabezados clicables para ordenar (los maneja RadarReport; data-v = valor de orden)
export function table(cols: Col[], rows: any[], opt: { dim?: (r: any) => boolean; sort?: boolean } = {}) {
  return `<div class="tw"><table${opt.sort ? ' class="ra-sortable"' : ""}><thead><tr>${cols.map((c, i) => `<th class="${c.n ? "n" : ""}"${opt.sort ? ` data-ra-sort="${i}" data-t="${c.n ? "n" : "s"}" title="Ordenar"` : ""}>${c.h}${opt.sort ? '<span class="ra-sort-ic"></span>' : ""}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr class="${opt.dim && opt.dim(r) ? "dim" : ""}">${cols.map((c) => `<td class="${c.n ? "n" : ""}${c.s ? " small" : ""}"${c.v ? ` data-v="${esc(String(c.v(r) ?? ""))}"` : ""}>${c.f(r)}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${cols.length}" class="flag">Sin registros</td></tr>`}</tbody></table></div>`;
}
export const pill = (q: string) => ({ hi: '<span class="pill hi">Alta</span>', md: '<span class="pill md">Media</span>', lo: '<span class="pill lo">Baja</span>', na: '<span class="pill na">Sin info suficiente</span>' } as Record<string, string>)[q] || "";
export const prioPill = (p: string) => (p === "Alta" ? pill("hi") : p === "Media" ? pill("md") : p === "Baja" ? pill("lo") : '<span class="flag">—</span>');
const small = (r: any) => (r.small ? ' <span class="flag">muestra chica</span>' : "");
const H = (t: string) => `<span class="kind h">Hecho</span>${t}`;
const I = (t: string) => `<span class="kind i">Interpretación</span>${t}`;

function lineChart(series: { n: string; c: string; v: number[] }[], labels: string[]) {
  const W = 640, Hh = 220, pl = 34, pr = 14, pt = 14, pb = 28;
  const max = Math.max(4, ...series.flatMap((s) => s.v)); const nice = Math.ceil(max / 4) * 4;
  const span = Math.max(1, labels.length - 1);
  const x = (i: number) => pl + i * (W - pl - pr) / span, y = (v: number) => pt + (Hh - pt - pb) * (1 - v / nice);
  let g = "";
  for (let t = 0; t <= 4; t++) { const v = nice / 4 * t; g += `<line x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)" stroke-width="1"/><text x="${pl - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="var(--muted)">${v}</text>`; }
  labels.forEach((l, i) => (g += `<text x="${x(i)}" y="${Hh - 8}" text-anchor="middle" font-size="11" fill="var(--muted)">${l}</text>`));
  series.forEach((s) => {
    g += `<polyline fill="none" stroke="${s.c}" stroke-width="2" stroke-linejoin="round" points="${s.v.map((v, i) => x(i) + "," + y(v)).join(" ")}"/>`;
    s.v.forEach((v, i) => (g += `<circle cx="${x(i)}" cy="${y(v)}" r="${i === s.v.length - 1 ? 4.5 : 3}" fill="${s.c}" stroke="var(--panel)" stroke-width="2"/>`));
  });
  labels.forEach((l, i) => {
    const tip = `${l.replace("*", "")}: ` + series.map((s) => `${s.n} ${s.v[i]}`).join(" · ");
    g += `<rect x="${x(i) - (W - pl - pr) / span / 2}" y="${pt}" width="${(W - pl - pr) / span}" height="${Hh - pt - pb}" fill="transparent" data-tip="${esc(tip)}"/>`;
  });
  return `<div class="chart"><svg viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Evolución mensual">${g}</svg></div>
  <div class="legend">${series.map((s) => `<span><span class="dot" style="background:${s.c}"></span>${s.n}</span>`).join("")}</div>`;
}
const topN = (arr: any[], f?: ((x: any) => boolean) | null, n = 2) => {
  const c = by(arr.filter(f ? f : () => true), (x) => x);
  return Object.entries(c).sort((a, b) => b[1].length - a[1].length).slice(0, n).map(([k, v]) => `${esc(k)} (${v.length})`).join(", ") || "—";
};

export function sec(no: number | string, id: string, title: string, lead: string, body: string) {
  return `<section class="s" id="${id}"><div class="s-h"><span class="no">§${no}</span><h3>${title}</h3></div>${lead ? `<p class="lead">${lead}</p>` : ""}<div class="body">${body}</div></section>`;
}

// Nota del mes en curso (en el prototipo: "Septiembre parcial")
const partialNote = (M: Model) => (M.partial ? `* ${M.gran === "week" ? "Semana del " : ""}${M.MLAB[M.MONTHS[M.MONTHS.length - 1]].replace("*", "")} parcial (corte ${dmy(M.TODAY)}). ` : "");
// "por mes" / "por semana" / "por día" según el tramo de las series
const perUnit = (M: Model) => ({ month: "por mes", week: "por semana", day: "por día" } as Record<string, string>)[M.gran] || "por mes";
const monthLabels = (M: Model) => M.MONTHS.map((m: string) => M.MLAB[m]);

/* ---------- profundidad por canales ---------- */
function channelDepth(M: Model): string {
  const ad = M.ad;
  const mix = CHANNELS.map((x) => ({ l: x.l, v: ad.tot[x.k] || 0, c: x.c }));
  const extra = ad.fromActivities
    ? `${tile("Correos respondidos", N(ad.replies), "correos entrantes del contacto")}${tile("Llamadas conectadas", N(ad.conn), "“Resultado de la llamada” = Conectad…")}`
    : "";
  return `<div class="rcard" style="margin-top:14px"><h4>Profundidad por canales</h4>
  <div class="tiles">${tile("Actividades por empresa trabajada", F1(ad.perWorked), `${N(ad.total)} actividades en total`)}${tile("Empresas multicanal", P(ad.multi), "2+ canales entre las empresas con actividad")}${tile("Canales por empresa", F1(ad.avgCh), "promedio entre empresas con actividad")}${tile("Contactos tocados por empresa", F1(ad.touched), "contactos con al menos una actividad")}${extra}</div>
  <div class="grid2" style="margin-top:14px"><div><h4>Mezcla de canales</h4>${ad.total ? stack(mix) : '<p class="note" style="margin-top:0">Sin actividades registradas.</p>'}</div>
  <div><h4>Empresas trabajadas con actividad por canal</h4>${bars(ad.byChannel.map((x: any) => ({ l: x.l, v: x.cov, c: x.c })), { pct: 1, max: 1 })}</div></div>
  <h4 style="margin-top:16px">% de empresas con reunión según canales usados</h4>${bars(ad.byNch.filter((x: any) => x.count).map((x: any) => ({ l: `${x.n === 4 ? "4 o más" : x.n} canal${x.n === 1 ? "" : "es"} (n=${x.count})`, v: x.mRate, c: "var(--g-int)" })), { pct: 1, max: 1 })}
  <p class="note">${ad.fromActivities ? `Actividades asociadas a la empresa o a sus contactos, contadas una sola vez (${N(ad.coOnly)} registradas solo en la empresa). Llamadas con “Tipo de llamada” WhatsApp o LinkedIn cuentan en ese canal.` : "Datos demo: conteos por contacto (sin actividades registradas solo en la empresa ni fechas)."} Relación descriptiva, no causal.</p></div>`;
}

/* ---------- render de secciones ---------- */
// billing = marcas «Por facturar» (solo vista interna, personas de facturación): id de reunión → marca
export type BillingMarks = Record<string, { value: boolean; by: string; at: string }>;
export const billingId = (id: unknown) => String(id ?? "").replace(/@\d+$/, "");
export const billingCell = (id: unknown, mk?: { value: boolean; by: string; at: string }) =>
  `<label class="ra-bill" title="${mk ? esc(`${mk.value ? "Marcada" : "Desmarcada"} por ${mk.by} el ${new Date(mk.at).toLocaleString("es-CL", { dateStyle: "short", timeStyle: "short" })}`) : "Marcar por facturar"}"><input type="checkbox" data-ra-bill="${esc(billingId(id))}"${mk?.value ? " checked" : ""}><span>${mk?.value ? "Sí" : "No"}</span></label>`;

export function render(M: Model, mapping?: { label: string; property: string | null }[] | null, opts: { billing?: BillingMarks | null; shots?: boolean } = {}): Record<string, string> {
  const k = M.kpi, h = M.health, cl = M.cl, C: any[] = M.C, K: any[] = M.K, f = M.fu, rf = M.ref, TODAY: string = M.TODAY;
  const s: Record<string, string> = {};
  const b = barrier(M);
  const liveCo = C.filter((c) => c.st === "En seguimiento" || c.M.some((m: any) => m.st === "Pendiente" || m.st === "Reprogramada") || c.K.some((x: any) => x.st === "Refiere con el Tomador de Decisiones" && !rf.refd.some((y: any) => y.refBy === x.id)));
  const d30 = addDays(TODAY, -30);
  const defs = M.cfg?.definitions ?? { companies: CO_DEFS, contacts: CT_DEFS };

  s.resumen = `<div class="exec"><ul>
    <li>Trabajamos <b>${N(k.worked)} de ${N(k.universe)}</b> empresas objetivo (${P(k.coverage)} de cobertura) y logramos conversación efectiva con <b>${N(M.eff.length)} contactos</b> en <b>${N(M.coEff.length)} empresas</b>.</li>
    <li>Se agendaron <b>${N(M.agM.length)} reuniones</b> en ${N(M.coMt.length)} empresas (${F1(k.mPerAcc)} por empresa con reunión). Se realizaron <b>${N(M.held.length)}</b> (${P(k.realization)} de realización) y hay ${N(M.pendM.length)} pendientes.</li>
    <li>Profundidad: <b>${P(k.multi)}</b> de las empresas con contacto tiene 2 o más interlocutores y ${P(k.deep)} tiene cobertura profunda (3+ contactos o varias áreas).</li>
    ${b.tot ? `<li>${b.main[0] === "rechazo explícito" ? "La principal barrera es el rechazo explícito" : `La principal barrera no es el rechazo sino <b>${b.main[0]}</b>`} (${P(b.main[1] / b.tot)} de las empresas trabajadas sin avance).</li>` : ""}
    <li>Potencial vivo: <b>${N(liveCo.length)} empresas</b> con seguimiento activo, reunión próxima o referral por trabajar; ${N(C.filter((c) => c.st === "Sin interés ahora - Retomar").length)} más pidieron retomar más adelante.</li>
  </ul></div><p class="note">Universo: ${cl.deep ? "cartera acotada de cuentas estratégicas; la lectura se centra en profundidad por cuenta más que en volumen." : "universo amplio; la lectura combina cobertura y profundidad."} SDR: ${esc(cl.sdrs.join(", ") || "—")}.</p>`;

  // §2: KPIs principales (el Health Score ya no se muestra aquí)
  const acts = M.ad.fromActivities ? M.ad.total : sum(K, (x) => (x.calls || 0) + (x.wa || 0) + (x.li || 0) + (x.em || 0)), calls = M.ad.fromActivities ? M.ad.tot.call : sum(K, (x) => x.calls || 0);
  s.health = `<div class="tiles">
    ${tile("Cobertura de cuentas", P(k.coverage), `${N(k.worked)} de ${N(k.universe)} empresas`, "hl", "target")}
    ${tile("Contactabilidad", P(k.contactRate), "efectivos / gestionados", "", "phone")}
    ${tile("Multi-threading", P(k.multi), "empresas con 2+ interlocutores", "", "users")}
    ${tile("Conversación → reunión", P(k.convToMeet), "empresas con reunión / con conversación", "", "msg")}
    ${tile("Reuniones agendadas", N(M.agM.length), `${N(M.coMt.length)} empresas`, "", "cal")}
    ${tile("Reuniones realizadas", N(M.held.length), `realización ${P(k.realization)}`, "", "check", k.realization >= 0.85 ? "g" : k.realization >= 0.7 ? "y" : "r")}
    ${tile("Referral rate", P(k.referralRate), `${rf.refs.length} referrals`, "", "split")}
    ${tile("Oportunidades", N(k.opp), M.pipe ? `pipeline abierto ${USD(M.pipe.open)}` : "pipeline sin información", "", "star")}
  </div>`;

  s.kpis = `<div class="ctxh">Contexto operativo · no son indicadores de éxito</div>
  <div class="tiles">${tile("Empresas asignadas", N(C.length), "", 1)}${tile("Contactos en base", N(K.length), "", 1)}${tile("Actividades registradas", N(acts), `${N(calls)} llamadas`, 1)}${tile("Actividades por conversación", F1(div(acts, M.eff.length)), "esfuerzo para lograr 1 contacto efectivo", 1)}</div>`;

  const covInd = segCo(M, (c) => c.ind || "Sin industria");
  s.cobertura = `<div class="grid2"><div class="rcard"><h4>Universo de cuentas</h4>${stack([{ l: "Trabajadas", v: k.worked, c: "var(--accent)" }, { l: "Asignadas sin gestión", v: k.universe - k.worked, c: "var(--g-pend)" }])}
    ${companyLists("cu", [{ l: "Trabajadas", A: C.filter((c) => c.worked) }, { l: "Asignadas sin gestión", A: C.filter((c) => !c.worked) }])}
    <p class="note">Cuenta trabajada = empresa con estado distinto de "Asignada". Empresas asignadas hace más de 30 días sin gestión: <b>${N(cnt(C, (c) => c.st === "Asignada" && c.asg < d30))}</b>.</p></div>
    <div class="rcard"><details class="ra-cfold"><summary><h4>Cobertura por industria</h4><span class="ra-cfold-hint">${N(covInd.length)} industrias · clic para ver</span></summary>${industryPicker(covInd, (key) => C.filter((c) => (c.ind || "Sin industria") === key))}</details></div></div>`;

  s.profundidad = `<div class="tiles">${tile("Contact penetration", P(k.penetration), "contactos gestionados / contactos ICP disponibles")}${tile("Contactos por empresa", F1(div(K.length, C.length)), "promedio en base")}${tile("Efectivos por empresa con contacto", F1(div(M.eff.length, M.coEff.length)), "interlocutores reales")}${tile("Reuniones por empresa", F1(k.mPerAcc), "entre empresas con reunión")}${tile("Reuniones por contacto efectivo", F1(k.mPerCt), "")}${tile("Interlocutores distintos", F1(k.interlocutors), "por empresa con reunión")}</div>
  ${channelDepth(M)}`;

  const dist = [0, 1, 2, 3, 4].map((n) => ({ n, C: C.filter((c) => (n === 4 ? c.effK.length >= 4 : c.effK.length === n)) }));
  s.multi = `<div class="tiles">${tile("Multi-threading", P(k.multi), `${M.coMulti.length} de ${M.coEff.length} empresas con contacto`)}${tile("Deep multi-threading", P(k.deep), `${M.coDeep.length} empresas`)}${tile("Áreas distintas por empresa", F1(div(sum(M.coEff, (c: any) => (c.areas ? c.areas.length : 0)), M.coEff.length)), "promedio entre empresas con contacto")}</div>
  <div class="grid2" style="margin-top:14px"><div class="rcard"><h4>Empresas según número de contactos efectivos</h4>${bars(dist.map((d) => ({ l: d.n === 4 ? "4 o más" : d.n === 0 ? "Ninguno" : String(d.n), v: d.C.length, c: "var(--s1)" })))}</div>
  <div class="rcard"><h4>% de empresas con reunión según profundidad</h4>${bars(dist.filter((d) => d.n > 0).map((d) => ({ l: (d.n === 4 ? "4 o más" : d.n) + ` (n=${d.C.length})`, v: div(cnt(d.C, (c: any) => c.M.length), d.C.length) || 0, c: "var(--g-int)" })), { pct: 1, max: 1 })}<p class="note">Relación descriptiva; con pocos casos por barra no debe leerse como causalidad.</p></div></div>`;

  // Funnel por Status de la asignación de la empresa. Las etapas son
  // acumulativas (una empresa con reunión cuenta también en las anteriores);
  // las reuniones salen de la planilla de reuniones. En cada etapa se ve qué
  // status se quedan ahí y al hacer clic, la lista de empresas.
  const RESP = new Set(["En seguimiento", "Reunión Agendada", "CONV", "Sin interés ahora - Retomar", "No interesados", "Clientes"]);
  const INTR = new Set(["En seguimiento", "Reunión Agendada", "CONV"]);
  const sResp = C.filter((c) => c.worked && (RESP.has(c.key) || c.M.length)), sInt = sResp.filter((c) => INTR.has(c.key) || c.M.length);
  const sMt = C.filter((c) => c.M.length), sHeld = C.filter((c) => c.mheld), sOpp = C.filter((c) => c.opp);
  const isDemo = M.source === "demo";
  const fsteps: { l: string; d: string; set: any[] }[] = [
    { l: "Empresas asignadas", d: "con Status de la asignación", set: C },
    { l: "Empresas en gestión", d: "status distinto de Asignada", set: M.worked },
    { l: "Con respuesta", d: "seguimiento, reunión, conversación, retomar o no interesado", set: sResp },
    { l: "Interés / avance", d: "en seguimiento, reunión agendada o en conversaciones", set: sInt },
    // En modo demo el embudo cuenta solo empresas: el conteo de reuniones se
    // leía como contradicción con el número de empresas (pedido de BullsEye).
    // Los clientes reales siguen viendo el conteo de reuniones.
    { l: "Con reunión agendada", d: isDemo ? "reunión agendada con la empresa" : `${N(M.agM.length)} reuniones agendadas${M.source === "hubspot" ? " en la planilla" : ""}`, set: sMt },
    { l: "Con reunión realizada", d: isDemo ? "la reunión ya se hizo" : `${N(M.held.length)} reuniones realizadas`, set: sHeld },
    { l: "Con oportunidad", d: "reunión con propuesta/oportunidad o negocio abierto", set: sOpp },
  ];
  const fmax = C.length || 1;
  const stColor = (c: any) => G[(CO_G[c.key] || ["pend"])[0]]?.c || "var(--g-pend)";
  const stays = (i: number) => {
    if (i >= fsteps.length - 1) return "";
    const next = new Set(fsteps[i + 1].set);
    const left = Object.entries(by(fsteps[i].set.filter((c: any) => !next.has(c)), (c: any) => c.st)).sort((a, b) => b[1].length - a[1].length);
    return left.length ? `<div class="fstay">Se quedan aquí: ${left.map(([st, A]) => `<span><i style="background:${stColor(A[0])}"></i>${esc(st)} <b>${N(A.length)}</b></span>`).join("")}</div>` : "";
  };
  const coList = coListHtml;
  const money = M.pipe ? `<div class="fconv" style="height:6px;padding:0"></div><div class="fst"><div class="fbar" style="width:60%;background:var(--good-fg)" data-tip="Pipeline / negocio: ${M.pipe.n} negocios registrados"><span>Pipeline / negocio<small>${M.pipe.n} negocios registrados</small></span><b>${USD(M.pipe.open + M.pipe.won)}</b></div></div>` : "";
  s.funnel = `<div class="rcard"><div class="fun">${fsteps.map((st, i) => {
    const v = st.set.length, prev = i ? fsteps[i - 1].set.length : null;
    const w = 36 + 64 * v / fmax, col = `color-mix(in srgb, var(--accent) ${100 - i * 13}%, var(--teal-fg))`;
    const conv = i > 0 && prev != null ? `<div class="fconv">↓ <b>${P(div(v, prev))}</b> pasa desde la etapa anterior</div>` : "";
    return `${conv}<div class="fst"><button type="button" class="fbar" data-ra-stage="${i}" style="width:${w}%;background:${col}" data-tip="${esc(st.l + ": " + st.d + " · clic para ver las empresas")}"><span>${st.l}<small>${st.d}</small></span><b>${N(v)}</b></button></div>${stays(i)}`;
  }).join("")}${money}</div>
  ${fsteps.map((st, i) => `<div class="fco-list" data-ra-stage-list="${i}" hidden><h4>${esc(st.l)} · ${N(st.set.length)} empresas</h4>${coList(st.set)}</div>`).join("")}</div>
  <p class="note">Unidad: empresas, según el Status de la asignación de cada una (las etapas son acumulativas: una empresa con reunión cuenta también en las anteriores).${isDemo ? "" : " Reuniones desde la planilla de reuniones (una empresa puede tener varias)."} Haz clic en una etapa para ver sus empresas. A nivel contacto: ${N(M.mg.length)} gestionados → ${N(M.eff.length)} efectivos → ${N(cnt(K, (x) => POS.has(x.st)))} con resultado positivo.</p>`;

  const coCount = by(C, (c) => c.key);
  const coMax = Math.max(1, ...Object.values(coCount).map((a) => a.length));
  // Tabla de estados plegable (pedido de BullsEye): se abre al hacer clic
  const coStates = CO_ORDER.filter((r) => coCount[r]);
  s["est-emp"] = `<details class="ra-how ra-fold"><summary>Ver detalle por estado · ${N(coStates.length)} estados · ${N(C.length)} empresas</summary>` + table([{ h: "Estado", f: (r) => `<span style="display:inline-flex;gap:6px;align-items:center"><span class="dot" style="background:${G[CO_G[r][0]].c}"></span>${esc(r === "CONV" ? `En conversaciones con ${cl.name}` : r)}</span>` },
    { h: "Empresas", n: 1, f: (r) => N((coCount[r] || []).length) }, { h: "%", n: 1, f: (r) => P((coCount[r] || []).length / C.length) },
    { h: "", f: (r) => `<div class="bar" style="grid-template-columns:1fr"><div class="t" style="min-width:90px"><i style="width:${(coCount[r] || []).length / coMax * 100}%;background:${G[CO_G[r][0]].c}"></i></div></div>` },
    { h: "Grupo analítico", s: 1, f: (r) => CO_G[r].map((g) => G[g].l).join(" + ") },
    { h: "Qué significa", s: 1, f: (r) => esc(defs.companies[r] ?? "") }], coStates)
    + `</details><div class="grid2" style="margin-top:14px"><div class="rcard"><h4>Destino de las cuentas trabajadas (n=${M.worked.length})</h4>${stack(([
      ["Reunión", (c: any) => c.st === "Reunión Agendada", "var(--g-int)"], ["Seguimiento", (c: any) => c.st === "En seguimiento", "var(--s1)"], ["Conversación existente", (c: any) => c.key === "CONV", "var(--g-rel)"], ["Cliente existente", (c: any) => c.st === "Clientes", "var(--g-rel)"],
      ["Retomar", (c: any) => c.st === "Sin interés ahora - Retomar", "var(--g-fut)"], ["En gestión / LinkedIn", (c: any) => c.st === "En gestión" || c.st === "Gestionada por LinkedIn", "var(--g-act)"], ["No interesados", (c: any) => c.st === "No interesados", "var(--g-rej)"],
      ["Sin comunicación / nutrir", (c: any) => c.st === "Gestionada - sin comunicación" || c.st === "Nutrir", "var(--g-cont)"], ["Sin contactos fit", (c: any) => c.st.includes("sin contactos fit") || c.st.startsWith("Sin contactos"), "var(--g-disp)"], ["No califica", (c: any) => c.st === "No califica", "var(--g-icp)"], ["Empresa ya nutrida", (c: any) => c.st === "Empresa ya nutrida", "var(--g-rec)"],
    ] as [string, (c: any) => boolean, string][]).map(([l, fn, c]) => ({ l, v: cnt(M.worked, fn), c })))}</div>
    <div class="rcard"><h4>Lectura</h4><ul class="clean"><li>${H(`${P(div(cnt(M.worked, (c: any) => ["Reunión Agendada", "En seguimiento"].includes(c.st) || c.key === "CONV"), M.worked.length))} de las cuentas trabajadas terminó en reunión, seguimiento o conversación existente.`)}</li>
    <li>${H(`${P(div(cnt(M.worked, (c: any) => c.st === "No interesados"), M.worked.length))} terminó en rechazo explícito; ${P(div(cnt(M.worked, (c: any) => ["Gestionada - sin comunicación", "Nutrir"].includes(c.st)), M.worked.length))} por no lograr comunicación.`)}</li>
    <li>${I("Los estados de contactabilidad, disponibilidad y ajuste ICP no son fallas del SDR: señalan calidad de base o de canal.")}</li></ul>
    <p class="note">"Nutrir", "Sin contactos - (ya nutrida)", "Gestionada por LinkedIn" y "En conversaciones con [cliente]" pertenecen a dos grupos; el color usa el primero.</p></div></div>`;

  const ctCount = by(K, (x) => x.st);
  s["est-ct"] = `<div class="grid2"><div class="rcard"><h4>Contactos por estado (n=${K.length})</h4>${bars(CT_ORDER.filter((x) => ctCount[x]).map((x) => ({ l: x, v: ctCount[x].length, c: G[CT_G[x]].c, r: P(ctCount[x].length / K.length), tip: `${x}: ${N(ctCount[x].length)}. ${defs.contacts[x] ?? ""}` })))}</div>
  <div class="rcard"><h4>Por grupo analítico</h4>${bars(["pend", "pos", "rej", "cont", "dispc", "cal", "canal", "pausa"].map((g) => ({ l: G[g].l, v: cnt(K, (x) => CT_G[x.st] === g), c: G[g].c })))}
  <p class="note">Pasa el cursor por cada estado para ver su definición oficial. No Contestó ≠ No Interesado · Sin Información de Contacto ≠ rechazo · Contacto No Fit ≠ empresa fuera de ICP. "${PAUSA}" no tiene grupo oficial en el diccionario; se muestra aparte (ver Anexo A3).</p></div></div>`;

  const snR = seg(M, (x) => x.sen);
  s.contactab = `<div class="tiles">${tile("Contacto efectivo", P(k.contactRate), `${N(M.eff.length)} de ${N(M.mg.length)} gestionados`)}${tile("Sin información de contacto", P(k.phoneGap), "problema de disponibilidad, no de interés")}${tile("No contestó (10 intentos)", P(div(cnt(M.mg, (x: any) => x.st === "No Contestó"), M.mg.length)), "problema de contactabilidad")}${tile("Pasaron a LinkedIn", P(div(cnt(M.mg, (x: any) => x.st === "En Gestión LinkedIn"), M.mg.length)), "cambio de canal")}</div>
  <div class="grid2" style="margin-top:14px"><div class="rcard"><h4>Contacto efectivo por seniority</h4>${bars(snR.map((r) => ({ l: `${r.key} (n=${r.mg})`, v: r.cr || 0, c: "var(--s1)" })), { pct: 1, max: 1 })}</div>
  <div class="rcard"><h4>Contacto efectivo por tamaño de empresa</h4>${bars(seg(M, (x) => x.c.size).map((r) => ({ l: `${r.key} (n=${r.mg})`, v: r.cr || 0, c: "var(--s1)" })), { pct: 1, max: 1 })}<p class="note">Base: contactos gestionados (con al menos un intento o estado final).</p></div></div>`;

  const effBy = by(M.eff as any[], (x) => x.st);
  s.conv = `<p class="note" style="margin-top:0">Conversación = contacto efectivo: la persona atendió y hubo intercambio. Una llamada sin respuesta es actividad, no conversación.</p>
  <div class="grid2"><div class="rcard"><h4>Resultado de las ${N(M.eff.length)} conversaciones</h4>${bars(["Reunión Agendada", "Hacer Seguimiento", "Refiere con el Tomador de Decisiones", "Gestionado - No Interesado", "Contacto No Fit para gestión", "NO gestionar"].map((x) => ({ l: x, v: (effBy[x] || []).length, c: G[CT_G[x]].c, r: P(div((effBy[x] || []).length, M.eff.length)) })))}</div>
  <div class="rcard"><h4>Conversaciones por empresa</h4><div class="tiles">${tile("Conversaciones por empresa con contacto", F1(div(M.eff.length, M.coEff.length)))}${tile("% conversaciones con resultado positivo", P(div(cnt(M.eff, (x: any) => POS.has(x.st)), M.eff.length)))}</div>
  <p class="note">Canal de las conversaciones: llamadas ${N(sum(M.eff, (x: any) => x.calls || 0))}, WhatsApp ${N(sum(M.eff, (x: any) => x.wa || 0))}, correo ${N(sum(M.eff, (x: any) => x.em || 0))} (actividades asociadas a contactos efectivos). El canal exacto en que ocurrió la conversación no se registra hoy (ver Anexo A4).</p></div></div>`;

  const mst: [string, string][] = [["Realizada", "var(--g-int)"], ["Pendiente", "var(--s1)"], ["Reprogramada", "var(--g-act)"], ["No-show", "var(--g-cont)"], ["Cancelada", "var(--g-rej)"]];
  const res: [string | null, string][] = [["Oportunidad", "var(--g-int)"], ["Seguimiento", "var(--s1)"], ["Sin avance", "var(--g-disp)"], ["Descartada", "var(--g-rej)"], [null, "var(--g-pend)"]];
  s.reuniones = meetingPanel(M, k.realization) + `<div class="tiles">${tile("Agendadas", N(M.agM.length), M.range ? "con fecha de reunión en el rango" : "")}${tile("Realizadas", N(M.held.length))}${tile("Pendientes", N(cnt(M.agM, (m: any) => m.st === "Pendiente")), "sin las por reagendar")}${tile("No-show", N(M.noshow.length))}${tile("Canceladas", N(M.canc.length))}${tile("Por reagendar", N(cnt(M.agM, (m: any) => m.st === "Reprogramada")), M.reprog.length ? `${N(M.reprog.length)} reagendadas en total, incluye las ya realizadas` : "")}${tile("Tasa de realización", P(k.realization), "sobre reuniones con fecha pasada")}${tile("Empresas con reunión", N(M.coMt.length), `${F1(k.mPerAcc)} reuniones por empresa`)}${tile("Contactos con reunión", N(new Set(M.Mt.map((m: any) => m.ct)).size), `${F1(k.interlocutors)} interlocutores por empresa`)}</div>
  <div class="grid2" style="margin-top:14px"><div class="rcard"><h4>Estado de las ${M.agM.length} reuniones agendadas</h4>${stack(mst.map(([l, c]) => ({ l: mtStLabel(l), v: cnt(M.agM, (m: any) => m.st === l), c })))}</div>
  <div class="rcard"><h4>Qué pasó después de las ${M.held.length} realizadas</h4>${bars(res.map(([l, c]) => ({ l: l || "Sin información de resultado", v: cnt(M.held, (m: any) => (m.res || null) === l), c })))}<p class="note">Agendada ≠ realizada, y reunión ≠ oportunidad: solo se cuenta oportunidad cuando hay resultado registrado o un negocio asociado.</p></div></div>
  ${M.pipe ? `<div class="rcard" style="margin-top:14px"><h4>Pipeline asociado (${M.pipe.n} negocios)</h4>${bars(["Calificación", "Propuesta enviada", "Negociación", "Ganado", "Perdido"].map((st) => ({ l: st, v: sum(M.pipe.byStage[st] || [], (d: any) => d.amount), c: st === "Perdido" ? "var(--g-rej)" : st === "Ganado" ? "var(--g-rel)" : "var(--s1)", r: `(${(M.pipe.byStage[st] || []).length})`, tip: `${st}: ${USD(sum(M.pipe.byStage[st] || [], (d: any) => d.amount))}` })))}<p class="note">Montos en dólares; barras en miles.</p></div>` : `<p class="note">Pipeline: sin información disponible para este cliente.</p>`}`;
  // La evolución de reuniones (agendadas vs realizadas) se quitó a pedido de BullsEye
  // Distribución (antes en Oportunidades → Reuniones, unificada aquí): por país,
  // industria, origen y día/hora de la reunión, sobre las reuniones del período
  s.reuniones += meetingMonthly(M.agM as any[]) + meetingDistribution(M.agM as any[]);

  const qd = by(M.held as any[], (m) => m.q), yn = (v: any) => (v === true ? "Sí" : v === false ? "No" : '<span class="flag">s/i</span>');
  s.calidad = `<div class="tiles">${["hi", "md", "lo", "na"].map((q) => tile(pill(q), N((qd[q] || []).length), P(div((qd[q] || []).length, M.held.length)))).join("")}</div>
  <p class="note">Criterios por reunión realizada: empresa en ICP (A/B), contacto correcto (gerente o superior en área decisora), necesidad identificada, próximo paso definido y resultado con avance. Alta = 4–5 · Media = 2–3 · Baja = 0–1. Si faltan 2 o más campos (necesidad, resultado, feedback), se marca "Sin info suficiente" y no se clasifica.</p>
  ${table([{ h: "Empresa", f: (m) => esc(m.c?.n ?? m.emp) }, { h: "Contacto", s: 1, f: (m) => `${esc(m.k?.n ?? m.ctn ?? "—")}<br>${esc(m.k?.cargo || "sin cargo")}` }, { h: "Fecha", f: (m) => dmy(m.fecha) }, { h: "ICP", f: (m) => yn(m.icpfit) }, { h: "Contacto correcto", f: (m) => yn(m.okct) }, { h: "Necesidad", s: 1, f: (m) => (m.need ? esc(m.need) : '<span class="flag">s/i</span>') }, { h: "Próximo paso", f: (m) => yn(m.next) }, { h: "Feedback cliente", s: 1, f: (m) => (m.fb ? esc(m.fb) : '<span class="flag">s/i</span>') }, { h: "Resultado", f: (m) => esc(m.res) || '<span class="flag">s/i</span>' }, { h: "Calidad", f: (m) => pill(m.q) }],
    M.held.slice().sort((a: any, b: any) => b.fecha.localeCompare(a.fecha)).slice(0, 25))}${M.held.length > 25 ? `<p class="note">Se muestran las 25 más recientes de ${M.held.length}.</p>` : ""}`;

  const fuRow = (x: any) => ({ x, reason: x.sig || x.obj || "" });
  // Solo seguimientos: sin vencidos, fechas, próximo paso, SDR ni motivo (pedido de BullsEye).
  // País = el de la empresa (en Crossnet sale de "País CrossNet", ver sync)
  // Solo los contactos marcados "Hacer Seguimiento" en HubSpot: no los deducidos por actividad (`inf`, pedido de BullsEye 22-dic-2026)
  const fuK = f.K.filter((x: any) => !x.inf);
  s.seguimientos = `<div class="tiles">${tile("Empresas en seguimiento", N(cnt(C, (c) => c.st === "En seguimiento")))}${tile("Empresas por retomar", N(cnt(C, (c) => c.st === "Sin interés ahora - Retomar")))}${tile("Contactos en seguimiento", N(fuK.length), `${cnt(fuK, (x: any) => x.fu === "interes")} con interés activo · marcados en HubSpot`)}</div>
  <h4 class="subh">Contactos en seguimiento</h4>
  ${table([{ h: "Contacto", f: (r) => esc(r.x.n) }, { h: "Empresa", f: (r) => esc(r.x.c?.n) }, { h: "Cargo", s: 1, f: (r) => esc(r.x.cargo || "—") }, { h: "País", f: (r) => esc(r.x.c?.pais || "Sin país") }],
    fuK.slice().sort((a: any, b: any) => String(a.c?.n ?? "").localeCompare(String(b.c?.n ?? ""))).slice(0, 50).map(fuRow))}${fuK.length > 50 ? `<p class="note">Se muestran 50 de ${N(fuK.length)}.</p>` : ""}`;

  const refArea = seg(M, (x) => x.area).filter((a) => a.eff >= 5);
  s.referrals = `<div class="tiles">${tile("Referral rate", P(k.referralRate), "refieren a un decisor / contactos efectivos")}${tile("Referrals", N(rf.refs.length))}${tile("Sin contacto referido creado", N(rf.noChild.length), "potencial sin trabajar")}</div>
  <div class="grid2" style="margin-top:14px"><div class="rcard"><h4>Qué generan los referrals</h4>${bars([{ l: "Referrals", v: rf.refs.length }, { l: "Nuevo contacto creado", v: rf.refd.length }, { l: "Conversación con el referido", v: rf.conv.length }, { l: "Seguimiento", v: rf.fu.length }, { l: "Reunión", v: rf.meet.length }, { l: "Referido aún pendiente de gestión", v: rf.pend.length }].map((x, i) => ({ ...x, c: i < 5 ? "var(--g-int)" : "var(--g-pend)" })))}
  <p class="note">Un referral es avance dentro de la cuenta, no un contacto perdido.${rf.refs.length && !rf.refd.length ? " Sin el vínculo \"Referido por\" no se puede trazar qué generó cada referral (Anexo A4)." : ""}</p></div>
  <div class="rcard"><h4>Referral rate por área (áreas con 5+ contactos efectivos)</h4>${bars(refArea.map((a) => ({ l: `${a.key} (n=${a.eff})`, v: div(a.ref, a.eff) || 0, c: "var(--g-act)" })), { pct: 1 })}</div></div>`;

  // Reconfirmación (piloto): "Reconfirmada" con fecha y hora o, si la reunión
  // sigue pendiente, "En proceso de reconfirmación"
  const reconfCell = (m: any) => {
    if (!m.rcp) return "—";
    if (m.rc === 1) return `<span style="color:var(--good-fg);font-weight:600">✓ Reconfirmada</span>${m.rca ? `<br><span class="note" style="margin:0">${esc(m.rca)}</span>` : ""}`;
    return m.st === "Pendiente" ? `<span style="color:var(--warn-fg);font-weight:600">En proceso de reconfirmación</span>` : "—";
  };
  // §16 Detalle de reuniones (planilla de reuniones, completa)
  const mtRows = [...(M.Mt as any[])].sort((a, b) => (b.fecha || "").localeCompare(a.fecha || ""));
  // País = el de la empresa (en Crossnet "País CrossNet", ver sync); si la reunión no calza con una empresa, el de la planilla
  const mtTxt = { emp: (m: any) => m.c?.n ?? m.emp, sdr: (m: any) => m.sdr, org: (m: any) => m.org || "—", opp: (m: any) => m.oppv || m.res || "—", pais: (m: any) => m.c?.pais || m.pais || "Sin país" };
  // «Por facturar» (solo personas de facturación, vista interna): columna con check y filtro
  const bill = opts.billing && M.source !== "demo" ? opts.billing : null;
  const hasReconf = mtRows.some((m: any) => m.rcp);
  // Tramo SII de la empresa (si el HubSpot del cliente lo tiene, ej. Simplex)
  const hasTramo = mtRows.some((m: any) => m.c?.tramo);
  const tramoOf = (m: any) => m.c?.tramo || "Sin tramo";
  const billCol = 11 + (hasTramo ? 1 : 0) + (hasReconf ? 1 : 0);
  const shotsOn = !!opts.shots && M.source !== "demo";
  const shotCell = (m: any) => `<button type="button" class="ra-btn ra-shotbtn" data-ra-shots="${esc(billingId(m.id))}" data-ra-shotlbl="${esc(`${m.c?.n ?? m.emp ?? ""} · ${dmy(m.fecha)}`)}" title="${m.shs ? esc(m.shs) : "Ver o subir pantallazos de la reunión"}">📎 ${m.shn ? N(m.shn) : "Subir"}</button>`;
  const billed = bill ? mtRows.filter((m: any) => bill[billingId(m.id)]?.value).length : 0;
  s["reuniones-detalle"] = mtRows.length
    ? `<div class="ra-sortlist">${bill ? `<p class="note" style="margin-top:0"><b>Por facturar:</b> <span data-ra-billcount>${billed}</span> de ${N(mtRows.length)} reuniones del período. Marca solo interna (no cambia la planilla); el detalle de quién y cuándo al pasar el mouse.</p>` : ""}${mtRows.length > 5 ? listBar("Buscar empresa o contacto…", [3, 4], [
        { col: 8, all: "Todos los estados", vals: mtRows.map((m: any) => mtStLabel(m.st)) },
        { col: 6, all: "Todos los países", vals: mtRows.map(mtTxt.pais) },
        { col: 9, all: "Todos los orígenes", vals: mtRows.map(mtTxt.org) }, { col: 10, all: "Propuesta / oportunidad", vals: mtRows.map(mtTxt.opp) },
        ...(hasTramo ? [{ col: 11, all: "Todos los tramos SII", vals: mtRows.map(tramoOf) }] : []),
        ...(bill ? [{ col: billCol, all: "Por facturar: todas", vals: ["Sí", "No"] }] : []),
      ], "reuniones") : ""}` + table([
        { h: "Agendada", f: (m) => dmy(m.agendada), v: (m) => m.agendada || "" }, { h: "Reunión", f: (m) => dmy(m.fecha), v: (m) => m.fecha || "" },
        // Hora de la reunión (planilla, hora del país de la reunión); pedido de BullsEye 26-nov-2026
        { h: "Hora", f: (m) => esc(m.hora || "—"), v: (m) => `${m.fecha || ""} ${m.hora || ""}` }, { h: "Empresa", f: (m) => esc(m.c?.n ?? m.emp) },
        { h: "Contacto", s: 1, f: (m) => esc(m.k?.n ?? m.ctn ?? "—") }, { h: "Cargo", s: 1, f: (m) => esc(m.cargo || m.k?.cargo || "—") },
        { h: "País", s: 1, f: (m) => esc(mtTxt.pais(m)) }, { h: "SDR", s: 1, f: (m) => esc(m.sdr) }, { h: "Estado", f: (m) => esc(mtStLabel(m.st)) }, { h: "Origen", s: 1, f: (m) => esc(m.org || "—") },
        { h: "Propuesta / oportunidad", s: 1, f: (m) => esc(m.oppv || m.res || "—") },
        ...(hasTramo ? [{ h: "Tramo SII", s: 1, f: (m: any) => esc(tramoOf(m)) }] : []),
        // Reconfirmación con el prospecto (solo clientes del piloto, ver lib/reconfirmacion)
        ...(hasReconf ? [{ h: "Reconfirmación", s: 1, f: (m: any) => reconfCell(m), v: (m: any) => (m.rc === 1 ? `1 ${m.rca || ""}` : m.rcp && m.st === "Pendiente" ? "0" : "") }] : []),
        ...(bill ? [{ h: "Por facturar", f: (m: any) => billingCell(m.id, bill[billingId(m.id)]), v: (m: any) => (bill[billingId(m.id)]?.value ? "1" : "0") }] : []),
        // Pantallazos con comentarios del cliente (vista interna): abre el panel para verlos o subirlos
        ...(shotsOn ? [{ h: "Pantallazos", f: (m: any) => shotCell(m), v: (m: any) => String(m.shn || 0) }] : []),
      ], mtRows.slice(0, 400), { sort: true }) + `</div><p class="note">${mtRows.length > 400 ? `Se muestran las 400 más recientes de ${N(mtRows.length)}. ` : ""}${M.source === "hubspot" ? "Fuente: planilla de reuniones (Excel de metas)." : ""} Una empresa puede tener varias reuniones.</p>`
    : `<p class="note" style="margin-top:0">Sin reuniones en el período.</p>`;

  // §17 Feedback del cliente (encuesta por reunión realizada)
  // Pantallazos leídos por IA (m.shs) también cuentan como feedback del cliente
  const hasFb = (m: any) => !!m.fbk || !!m.shs || (M.source === "demo" && m.fb != null);
  const fbM = (M.held as any[]).filter(hasFb), fbPend = (M.held as any[]).filter((m) => !hasFb(m));
  const avgOf = (a: any[], f: (x: any) => number | null | undefined) => { const v = a.map(f).filter((x): x is number => x != null && Number.isFinite(x)); return v.length ? sum(v, (x) => x) / v.length : null; };
  const shareYes = (a: any[], f: (x: any) => boolean | null | undefined) => { const v = a.filter((x) => f(x) != null); return v.length ? div(cnt(v, (x) => f(x) === true), v.length) : null; };
  const calAvg = avgOf(fbM, (m) => m.cal), probAvg = avgOf(fbM, (m) => m.prob);
  const props = ["Si", "Falta otra reunión", "No aún", "No"], propC: Record<string, string> = { Si: "var(--g-int)", "Falta otra reunión": "var(--s1)", "No aún": "var(--g-fut)", No: "var(--g-rej)" };
  const withProp = fbM.filter((m) => m.prop);
  s.feedback = `<div class="tiles">${tile("Reuniones realizadas", N(M.held.length))}${tile("Con feedback del cliente", N(fbM.length), `${P(div(fbM.length, M.held.length))} de las realizadas`)}${tile("Calificación promedio", calAvg == null ? "—" : F1(calAvg) + "/10")}${tile("Empresa calificada", P(shareYes(fbM, (m) => m.icpfit)), "según el cliente")}${tile("Contacto calificado", P(shareYes(fbM, (m) => m.okct)), "según el cliente")}${tile("Con propuesta comercial", P(withProp.length ? div(cnt(withProp, (m) => m.prop === "Si"), withProp.length) : null))}${tile("Probabilidad de cierre", probAvg == null ? "—" : P(probAvg / 100), "promedio")}${tile("Pendientes de feedback", N(fbPend.length), "reuniones realizadas sin respuesta")}</div>
  ${withProp.length ? `<div class="rcard" style="margin-top:14px"><h4>¿Hubo propuesta comercial? (n=${withProp.length})</h4>${bars(props.filter((x) => cnt(withProp, (m) => m.prop === x)).map((x) => ({ l: x === "Si" ? "Sí" : x, v: cnt(withProp, (m) => m.prop === x), c: propC[x], r: P(cnt(withProp, (m) => m.prop === x) / withProp.length) })))}</div>` : ""}
  ${fbM.length ? `<h4 class="subh">Respuestas del cliente</h4>` + table([
    { h: "Reunión", f: (m) => dmy(m.fecha) }, { h: "Empresa", f: (m) => esc(m.c?.n ?? m.emp) }, { h: "Contacto", s: 1, f: (m) => esc(m.k?.n ?? m.ctn ?? "—") },
    { h: "Calificación", n: 1, f: (m) => (m.cal == null ? '<span class="flag">s/i</span>' : `${m.cal}/10`) }, { h: "Empresa calificada", f: (m) => yn(m.icpfit) }, { h: "Contacto calificado", f: (m) => yn(m.okct) },
    { h: "Propuesta", s: 1, f: (m) => esc(m.prop === "Si" ? "Sí" : m.prop || "—") }, { h: "Prob. cierre", n: 1, f: (m) => (m.prob == null ? "—" : P(m.prob / 100)) }, { h: "Comentarios", s: 1, f: (m) => [esc(m.com || (M.source === "demo" ? m.fb : "") || ""), m.shs ? `<span class="note">📎 Pantallazo: ${esc(m.shs)}</span>` : ""].filter(Boolean).join("<br>") || "—" },
  ], [...fbM].sort((a, b) => (b.fecha || "").localeCompare(a.fecha || "")).slice(0, 300)) : `<p class="note">Todavía no hay respuestas del cliente en el período.</p>`}`;

  // §22 Score de Desempeño SDR (Allo)
  const ev: any[] = M.cl.callEvals || [];
  if (!ev.length) {
    s["score-sdr"] = `<p class="note" style="margin-top:0"><b>Sin información disponible:</b> no hay llamadas evaluadas por la IA de Allo en el período (requiere números de Allo asignados al cliente en Configuración → Cliente → Allo).</p>`;
  } else {
    const critAvg = SCORE_CARD_CATEGORIES.map((c, i) => ({ l: c.label, v: avgOf(ev, (e) => e.crit?.[i]) })).filter((x) => x.v != null) as { l: string; v: number }[];
    const best = [...critAvg].sort((a, b) => b.v - a.v)[0], worst = [...critAvg].sort((a, b) => a.v - b.v)[0];
    const scoreAvg = avgOf(ev, (e) => e.score) ?? 0;
    const bySdr = Object.entries(by(ev, (e) => e.s)).map(([l, a]) => ({ l, n: a.length, v: avgOf(a, (e) => e.score) ?? 0 })).sort((a, b) => b.v - a.v);
    const sc = (v: number) => (v >= 80 ? "var(--good)" : v >= 60 ? "var(--warn)" : "var(--bad)");
    s["score-sdr"] = `<div class="tiles">${tile("Llamadas evaluadas", N(ev.length), "conectadas con Score de Allo")}${tile("Puntaje promedio", N(Math.round(scoreAvg)) + "/100")}${best ? tile("Mejor criterio", esc(best.l), F1(best.v) + "/5") : ""}${worst ? tile("Criterio a reforzar", esc(worst.l), F1(worst.v) + "/5") : ""}</div>
    <div class="grid2" style="margin-top:14px"><div class="rcard"><h4>Promedio por criterio (sobre 5)</h4>${bars(critAvg.map((x) => ({ l: x.l, v: Math.round(x.v * 10) / 10, c: x.v >= 4 ? "var(--good)" : x.v >= 3 ? "var(--s1)" : "var(--warn)" })), { max: 5 })}</div>
    <div class="rcard"><h4>Puntaje promedio por SDR</h4>${bars(bySdr.map((x) => ({ l: `${x.l} (n=${x.n})`, v: Math.round(x.v), c: sc(x.v) })), { max: 100 })}</div></div>
    ${M.B.length > 1 ? `<div class="rcard" style="margin-top:14px"><h4>Puntaje promedio ${perUnit(M)}</h4>${lineChart([{ n: "Puntaje promedio", c: "var(--s1)", v: (M.B as any[]).map((b) => Math.round(avgOf(ev.filter((e) => inBucket(e.d, b)), (e) => e.score) ?? 0)) }], monthLabels(M))}</div>` : ""}
    <p class="note">El score mide la calidad de la conversación del SDR (apertura, discovery, propuesta de valor, manejo de objeciones, cierre…), no el interés del prospecto. Solo una parte de las llamadas conectadas trae el análisis completo de Allo. No se filtra por país, industria ni wishlist.</p>`;
  }

  // §26 Lo que estamos trabajando (frente al ICP vigente)
  const topBars = (arr: any[], key: (x: any) => string, n = 8) => {
    const g = Object.entries(by(arr, key)).map(([l, a]) => ({ l, v: a.length })).sort((a, b) => b.v - a.v).slice(0, n);
    return g.length ? bars(g.map((x) => ({ ...x, c: "var(--s1)", r: P(x.v / arr.length) }))) : '<p class="note" style="margin-top:0">Sin información disponible.</p>';
  };
  const wk = M.worked as any[], effK = M.eff as any[];
  s["icp-trabajo"] = `<div class="tiles">${tile("Empresas trabajadas", N(wk.length), `de ${N(C.length)} asignadas`)}${tile("Fuera de ICP", N(cnt(wk, (c) => c.st === "No califica")), "marcadas No califica por el SDR")}${tile("Sin contactos ICP", N(cnt(C, (c) => c.st === "Gestionada - sin contactos fit" || c.st === "Sin contactos - (ya nutrida)")))}${tile("Contactos efectivos", N(effK.length), `${N(cnt(K, (x) => x.st === "Contacto No Fit para gestión"))} contactos no fit`)}</div>
  <div class="grid2" style="margin-top:14px"><div class="rcard"><h4>Empresas trabajadas por industria</h4>${topBars(wk, (c) => c.ind || "Sin industria")}</div>
  <div class="rcard"><h4>Empresas trabajadas por país y tamaño</h4>${topBars(wk, (c) => c.pais || "Sin país", 5)}<div style="height:12px"></div>${topBars(wk, (c) => c.size || "Sin dato", 4)}</div>
  <div class="rcard"><h4>Contactos efectivos por área</h4>${topBars(effK, (x) => x.area || "Sin área")}</div>
  <div class="rcard"><h4>Contactos efectivos por seniority</h4>${topBars(effK, (x) => x.sen || "Sin dato")}</div></div>
  <p class="note">Compáralo con el ICP y buyer persona de arriba: si aparecen industrias, tamaños o cargos que no están en el ICP, conviene ajustar la asignación o el ICP.</p>`;

  const ob = K.filter((x) => x.obj), obG = Object.entries(by(ob, (x) => x.obj)).sort((a, b) => b[1].length - a[1].length), op = objectionPattern(M);
  s.objeciones = (ob.length
    ? table([{ h: "Objeción", f: (r) => esc(r[0]) }, { h: "Cantidad", n: 1, f: (r) => r[1].length }, { h: "%", n: 1, f: (r) => P(r[1].length / ob.length) }, { h: "Roles", s: 1, f: (r) => topN(r[1].map((x: any) => x.area)) }, { h: "Industrias", s: 1, f: (r) => topN(r[1].map((x: any) => x.c.ind || "s/i")) }, { h: "País", s: 1, f: (r) => topN(r[1].map((x: any) => x.c.pais)) }, { h: "Tamaño", s: 1, f: (r) => topN(r[1].map((x: any) => x.c.size), null, 1) }], obG)
    : `<p class="note" style="margin-top:0"><b>Sin información disponible:</b> todavía no hay objeciones registradas para este cliente (propiedad "Objeción principal", Anexo A4).</p>`)
    + (ob.length ? `<div class="ins" style="margin-top:14px">${op ? `<div class="in"><span class="ix">→</span><p>${H(`La principal objeción es "${esc(op.obj)}" (${P(op.share)} de ${op.tot} objeciones con motivo).`)}${op.best ? ` ${I(`Aparece especialmente en ${op.best.lab} ${esc(op.best.key)}, donde llega a ${P(op.best.sh)} (n=${op.best.n}).`)}` : ""}</p></div>` : ""}
    <div class="in"><span class="ix">→</span><p>${H(`"No es responsable" (${cnt(ob, (x) => x.obj === "No es responsable")}) viene de contactos No Fit o que refieren; indica calidad de contacto, no rechazo de la propuesta.`)}</p></div></div>` : "")
    + `<p class="note">Fuente: motivo registrado en contactos No Interesado, NO gestionar, Hacer Seguimiento (retomar), Refiere y No Fit.</p>`;

  const sig = Object.entries(by(K.filter((x) => x.sig), (x) => x.sig)).sort((a, b) => b[1].length - a[1].length);
  const posBy = (fn: (x: any) => any) => seg(M, fn).filter((r) => r.eff >= 5).map((r) => ({ l: `${r.key} (n=${r.eff})`, v: r.pos / r.eff, c: "var(--g-int)" }));
  s.senales = `<div class="grid2"><div class="rcard"><h4>Señales de interés registradas (${sum(sig, (x) => x[1].length)})</h4>${sig.length ? bars(sig.map(([l, a]) => ({ l, v: a.length, c: "var(--g-int)" }))) : '<p class="note" style="margin-top:0">Sin información disponible (propiedad "Señal de interés", Anexo A4).</p>'}</div>
  <div class="rcard"><h4>% de conversaciones con señal positiva, por seniority</h4>${bars(posBy((x) => x.sen), { pct: 1, max: 1 })}<h4 style="margin-top:14px">Por tamaño de empresa</h4>${bars(posBy((x) => x.c.size), { pct: 1, max: 1 })}</div></div>
  <div class="rcard" style="margin-top:14px"><h4>Por industria</h4>${bars(posBy((x) => x.c.ind || "Sin industria"), { pct: 1, max: 1 })}<p class="note">Señal positiva = reunión, seguimiento o referral. Segmentos con menos de 5 conversaciones se omiten.</p></div>`;
  // Versión con llamadas de Allo (2-dic-2026): la tarjeta de la izquierda la arma
  // components/radar/InterestSignals.tsx; aquí solo lo calculado del informe
  s["senales-pos"] = `<div class="rcard"><h4>% de conversaciones con señal positiva, por seniority</h4>${bars(posBy((x) => x.sen), { pct: 1, max: 1 })}<h4 style="margin-top:14px">Por tamaño de empresa</h4>${bars(posBy((x) => x.c.size), { pct: 1, max: 1 })}</div>`;
  s["senales-ind"] = `<div class="rcard" style="margin-top:14px"><h4>Por industria</h4>${bars(posBy((x) => x.c.ind || "Sin industria"), { pct: 1, max: 1 })}<p class="note">Señal positiva = reunión, seguimiento o referral. Segmentos con menos de 5 conversaciones se omiten.</p></div>`;

  const discard: [string, string][] = [["No interesados", "Rechazo del decisor"], ["No califica", "Fuera de ICP (decisión del SDR)"], ["Gestionada - sin contactos fit", "No hay interlocutores ICP"], ["Sin contactos - (ya nutrida)", "Nutrida sin contactos nuevos"], ["Gestionada - sin comunicación", "No se logró hablar con nadie"], ["Clientes", "Ya es cliente del cliente"]];
  const recovTxt: Record<string, string> = { "No interesados": "Revisar en 6–12 meses si cambia contexto", "No califica": "No, salvo cambio de ICP", "Gestionada - sin contactos fit": "Sí, con nueva búsqueda de contactos", "Sin contactos - (ya nutrida)": "Sí, con otra fuente de datos", "Gestionada - sin comunicación": "Sí, con otro canal o nutrición", "Clientes": "Oportunidad de upsell para el cliente" };
  const rejObj = Object.entries(by(C.filter((c) => c.st === "No interesados").flatMap((c) => c.K.filter((x: any) => REJ.has(x.st) && x.obj)), (x: any) => x.obj)).sort((a, b) => b[1].length - a[1].length);
  // Clic en un motivo (o su cantidad) muestra sus empresas (mismo mecanismo del funnel)
  const dIdx = (r: [string, string]) => discard.indexOf(r);
  const dBtn = (r: [string, string], label: string) => cnt(C, (c) => c.st === r[0]) ? `<button type="button" class="ra-link" data-ra-stage="d${dIdx(r)}" title="Ver empresas">${label}</button>` : label;
  s.descartadas = `<div class="rcard">` + table([{ h: "Motivo de salida", f: (r) => dBtn(r, esc(r[0])) }, { h: "Qué significa", s: 1, f: (r) => r[1] }, { h: "Empresas", n: 1, f: (r) => dBtn(r, String(cnt(C, (c) => c.st === r[0]))) }, { h: "% trabajadas", n: 1, f: (r) => P(cnt(C, (c) => c.st === r[0]) / Math.max(1, k.worked)) }, { h: "¿Recuperable?", s: 1, f: (r) => recovTxt[r[0]] }], discard)
    + discard.map((r, i) => `<div class="fco-list" data-ra-stage-list="d${i}" hidden><h4>${esc(r[0])} · ${N(cnt(C, (c) => c.st === r[0]))} empresas</h4>${coList(C.filter((c) => c.st === r[0]))}</div>`).join("")
    + `<p class="note">Haz clic en un motivo o en su cantidad para ver las empresas.</p></div>`
    // Sin la propiedad "Objeción principal" en HubSpot la tarjeta no se muestra: los motivos salen de las llamadas (§18 Objeciones)
    + (rejObj.length ? `<div class="rcard" style="margin-top:14px"><h4>Motivo del rechazo en empresas "No interesados"</h4>${bars(rejObj.map(([l, a]) => ({ l, v: a.length, c: "var(--g-rej)" })))}</div>` : "");

  const icpS = segCo(M, (c) => "ICP " + c.icp).sort((a, b) => a.key.localeCompare(b.key));
  const icpBad = cnt(M.worked, (c: any) => c.st === "No califica"), noFit = cnt(M.mg, (x: any) => x.st === "Contacto No Fit para gestión");
  const hasTier = C.some((c) => ["A", "B", "C"].includes(c.icp));
  s.icp = `<div class="tiles">${tile("Empresas fuera de ICP", P(div(icpBad, k.worked)), `${icpBad} marcadas "No califica"`)}${tile("Contactos no fit", P(div(noFit, M.mg.length)), "persona equivocada dentro de la empresa")}${tile("Empresas sin contactos ICP", N(cnt(C, (c) => c.st === "Gestionada - sin contactos fit" || c.st === "Sin contactos - (ya nutrida)")))}</div>
  <div style="margin-top:14px">${table([{ h: "Segmento ICP", f: (r) => esc(r.key) }, { h: "Empresas", n: 1, f: (r) => r.co }, { h: "Cobertura", n: 1, f: (r) => P(r.cov) }, { h: "Contacto efectivo", n: 1, f: (r) => P(r.cr) }, { h: "Con reunión", n: 1, f: (r) => r.coMt }, { h: "Reunión / trabajada", n: 1, f: (r) => P(r.mRate) + small(r) }, { h: "Oportunidades", n: 1, f: (r) => r.opp }], icpS)}</div>
  <p class="note">${M.source === "demo" ? "El tier ICP (A/B/C) es una propiedad propuesta: hoy no existe en HubSpot y en los datos demo está simulada." : hasTier ? "Tier ICP leído de HubSpot." : "El tier ICP (A/B/C) todavía no está registrado en HubSpot (Anexo A4): solo se puede medir \"No califica\" de forma binaria."}</p>`;

  const roleCols: Col[] = [{ h: "Segmento", f: (r) => esc(r.key) + small(r) }, { h: "Contactos", n: 1, f: (r) => r.n }, { h: "Gestionados", n: 1, f: (r) => r.mg }, { h: "Efectivos", n: 1, f: (r) => r.eff }, { h: "Contacto→conv.", n: 1, f: (r) => P(r.cr) }, { h: "Conv.→reunión", n: 1, f: (r) => P(r.c2m) }, { h: "Contacto→reunión", n: 1, f: (r) => P(r.k2m) }, { h: "Reuniones", n: 1, f: (r) => r.meet }, { h: "Seguim.", n: 1, f: (r) => r.fu }, { h: "Rechazo", n: 1, f: (r) => P(div(r.rej, r.eff)) }, { h: "Referral", n: 1, f: (r) => P(div(r.ref, r.eff)) }, { h: "Sin contacto", n: 1, f: (r) => P(div(r.nr, r.mg)) }];
  const areasR = seg(M, (x) => x.area), okA = areasR.filter((a) => !a.small), mx = (arr: any[], fn: (a: any) => number) => arr.slice().sort((a, b) => fn(b) - fn(a))[0];
  s.rol = `<h4 class="subh" style="margin-top:0">Por área</h4>${table(roleCols, areasR, { dim: (r) => r.small })}
  <h4 class="subh">Por seniority</h4>${table(roleCols, seg(M, (x) => x.sen), { dim: (r) => r.small })}
  ${okA.length >= 2 ? `<div class="tiles" style="margin-top:14px">${tile("Responde más", esc(mx(okA, (a) => a.cr).key), P(mx(okA, (a) => a.cr).cr) + " contacto efectivo")}${tile("Más reuniones", esc(mx(okA, (a) => a.c2m).key), P(mx(okA, (a) => a.c2m).c2m) + " conv.→reunión")}${tile("Más seguimiento", esc(mx(okA, (a) => a.fu / a.eff).key), P(mx(okA, (a) => a.fu / a.eff).fu / mx(okA, (a) => a.fu / a.eff).eff))}${tile("Rechaza más", esc(mx(okA, (a) => a.rej / a.eff).key), P(mx(okA, (a) => a.rej / a.eff).rej / mx(okA, (a) => a.rej / a.eff).eff))}${tile("Menor contactabilidad", esc(mx(okA, (a) => a.nr / a.mg).key), P(mx(okA, (a) => a.nr / a.mg).nr / mx(okA, (a) => a.nr / a.mg).mg) + " sin contacto")}${tile("Más referrals", esc(mx(okA, (a) => a.ref / a.eff).key), P(mx(okA, (a) => a.ref / a.eff).ref / mx(okA, (a) => a.ref / a.eff).eff))}</div>` : ""}
  <p class="note">Filas en gris: menos de ${MIN_N} contactos efectivos; se muestran pero no se usan para concluir. Los destacados solo consideran segmentos con muestra suficiente.</p>`;

  const indR = segCo(M, (c) => c.ind || "Sin industria"), okI = indR.filter((r) => !r.small && r.key !== "Sin industria");
  const coCols = (lab: string): Col[] => [{ h: lab, f: (r) => esc(r.key) + small(r) }, { h: "Empresas", n: 1, f: (r) => r.co }, { h: "Trabajadas", n: 1, f: (r) => r.worked }, { h: "Contactos", n: 1, f: (r) => r.ct }, { h: "Actividades", n: 1, f: (r) => N(r.acts) }, { h: "Conversaciones", n: 1, f: (r) => r.eff }, { h: "Reuniones", n: 1, f: (r) => r.mt }, { h: "Realizadas", n: 1, f: (r) => r.held }, { h: "Realización", n: 1, f: (r) => P(r.real) }, { h: "Reunión / trabajada", n: 1, f: (r) => P(r.mRate) }, { h: "Seguim.", n: 1, f: (r) => r.fu }, { h: "Oport.", n: 1, f: (r) => r.opp }];
  let indHi = "";
  if (okI.length >= 2) {
    const best = mx(okI, (r) => r.mRate), worst = okI.slice().sort((a, b) => a.mRate - b.mRate)[0], under = indR.filter((r) => r.co >= 5).sort((a, b) => a.cov - b.cov)[0];
    const posRate = (r: any) => (r.conv ? cnt(C.filter((c) => (c.ind || "Sin industria") === r.key), (c) => c.pos) / r.conv : 0);
    const pot = okI.filter((r) => r !== best).sort((a, b) => posRate(b) - posRate(a))[0];
    const obI = Object.entries(by(K.filter((x) => x.obj && x.obj !== "No es responsable"), (x) => x.c.ind || "s/i")).filter(([, a]) => a.length >= 6).map(([ind, a]) => { const t = Object.entries(by(a, (x: any) => x.obj)).sort((p, q) => q[1].length - p[1].length)[0]; return [ind, t[0], t[1].length / a.length, a.length] as [string, string, number, number]; }).sort((a, b) => b[2] - a[2])[0];
    indHi = `<div class="tiles" style="margin-top:14px">${tile("Mejor industria", esc(best.key), `${P(best.mRate)} reunión por empresa trabajada`)}${tile("Peor industria", esc(worst.key), `${P(worst.mRate)} reunión por empresa trabajada`)}${pot ? tile("Con potencial", esc(pot.key), "alta proporción de interés sobre conversaciones") : ""}${under ? tile("Subtrabajada", esc(under.key), `cobertura ${P(under.cov)}`) : ""}${obI ? tile("Objeción específica", esc(obI[0]), `${esc(obI[1])}: ${P(obI[2])} (n=${obI[3]})`) : ""}</div>`;
  }
  s.industria = table(coCols("Industria"), indR, { dim: (r) => r.small }) + indHi + `<p class="note">Filas en gris: menos de 8 empresas trabajadas. Unidad de reuniones: reuniones (no empresas).</p>`;

  const paisR = segCo(M, (c) => c.pais);
  s.pais = paisR.length < 2 ? `<p class="note" style="margin-top:0">Este cliente opera en un solo mercado (${esc(paisR[0]?.key ?? "—")}); no aplica comparación por país.</p>` : table(coCols("País"), paisR, { dim: (r) => r.small }) + `<p class="note">No se asume que todos los mercados se comporten igual: comparar tasas, no volúmenes.</p>`;

  const sdrR = cl.sdrs.map((sd: string) => {
    const Cs = C.filter((c) => c.sdr === sd), Ks = K.filter((x) => x.sdr === sd), Ms = M.Mt.filter((m: any) => m.sdr === sd), eff = Ks.filter((x) => x.eff), ce = Cs.filter((c) => c.effK.length);
    const hq = M.held.filter((m: any) => m.sdr === sd && m.q !== "na");
    return {
      sd, co: cnt(Cs, (c) => c.worked), mg: cnt(Ks, (x) => x.mg), eff: eff.length, cr: div(eff.length, cnt(Ks, (x) => x.mg)), mt: Ms.length, held: cnt(Ms, (m: any) => m.st === "Realizada"), fu: cnt(Ks, (x) => x.st === "Hacer Seguimiento"), ref: cnt(Ks, (x) => x.st === "Refiere con el Tomador de Decisiones"),
      c2m: div(cnt(Ks, (x) => x.st === "Reunión Agendada"), eff.length), multi: div(cnt(ce, (c) => c.effK.length >= 2), ce.length), q: hq.length >= 3 ? div(cnt(hq, (m: any) => m.q !== "lo"), hq.length) : null, calls: sum(Ks, (x) => x.calls || 0),
      hot: cnt(Ks, (x) => x.st === "Hot Calling 🔥"), over: cnt(f.overdue, (x: any) => x.sdr === sd), none: cnt(f.none, (x: any) => x.sdr === sd), idle: cnt(Cs, (c) => c.st === "Asignada" && c.asg < d30), multiPend: cnt(Cs, (c) => cnt(c.K, (x: any) => PEND.has(x.st)) >= 3),
      base: cnt(Ks, (x) => x.st === "Sin Información de Contacto" || x.st === "Contacto No Fit para gestión"),
    };
  });
  s.sdr = table([{ h: "SDR", f: (r) => esc(r.sd) }, { h: "Empresas gestionadas", n: 1, f: (r) => r.co }, { h: "Contactos gestionados", n: 1, f: (r) => r.mg }, { h: "Efectivos", n: 1, f: (r) => r.eff }, { h: "Contacto efectivo", n: 1, f: (r) => P(r.cr) }, { h: "Reuniones", n: 1, f: (r) => r.mt }, { h: "Realizadas", n: 1, f: (r) => r.held }, { h: "Seguim.", n: 1, f: (r) => r.fu }, { h: "Referrals", n: 1, f: (r) => r.ref }, { h: "Conv.→reunión", n: 1, f: (r) => P(r.c2m) }, { h: "Multi-thread", n: 1, f: (r) => P(r.multi) }, { h: "Calidad Alta/Media", n: 1, f: (r) => (r.q == null ? '<span class="flag">s/i</span>' : P(r.q)) }], sdrR)
    + `<h4 class="subh">Disciplina operativa (lo que sí depende del SDR)</h4>`
    + table([{ h: "SDR", f: (r) => esc(r.sd) }, { h: "Hot Calling pendientes", n: 1, f: (r) => r.hot }, { h: "Seguim. vencidos", n: 1, f: (r) => r.over }, { h: "Conversaciones sin próxima acción", n: 1, f: (r) => r.none }, { h: "Empresas asignadas +30 días sin gestión", n: 1, f: (r) => r.idle }, { h: "Cuentas con 3+ contactos pendientes", n: 1, f: (r) => r.multiPend }, { h: "Llamadas (actividad)", n: 1, f: (r) => `<span style="color:var(--muted)">${N(r.calls)}</span>` }, { h: "Contactos con problema de base", n: 1, f: (r) => `<span style="color:var(--muted)">${r.base}</span>` }], sdrR)
    + `<p class="note">Las llamadas son actividad operativa, no indicador de éxito. "Problema de base" (sin teléfono o contacto no fit) se muestra como contexto y no penaliza al SDR.${cl.sdrs.length === 1 ? " Un solo SDR asignado: no hay comparación interna." : ""}</p>`;

  const TM: any[] = M.trendM, th = Math.floor(TM.length / 2);
  const trendLab = th ? `${TM[TM.length - th].lab}–${TM[TM.length - 1].lab} vs ${TM[TM.length - 2 * th].lab}–${TM[TM.length - th - 1].lab}` : "";
  const actEvo = M.ad.dated ? `<div class="rcard" style="margin-top:16px"><h4>Actividades ${perUnit(M)} y canal</h4>${lineChart(CHANNELS.filter((x) => M.ad.tot[x.k]).map((x) => ({ n: x.l, c: x.c, v: M.ad.months.map((m: any) => m[x.k]) })), monthLabels(M))}<p class="note">Actividades asociadas a las empresas del universo o a sus contactos, por fecha de la actividad.</p></div>` : "";
  s.evolucion = `<div class="grid2"><div class="rcard"><h4>Reuniones ${perUnit(M)}</h4>${lineChart([{ n: "Agendadas", c: "var(--s1)", v: M.month.map((m: any) => m.sch) }, { n: "Realizadas", c: "var(--s2)", v: M.month.map((m: any) => m.held) }], monthLabels(M))}</div>
  <div class="rcard"><h4>Actividad de cuentas ${perUnit(M)}</h4>${lineChart([{ n: "Empresas asignadas", c: "var(--s1)", v: M.month.map((m: any) => m.asg) }, { n: "Contactos efectivos (por última actividad)", c: "var(--s2)", v: M.month.map((m: any) => m.eff) }], monthLabels(M))}</div></div>
  <p class="note">${partialNote(M)}Tendencia de reuniones (${trendLab}, normalizado): ${h.ratio == null ? "sin datos" : (h.ratio >= 1 ? "+" : "") + P(h.ratio - 1)}. Los contactos efectivos usan la fecha de última actividad como aproximación; con el historial de cambios de estado de HubSpot se podrá fechar cada transición.</p>${actEvo}`;

  s["stock-op"] = `<div class="tiles">${tile("Empresas asignadas sin gestión", N(cnt(C, (c) => c.st === "Asignada")), `${cnt(C, (c) => c.st === "Asignada" && c.asg < d30)} con más de 30 días`)}${tile("Hot Calling 🔥", N(cnt(K, (x) => x.st === "Hot Calling 🔥")), "gestión inmediata")}${tile("Por gestionar", N(cnt(K, (x) => x.st === "Por gestionar")))}${tile("Buscar", N(cnt(K, (x) => x.st === "Buscar")), "búsqueda de teléfono")}${tile("Seguimientos vencidos", N(f.overdue.length))}${tile("Contactos pendientes", N(cnt(K, (x) => PEND.has(x.st))), "total Hot + Por gestionar + Buscar")}</div>
  <p class="note">Responde a: ¿cuánto trabajo pendiente existe? Incluye ${N(cnt(K, (x) => x.nuevo))} contactos nuevos agregados en empresas ya nutridas.</p>`;

  const multiLive = C.filter((c) => c.effK.length >= 2 && ["En seguimiento", "Reunión Agendada", "Sin interés ahora - Retomar"].includes(c.st));
  s["stock-opp"] = `<div class="tiles">${tile("Empresas en seguimiento", N(cnt(C, (c) => c.st === "En seguimiento")))}${tile("Contactos con interés activo", N(cnt(K, (x) => x.fu === "interes")))}${tile("Referrals por trabajar", N(rf.noChild.length + rf.pend.length))}${tile("Reuniones pendientes", N(M.pendM.length))}${tile("Empresas multi-thread activas", N(multiLive.length))}${tile("Proyectos futuros", N(cnt(K, (x) => x.sig === "Indica proyecto futuro")), "contactos que anticipan proyecto")}${tile("Conversaciones activas", N(cnt(K, (x) => x.sig === "Conversación activa")), "WhatsApp abierto")}</div>
  <p class="note">Responde a: ¿cuánto potencial comercial está vivo hoy? Se separa del stock operativo para no mezclar oportunidad con carga de trabajo.</p>`;

  // En orden de prioridad: primero lo más cercano a volver (pidió retomar), al final Nutrir
  const recReason: Record<string, [string, string]> = { "Sin interés ahora - Retomar": ["Pidió retomar: demanda con fecha", "Retomar en la fecha acordada con contenido nuevo"], "Empresa ya nutrida": ["Tiene contactos nuevos listos", "Tomar como asignación nueva"], "Gestionada por LinkedIn": ["Canal alternativo en curso", "Seguir cadencia LinkedIn y volver a teléfono si responde"], "Gestionada - sin comunicación": ["Se agotaron intentos sin respuesta", "Reintentar en 90 días por otro canal"], "Sin contactos - (ya nutrida)": ["Falta dato, no interés", "Buscar con otra fuente (LinkedIn Sales Nav, referidos)"], "Nutrir": ["Nadie contestó: problema de canal, no de interés", "Nutrir y reasignar con nuevos contactos"] };
  const recOrder = Object.keys(recReason), icpRank = (t: string) => ({ A: 0, B: 1, C: 2 } as Record<string, number>)[t] ?? 3;
  const recov = C.filter((c) => recReason[c.st]);
  s.recuperables = `<div class="tiles">${Object.keys(recReason).map((st) => tile(esc(st), N(cnt(C, (c) => c.st === st)))).join("")}</div>
  <div style="margin-top:14px">${table([{ h: "Empresa", f: (c) => esc(c.n) }, { h: "Estado", s: 1, f: (c) => esc(c.st) }, { h: "Industria", s: 1, f: (c) => esc(c.ind || "—") }, { h: "ICP", f: (c) => esc(c.icp) }, { h: "Contactos", n: 1, f: (c) => c.nct || 0 }, { h: "Por qué puede volver", s: 1, f: (c) => recReason[c.st][0] }, { h: "Acción sugerida", s: 1, f: (c) => recReason[c.st][1] + (c.next ? ` (${dmy(c.next)})` : "") }], recov.sort((a, b) => recOrder.indexOf(a.st) - recOrder.indexOf(b.st) || icpRank(a.icp) - icpRank(b.icp) || (b.nct || 0) - (a.nct || 0)).slice(0, 30))}</div>
  <p class="note">${recov.length} cuentas recuperables en total; se muestran 30, primero las más cercanas a volver (pidieron retomar, ya nutridas, en LinkedIn…) y Nutrir al final; dentro de cada estado, por ICP y número de contactos. Ninguna debe contarse como pérdida definitiva.</p>`;

  const ins = insights(M);
  s.inteligencia = ins.length ? `<div class="ins">${ins.map((x, i) => `<div class="in" style="--c:var(--accent)"><span class="ix">${String(i + 1).padStart(2, "0")}</span><p>${esc(x.t)}</p><div class="ev"><b>Dato:</b> ${esc(x.ev)}<br><b>Interpretación:</b> ${esc(x.i)}</div></div>`).join("")}</div>` : `<p class="note">No hay volumen suficiente para generar patrones confiables en este cliente.</p>`;
  const lr = learnings(M);
  s.aprendizajes = lr.length ? `<div class="ins">${lr.map((x, i) => `<div class="in" style="--c:var(--teal)"><span class="ix">${String(i + 1).padStart(2, "0")}</span><p><span class="tag" style="margin-right:8px">${x[0]}</span>${esc(x[1])}</p><div class="ev">${esc(x[2])}</div></div>`).join("")}</div>` : `<p class="note">Todavía no hay muestra suficiente para extraer aprendizajes del mercado.</p>`;

  const prioRank: Record<string, number> = { Alta: 0, Media: 1, Baja: 2 };
  const opps = C.filter((c) => c.prio).sort((a, b) => prioRank[a.prio] - prioRank[b.prio]);
  s.oportunidades = `<div class="tiles">${["Alta", "Media", "Baja"].map((p) => tile(prioPill(p), N(cnt(opps, (c) => c.prio === p)), "empresas")).join("")}</div>
  <div style="margin-top:14px">${table([{ h: "Prioridad", f: (c) => prioPill(c.prio) }, { h: "Empresa", f: (c) => esc(c.n) }, { h: "Estado", s: 1, f: (c) => esc(c.st) }, { h: "ICP", f: (c) => esc(c.icp) }, { h: "Interlocutores", s: 1, f: (c) => c.effK.map((x: any) => esc(x.cargo || x.area)).join(", ") || "—" }, { h: "Por qué", s: 1, f: (c) => esc(c.why) }, { h: "Siguiente acción", s: 1, f: (c) => esc((c.K.find((x: any) => x.st === "Reunión Agendada" || x.st === "Hacer Seguimiento" || x.st === "Refiere con el Tomador de Decisiones") || c.K[0] || {}).ps || "—") }], opps.slice(0, 30))}</div>
  <p class="note">Puntaje: reunión realizada con avance +3, reunión próxima +2, interés activo +2, referral sin trabajar +2, referido pendiente +1, proyecto futuro +1, varios interlocutores +1, ICP A +1. Alta ≥ 4 · Media 2–3 · Baja 1.</p>`;

  const recList = (R: [string, string, string][], c: string) => (R.length ? `<div class="ins">${R.map((x, i) => `<div class="in" style="--c:${c}"><span class="ix">${String(i + 1).padStart(2, "0")}</span><p><span class="tag" style="margin-right:8px">${x[0]}</span>${esc(x[1])}</p><div class="ev"><b>Evidencia:</b> ${esc(x[2])}</div></div>`).join("")}</div>` : `<p class="note">Sin recomendaciones gatilladas por los datos actuales.</p>`);
  s["rec-be"] = recList(recsBE(M), "var(--magenta)");
  s["rec-cli"] = recList(recsCli(M), "var(--g-act)");

  Object.assign(s, annex(M, mapping));
  return s;
}

/* ---------- tablas maestras (filas + columnas, el filtro/exportación va en React) ---------- */
export function masterCompanyCols(M: Model): (Col & { x: (r: any) => any })[] {
  const cl = M.cl;
  const hasWl = (M.C as any[]).some((c) => c.wl);
  const cols: (Col & { x: (r: any) => any })[] = [
    { h: "Empresa", f: (c) => esc(c.n), x: (c) => c.n },
    { h: "Cliente", s: 1, f: () => esc(cl.name), x: () => cl.name },
    { h: "País", s: 1, f: (c) => esc(c.pais), x: (c) => c.pais },
    { h: "Industria", s: 1, f: (c) => esc(c.ind || "—"), x: (c) => c.ind || "" },
    { h: "ICP", f: (c) => esc(c.icp), x: (c) => c.icp },
    { h: "SDR", s: 1, f: (c) => esc(c.sdr), x: (c) => c.sdr },
    { h: "Status Empresa", s: 1, f: (c) => esc(c.st), x: (c) => c.st },
    { h: "Contactos", n: 1, f: (c) => c.nct || 0, x: (c) => c.nct || 0 },
    { h: "Gestionados", n: 1, f: (c) => c.nmg || 0, x: (c) => c.nmg || 0 },
    { h: "Efectivos", n: 1, f: (c) => c.neff || 0, x: (c) => c.neff || 0 },
    { h: "Roles", s: 1, f: (c) => esc((c.areas || []).join(", ")), x: (c) => (c.areas || []).join(", ") },
    { h: "Actividades", n: 1, f: (c) => N(c.acts || 0), x: (c) => c.acts || 0 },
    { h: "Canales", s: 1, f: (c) => esc(CHANNELS.filter((x) => c.ch?.[x.k]).map((x) => x.l).join(", ") || "—"), x: (c) => CHANNELS.filter((x) => c.ch?.[x.k]).map((x) => x.l).join(", ") },
    { h: "R. agendadas", n: 1, f: (c) => c.msch || 0, x: (c) => c.msch || 0 },
    { h: "R. realizadas", n: 1, f: (c) => c.mheld || 0, x: (c) => c.mheld || 0 },
    { h: "Seguimiento", f: (c) => (c.fu ? "Sí" : "No"), x: (c) => (c.fu ? "Sí" : "No") },
    { h: "Oportunidad", f: (c) => (c.opp ? "Sí" : "No"), x: (c) => (c.opp ? "Sí" : "No") },
    { h: "Profundidad", s: 1, f: (c) => esc(c.depth), x: (c) => c.depth },
    { h: "Prioridad", f: (c) => prioPill(c.prio), x: (c) => c.prio },
  ];
  // Wishlist del cliente, solo si la propiedad trae valores
  if (hasWl) cols.splice(4, 0, { h: "Wishlist", s: 1, f: (c) => esc(c.wl || "—"), x: (c) => c.wl || "" });
  return cols;
}
export function masterContactCols(M: Model): (Col & { x: (r: any) => any })[] {
  const mByCt = new Map((M.Mt as any[]).map((m) => [m.ct, m]));
  const acts = (x: any) => (x.calls || 0) + (x.wa || 0) + (x.li || 0) + (x.em || 0);
  const refTxt = (x: any) => (x.st === "Refiere con el Tomador de Decisiones" ? "Refiere" : x.refBy ? "Referido" : "—");
  return [
    { h: "Contacto", f: (x) => esc(x.n), x: (x) => x.n },
    { h: "Empresa", s: 1, f: (x) => esc(x.c?.n), x: (x) => x.c?.n ?? "" },
    { h: "Cargo", s: 1, f: (x) => esc(x.cargo || "—"), x: (x) => x.cargo || "" },
    { h: "Área", s: 1, f: (x) => esc(x.area), x: (x) => x.area },
    { h: "País", s: 1, f: (x) => esc(x.c?.pais), x: (x) => x.c?.pais ?? "" },
    { h: "SDR", s: 1, f: (x) => esc(x.sdr), x: (x) => x.sdr },
    { h: "Status Contacto", s: 1, f: (x) => esc(x.st), x: (x) => x.st },
    { h: "Actividades", n: 1, f: acts, x: acts },
    { h: "Intentos", n: 1, f: (x) => x.att || 0, x: (x) => x.att || 0 },
    { h: "Contactado", f: (x) => (x.eff ? "Sí" : "No"), x: (x) => (x.eff ? "Sí" : "No") },
    { h: "Interés", s: 1, f: (x) => esc(x.sig || "—"), x: (x) => x.sig || "" },
    { h: "Seguimiento", f: (x) => (x.st === "Hacer Seguimiento" ? "Sí" : "No"), x: (x) => (x.st === "Hacer Seguimiento" ? "Sí" : "No") },
    { h: "Reunión", s: 1, f: (x) => esc(mByCt.get(x.id)?.st ?? "—"), x: (x) => mByCt.get(x.id)?.st ?? "" },
    { h: "Referral", s: 1, f: refTxt, x: refTxt },
    { h: "Próximo paso", s: 1, f: (x) => esc(x.ps), x: (x) => x.ps },
  ];
}
export const companyStatusLabel = (key: string, clientName: string) => (key === "CONV" ? `En conversaciones con ${clientName}` : key);

/* ---------- anexo: validación de datos ---------- */
export function annex(M: Model, mapping?: { label: string; property: string | null }[] | null) {
  const C: any[] = M.C, K: any[] = M.K, s: Record<string, string> = {};
  const props: [string, string, string, string, string][] = [
    ["Empresa", "Status de la asignación - SDR", "propiedad personalizada (enumeración)", "Estado de gestión de la cuenta", "ok"],
    ["Empresa", "Cliente BullsEye", "propiedad personalizada o lista por cliente", "Separar universos por cliente", "req"],
    ["Empresa", "Nombre, Industria, País", "name · industry · country", "Segmentación", "ok"],
    ["Empresa", "Tamaño", "numberofemployees / annualrevenue", "Pyme / Mid-market / Enterprise (tramos en Configuración)", "ok"],
    ["Empresa", "SDR asignado", "hubspot_owner_id o propiedad SDR", "Análisis por SDR", "ok"],
    ["Empresa", "Fecha de asignación", "propiedad personalizada o historial de la propiedad de status", "Cobertura en el tiempo, empresas sin gestión", "req"],
    ["Empresa", "Tier ICP", "no existe (propuesta)", "Análisis ICP", "new"],
    ["Contacto", "Asignación BullsEye por Llamar", "propiedad personalizada (enumeración)", "Estado de gestión del contacto", "ok"],
    ["Contacto", "Cargo", "jobtitle", "Análisis por rol", "ok"],
    ["Contacto", "Área y seniority", "no existe: derivar de jobtitle o crear propiedades", "Análisis por rol comparable", "new"],
    ["Contacto", "Última actividad / próxima actividad", "notes_last_contacted · notes_next_activity_date", "Seguimientos vencidos y próximos", "ok"],
    ["Contacto", "Referido por", "no existe (propuesta: etiqueta de asociación contacto–contacto)", "Trazar qué genera cada referral", "new"],
    ["Contacto", "Objeción / señal de interés", "hoy en texto libre de notas", "Objeciones y señales sin depender de lectura manual", "new"],
    ["Actividad", "Llamadas", "objeto Calls: hs_call_disposition · hs_call_duration · hs_timestamp", "Intentos, conversación real (disposición Conectado)", "ok"],
    ["Actividad", "WhatsApp / LinkedIn", "objeto Communications (canal) o notas", "Mix de canales", "req"],
    ["Actividad", "Notas y tareas", "hs_note_body · tareas con fecha", "Objeciones, próximo paso", "ok"],
    ["Reunión", "Reunión", "objeto Meetings: hs_meeting_start_time · hs_meeting_outcome", "Agendada / realizada / no-show / cancelada / reprogramada", "ok"],
    ["Reunión", "Resultado y feedback de la reunión", "no existe (propuesta)", "Calidad y oportunidad", "new"],
    ["Negocio", "Oportunidad / pipeline", "objeto Deals: pipeline · dealstage · amount · createdate", "Oportunidades y pipeline (solo si el cliente lo registra)", "req"],
  ];
  const stt: Record<string, string> = { ok: '<span class="pill hi">Disponible</span>', req: '<span class="pill md">Requiere configuración</span>', new: '<span class="pill lo">No existe: crear</span>' };
  s["datos-prop"] = `<p class="note" style="margin-top:0">Mapeo esperado a partir de la estructura estándar de HubSpot más las dos propiedades clave. Los nombres internos de las propiedades personalizadas se confirman en Configuración del Pulso ABM.</p>`
    + table([{ h: "Objeto", f: (r) => r[0] }, { h: "Dato", f: (r) => esc(r[1]) }, { h: "Propiedad HubSpot", s: 1, f: (r) => `<code>${esc(r[2])}</code>` }, { h: "Uso en el informe", s: 1, f: (r) => esc(r[3]) }, { h: "Estado", f: (r) => stt[r[4]] }], props)
    + (mapping && mapping.length
      ? `<h4 class="subh">Nombres internos usados en la última sincronización</h4>` + table([{ h: "Dato", f: (r) => esc(r.label) }, { h: "Nombre interno", s: 1, f: (r) => (r.property ? `<code>${esc(r.property)}</code>` : '<span class="flag">no encontrada: se muestra "Sin información disponible"</span>') }], mapping)
      : "");
  s["datos-metr"] = `<div class="grid2"><div class="rcard"><h4>Se calculan directamente</h4><ul class="clean"><li>Cobertura, estados de empresa y contacto, destino de cuentas</li><li>Contactabilidad, referral rate, multi-threading y profundidad</li><li>Reuniones agendadas, realizadas, no-show, canceladas y reprogramadas (hs_meeting_outcome)</li><li>Seguimientos vencidos y próximos (fecha de próxima actividad)</li><li>Stock operativo y de oportunidad</li><li>Análisis por industria, país, cargo y SDR</li></ul></div>
  <div class="rcard"><h4>Requieren información adicional</h4><ul class="clean"><li><b>Área y seniority</b>: normalizar cargos (tabla de equivalencias o propiedad)</li><li><b>Objeciones y señales</b>: hoy en texto libre; se pueden clasificar leyendo notas, con revisión humana</li><li><b>Calidad de reunión</b>: necesita resultado y feedback post reunión</li><li><b>Oportunidad y pipeline</b>: solo en clientes que registran negocios en HubSpot</li><li><b>Referrals → resultado</b>: necesita vínculo "referido por"</li><li><b>Tier ICP</b>: no existe como propiedad</li><li><b>Conversación real vs. llamada</b>: depende de usar la disposición de llamada</li><li><b>Evolución por etapa</b>: requiere historial de cambios de estado</li></ul></div></div>`;
  const inc: [string, number, string][] = [
    ["Empresas \"Asignada\" con actividad registrada", cnt(C, (c) => c.st === "Asignada" && c.K.some((x: any) => x.att)), "El status de empresa no se actualizó al comenzar la gestión."],
    ["Contactos \"No Contestó\" con menos de 10 intentos", cnt(K, (x) => x.st === "No Contestó" && (x.att || 0) < 10), "Se cerró antes de completar la cadencia definida."],
    ["Contactos \"Hacer Seguimiento\" sin fecha de próxima acción", cnt(K, (x) => x.st === "Hacer Seguimiento" && !x.next), "El seguimiento queda sin responsable ni fecha."],
    ["Empresas en seguimiento o retomar sin fecha", cnt(C, (c) => (c.st === "En seguimiento" || c.st === "Sin interés ahora - Retomar") && !c.next), "No se puede medir vencimiento."],
    ["Empresas \"Reunión Agendada\" cuyas reuniones fueron canceladas o no-show", cnt(C, (c) => c.st === "Reunión Agendada" && c.M.length && c.M.every((m: any) => m.st === "Cancelada" || m.st === "No-show")), "Status no refleja la situación real; revisar reagendamiento."],
    ["Referrals sin contacto referido creado", M.ref.noChild.length, "No se puede medir qué generó el referral."],
    ["Reuniones realizadas sin resultado", cnt(M.held, (m: any) => !m.res), "Impide medir oportunidad."],
    ["Reuniones realizadas sin feedback del cliente", cnt(M.held, (m: any) => !m.fb), "Impide medir calidad."],
    ["Contactos sin cargo", cnt(K, (x) => !x.cargo), "Quedan fuera del análisis por rol."],
    ["Empresas sin industria", cnt(C, (c) => !c.ind), "Quedan fuera del análisis por industria."],
    [`Contactos en "${PAUSA}"`, cnt(K, (x) => x.st === PAUSA), "Estado sin grupo analítico oficial; se propone tratarlo como pausa neutral."],
  ];
  s["datos-inc"] = table([{ h: "Chequeo", f: (r) => esc(r[0]) }, { h: "Casos", n: 1, f: (r) => (r[1] ? `<b style="color:${r[1] > 5 ? "var(--bad-fg)" : "var(--warn-fg)"}">${r[1]}</b>` : '<span style="color:var(--good-fg)">0</span>') }, { h: "Impacto", s: 1, f: (r) => esc(r[2]) }], inc)
    + `<p class="note">Otras definiciones a validar con el equipo: (1) "En conversaciones con [cliente]" figura en dos grupos (interés y relación existente); (2) "Nutrir" es a la vez problema de contactabilidad y reciclaje; (3) cuál es el universo "objetivo" de cada cliente (lista, propiedad o todas las empresas asociadas); (4) si "Contacto No Fit" debe contarse como conversación.</p>`;
  const nw: [string, string, string, string][] = [["Objeción principal", "Contacto", "Enumeración con las 10 categorías del informe", "Objeciones sin lectura manual de notas"], ["Señal de interés", "Contacto", "Enumeración (solicita info, propuesta, demo, proyecto futuro…)", "Señales de interés y priorización"], ["Referido por", "Contacto", "Etiqueta de asociación contacto → contacto", "Resultado de cada referral"], ["Tier ICP", "Empresa", "A / B / C acordado con el cliente", "Análisis ICP y priorización"], ["Área y seniority", "Contacto", "Enumeraciones normalizadas", "Análisis por rol comparable entre clientes"], ["Fecha de próximo seguimiento obligatoria", "Contacto / empresa", "Requerida al pasar a Hacer Seguimiento o En seguimiento", "Seguimientos vencidos confiables"], ["Resultado de la reunión", "Reunión", "Oportunidad / Seguimiento / Descartada / Sin avance", "Calidad y conversión a oportunidad"], ["Feedback del cliente", "Reunión", "Texto + calificación 1–5", "Calidad de reunión"], ["Canal del contacto efectivo", "Contacto", "Teléfono / WhatsApp / LinkedIn / Email", "Qué canal convierte"], ["Motivo de descarte", "Empresa", "Enumeración", "Empresas descartadas y recuperables"], ["Origen BullsEye en negocios", "Negocio", "Casilla o fuente del negocio", "Pipeline atribuible a BullsEye"]];
  s["datos-nuevas"] = table([{ h: "Propiedad", f: (r) => `<b>${esc(r[0])}</b>` }, { h: "Objeto", f: (r) => r[1] }, { h: "Formato", s: 1, f: (r) => esc(r[2]) }, { h: "Habilita", s: 1, f: (r) => esc(r[3]) }], nw);
  return s;
}
