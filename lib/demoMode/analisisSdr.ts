// Modo Demo → Análisis SDR (/analisis/sdr). Responde en el navegador, con
// datos de ejemplo, las mismas APIs que usa la página real
// (/api/analisis/*), para 12 SDR simulados repartidos en 3 clientes
// ficticios. Todo sale de un generador determinístico por (SDR, día), así
// que cualquier período o filtro devuelve siempre las mismas cifras y los
// informes calzan entre sí. Empresas reales; personas, números y clientes
// inventados (los teléfonos van enmascarados).
import { resolveRange, isValidRangeKey, type RangeKey } from "@/lib/dashboardRanges";
import { resolveMeetingsRangeEnd, resolveSdrKey, normalizeCountryKey, toDateParam } from "@/lib/sdrAnalytics";
import { toChileParts } from "@/lib/timezone";
import { SCORE_CARD_CATEGORIES } from "@/lib/callScoreCard";
import { COMPANIES, FIRST, LAST, DEMO_CLIENT_NAME } from "./pulso";

// ── Semilla ───────────────────────────────────────────────────────────────
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed: string): () => number {
  let a = hash(seed);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pickFrom = <T,>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];

// ── Elenco ────────────────────────────────────────────────────────────────
type Pais = "Chile" | "Perú" | "Colombia" | "México" | "Argentina";
const PAIS_ISO: Record<Pais, string> = { Chile: "CL", Perú: "PE", Colombia: "CO", México: "MX", Argentina: "AR" };
const PAIS_PREFIX: Record<Pais, string> = { Chile: "+56 2", Perú: "+51 1", Colombia: "+57 601", México: "+52 55", Argentina: "+54 11" };
const PAISES: Pais[] = ["Chile", "Perú", "Colombia", "México", "Argentina"];
// Tasa de conexión de cada país (Contactos Conectados ÷ Contactos
// Gestionados). Ranking País la muestra tal cual; en Ranking SDR se mezcla
// con la mano de cada SDR.
const PAIS_RATE: Record<Pais, number> = { Chile: 0.212, Perú: 0.168, Colombia: 0.226, México: 0.15, Argentina: 0.18 };

const CLIENTES = [
  { cliente_id: "demo-cli-1", cliente_nombre: DEMO_CLIENT_NAME },
  { cliente_id: "demo-cli-2", cliente_nombre: "Cumbre Software" },
  { cliente_id: "demo-cli-3", cliente_nombre: "Vértice Seguros" },
];

type Sdr = {
  id: string;
  name: string;
  cli: number;
  paises: [Pais, number][];
  calls: number; // llamadas por día hábil
  att: number; // llamadas por contacto gestionado
  skill: number; // mano para conectar (1 = promedio del país)
  cpc: number; // llamadas conectadas por contacto conectado
  agend: number; // reuniones agendadas por día hábil (promedio)
  real: number; // tasa de realización
  score: number; // puntaje IA promedio (0–100)
  act: [number, number, number]; // correos, LinkedIn y WhatsApp por día hábil
};
const SDRS: Sdr[] = [
  { id: "demo-sdr-1", name: "Valentina Pérez", cli: 0, paises: [["Chile", 0.7], ["Perú", 0.3]], calls: 48, att: 2.4, skill: 1.12, cpc: 1.32, agend: 0.66, real: 0.89, score: 88, act: [18, 12, 6] },
  { id: "demo-sdr-2", name: "Tomás Herrera", cli: 0, paises: [["Perú", 0.6], ["Chile", 0.4]], calls: 57, att: 2.9, skill: 0.94, cpc: 1.41, agend: 0.58, real: 0.83, score: 74, act: [9, 6, 11] },
  { id: "demo-sdr-3", name: "Fernanda Lagos", cli: 0, paises: [["Colombia", 0.7], ["Chile", 0.3]], calls: 43, att: 1.8, skill: 1.08, cpc: 1.18, agend: 0.63, real: 0.87, score: 84, act: [24, 17, 4] },
  { id: "demo-sdr-4", name: "Camila Rojas", cli: 1, paises: [["México", 0.6], ["Chile", 0.4]], calls: 51, att: 2.2, skill: 1.0, cpc: 1.27, agend: 0.52, real: 0.81, score: 69, act: [14, 9, 13] },
  { id: "demo-sdr-5", name: "Diego Morales", cli: 2, paises: [["Colombia", 0.5], ["Perú", 0.5]], calls: 39, att: 1.6, skill: 0.97, cpc: 1.15, agend: 0.49, real: 0.86, score: 79, act: [21, 4, 8] },
  { id: "demo-sdr-6", name: "Martina Sosa", cli: 1, paises: [["Argentina", 0.8], ["Chile", 0.2]], calls: 54, att: 2.6, skill: 1.04, cpc: 1.36, agend: 0.61, real: 0.9, score: 86, act: [12, 15, 7] },
  { id: "demo-sdr-7", name: "Joaquín Benítez", cli: 2, paises: [["Argentina", 0.6], ["Perú", 0.4]], calls: 46, att: 3.1, skill: 0.91, cpc: 1.45, agend: 0.41, real: 0.77, score: 62, act: [7, 11, 3] },
  { id: "demo-sdr-8", name: "Renata Ibarra", cli: 1, paises: [["México", 0.8], ["Colombia", 0.2]], calls: 62, att: 2.0, skill: 1.06, cpc: 1.22, agend: 0.72, real: 0.84, score: 81, act: [16, 8, 15] },
  { id: "demo-sdr-9", name: "Sebastián Muñoz", cli: 0, paises: [["Chile", 0.8], ["Argentina", 0.2]], calls: 34, att: 1.7, skill: 0.88, cpc: 1.12, agend: 0.38, real: 0.8, score: 66, act: [11, 13, 2] },
  { id: "demo-sdr-10", name: "Antonia Vidal", cli: 2, paises: [["México", 0.5], ["Chile", 0.5]], calls: 49, att: 2.3, skill: 1.15, cpc: 1.29, agend: 0.78, real: 0.92, score: 91, act: [19, 10, 9] },
  { id: "demo-sdr-11", name: "Nicolás Arancibia", cli: 0, paises: [["Perú", 0.7], ["Colombia", 0.3]], calls: 41, att: 2.7, skill: 0.95, cpc: 1.38, agend: 0.45, real: 0.74, score: 58, act: [6, 3, 10] },
  { id: "demo-sdr-12", name: "Florencia Duarte", cli: 2, paises: [["Colombia", 0.6], ["México", 0.4]], calls: 53, att: 2.1, skill: 1.02, cpc: 1.25, agend: 0.56, real: 0.85, score: 77, act: [15, 7, 12] },
];
const ALL_SDRS = SDRS.map((s) => ({ sdr_id: s.id, sdr_nombre: s.name }));
const ALL_PAISES = PAISES.map((p) => ({ pais_key: normalizeCountryKey(p), pais_nombre: p }));

const MX_COMPANIES = ["Grupo Bimbo", "Cemex", "FEMSA", "Banorte", "Liverpool", "Grupo Modelo", "Coppel", "Alsea", "Volaris", "Grupo Lala", "Grupo Elektra", "Gruma"];
const AR_COMPANIES = ["Arcor", "Despegar", "Globant", "Banco Galicia", "Loma Negra", "Pampa Energía", "Telecom Argentina", "Molinos Río de la Plata", "Ledesma", "Andreani", "Aeropuertos Argentina", "La Anónima"];
const companiesOf = (p: Pais): string[] =>
  p === "México" ? MX_COMPANIES : p === "Argentina" ? AR_COMPANIES : COMPANIES.filter((c) => c[1] === p).map((c) => c[0]);
// Origen de las reuniones: se reparte con un patrón fijo de 100 casillas
// (barajado una sola vez), para que cualquier período muestre este mix.
const ORIGENES: [string, number][] = [["Llamada en frío", 68], ["WhatsApp", 13], ["Correo", 12], ["LinkedIn", 7]];
const ORIGEN_PATTERN: string[] = (() => {
  const out = ORIGENES.flatMap(([o, n]) => Array<string>(n).fill(o));
  const r = rng("origenes");
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
})();

// Números de Allo: uno por SDR y país.
const NUMEROS = SDRS.flatMap((s) =>
  s.paises.map(([p], k) => {
    const r = rng(`num|${s.id}|${p}`);
    const tail = String(10 + Math.floor(r() * 89));
    return {
      sdr: s,
      pais: p,
      numero: `${PAIS_PREFIX[p]} ${2000 + Math.floor(r() * 7000)} ••${tail}`,
      numero_nombre: `${s.name.split(" ")[0]} · ${p}`,
      factor: k === 0 ? 1.03 : 0.95,
    };
  })
);

// ── Fechas ────────────────────────────────────────────────────────────────
const D = (s: string) => new Date(`${s}T12:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => { const d = D(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const weekday = (s: string) => D(s).getUTCDay(); // 0 domingo
const isBusiness = (s: string) => { const w = weekday(s); return w !== 0 && w !== 6; };
function addBusinessDays(s: string, n: number): string {
  let d = s;
  while (n > 0) { d = addDays(d, 1); if (isBusiness(d)) n--; }
  return d;
}
function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}
const todayChile = () => iso(toChileParts(new Date()));

type Range = { from: string; to: string; toExt: string; prevFrom: string; prevTo: string };
function rangeOf(q: URLSearchParams): Range {
  const key = q.get("rangeKey") ?? "this_month";
  const now = new Date();
  const today = todayChile();
  const N: Record<string, number> = { last_3_months: 3, last_6_months: 6 };
  if (key in N) {
    const c = toChileParts(now);
    const from = iso(new Date(Date.UTC(c.getUTCFullYear(), c.getUTCMonth() - (N[key] - 1), 1)));
    const days = eachDay(from, today).length;
    return { from, to: today, toExt: today, prevFrom: addDays(from, -days), prevTo: addDays(from, -1) };
  }
  const rk: RangeKey = isValidRangeKey(key) ? key : "this_month";
  const cf = q.get("custom_from"), ct = q.get("custom_to");
  if (rk === "custom" && cf && ct && /^\d{4}-\d{2}-\d{2}$/.test(cf) && /^\d{4}-\d{2}-\d{2}$/.test(ct)) {
    const days = eachDay(cf, ct).length;
    return { from: cf, to: ct, toExt: ct, prevFrom: addDays(cf, -days), prevTo: addDays(cf, -1) };
  }
  const r = resolveRange(rk, now);
  const to = toDateParam(r.end);
  return {
    from: toDateParam(r.start),
    to,
    toExt: toDateParam(resolveMeetingsRangeEnd(rk, r.end, now)),
    prevFrom: toDateParam(r.previous.start),
    prevTo: toDateParam(r.previous.end),
  };
}

// ── Actividad diaria por SDR ──────────────────────────────────────────────
// conn = llamadas conectadas (estimadas con la tasa de cada país del SDR).
type Day = { calls: number; conn: number; email: number; li: number; wa: number };
const callConnRate = (s: Sdr) => s.paises.reduce((a, [p, w]) => a + w * PAIS_RATE[p], 0) * s.skill * s.cpc / s.att;
const ZERO: Day = { calls: 0, conn: 0, email: 0, li: 0, wa: 0 };
const dayCache = new Map<string, Day>();
function dayOf(s: Sdr, date: string, today: string): Day {
  if (!isBusiness(date) || date > today) return ZERO;
  const k = `${s.id}|${date}`;
  let d = dayCache.get(k);
  if (!d) {
    const r = rng(`day|${k}`);
    const part = date === today ? 0.55 : 1;
    const calls = Math.round(s.calls * (0.85 + r() * 0.3) * part);
    const conn = Math.round(calls * callConnRate(s) * (0.9 + r() * 0.2));
    d = {
      calls,
      conn,
      email: Math.round(s.act[0] * (0.6 + r() * 0.8) * part),
      li: Math.round(s.act[1] * (0.6 + r() * 0.8) * part),
      wa: Math.round(s.act[2] * (0.6 + r() * 0.8) * part),
    };
    dayCache.set(k, d);
  }
  return d;
}

// ── Reuniones ─────────────────────────────────────────────────────────────
type Mtg = {
  id: string;
  sdr: Sdr;
  pais: Pais;
  empresa: string;
  prospecto: string;
  agend: string;
  reunion: string;
  st: "Realizada" | "No-show" | "Pendiente";
  origen: string;
};
// Reuniones de cada SDR desde EPOCH hasta hoy, en una sola pasada (se
// guarda por día). Las agendadas y los no-show se reparten con una
// secuencia de baja discrepancia (no al azar), para que cualquier mes o
// semana muestre el ritmo y la tasa de realización del SDR sin rachas raras.
const EPOCH = "2025-01-01";
const lowDisc = (i: number, rate: number, phase: number) => Math.floor((i + 1) * rate + phase) - Math.floor(i * rate + phase);
let mtgCache: { today: string; all: Mtg[] } | null = null;
function allMeetings(today: string): Mtg[] {
  if (mtgCache?.today === today) return mtgCache.all;
  const all: Mtg[] = [];
  for (const s of SDRS) {
    const ph = rng(`phase|${s.id}`);
    const pAg = ph(), pNs = ph();
    const mine: Mtg[] = [];
    let i = 0;
    for (const date of eachDay(EPOCH, today)) {
      if (!isBusiness(date)) continue;
      const n = lowDisc(i++, s.agend, pAg);
      const r = rng(`mtg|${s.id}|${date}`);
      for (let k = 0; k < n; k++) {
        let acc = 0, pais: Pais = s.paises[0][0];
        const y = r();
        for (const [p, w] of s.paises) { acc += w; if (y <= acc) { pais = p; break; } }
        const reunion = addBusinessDays(date, 2 + Math.floor(r() * 8));
        mine.push({
          id: `${s.id}-${date}-${k}`,
          sdr: s,
          pais,
          empresa: pickFrom(r, companiesOf(pais)),
          prospecto: `${pickFrom(r, FIRST)} ${pickFrom(r, LAST)}`,
          agend: date,
          reunion,
          st: "Pendiente",
          origen: "",
        });
      }
    }
    const past = mine.filter((m) => m.reunion < today).sort((a, b) => (a.reunion < b.reunion ? -1 : a.reunion > b.reunion ? 1 : 0));
    past.forEach((m, j) => { m.st = lowDisc(j, 1 - s.real, pNs) ? "No-show" : "Realizada"; });
    all.push(...mine);
  }
  [...all]
    .sort((a, b) => (a.agend < b.agend ? -1 : a.agend > b.agend ? 1 : a.id < b.id ? -1 : 1))
    .forEach((m, i) => { m.origen = ORIGEN_PATTERN[i % ORIGEN_PATTERN.length]; });
  mtgCache = { today, all };
  return all;
}
function meetingsBetween(sdrs: Sdr[], from: string, to: string, today: string): Mtg[] {
  return allMeetings(today).filter((m) => m.agend >= from && m.agend <= to && sdrs.includes(m.sdr));
}
const detail = (m: Mtg) => ({
  id: m.id,
  sdr_nombre: m.sdr.name,
  client_name: CLIENTES[m.sdr.cli].cliente_nombre,
  prospecto_nombre: m.prospecto,
  empresa: m.empresa,
  fecha_agendamiento: m.agend,
  fecha_reunion: m.reunion,
  origen: m.origen,
});

// ── Filtros ───────────────────────────────────────────────────────────────
const list = (q: URLSearchParams, k: string) => (q.get(k) ?? "").split(",").map((x) => x.trim()).filter(Boolean);
function sdrsFor(q: URLSearchParams): Sdr[] {
  const ids = list(q, "sdr_ids");
  const cli = list(q, "cliente_ids");
  return SDRS.filter((s) => (!ids.length || ids.includes(s.id)) && (!cli.length || cli.includes(CLIENTES[s.cli].cliente_id)));
}
function paisWeight(s: Sdr, keys: string[]): number {
  if (!keys.length) return 1;
  return s.paises.filter(([p]) => keys.includes(normalizeCountryKey(p))).reduce((a, [, w]) => a + w, 0);
}
const pct = (a: number, b: number) => (b > 0 ? (a / b) * 100 : 0);

// Totales de un SDR en el período. Con filtro de país solo cuenta la parte
// de su actividad en esos países.
type Totals = { calls: number; contacts: number; connContacts: number; conn: number; email: number; li: number; wa: number };
function sum(s: Sdr, from: string, to: string, today: string, paisKeys: string[] = []): Totals {
  let calls = 0, email = 0, li = 0, wa = 0;
  for (const d of eachDay(from, to < today ? to : today)) {
    const x = dayOf(s, d, today);
    calls += x.calls; email += x.email; li += x.li; wa += x.wa;
  }
  const t = { calls: 0, contacts: 0, connContacts: 0, conn: 0, email, li, wa };
  const r = rng(`sum|${s.id}|${from}|${to}`);
  for (const [p, w] of s.paises) {
    if (paisKeys.length && !paisKeys.includes(normalizeCountryKey(p))) continue;
    const c = calls * w;
    const contacts = c / s.att;
    const connContacts = contacts * PAIS_RATE[p] * s.skill * (0.95 + r() * 0.1);
    t.calls += c; t.contacts += contacts; t.connContacts += connContacts; t.conn += connContacts * s.cpc;
  }
  t.calls = Math.round(t.calls); t.contacts = Math.round(t.contacts);
  t.connContacts = Math.round(t.connContacts); t.conn = Math.round(t.conn);
  return t;
}

function metrics(t: Totals, agendadas: number, mtgsByReunion: Mtg[]) {
  const realizadas = mtgsByReunion.filter((m) => m.st === "Realizada").length;
  const noShow = mtgsByReunion.filter((m) => m.st === "No-show").length;
  return {
    contactos_gestionados: t.contacts,
    llamadas_realizadas: t.calls,
    contactos_conectados: t.connContacts,
    llamadas_conectadas: t.conn,
    reuniones_agendadas: agendadas,
    reuniones_realizadas: realizadas,
    reuniones_pendientes: mtgsByReunion.filter((m) => m.st === "Pendiente").length,
    tasa_conectadas_por_contacto: pct(t.connContacts, t.contacts),
    tasa_agendada_por_conectada: pct(agendadas, t.connContacts),
    tasa_realizacion_reuniones: pct(realizadas, realizadas + noShow),
  };
}

// ── Endpoints ─────────────────────────────────────────────────────────────
function analisisSdr(q: URLSearchParams) {
  const today = todayChile();
  const R = rangeOf(q);
  const sdrs = sdrsFor(q);
  const paises = list(q, "paises");
  const all = meetingsBetween(sdrs, addDays(R.from, -21), R.toExt, today).filter(
    (m) => !paises.length || paises.includes(normalizeCountryKey(m.pais))
  );
  const agendEnRango = all.filter((m) => m.agend >= R.from && m.agend <= R.toExt);
  const porReunion = all.filter((m) => m.reunion >= R.from && m.reunion <= R.toExt);

  const sdrs_data = sdrs
    .map((s) => {
      const w = paisWeight(s, paises);
      if (w === 0) return null;
      const ag = agendEnRango.filter((m) => m.sdr === s);
      const pr = porReunion.filter((m) => m.sdr === s);
      return {
        sdr_id: s.id,
        sdr_nombre: s.name,
        ...metrics(sum(s, R.from, R.to, today, paises), ag.length, pr),
        reuniones_agendadas_detalle: ag.map(detail),
        reuniones_realizadas_detalle: pr.filter((m) => m.st === "Realizada").map(detail),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const last = R.toExt > R.to ? R.toExt : R.to;
  const resultados_por_dia = eachDay(R.from, last).map((fecha) => ({
    fecha,
    llamadas_realizadas: sdrs.reduce((a, s) => a + Math.round(dayOf(s, fecha, today).calls * paisWeight(s, paises)), 0),
    reuniones_agendadas: all.filter((m) => m.agend === fecha).length,
    reuniones_realizadas: all.filter((m) => m.reunion === fecha && m.st === "Realizada").length,
  }));

  return { sdrs_data, resultados_por_dia, all_sdrs: ALL_SDRS, all_paises: ALL_PAISES };
}

function actividadesHubspot(q: URLSearchParams) {
  const today = todayChile();
  const R = rangeOf(q);
  return {
    actividades: SDRS.map((s) => {
      const t = sum(s, R.from, R.to, today);
      return { sdr_key: resolveSdrKey(s.name), email: t.email, linkedin: t.li, whatsapp: t.wa };
    }),
  };
}

function analisisPaises(q: URLSearchParams) {
  const today = todayChile();
  const R = rangeOf(q);
  const sdrs = sdrsFor(q);
  const all = meetingsBetween(sdrs, addDays(R.from, -21), R.toExt, today);
  const paises_data = PAISES.map((p) => {
    const key = normalizeCountryKey(p);
    const t: Totals = { calls: 0, contacts: 0, connContacts: 0, conn: 0, email: 0, li: 0, wa: 0 };
    for (const s of sdrs) {
      if (!paisWeight(s, [key])) continue;
      const x = sum(s, R.from, R.to, today, [key]);
      t.calls += x.calls; t.contacts += x.contacts; t.conn += x.conn;
    }
    // La tasa del país se fija acá (con una variación mínima por período),
    // para que Ranking País muestre la tasa de conexión de cada mercado.
    const jit = 0.985 + rng(`pais|${p}|${R.from}|${R.to}`)() * 0.03;
    t.connContacts = Math.round(t.contacts * PAIS_RATE[p] * jit);
    const mine = all.filter((m) => m.pais === p);
    const ag = mine.filter((m) => m.agend >= R.from && m.agend <= R.toExt).length;
    const pr = mine.filter((m) => m.reunion >= R.from && m.reunion <= R.toExt);
    return { pais_key: key, pais_nombre: p, ...metrics(t, ag, pr) };
  }).filter((r) => r.llamadas_realizadas > 0 || r.reuniones_agendadas > 0);
  return { paises_data, all_sdrs: ALL_SDRS };
}

const FORTALEZAS = [
  "Abre con un motivo concreto de la llamada y conecta rápido con la realidad de la empresa.",
  "Escucha con atención y retoma las palabras del prospecto antes de proponer.",
  "Hace preguntas de descubrimiento abiertas que llevan al prospecto a contar su situación.",
  "Mantiene un tono cercano y seguro durante toda la conversación.",
  "Cierra con fecha y hora concretas para la reunión y confirma el correo de invitación.",
];
const OPORTUNIDADES = [
  "Profundizar una pregunta más en el dolor antes de pasar a la propuesta de valor.",
  "Ante la objeción de tiempo, ofrecer dos horarios concretos en vez de dejarlo abierto.",
  "Conectar la propuesta con un caso similar de su industria.",
  "Resumir en una frase lo conversado antes de pedir la reunión.",
  "Bajar un poco el ritmo al presentar la propuesta para dejar espacio a preguntas.",
];
const COACHING = [
  "Prepara un caso de éxito de la misma industria y úsalo apenas aparezca el dolor principal.",
  "Practica la respuesta a \"mándame un correo\" proponiendo 15 minutos esta semana.",
  "Termina cada llamada confirmando quién más debería estar en la reunión.",
  "Antes de llamar, revisa una noticia reciente de la empresa para abrir con contexto.",
  "Usa una pregunta de cierre directa: \"¿te acomoda el martes a las 10 o el jueves a las 16?\".",
];
const nivelOf = (n: number) => (n >= 85 ? "Avanzado" : n >= 70 ? "Sólido" : "En desarrollo");

// Nivel medio (escala 0–10) de un SDR en un ítem del desglose.
const catMean = (s: Sdr, label: string) => s.score / 10 + (rng(`cat|${s.id}|${label}`)() - 0.6) * 3.6;

type Call = {
  id: string; date: string; contact_number: string; contact_name: string; cliente_nombre: string;
  puntaje_total: number; nivel: string; desglose: Record<string, number | null>; has_recording: boolean;
  summary: string; plantilla: "general";
};
function callsOfDay(s: Sdr, date: string, today: string): Call[] {
  if (!isBusiness(date) || date > today) return [];
  const r = rng(`score|${s.id}|${date}`);
  const n = Math.floor(r() * 3.2) + (date === today ? 0 : 1);
  const out: Call[] = [];
  for (let k = 0; k < n; k++) {
    const raw: Record<string, number | null> = {};
    // Cada SDR tiene ítems fuertes y débiles, y cada llamada varía harto
    // alrededor de su nivel: así el desglose no queda todo en 4/5.
    const dia = (r() - 0.5) * 1.6;
    for (const { label } of SCORE_CARD_CATEGORIES) {
      if (label === "Manejo de Objeciones" && r() < 0.3) { raw[label] = null; continue; }
      const base = catMean(s, label) + dia + (r() - 0.5) * 3.6;
      raw[label] = Math.max(2, Math.min(10, Math.round(base)));
    }
    const vals = Object.values(raw).filter((v): v is number => v !== null);
    const total = Math.max(28, Math.min(98, Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10 + (r() - 0.5) * 8)));
    const pais = s.paises[r() < s.paises[0][1] ? 0 : 1][0];
    const hh = 9 + Math.floor(r() * 9);
    const mm = String(Math.floor(r() * 60)).padStart(2, "0");
    const contact = `${pickFrom(r, FIRST)} ${pickFrom(r, LAST)}`;
    const fort = pickFrom(r, FORTALEZAS), opo = pickFrom(r, OPORTUNIDADES), coach = pickFrom(r, COACHING);
    const nivel = nivelOf(total);
    const summary = [
      `PUNTAJE TOTAL: ${total}/100`,
      "",
      `NIVEL: ${nivel}`,
      "",
      "DESGLOSE:",
      ...SCORE_CARD_CATEGORIES.map(({ label }) => `${label}: ${raw[label] === null ? "N/A (sin objeciones)" : `${raw[label]} / 10`}`),
      "",
      "FORTALEZA PRINCIPAL:",
      `- ${fort}`,
      "",
      "PRINCIPAL OPORTUNIDAD DE MEJORA:",
      `- ${opo}`,
      "",
      "COACHING PARA LA PRÓXIMA LLAMADA:",
      `- ${coach}`,
    ].join("\n");
    out.push({
      id: `${s.id}-${date}-c${k}`,
      date: `${date}T${String(hh + 3).padStart(2, "0")}:${mm}:00.000Z`,
      contact_number: `${PAIS_PREFIX[pais].split(" ")[0]} 9 •••• ${String(1000 + Math.floor(r() * 9000))}`,
      contact_name: contact,
      cliente_nombre: CLIENTES[s.cli].cliente_nombre,
      puntaje_total: total,
      nivel,
      desglose: Object.fromEntries(Object.entries(raw).map(([k2, v]) => [k2, v === null ? null : v / 2])),
      has_recording: false,
      summary,
      plantilla: "general",
    });
  }
  return out;
}

function analisisScores(q: URLSearchParams) {
  const today = todayChile();
  const R = rangeOf(q);
  if (q.get("plantilla") === "propuesta_tatty") return { sdr_scores: [], all_sdrs: ALL_SDRS, all_clientes: CLIENTES };
  const sdr_scores = sdrsFor(q)
    .map((s) => {
      const calls = eachDay(R.from, R.to < today ? R.to : today).flatMap((d) => callsOfDay(s, d, today));
      if (!calls.length) return null;
      const desglose: Record<string, number | null> = {};
      for (const { label } of SCORE_CARD_CATEGORIES) {
        const v = calls.map((c) => c.desglose[label]).filter((x): x is number => x !== null && x !== undefined);
        desglose[label] = v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
      }
      return {
        sdr_id: s.id,
        sdr_nombre: s.name,
        llamadas_analizadas: calls.length,
        puntaje_total: calls.reduce((a, c) => a + c.puntaje_total, 0) / calls.length,
        desglose,
        calls: calls.slice(-120).reverse(),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
  return { sdr_scores, all_sdrs: ALL_SDRS, all_clientes: CLIENTES };
}

function analisisOrigenes(q: URLSearchParams) {
  const today = todayChile();
  const R = rangeOf(q);
  const reuniones = meetingsBetween(sdrsFor(q), R.from, R.toExt, today).map(detail);
  return { reuniones, all_sdrs: ALL_SDRS, all_clientes: CLIENTES };
}

function numerosFor(q: URLSearchParams) {
  const cli = list(q, "cliente_ids");
  const nums = list(q, "numeros");
  return NUMEROS.filter((n) => (!cli.length || cli.includes(CLIENTES[n.sdr.cli].cliente_id)) && (!nums.length || nums.includes(n.numero)));
}
function numeroDay(n: (typeof NUMEROS)[number], date: string, today: string) {
  const d = dayOf(n.sdr, date, today);
  const w = n.sdr.paises.find(([p]) => p === n.pais)?.[1] ?? 0;
  const llamadas = Math.round(d.calls * w);
  return { llamadas, conectadas: Math.min(llamadas, Math.round(d.conn * w * n.factor)) };
}

function saludTelefonica(q: URLSearchParams) {
  const today = todayChile();
  const R = rangeOf(q);
  const nums = numerosFor(q);
  const tot = (n: (typeof NUMEROS)[number], from: string, to: string) =>
    eachDay(from, to < today ? to : today).reduce(
      (a, d) => { const x = numeroDay(n, d, today); return { llamadas: a.llamadas + x.llamadas, conectadas: a.conectadas + x.conectadas }; },
      { llamadas: 0, conectadas: 0 }
    );
  const numeros_data = nums.map((n) => {
    const cur = tot(n, R.from, R.to);
    const prev = tot(n, R.prevFrom, R.prevTo);
    const tasa = pct(cur.conectadas, cur.llamadas);
    const tasaPrev = prev.llamadas > 0 ? pct(prev.conectadas, prev.llamadas) : null;
    return {
      numero: n.numero,
      numero_nombre: n.numero_nombre,
      cliente_id: CLIENTES[n.sdr.cli].cliente_id,
      cliente_nombre: CLIENTES[n.sdr.cli].cliente_nombre,
      pais: PAIS_ISO[n.pais],
      llamadas: cur.llamadas,
      llamadas_conectadas: cur.conectadas,
      tasa_conexion: tasa,
      llamadas_periodo_anterior: prev.llamadas,
      llamadas_conectadas_periodo_anterior: prev.conectadas,
      tasa_conexion_anterior: tasaPrev,
      delta_puntos: tasaPrev === null ? null : tasa - tasaPrev,
    };
  });
  const resultados_por_dia = eachDay(R.from, R.to).map((fecha) => ({
    fecha,
    porNumero: Object.fromEntries(nums.map((n) => [n.numero, numeroDay(n, fecha, today)])),
  }));
  return {
    numeros_data,
    resultados_por_dia,
    all_clientes: CLIENTES,
    all_numeros: NUMEROS.map((n) => ({ numero: n.numero, numero_nombre: n.numero_nombre })),
  };
}

// Reparto horario (hora de Chile) y la tasa de conexión relativa de cada hora.
const HOURS: [number, number, number][] = [
  [9, 0.08, 0.82], [10, 0.14, 1.08], [11, 0.15, 1.16], [12, 0.12, 0.96], [13, 0.05, 0.66],
  [14, 0.08, 0.8], [15, 0.12, 1.0], [16, 0.13, 1.12], [17, 0.09, 1.04], [18, 0.04, 0.74],
];
const DAY_TASA = [1.02, 1.06, 1.04, 0.98, 0.9]; // lunes..viernes

function horarios(q: URLSearchParams) {
  const today = todayChile();
  const R = rangeOf(q);
  const paises = list(q, "paises");
  const sdrs = sdrsFor(q);
  const calls = [0, 0, 0, 0, 0];
  const conn = [0, 0, 0, 0, 0];
  for (const s of sdrs) {
    const w = paisWeight(s, paises);
    if (!w) continue;
    for (const d of eachDay(R.from, R.to < today ? R.to : today)) {
      const x = dayOf(s, d, today);
      const i = weekday(d) - 1;
      if (i < 0 || i > 4) continue;
      calls[i] += x.calls * w;
      conn[i] += x.conn * w;
    }
  }
  const heatmap = [];
  let total = 0;
  for (let dia = 0; dia < 5; dia++) {
    const base = calls[dia] > 0 ? conn[dia] / calls[dia] : 0;
    for (const [hora, share, rel] of HOURS) {
      const llamadas = Math.round(calls[dia] * share);
      if (!llamadas) continue;
      const conectadas = Math.min(llamadas, Math.round(llamadas * base * rel * DAY_TASA[dia]));
      total += llamadas;
      heatmap.push({ dia, hora, llamadas, conectadas, tasa: pct(conectadas, llamadas) });
    }
  }
  return { heatmap, total_llamadas: total, all_clientes: CLIENTES, all_paises: ALL_PAISES };
}

function meetingsSync() {
  const today = todayChile();
  return { synced: meetingsBetween(SDRS, addDays(today, -40), today, today).length };
}

/** Respuesta de ejemplo para una API de Análisis SDR, o null si no es una de ellas. */
export function demoAnalisisResponse(path: string, q: URLSearchParams): unknown | null {
  switch (path) {
    case "/api/analisis/sdr": return analisisSdr(q);
    case "/api/analisis/actividades-hubspot": return actividadesHubspot(q);
    case "/api/analisis/paises": return analisisPaises(q);
    case "/api/analisis/scores": return analisisScores(q);
    case "/api/analisis/origenes": return analisisOrigenes(q);
    case "/api/analisis/salud-telefonica": return saludTelefonica(q);
    case "/api/analisis/horarios": return horarios(q);
    case "/api/analisis/alertas-numeros": return { counts: { red: 0, yellow: 0, watch: 1, ok: NUMEROS.length - 1, low_volume: 0 } };
    case "/api/meetings/sync": return meetingsSync();
    default: return null;
  }
}
