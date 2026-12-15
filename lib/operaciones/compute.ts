// Tablero de Operaciones: cálculo puro (sin Node ni red). El servidor lee las
// fuentes (lib/operaciones/server.ts) y aquí se arma todo el tablero de un mes.
// Definiciones acordadas con Ingri (dic-2026); se muestran al pie de la página.
import { canonClient, carteraKey, isExcludedPerson, newUnmatched, PeopleRegistry, type Unmatched } from "./normalize";

// ---------- tipos de entrada ----------
export type Estado = "realizada" | "noshow" | "reagendar" | "pendiente";
export type Resultado = "oportunidad" | "exploratoria" | "nocalifica" | "sin" | "otro";
export type Canal = "Llamada" | "WhatsApp" | "Correo" | "LinkedIn" | "SDR (sin canal)" | "Inbound / otros";
export type Meeting = {
  cliente: string; sdr: string; empresa: string; pais: string; origen: string;
  fAg: string | null; fR: string; estado: Estado; resultado: Resultado; canal: Canal;
};
export type Assignment = { month: string; cliente: string; sdr: Record<string, number>; metaInterna: number; metaCliente: number };
export type PlanDoc = {
  semana: string; email: string; clienteId: string; meta: number; estado: string;
  empresas: number; contactos: number; avance: number; contactosAvance: number; motivo: string;
};
export type AlloFunnel = { dials: number; connected: number; conversations: number; avgConvSec: number | null };
export type AlloPerson = { name: string; calls: number; over1: number; talkSec: number };
export type AlloData = {
  total: AlloFunnel | null;
  weekly: { week: string; dials: number; connected: number; rate: number | null }[];
  byClient: Record<string, AlloFunnel>;
  people: AlloPerson[];
  errors: string[];
};

// ---------- utilidades de fecha ----------
const pad = (n: number) => String(n).padStart(2, "0");
export function monthOf(iso: string): string { return iso.slice(0, 7); }
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}
export function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
// d/m/aaaa → aaaa-mm-dd (null si no es válida o el año está fuera de 2025–2027)
export function parseDmy(s: string | null | undefined): string | null {
  const m = String(s ?? "").trim().match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})/);
  if (!m) return null;
  const d = Number(m[1]), mo = Number(m[2]), y = Number(m[3]);
  if (y < 2025 || y > 2027 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const iso = `${y}-${pad(mo)}-${pad(d)}`;
  if (Number(iso.slice(8)) > daysInMonth(iso.slice(0, 7))) return null;
  return iso;
}

// ---------- clasificaciones ----------
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
export function estadoOf(v: string): Estado {
  const x = fold(v);
  if (x === "si" || x === "sí") return "realizada";
  if (x === "no") return "noshow";
  if (x.startsWith("reagend")) return "reagendar";
  return "pendiente";
}
export function resultadoOf(v: string): Resultado {
  const x = fold(v);
  if (!x || x === "feedback pendiente" || x === "pendiente") return "sin";
  if (x === "si" || x.startsWith("licitacion") || x.startsWith("demo")) return "oportunidad";
  if (x.startsWith("exploratoria")) return "exploratoria";
  if (x === "no" || x.startsWith("cierre perdido")) return "nocalifica";
  return "otro";
}
export function canalOf(origen: string): Canal {
  const x = fold(origen);
  if (x.includes("llamado")) return "Llamada";
  if (x.includes("whatsapp")) return "WhatsApp";
  if (x.includes("correo") || x.includes("mail")) return "Correo";
  if (x.includes("linkedin") || x.includes("lkd")) return "LinkedIn";
  if (x === "sdr") return "SDR (sin canal)";
  return "Inbound / otros";
}

// ---------- lectura de la planilla ----------
// Pestaña «API Reuniones - IA» (encabezados en la fila 1). No se lee Contacto.
export function parseMeetings(values: string[][], people: PeopleRegistry, um: Unmatched): { meetings: Meeting[]; discarded: number } {
  if (!values.length) return { meetings: [], discarded: 0 };
  const head = values[0].map((h) => fold(h));
  const col = (name: string) => head.findIndex((h) => h === fold(name));
  const c = {
    cliente: col("Cliente"), origen: col("Origen"), sdr: col("Responsable de la reunión"), empresa: col("Empresa"),
    fAg: col("Fecha de agendamiento"), fR: col("Fecha de la reunión"), pais: col("País"), real: col("Realizado"),
    prop: col("Propuesta/Oportunidad"),
  };
  const cell = (row: string[], i: number) => (i >= 0 ? String(row[i] ?? "").trim() : "");
  const meetings: Meeting[] = [];
  let discarded = 0;
  for (const row of values.slice(1)) {
    if (!row.some((v) => String(v ?? "").trim())) continue; // fila vacía: no cuenta
    const cliente = canonClient(cell(row, c.cliente), um);
    const fR = parseDmy(cell(row, c.fR));
    if (!cliente || !fR) { discarded++; continue; }
    const sdrRaw = cell(row, c.sdr);
    const origen = cell(row, c.origen);
    meetings.push({
      cliente, sdr: isExcludedPerson(sdrRaw) ? "" : people.see(sdrRaw), empresa: cell(row, c.empresa), pais: cell(row, c.pais),
      origen, fAg: parseDmy(cell(row, c.fAg)), fR, estado: estadoOf(cell(row, c.real)),
      resultado: resultadoOf(cell(row, c.prop)), canal: canalOf(origen),
    });
  }
  return { meetings, discarded };
}

const MONTH_NAMES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
// Números de «Asignación»: "-" = 0, entre paréntesis = negativo (se ignora → 0)
export function metaNum(v: string | undefined): number {
  const s = String(v ?? "").trim();
  if (!s || s === "-" || /^\(.*\)$/.test(s)) return 0;
  const n = Number(s.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : 0;
}
// Pestaña «Asignación»: encabezado = fila con «Cliente» en la columna B. Sin
// año: parte en 2026 y suma 1 cada vez que el número de mes baja.
export function parseAssignments(values: string[][], people: PeopleRegistry, um: Unmatched): Assignment[] {
  const hi = values.findIndex((r) => fold(r[1] ?? "") === "cliente");
  if (hi < 0) return [];
  const head = values[hi];
  const iTotal = head.findIndex((h) => fold(h) === "total meta interna");
  const iMeta = head.findIndex((h) => fold(h) === "meta cliente");
  const end = iTotal > 3 ? iTotal : head.length;
  const sdrCols: { i: number; key: string }[] = [];
  for (let i = 3; i < end; i++) {
    const name = String(head[i] ?? "").trim();
    if (name && !isExcludedPerson(name)) sdrCols.push({ i, key: people.see(name) });
  }
  const out: Assignment[] = [];
  let year = 2026, prev = 0;
  for (const r of values.slice(hi + 1)) {
    const clienteRaw = String(r[1] ?? "").trim();
    if (!clienteRaw || fold(clienteRaw).startsWith("total")) continue;
    let mo = Number(String(r[2] ?? "").trim());
    if (!(mo >= 1 && mo <= 12)) mo = MONTH_NAMES.indexOf(fold(r[0] ?? "")) + 1;
    if (!(mo >= 1 && mo <= 12)) continue;
    if (prev && mo < prev) year++;
    prev = mo;
    const sdr: Record<string, number> = {};
    for (const { i, key } of sdrCols) {
      const n = metaNum(r[i]);
      if (n) sdr[key] = (sdr[key] ?? 0) + n;
    }
    out.push({
      month: `${year}-${pad(mo)}`, cliente: canonClient(clienteRaw, um), sdr,
      metaInterna: iTotal >= 0 ? metaNum(r[iTotal]) : 0, metaCliente: iMeta >= 0 ? metaNum(r[iMeta]) : 0,
    });
  }
  return out;
}

// ---------- métricas ----------
type Counts = { agendadas: number; realizadas: number; noshow: number; reagendar: number; pendientes: number; conResultado: number; oportunidades: number; exploratorias: number; noCalifica: number };
function count(ms: Meeting[]): Counts {
  const c: Counts = { agendadas: 0, realizadas: 0, noshow: 0, reagendar: 0, pendientes: 0, conResultado: 0, oportunidades: 0, exploratorias: 0, noCalifica: 0 };
  for (const m of ms) {
    c.agendadas++;
    if (m.estado === "realizada") {
      c.realizadas++;
      if (m.resultado !== "sin") c.conResultado++;
      if (m.resultado === "oportunidad") c.oportunidades++;
      if (m.resultado === "exploratoria") c.exploratorias++;
      if (m.resultado === "nocalifica") c.noCalifica++;
    } else if (m.estado === "noshow") c.noshow++;
    else if (m.estado === "reagendar") c.reagendar++;
    else c.pendientes++;
  }
  return c;
}
const ratio = (a: number, b: number) => (b > 0 ? a / b : null);
const asist = (c: Counts) => ratio(c.realizadas, c.realizadas + c.noshow + c.reagendar);

export type ClientEstado = "Sin meta" | "En meta" | "Atención" | "En riesgo";
export function clientEstado(meta: number, proy: number): ClientEstado {
  if (!meta) return "Sin meta";
  const p = proy / meta;
  return p >= 1 ? "En meta" : p >= 0.8 ? "Atención" : "En riesgo";
}

export type ClientRow = {
  cliente: string; estado: ClientEstado; meta: number; realizadas: number; pendientes: number; proyeccion: number;
  pctProy: number | null; faltan: number; asistencia: number | null; llamadas: number | null; conectadas: number | null;
  pctConexion: number | null; llamadasPorRealizada: number | null; oportunidades: number; pctResultado: number | null;
  cumplAnterior: number | null; fuga: boolean;
};
export type SdrRow = {
  key: string; nombre: string; meta: number; realizadas: number; pendientes: number; proyeccion: number; pctMeta: number | null;
  asistencia: number | null; oportunidades: number; llamadas: number | null; llamadas1min: number | null;
  llamadasPorRealizada: number | null; clientes: string[];
};
export type SdrDetail = {
  agendadas: number; noshow: number; reagendar: number; conResultado: number; pctResultado: number | null; tasaOportunidad: number | null;
  realizadasPrev: number; asistenciaPrev: number | null; agendadasEnElMes: number;
  porCliente: { cliente: string; meta: number; realizadas: number; pendientes: number; noshow: number; reagendar: number; proyeccion: number;
    pctProy: number | null; estado: ClientEstado; asistencia: number | null; oportunidades: number; pctResultado: number | null }[];
  evolucion: { month: string; realizadas: number; meta: number }[];
  porActualizar: { fecha: string; cliente: string; empresa: string }[];
  proximas: { fecha: string; cliente: string; empresa: string }[];
};
export type MonthPoint = { month: string; realizadas: number; meta: number; cumplimiento: number | null; asistencia: number | null; pctResultado: number | null; tasaOportunidad: number | null };
export type Dashboard = ReturnType<typeof buildDashboard>;

export type BuildInput = {
  month: string; today: string; // aaaa-mm-dd en hora de Chile
  meetings: Meeting[]; assignments: Assignment[]; people: PeopleRegistry;
  allo: AlloData | null; plans: PlanDoc[] | null; prospectoras: Record<string, string>;
};

export function buildDashboard(inp: BuildInput) {
  const { month, today, meetings, assignments, people } = inp;
  const curMonth = monthOf(today);
  const isCurrent = month === curMonth;
  const inMonth = (m: Meeting, mo: string) => monthOf(m.fR) === mo;
  const ofMonth = (mo: string) => meetings.filter((m) => inMonth(m, mo));
  const asgOf = (mo: string) => assignments.filter((a) => a.month === mo);

  // Asistencia del equipo en los 3 meses cerrados anteriores (80% si no hay datos)
  const teamRate = (mo: string) => {
    const prevMs = [1, 2, 3].flatMap((k) => ofMonth(addMonths(mo, -k)));
    return asist(count(prevMs)) ?? 0.8;
  };
  const rate = teamRate(month);
  const proj = (c: Counts) => Math.round(c.realizadas + c.pendientes * rate);

  const metaClienteOf = (mo: string) => {
    const map = new Map<string, number>();
    for (const a of asgOf(mo)) map.set(a.cliente, (map.get(a.cliente) ?? 0) + a.metaCliente);
    return map;
  };
  const metaSdrOf = (mo: string) => {
    const map = new Map<string, { meta: number; clientes: Set<string> }>();
    for (const a of asgOf(mo)) for (const [k, n] of Object.entries(a.sdr)) {
      const e = map.get(k) ?? { meta: 0, clientes: new Set<string>() };
      e.meta += n; e.clientes.add(a.cliente); map.set(k, e);
    }
    return map;
  };
  const cumplOf = (mo: string, cliente: string): number | null => {
    const meta = metaClienteOf(mo).get(cliente) ?? 0;
    if (!meta) return null;
    return ofMonth(mo).filter((m) => m.cliente === cliente && m.estado === "realizada").length / meta;
  };

  const ms = ofMonth(month);
  const tot = count(ms);
  const metaCli = metaClienteOf(month);
  const metaTotal = [...metaCli.values()].reduce((a, b) => a + b, 0);
  const metaSdr = metaSdrOf(month);
  const sdrConMeta = [...metaSdr.values()].filter((e) => e.meta > 0).length;
  const proyeccion = proj(tot);

  // Comparación: mes en curso → mes anterior hasta el mismo día; mes cerrado → completo
  const prevMonth = addMonths(month, -1);
  const day = Number(today.slice(8, 10));
  const prevMs = ofMonth(prevMonth).filter((m) => !isCurrent || Number(m.fR.slice(8, 10)) <= day);
  const prevC = count(prevMs);

  // ---------- clientes ----------
  const clientNames = new Set<string>([...metaCli.keys(), ...ms.map((m) => m.cliente)]);
  const allo = inp.allo;
  if (allo) for (const [c, f] of Object.entries(allo.byClient)) if (f.dials > 0) clientNames.add(c);
  const clients: ClientRow[] = [...clientNames].map((cliente) => {
    const c = count(ms.filter((m) => m.cliente === cliente));
    const meta = metaCli.get(cliente) ?? 0;
    const p = proj(c);
    const f = allo?.byClient[cliente];
    const prev1 = cumplOf(addMonths(month, -1), cliente);
    const prev2 = cumplOf(addMonths(month, -2), cliente);
    return {
      cliente, estado: clientEstado(meta, p), meta, realizadas: c.realizadas, pendientes: c.pendientes, proyeccion: p,
      pctProy: ratio(p, meta), faltan: Math.max(0, meta - c.realizadas), asistencia: asist(c),
      llamadas: f ? f.dials : null, conectadas: f ? f.connected : null, pctConexion: f ? ratio(f.connected, f.dials) : null,
      llamadasPorRealizada: f && f.dials && c.realizadas ? f.dials / c.realizadas : null, oportunidades: c.oportunidades,
      pctResultado: ratio(c.conResultado, c.realizadas), cumplAnterior: prev1,
      fuga: prev1 !== null && prev2 !== null && prev1 < 0.8 && prev2 < 0.8,
    };
  });
  const rank: Record<ClientEstado, number> = { "En riesgo": 0, "Atención": 1, "En meta": 2, "Sin meta": 3 };
  clients.sort((a, b) => rank[a.estado] - rank[b.estado] || (a.pctProy ?? 9) - (b.pctProy ?? 9) || b.meta - a.meta || a.cliente.localeCompare(b.cliente));
  const conMeta = clients.filter((c) => c.meta > 0);
  const enRiesgo = conMeta.filter((c) => c.estado === "En riesgo");
  const enAtencion = conMeta.filter((c) => c.estado === "Atención");
  const fugas = conMeta.filter((c) => c.fuga);
  const cartera = new Set(conMeta.map((c) => carteraKey(c.cliente))).size;

  // ---------- SDR ----------
  const peopleAllo = new Map<string, AlloPerson>();
  for (const p of allo?.people ?? []) {
    if (isExcludedPerson(p.name)) continue;
    const k = people.see(p.name);
    const e = peopleAllo.get(k);
    peopleAllo.set(k, e ? { name: e.name, calls: e.calls + p.calls, over1: e.over1 + p.over1, talkSec: e.talkSec + p.talkSec } : p);
  }
  const sdrKeys = new Set<string>([...metaSdr.keys(), ...ms.map((m) => m.sdr).filter(Boolean), ...peopleAllo.keys()]);
  const sdrs: SdrRow[] = [...sdrKeys].map((key) => {
    const c = count(ms.filter((m) => m.sdr === key));
    const e = metaSdr.get(key);
    const a = peopleAllo.get(key);
    const p = proj(c);
    return {
      key, nombre: people.name(key), meta: e?.meta ?? 0, realizadas: c.realizadas, pendientes: c.pendientes, proyeccion: p,
      pctMeta: e?.meta ? c.realizadas / e.meta : null, asistencia: asist(c), oportunidades: c.oportunidades,
      llamadas: a ? a.calls : null, llamadas1min: a ? a.over1 : null,
      llamadasPorRealizada: a && c.realizadas ? a.calls / c.realizadas : null,
      clientes: e ? [...e.clientes].sort() : [],
    };
  }).filter((s) => s.meta > 0 || s.realizadas + s.pendientes > 0 || (s.llamadas ?? 0) > 0);
  sdrs.sort((a, b) => Number(b.meta > 0) - Number(a.meta > 0) || (b.pctMeta ?? -1) - (a.pctMeta ?? -1) || b.realizadas - a.realizadas || a.nombre.localeCompare(b.nombre));

  // Detalle por SDR (vista «Mis números»): por cliente, evolución y reuniones por actualizar
  const sdrDetail: Record<string, SdrDetail> = {};
  for (const s of sdrs) {
    const mine = ms.filter((m) => m.sdr === s.key);
    const metaPorCliente = new Map<string, number>();
    for (const a of asgOf(month)) if (a.sdr[s.key]) metaPorCliente.set(a.cliente, (metaPorCliente.get(a.cliente) ?? 0) + a.sdr[s.key]);
    const clis = new Set<string>([...metaPorCliente.keys(), ...mine.map((m) => m.cliente)]);
    const porCliente = [...clis].map((cliente) => {
      const c = count(mine.filter((m) => m.cliente === cliente));
      const meta = metaPorCliente.get(cliente) ?? 0;
      const pr = proj(c);
      return {
        cliente, meta, realizadas: c.realizadas, pendientes: c.pendientes, noshow: c.noshow, reagendar: c.reagendar, proyeccion: pr,
        pctProy: ratio(pr, meta), estado: clientEstado(meta, pr), asistencia: asist(c), oportunidades: c.oportunidades,
        pctResultado: ratio(c.conResultado, c.realizadas),
      };
    }).sort((a, b) => b.meta - a.meta || b.realizadas - a.realizadas);
    const evolucion: { month: string; realizadas: number; meta: number }[] = [];
    for (let mo = "2026-01"; mo <= curMonth; mo = addMonths(mo, 1)) {
      const meta = asgOf(mo).reduce((acc, a) => acc + (a.sdr[s.key] ?? 0), 0);
      const realizadas = ofMonth(mo).filter((m) => m.sdr === s.key && m.estado === "realizada").length;
      if (meta || realizadas) evolucion.push({ month: mo, realizadas, meta });
    }
    const c = count(mine);
    const prevMine = prevMs.filter((m) => m.sdr === s.key);
    const brief = (m: Meeting) => ({ fecha: m.fR, cliente: m.cliente, empresa: m.empresa });
    sdrDetail[s.key] = {
      agendadas: c.agendadas, noshow: c.noshow, reagendar: c.reagendar, conResultado: c.conResultado,
      pctResultado: ratio(c.conResultado, c.realizadas), tasaOportunidad: ratio(c.oportunidades, c.conResultado),
      realizadasPrev: prevMine.filter((m) => m.estado === "realizada").length, asistenciaPrev: asist(count(prevMine)),
      agendadasEnElMes: meetings.filter((m) => m.sdr === s.key && m.fAg && monthOf(m.fAg) === month).length,
      porCliente, evolucion,
      porActualizar: mine.filter((m) => m.estado === "pendiente" && m.fR < today).sort((a, b) => a.fR.localeCompare(b.fR)).map(brief),
      proximas: mine.filter((m) => m.estado === "pendiente" && m.fR >= today).sort((a, b) => a.fR.localeCompare(b.fR)).map(brief),
    };
  }

  // ---------- evolución (enero 2026 → mes en curso) ----------
  const evolution: MonthPoint[] = [];
  for (let mo = "2026-01"; mo <= curMonth; mo = addMonths(mo, 1)) {
    const c = count(ofMonth(mo));
    const meta = [...metaClienteOf(mo).values()].reduce((a, b) => a + b, 0);
    evolution.push({
      month: mo, realizadas: c.realizadas, meta, cumplimiento: ratio(c.realizadas, meta), asistencia: asist(c),
      pctResultado: ratio(c.conResultado, c.realizadas), tasaOportunidad: ratio(c.oportunidades, c.conResultado),
    });
  }

  // ---------- canales ----------
  const canalMap = new Map<Canal, Counts>();
  for (const canal of ["Llamada", "WhatsApp", "Correo", "LinkedIn", "SDR (sin canal)", "Inbound / otros"] as Canal[])
    canalMap.set(canal, count(ms.filter((m) => m.canal === canal)));
  const canales = [...canalMap.entries()].map(([canal, c]) => ({
    canal, agendadas: c.agendadas, realizadas: c.realizadas, asistencia: asist(c), oportunidades: c.oportunidades,
  })).filter((c) => c.agendadas > 0);

  const sdrName = new Map(sdrs.map((s) => [s.key, s.nombre]));
  const porActualizar = ms.filter((m) => m.estado === "pendiente" && m.fR < today).sort((a, b) => a.fR.localeCompare(b.fR))
    .map((m) => ({ fecha: m.fR, cliente: m.cliente, empresa: m.empresa, sdr: sdrName.get(m.sdr) ?? m.sdr }));
  const pasadasSinEstado = porActualizar.length;

  return {
    month, today, isCurrent, teamRate: rate,
    kpis: {
      agendadas: tot.agendadas, realizadas: tot.realizadas, metaCliente: metaTotal, cumplimiento: ratio(tot.realizadas, metaTotal),
      realizadasPrev: prevC.realizadas, prevLabel: isCurrent ? `${prevMonth} al día ${day}` : prevMonth,
      proyeccion, pctProyeccion: ratio(proyeccion, metaTotal), faltanProy: Math.max(0, metaTotal - proyeccion),
      pendientes: tot.pendientes, noshow: tot.noshow, reagendar: tot.reagendar,
      asistencia: asist(tot), asistenciaPrev: asist(prevC),
      sdrConMeta, realizadasPorSdr: sdrConMeta ? tot.realizadas / sdrConMeta : null,
      pctResultado: ratio(tot.conResultado, tot.realizadas), pctResultadoPrev: ratio(prevC.conResultado, prevC.realizadas),
      tasaOportunidad: ratio(tot.oportunidades, tot.conResultado), tasaOportunidadPrev: ratio(prevC.oportunidades, prevC.conResultado),
      oportunidades: tot.oportunidades, exploratorias: tot.exploratorias, noCalifica: tot.noCalifica,
      clientesConMeta: conMeta.length, cartera, enRiesgo: enRiesgo.length, enAtencion: enAtencion.length, fugas: fugas.length,
      bajo80: conMeta.filter((c) => (c.pctProy ?? 0) < 0.8).length,
      pasadasSinEstado,
      llamadasPorRealizada: allo?.total && tot.realizadas ? allo.total.dials / tot.realizadas : null,
    },
    clients, sdrs, sdrDetail, evolution, canales, porActualizar,
    calls: allo ? { total: allo.total, weekly: allo.weekly, errors: allo.errors } : null,
    prospeccion: inp.plans ? buildProspeccion(inp.plans, month, today, inp.prospectoras, ms) : null,
  };
}

// ---------- prospección (Centro de prospección, colección plan) ----------
export function buildProspeccion(plans: PlanDoc[], month: string, today: string, names: Record<string, string>, monthMeetings: Meeting[]) {
  const um = newUnmatched();
  const ofMonth = plans.filter((p) => monthOf(p.semana) === month);
  // Semana cerrada: entregada, sin gestión o cuya semana (lun–dom) ya terminó
  const closed = (p: PlanDoc) => p.estado === "entregada" || p.estado === "sin_gestion" || addDays(p.semana, 7) <= today;
  const done = (p: PlanDoc) => (p.estado === "entregada" ? p.empresas : p.avance) || 0;
  const doneCt = (p: PlanDoc) => (p.estado === "entregada" ? p.contactos : p.contactosAvance) || 0;
  const sinAprob = (p: PlanDoc) => p.estado === "sin_gestion" && fold(p.motivo).includes("aprob");
  const sum = (ps: PlanDoc[]) => ({
    meta: ps.reduce((a, p) => a + (p.meta || 0), 0), empresas: ps.reduce((a, p) => a + done(p), 0),
    contactos: ps.reduce((a, p) => a + doneCt(p), 0), sinGestion: ps.filter((p) => p.estado === "sin_gestion").length,
    sinAprobacion: ps.filter(sinAprob).length, planes: ps.length,
  });
  // Semana en curso (lunes de hoy) aparte
  const dow = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  const curWeek = addDays(today, -dow);
  const cerrados = ofMonth.filter(closed);
  const enCurso = ofMonth.filter((p) => p.semana === curWeek && !closed(p));
  const nameOf = (email: string) => names[email.toLowerCase()] ?? email.split("@")[0];
  const clientOf = (id: string) => canonClient(id, um);

  const byWeek = [...new Set(ofMonth.map((p) => p.semana))].sort().map((semana) => {
    const ps = ofMonth.filter((p) => p.semana === semana);
    return { semana, cerrada: ps.every(closed), ...sum(ps) };
  });
  const group = (keyOf: (p: PlanDoc) => string) => {
    const m = new Map<string, PlanDoc[]>();
    for (const p of cerrados) m.set(keyOf(p), [...(m.get(keyOf(p)) ?? []), p]);
    return m;
  };
  const byProspectora = [...group((p) => p.email.toLowerCase()).entries()].map(([email, ps]) => {
    const s = sum(ps);
    return { nombre: nameOf(email), ...s, pct: ratio(s.empresas, s.meta), contactosPorEmpresa: ratio(s.contactos, s.empresas) };
  }).sort((a, b) => b.meta - a.meta);
  const byClient = [...group((p) => clientOf(p.clienteId)).entries()].map(([cliente, ps]) => {
    const s = sum(ps);
    const motivos = [...new Set(ps.filter((p) => p.estado === "sin_gestion" && p.motivo).map((p) => p.motivo.trim()))];
    return {
      cliente, ...s, pct: ratio(s.empresas, s.meta), motivos,
      realizadasMes: monthMeetings.filter((m) => m.cliente === cliente && m.estado === "realizada").length,
    };
  }).sort((a, b) => (a.pct ?? 9) - (b.pct ?? 9) || b.meta - a.meta);
  const tot = sum(cerrados);
  return {
    cerradas: { ...tot, pct: ratio(tot.empresas, tot.meta), contactosPorEmpresa: ratio(tot.contactos, tot.empresas) },
    enCurso: enCurso.length ? { semana: curWeek, ...sum(enCurso) } : null,
    byWeek, byProspectora, byClient,
    sinGestionDetalle: cerrados.filter((p) => p.estado === "sin_gestion").map((p) => ({ semana: p.semana, cliente: clientOf(p.clienteId), prospectora: nameOf(p.email), motivo: p.motivo || "" })),
    unmatchedClients: [...um.clients.keys()],
  };
}

// Frase resumen del mes
export function summarySentence(d: Dashboard, fmtDate: (iso: string) => string): string {
  const k = d.kpis;
  const n = (x: number) => x.toLocaleString("es-CL");
  const pct = (x: number | null) => (x === null ? "—" : `${Math.round(x * 100)}%`);
  if (!k.metaCliente) return `${d.isCurrent ? "Van" : "Hubo"} ${n(k.realizadas)} reuniones realizadas; el mes no tiene metas cargadas en «Asignación».`;
  if (d.isCurrent)
    return `Al ${fmtDate(d.today)} van ${n(k.realizadas)} reuniones realizadas de ${n(k.metaCliente)} comprometidas (${pct(k.cumplimiento)}). ` +
      `Con las ${n(k.pendientes)} agendadas que faltan se proyectan ${n(k.proyeccion)} al cierre (${pct(k.pctProyeccion)}) ` +
      `y ${n(k.bajo80)} ${k.bajo80 === 1 ? "cliente quedaría" : "clientes quedarían"} bajo el 80% de su meta.`;
  return `Se realizaron ${n(k.realizadas)} reuniones de ${n(k.metaCliente)} comprometidas (${pct(k.cumplimiento)}). ` +
    (k.pendientes ? `Quedaron ${n(k.pendientes)} sin estado registrado (proyección ${n(k.proyeccion)}, ${pct(k.pctProyeccion)}) ` : "") +
    `y ${n(k.bajo80)} ${k.bajo80 === 1 ? "cliente quedó" : "clientes quedaron"} bajo el 80% de su meta.`;
}

// ---------- recomendaciones y alertas para trabajar ----------
// Reglas fijas sobre los mismos números del tablero (sin IA): cada una dice qué
// pasa, con qué clientes / personas y qué hacer. Pedido de Ingri, 15-dic-2026.
// tabla = el detalle que se despliega al hacer clic en la alerta (qué reuniones, qué clientes…)
export type RecTabla = { cols: string[]; rows: (string | number)[][] };
export type Recomendacion = { nivel: "alta" | "media" | "baja"; area: string; titulo: string; detalle: string; accion: string; tabla?: RecTabla };

export function recomendaciones(d: Dashboard): Recomendacion[] {
  const out: Recomendacion[] = [];
  const k = d.kpis;
  const pct = (x: number | null) => (x === null ? "—" : `${Math.round(x * 100)}%`);
  const list = (xs: string[], max = 5) => (xs.length > max ? `${xs.slice(0, max).join(", ")} y ${xs.length - max} más` : xs.join(", "));
  const fecha = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  const nf = (x: number | null | undefined) => (x === null || x === undefined ? "—" : Math.round(x).toLocaleString("es-CL"));
  const conMeta = d.clients.filter((c) => c.meta > 0);
  const tablaClientes = (cs: ClientRow[]): RecTabla => ({
    cols: ["Cliente", "Meta", "Realizadas", "Pendientes", "Proyección", "% proyectado", "Faltan"],
    rows: cs.map((c) => [c.cliente, c.meta, c.realizadas, c.pendientes, c.proyeccion, pct(c.pctProy), c.faltan]),
  });

  // 1. Reuniones pasadas sin estado: distorsionan cumplimiento y proyección
  if (k.pasadasSinEstado > 0)
    out.push({
      nivel: k.pasadasSinEstado >= 10 ? "alta" : "media", area: "Registro",
      titulo: `${k.pasadasSinEstado} reuniones ya pasaron y siguen sin estado`,
      detalle: "Cuentan como pendientes y se proyectan con la asistencia del equipo, así que el cumplimiento real puede ser otro.",
      accion: "Pedir a los SDR que marquen Realizado (Si / No / Reagendar) en la planilla o en Células SDR → Registro de reuniones.",
      tabla: { cols: ["Fecha de la reunión", "Cliente", "SDR", "Empresa"], rows: (d.porActualizar ?? []).map((m) => [fecha(m.fecha), m.cliente, m.sdr || "—", m.empresa || "—"]) },
    });

  // 2. Alerta de fuga: dos meses cerrados bajo el 80%
  const fugas = conMeta.filter((c) => c.fuga);
  if (fugas.length)
    out.push({
      nivel: "alta", area: "Clientes",
      titulo: `${fugas.length} ${fugas.length === 1 ? "cliente lleva" : "clientes llevan"} dos meses seguidos bajo el 80%`,
      detalle: list(fugas.map((c) => c.cliente)),
      accion: "Agendar conversación del KAM con cada cliente y un plan de recuperación (ICP, base de cuentas, SDR asignados).",
      tabla: {
        cols: ["Cliente", "Cumplimiento mes anterior", "Meta este mes", "Realizadas", "Proyección", "% proyectado"],
        rows: fugas.map((c) => [c.cliente, pct(c.cumplAnterior), c.meta, c.realizadas, c.proyeccion, pct(c.pctProy)]),
      },
    });

  // 3. Clientes en riesgo este mes (los que más faltan primero)
  const riesgo = conMeta.filter((c) => c.estado === "En riesgo" && !c.fuga).sort((a, b) => b.faltan - a.faltan);
  if (riesgo.length)
    out.push({
      nivel: d.isCurrent ? "alta" : "media", area: "Clientes",
      titulo: `${riesgo.length} ${riesgo.length === 1 ? "cliente proyecta" : "clientes proyectan"} bajo el 80% de su meta`,
      detalle: list(riesgo.map((c) => `${c.cliente} (${pct(c.pctProy)}, faltan ${c.faltan})`)),
      accion: d.isCurrent
        ? "Priorizar agenda en estos clientes los días hábiles que quedan: reforzar SDR, revisar stock de contactos y reagendar los no-show."
        : "Revisar en la reunión de cierre qué faltó en cada uno.",
      tabla: tablaClientes(riesgo),
    });

  // 4. Muchas llamadas y pocas (o ninguna) reunión realizada
  const team = k.llamadasPorRealizada;
  const caros = d.clients.filter((c) => (c.llamadas ?? 0) >= 150 && (c.realizadas === 0 || (team && c.llamadasPorRealizada && c.llamadasPorRealizada > team * 2)))
    .sort((a, b) => (b.llamadas ?? 0) - (a.llamadas ?? 0));
  if (caros.length)
    out.push({
      nivel: "alta", area: "Llamadas",
      titulo: "Clientes con mucha marcación y poca conversión",
      detalle: list(caros.map((c) => `${c.cliente}: ${(c.llamadas ?? 0).toLocaleString("es-CL")} llamadas y ${c.realizadas} realizadas`)),
      accion: "Revisar calidad de la base (teléfonos, cargos), el discurso y si el ICP está bien definido antes de seguir marcando.",
      tabla: {
        cols: ["Cliente", "Llamadas", "Conectadas", "Realizadas", "Llamadas por realizada"],
        rows: caros.map((c) => [c.cliente, nf(c.llamadas), nf(c.conectadas), c.realizadas, nf(c.llamadasPorRealizada)]),
      },
    });

  // 5. Conexión baja por cliente
  const conexion = d.clients.filter((c) => (c.llamadas ?? 0) >= 100 && c.pctConexion !== null && c.pctConexion < 0.08);
  if (conexion.length)
    out.push({
      nivel: "media", area: "Llamadas",
      titulo: "Conexión telefónica bajo el 8%",
      detalle: list(conexion.map((c) => `${c.cliente} (${pct(c.pctConexion)})`)),
      accion: "Revisar Salud de números (posible spam) y la calidad de los celulares cargados.",
      tabla: { cols: ["Cliente", "Llamadas", "Conectadas", "% conexión"], rows: conexion.map((c) => [c.cliente, nf(c.llamadas), nf(c.conectadas), pct(c.pctConexion)]) },
    });

  // 6. Resultado registrado bajo la meta del 90%
  if (k.realizadas > 0 && k.pctResultado !== null && k.pctResultado < 0.9) {
    const sinRes = conMeta.filter((c) => c.realizadas >= 3 && (c.pctResultado ?? 0) < 0.5).map((c) => c.cliente);
    out.push({
      nivel: k.pctResultado < 0.5 ? "alta" : "media", area: "Resultado",
      titulo: `Solo ${pct(k.pctResultado)} de las realizadas tiene resultado (meta 90%)`,
      detalle: sinRes.length ? `Más atrasados: ${list(sinRes)}.` : "Sin resultado no se puede medir la tasa de oportunidad.",
      accion: "Pedir a los KAM el feedback del cliente y completar Propuesta/Oportunidad en la planilla.",
      tabla: {
        cols: ["Cliente", "Realizadas", "Con resultado", "% con resultado"],
        rows: d.clients.filter((c) => c.realizadas > 0).sort((a, b) => (a.pctResultado ?? 0) - (b.pctResultado ?? 0))
          .map((c) => [c.cliente, c.realizadas, Math.round((c.pctResultado ?? 0) * c.realizadas), pct(c.pctResultado)]),
      },
    });
  }

  // 7. Asistencia bajo 80%
  if (k.asistencia !== null && k.asistencia < 0.8 && k.realizadas + k.noshow + k.reagendar >= 10)
    out.push({
      nivel: k.asistencia < 0.7 ? "alta" : "media", area: "Asistencia",
      titulo: `Asistencia de ${pct(k.asistencia)} (${k.noshow} no show y ${k.reagendar} por reagendar)`,
      detalle: k.asistenciaPrev !== null ? `El mes anterior a la misma fecha fue ${pct(k.asistenciaPrev)}.` : "",
      accion: "Reforzar la reconfirmación el día hábil anterior y rescatar los no show con nueva fecha.",
      tabla: {
        cols: ["Cliente", "Realizadas", "Asistencia"],
        rows: d.clients.filter((c) => c.asistencia !== null && c.asistencia < 0.8).sort((a, b) => (a.asistencia ?? 0) - (b.asistencia ?? 0))
          .map((c) => [c.cliente, c.realizadas, pct(c.asistencia)]),
      },
    });

  // 8. SDR atrasados contra su meta
  const day = Number(d.today.slice(8, 10));
  const avance = d.isCurrent ? Math.min(1, day / daysInMonth(d.month)) : 1;
  const sdrAtras = d.sdrs.filter((s) => s.meta >= 3 && s.proyeccion / s.meta < 0.7).sort((a, b) => a.proyeccion / a.meta - b.proyeccion / b.meta);
  if (sdrAtras.length)
    out.push({
      nivel: "media", area: "SDR",
      titulo: `${sdrAtras.length} SDR proyectan bajo el 70% de su meta`,
      detalle: list(sdrAtras.map((s) => `${s.nombre} (${s.realizadas}/${s.meta}, proy. ${s.proyeccion})`), 6),
      accion: "Revisar con la líder de célula: agenda de la semana, stock de contactos y cartera asignada.",
      tabla: {
        cols: ["SDR", "Meta", "Realizadas", "Pendientes", "Proyección", "% proyectado"],
        rows: sdrAtras.map((s) => [s.nombre, s.meta, s.realizadas, s.pendientes, s.proyeccion, pct(s.proyeccion / s.meta)]),
      },
    });
  if (k.realizadasPorSdr !== null && k.realizadasPorSdr < 20 * avance * 0.8)
    out.push({
      nivel: "baja", area: "SDR",
      titulo: `${k.realizadasPorSdr.toFixed(1).replace(".", ",")} realizadas por SDR (esperado a la fecha: ${Math.round(20 * avance)})`,
      detalle: `${k.sdrConMeta} SDR con meta este mes; la meta es 20 realizadas por SDR al cierre.`,
      accion: "Mirar el ranking de SDR para ver quién está bajo el promedio.",
      tabla: {
        cols: ["SDR", "Meta", "Realizadas", "Esperado a la fecha"],
        rows: d.sdrs.filter((s) => s.meta > 0).sort((a, b) => a.realizadas - b.realizadas).map((s) => [s.nombre, s.meta, s.realizadas, Math.round(s.meta * avance)]),
      },
    });

  // 9. Prospección
  const p = d.prospeccion;
  if (p) {
    const aprob = p.sinGestionDetalle.filter((x) => fold(x.motivo).includes("aprob"));
    if (aprob.length)
      out.push({
        nivel: "alta", area: "Prospección",
        titulo: `${aprob.length} ${aprob.length === 1 ? "plan quedó" : "planes quedaron"} sin gestión por falta de aprobación del cliente`,
        detalle: list([...new Set(aprob.map((x) => x.cliente))]),
        accion: "El KAM debe conseguir la aprobación de las empresas propuestas (o registrarla en nombre del cliente) para no frenar la prospección.",
        tabla: { cols: ["Semana", "Cliente", "Prospectora", "Motivo"], rows: aprob.map((x) => [x.semana, x.cliente, x.prospectora, x.motivo]) },
      });
    const bajas = p.byProspectora.filter((x) => x.meta > 0 && (x.pct ?? 0) < 0.8);
    if (bajas.length)
      out.push({
        nivel: "media", area: "Prospección",
        titulo: "Prospectoras bajo el 80% de su plan (semanas cerradas)",
        detalle: list(bajas.map((x) => `${x.nombre} (${pct(x.pct)})`)),
        accion: "Revisar con la líder de prospección si faltó stock de empresas, aprobación o tiempo.",
        tabla: { cols: ["Prospectora", "Meta (empresas)", "Logrado", "% del plan"], rows: bajas.map((x) => [x.nombre, x.meta, x.empresas, pct(x.pct)]) },
      });
  }

  // 10. Clientes con meta y sin reuniones por realizar en el mes en curso
  if (d.isCurrent) {
    const sinAgenda = conMeta.filter((c) => c.pendientes === 0 && c.realizadas < c.meta);
    if (sinAgenda.length)
      out.push({
        nivel: "media", area: "Clientes",
        titulo: "Clientes con meta pendiente y sin reuniones agendadas por realizar",
        detalle: list(sinAgenda.map((c) => `${c.cliente} (${c.realizadas}/${c.meta})`)),
        accion: "Asegurar agenda para las próximas semanas antes del cierre del mes.",
        tabla: tablaClientes(sinAgenda),
      });
  }

  const rank = { alta: 0, media: 1, baja: 2 };
  return out.sort((a, b) => rank[a.nivel] - rank[b.nivel]);
}

// ---------- vista por SDR: solo sus números ----------
export type SdrView = {
  month: string; today: string; isCurrent: boolean; teamRate: number;
  sdr: SdrRow; detail: SdrDetail;
  equipo: { realizadasPorSdr: number | null; asistencia: number | null; pctResultado: number | null; llamadasPorRealizada: number | null };
};
export function sdrView(d: Dashboard, key: string): SdrView | null {
  const sdr = d.sdrs.find((s) => s.key === key);
  const detail = d.sdrDetail[key];
  if (!sdr || !detail) return null;
  const conLlamadas = d.sdrs.filter((s) => s.llamadas && s.realizadas);
  return {
    month: d.month, today: d.today, isCurrent: d.isCurrent, teamRate: d.teamRate, sdr, detail,
    equipo: {
      realizadasPorSdr: d.kpis.realizadasPorSdr, asistencia: d.kpis.asistencia, pctResultado: d.kpis.pctResultado,
      llamadasPorRealizada: conLlamadas.length
        ? conLlamadas.reduce((a, s) => a + (s.llamadas ?? 0), 0) / conLlamadas.reduce((a, s) => a + s.realizadas, 0) : null,
    },
  };
}

// Alertas personales del SDR (mismas ideas que las del equipo, en primera persona)
export function sdrRecomendaciones(v: SdrView): Recomendacion[] {
  const out: Recomendacion[] = [];
  const { sdr, detail: dt } = v;
  const pct = (x: number | null) => (x === null ? "—" : `${Math.round(x * 100)}%`);
  const fecha = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  if (dt.porActualizar.length)
    out.push({
      nivel: "alta", area: "Registro", titulo: `Tienes ${dt.porActualizar.length} ${dt.porActualizar.length === 1 ? "reunión que ya pasó" : "reuniones que ya pasaron"} sin estado`,
      detalle: dt.porActualizar.slice(0, 6).map((m) => `${fecha(m.fecha)} ${m.empresa || "—"} (${m.cliente})`).join(" · ") + (dt.porActualizar.length > 6 ? ` y ${dt.porActualizar.length - 6} más` : ""),
      accion: "Marca Realizado (Si / No / Reagendar) en la planilla o en Células SDR → Registro de reuniones.",
      tabla: { cols: ["Fecha de la reunión", "Cliente", "Empresa"], rows: dt.porActualizar.map((m) => [fecha(m.fecha), m.cliente, m.empresa || "—"]) },
    });
  const riesgo = dt.porCliente.filter((c) => c.meta > 0 && c.estado === "En riesgo");
  if (riesgo.length)
    out.push({
      nivel: v.isCurrent ? "alta" : "media", area: "Meta",
      titulo: `${riesgo.length === 1 ? "Un cliente proyecta" : `${riesgo.length} clientes proyectan`} bajo el 80% de tu meta`,
      detalle: riesgo.map((c) => `${c.cliente}: ${c.realizadas}/${c.meta}, proyección ${c.proyeccion}`).join(" · "),
      accion: v.isCurrent ? "Prioriza agenda en esos clientes y conversa con tu líder si te falta stock de contactos." : "Revisa con tu líder qué faltó.",
      tabla: {
        cols: ["Cliente", "Meta", "Realizadas", "Pendientes", "Proyección", "% proyectado"],
        rows: riesgo.map((c) => [c.cliente, c.meta, c.realizadas, c.pendientes, c.proyeccion, pct(c.pctProy)]),
      },
    });
  if (v.isCurrent && sdr.meta > 0 && dt.proximas.length === 0 && sdr.realizadas < sdr.meta)
    out.push({
      nivel: "alta", area: "Agenda", titulo: "No tienes reuniones agendadas por realizar este mes",
      detalle: `Llevas ${sdr.realizadas} de ${sdr.meta}.`, accion: "Enfócate en agendar para las próximas semanas.",
    });
  if (sdr.asistencia !== null && sdr.asistencia < 0.8 && sdr.realizadas + dt.noshow + dt.reagendar >= 4)
    out.push({
      nivel: "media", area: "Asistencia", titulo: `Tu asistencia es ${pct(sdr.asistencia)} (${dt.noshow} no show, ${dt.reagendar} por reagendar)`,
      detalle: `El equipo va en ${pct(v.equipo.asistencia)}.`, accion: "Reconfirma el día hábil anterior y rescata los no show con nueva fecha.",
    });
  if (sdr.realizadas >= 2 && dt.pctResultado !== null && dt.pctResultado < 0.9)
    out.push({
      nivel: "media", area: "Resultado", titulo: `Solo ${pct(dt.pctResultado)} de tus realizadas tiene resultado (meta 90%)`,
      detalle: "", accion: "Completa Propuesta/Oportunidad cuando tengas el feedback del cliente.",
    });
  if (sdr.llamadasPorRealizada && v.equipo.llamadasPorRealizada && sdr.llamadasPorRealizada > v.equipo.llamadasPorRealizada * 1.5 && (sdr.llamadas ?? 0) >= 100)
    out.push({
      nivel: "baja", area: "Llamadas",
      titulo: `Necesitas ${Math.round(sdr.llamadasPorRealizada)} llamadas por reunión realizada (equipo: ${Math.round(v.equipo.llamadasPorRealizada)})`,
      detalle: "", accion: "Revisa con tu líder la base de contactos, los horarios y el discurso.",
    });
  const rank = { alta: 0, media: 1, baja: 2 };
  return out.sort((a, b) => rank[a.nivel] - rank[b.nivel]);
}
