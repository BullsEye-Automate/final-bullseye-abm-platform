// Reporte SDR 360 — cálculo puro (sin Node ni red; pruebas en
// tests/reporte360/). Pedido de BullsEye (Adolfo para Ingri y las líderes de
// célula, 16-dic-2026): un correo diario a las 8:30 con la meta de reuniones
// del mes, qué pasó ayer, alertas con acción y responsable, el semáforo por
// cliente, el stock de prospección y las llamadas de cada SDR contra su
// mínimo, agrupadas por célula. Complementa (no reemplaza) el Reporte SDR de
// las 13:00 y 18:30 (lib/reporteSdr), que va al grupo de los SDR.
//
// Definiciones (acordadas con Adolfo, 16-dic-2026):
// - Meta del cliente = suma de las metas de sus SDR en «Asignación» (incluye
//   SDR que ya no están: la meta del cliente no baja). Cuentas que comparten
//   ID Cliente (Nisum, CChC) van por separado, como en Células SDR.
// - Realizadas = Realizado «Si» con fecha de reunión en el mes.
// - Asistencia del cliente = realizadas ÷ (realizadas + no-show + reagendar)
//   de los 2 meses anteriores; con menos de MIN_EVAL reuniones evaluadas se
//   usa la del equipo.
// - Realizadas esperadas = realizadas + pendientes del mes × asistencia.
// - Agendamientos que faltan = (meta − esperadas) ÷ asistencia.
// - Llamadas por reunión agendada = llamadas de Allo ÷ reuniones agendadas
//   del cliente en los 2 meses anteriores (con menos de MIN_AGENDADAS, la del
//   equipo).
// - Último día para agendar = último día hábil del mes menos LEAD_DAYS días corridos
//   (hoy 0: se cuentan todos los días hábiles del mes, pedido de
//   Adolfo 23-dic-2026, a comparar al cierre de diciembre y enero; la regla
//   anterior era 8 días por la anticipación entre agendamiento y reunión). Mínimo diario = agendamientos × llamadas por reunión ÷
//   días hábiles que quedan hasta ese día (incluido hoy).
// - Mínimo por SDR: la necesidad diaria de cada cliente se reparte entre sus
//   SDR según las reuniones que le faltan agendar a cada uno (meta del SDR −
//   agendadas con fecha en el mes); tope de CAP_SDR llamadas por SDR: lo que
//   sobra se informa como déficit a redistribuir. Las líderes de célula no
//   tienen mínimo de llamadas (regla de Células SDR) y los SDR inactivos en
//   la Maestra no aparecen.
import { isExcludedSdr } from "@/lib/celulasSdr/engine";
import { pickAccount, type ClientAccount } from "@/lib/celulasSdr/accounts";
import { addDays, businessDaysBetween, isBusinessDay, monthEnd, monthStart, shiftMonth } from "@/lib/celulasSdr/calendar";
import type { BaseResponse, CallDay, MeetingStatus } from "@/lib/celulasSdr/types";

export const LEAD_DAYS = 0;            // días antes del último hábil (antes 8)
export const CAP_SDR = 100;
export const MIN_EVAL = 8;
export const MIN_AGENDADAS = 5;
export const DEFAULT_SHOW = 0.8;
export const DEFAULT_CPM = 46;           // llamadas por reunión agendada del equipo (oct–nov 2026)
export const LOW_CONNECT = 0.08;        // menos de 1 de cada 12 llamadas contestadas
export const HIGH_CONV_PER_MEETING = 7;  // 7+ conversaciones por reunión agendada = no convierte
export const MIN_CALLS_DIAG = 15;
export const STOCK_BAD = 5;              // días hábiles de stock
export const STOCK_MID = 10;

export type Level = "ok" | "mid" | "bad";
export type Diag = "Meta cubierta" | "En ritmo" | "Falta volumen" | "Sin volumen" | "No contestan" | "No convierte";

export type StockInput = {
  clientId: string;
  client: string;
  diasStock: number | null;   // días hábiles de stock calculados el viernes (Centro de prospección)
  sinGestion: number;
  ritmoDiario: number;
  at: string;                 // fecha del cálculo (YYYY-MM-DD)
};

export type Report360Input = {
  today: string;              // día del reporte (Chile)
  base: Pick<BaseResponse, "sdrs" | "leaders" | "clients" | "goals" | "meetings" | "accounts">;
  calls: CallDay[];           // Allo del mes en curso, del mes de AYER y de los 2 meses anteriores
  stock: StockInput[];
};

export type ClientRow = {
  id: string; name: string; goal: number; held: number; pending: number; expected: number;
  missing: number;            // realizadas que faltan (descontando asistencia)
  toSchedule: number;         // agendamientos que faltan
  need: number;               // llamadas diarias mínimas
  yesterday: number;          // llamadas de ayer
  connectRate: number | null; // contestadas ÷ llamadas, ayer
  show: number; callsPerMeeting: number; projected: number;
  level: Level; diag: Diag;
};

export type SdrRow = {
  key: string; name: string; cell: string; yesterday: number; min: number; raw: number;
  focus: { client: string; calls: number; min: number }[];
  level: Level;
};

export type Alert = { level: Level; text: string; action: string; owner: string };

export type Report360 = {
  day: string; prevDay: string; month: string; cutoff: string; daysLeft: number;
  totals: { goal: number; held: number; projected: number; missing: number; toSchedule: number; need: number; yesterday: number; avg5: number | null };
  yesterday: { scheduled: number; held: number; noshow: number; resch: number };
  alerts: Alert[];
  todayMeetings: { sdr: string; company: string; client: string }[];
  clients: ClientRow[];          // con meta pendiente, del más atrasado al más holgado
  covered: string[];             // clientes con la meta cubierta
  stock: { client: string; days: number | null; sinGestion: number; level: Level | "none" }[];
  cells: { name: string; yesterday: number; min: number; rows: SdrRow[] }[];
  deficit: number;
  quality: { pastPending: { sdr: string; company: string; date: string }[]; offAssignment: { sdr: string; client: string; calls: number }[] };
};

export function prevBusinessDay(d: string): string {
  let x = addDays(d, -1);
  while (!isBusinessDay(x)) x = addDays(x, -1);
  return x;
}

// Último día para agendar fijado a mano para un mes (ej. diciembre por las
// fiestas: lo acordado con BullsEye). Sin entrada se usa la regla general.
export const CUTOFF_OVERRIDE: Record<string, string> = {};

export function scheduleCutoff(month: string): string {
  if (CUTOFF_OVERRIDE[month]) return CUTOFF_OVERRIDE[month];
  let last = monthEnd(month);
  while (!isBusinessDay(last)) last = addDays(last, -1);
  let c = addDays(last, -LEAD_DAYS);
  while (!isBusinessDay(c)) c = addDays(c, -1);
  return c;
}

const levelOf = (have: number, need: number): Level => (have >= need ? "ok" : have >= 0.7 * need ? "mid" : "bad");

export function buildReport360(inp: Report360Input): Report360 {
  const { today, base } = inp;
  const month = today.slice(0, 7);
  const prevDay = prevBusinessDay(today);
  const hist = [shiftMonth(month, -2), shiftMonth(month, -1)];
  const inHist = (d: string | null | undefined) => !!d && hist.includes(d.slice(0, 7));
  const cutoff = scheduleCutoff(month);
  const daysLeft = today > cutoff ? 0 : businessDaysBetween(today, cutoff).length;

  const keep = (k: string) => !isExcludedSdr(k);
  const sdrs = new Map(base.sdrs.map((s) => [s.key, s]));
  const leaders = new Map(base.leaders.map((l) => [l.key, l]));
  const leaderKeys = new Set(base.leaders.map((l) => l.key));
  const clientName = new Map<string, string>(base.clients.map((c) => [c.id, c.name]));
  for (const a of base.accounts ?? []) clientName.set(a.id, a.name);
  const nameOf = (id: string | null) => (id ? clientName.get(id) ?? "Sin cliente" : "Sin cliente");

  // Llamadas: las de clientes partidos en cuentas van a la cuenta por el país del número
  const accByParent = new Map<string, ClientAccount[]>();
  for (const a of base.accounts ?? []) accByParent.set(a.parent, [...(accByParent.get(a.parent) ?? []), a]);
  const calls = inp.calls.filter((c) => keep(c.s)).map((c) => {
    const accs = c.c ? accByParent.get(c.c) : undefined;
    return accs ? { ...c, c: pickAccount(accs, null, c.k).id } : c;
  });
  const meetings = base.meetings.filter((m) => keep(m.sdr));
  const goals = base.goals.filter((g) => g.month === month && keep(g.sdr) && g.goal > 0);

  // ── Tasas históricas (2 meses anteriores) ──
  const tally = () => ({ held: 0, ev: 0, sched: 0, calls: 0, conv: 0 });
  const histBy = new Map<string, ReturnType<typeof tally>>();
  const team = tally();
  const hb = (c: string | null) => {
    if (!c) return null;
    if (!histBy.has(c)) histBy.set(c, tally());
    return histBy.get(c)!;
  };
  const evaluated = (st: MeetingStatus) => st === "held" || st === "noshow" || st === "resch";
  for (const m of meetings) {
    const t = hb(m.client);
    if (inHist(m.md) && evaluated(m.st)) {
      team.ev++; if (m.st === "held") team.held++;
      if (t) { t.ev++; if (m.st === "held") t.held++; }
    }
    if (inHist(m.sd)) { team.sched++; if (t) t.sched++; }
  }
  for (const c of calls) {
    if (!inHist(c.d)) continue;
    team.calls += c.calls; team.conv += c.contacted;
    const t = hb(c.c);
    if (t) { t.calls += c.calls; t.conv += c.contacted; }
  }
  const teamShow = team.ev >= MIN_EVAL ? team.held / team.ev : DEFAULT_SHOW;
  const teamCpm = team.calls > 0 && team.sched >= MIN_AGENDADAS ? team.calls / team.sched : DEFAULT_CPM;
  const showOf = (c: string) => { const t = histBy.get(c); return t && t.ev >= MIN_EVAL ? Math.max(0.3, t.held / t.ev) : teamShow; };
  const cpmOf = (c: string) => { const t = histBy.get(c); return t && t.sched >= MIN_AGENDADAS && t.calls > 0 ? t.calls / t.sched : teamCpm; };
  const hasConvHist = team.conv > 0;
  const convPerMeeting = (c: string) => { const t = histBy.get(c); return hasConvHist && t && t.sched >= MIN_AGENDADAS ? t.conv / t.sched : null; };

  // ── Llamadas de ayer y promedio de los últimos 5 días hábiles ──
  const last5: string[] = [];
  for (let d = prevDay; last5.length < 5; d = prevBusinessDay(d)) last5.push(d);
  const callsY = new Map<string, number>(), connY = new Map<string, number>(), sdrY = new Map<string, number>(), pairY = new Map<string, number>();
  let totalY = 0, total5 = 0;
  for (const c of calls) {
    if (last5.includes(c.d)) total5 += c.calls;
    if (c.d !== prevDay) continue;
    totalY += c.calls;
    sdrY.set(c.s, (sdrY.get(c.s) ?? 0) + c.calls);
    if (c.c) {
      callsY.set(c.c, (callsY.get(c.c) ?? 0) + c.calls);
      connY.set(c.c, (connY.get(c.c) ?? 0) + c.contacted);
      const k = `${c.s}|${c.c}`; pairY.set(k, (pairY.get(k) ?? 0) + c.calls);
    }
  }
  const hasCalls5 = calls.some((c) => last5.includes(c.d));
  // Allo a veces no entrega la etapa «Conversación» (ver Salud de números):
  // sin ninguna en el período no se diagnostica por contestación.
  const hasConvY = calls.some((c) => c.d === prevDay && c.contacted > 0);


  // ── Clientes ──
  const goalBy = new Map<string, number>();
  for (const g of goals) goalBy.set(g.client, (goalBy.get(g.client) ?? 0) + g.goal);
  const heldBy = new Map<string, number>(), pendBy = new Map<string, number>();
  for (const m of meetings) {
    if (!m.client || !m.md?.startsWith(month)) continue;
    if (m.st === "held") heldBy.set(m.client, (heldBy.get(m.client) ?? 0) + 1);
    if (m.st === "pending") pendBy.set(m.client, (pendBy.get(m.client) ?? 0) + 1);
  }
  const rows: ClientRow[] = [];
  for (const [id, goal] of goalBy) {
    const held = heldBy.get(id) ?? 0, pending = pendBy.get(id) ?? 0;
    const show = showOf(id), cpm = cpmOf(id);
    const expected = Math.round(held + pending * show);
    const missing = Math.max(0, Math.round(goal - expected));
    const toSchedule = missing ? Math.ceil(missing / show) : 0;
    const need = daysLeft > 0 && toSchedule ? Math.ceil((toSchedule * cpm) / daysLeft) : 0;
    const y = callsY.get(id) ?? 0;
    const connectRate = y && hasConvY ? (connY.get(id) ?? 0) / y : null;
    const projected = Math.min(Math.round(goal), expected + (daysLeft > 0 ? Math.round(((y * daysLeft) / cpm) * show) : 0));
    let level: Level = "ok", diag: Diag = "Meta cubierta";
    if (missing > 0) {
      level = daysLeft > 0 ? levelOf(y, need) : "bad";
      const cpmConv = convPerMeeting(id);
      if (y < MIN_CALLS_DIAG) diag = "Sin volumen";
      else if (connectRate != null && connectRate < LOW_CONNECT) diag = "No contestan";
      else if (cpmConv != null && cpmConv >= HIGH_CONV_PER_MEETING) diag = "No convierte";
      else diag = level === "ok" ? "En ritmo" : "Falta volumen";
    }
    rows.push({ id, name: nameOf(id), goal, held, pending, expected, missing, toSchedule, need, yesterday: y, connectRate, show, callsPerMeeting: cpm, projected, level, diag });
  }
  const order: Record<Level, number> = { bad: 0, mid: 1, ok: 2 };
  const pendingRows = rows.filter((r) => r.missing > 0).sort((a, b) => order[a.level] - order[b.level] || (b.need - b.yesterday) - (a.need - a.yesterday));
  const covered = rows.filter((r) => r.missing === 0).map((r) => r.name).sort();
  const needBy = new Map(rows.map((r) => [r.id, r.need]));

  // ── SDR por célula ──
  const schedBy = new Map<string, number>();
  for (const m of meetings) if (m.client && m.md?.startsWith(month)) schedBy.set(`${m.sdr}|${m.client}`, (schedBy.get(`${m.sdr}|${m.client}`) ?? 0) + 1);
  const eligible = (k: string) => { const s = sdrs.get(k); return !!s && s.active !== false && !leaderKeys.has(k); };
  const pairGoal = new Map<string, number>();
  for (const g of goals) if (eligible(g.sdr)) pairGoal.set(`${g.sdr}|${g.client}`, (pairGoal.get(`${g.sdr}|${g.client}`) ?? 0) + g.goal);
  const gap = new Map<string, number>(), gapClient = new Map<string, number>(), goalClient = new Map<string, number>();
  for (const [k, g] of pairGoal) {
    const f = Math.max(0, g - (schedBy.get(k) ?? 0));
    const c = k.split("|")[1];
    gap.set(k, f); gapClient.set(c, (gapClient.get(c) ?? 0) + f); goalClient.set(c, (goalClient.get(c) ?? 0) + g);
  }
  const sdrRows = new Map<string, SdrRow>();
  for (const [k, g] of pairGoal) {
    const [s, c] = k.split("|");
    const need = needBy.get(c) ?? 0;
    const share = (gapClient.get(c) ?? 0) > 0 ? (gap.get(k) ?? 0) / gapClient.get(c)! : g / (goalClient.get(c) || 1);
    const min = Math.round(need * share);
    if (!sdrRows.has(s)) {
      const sd = sdrs.get(s)!;
      const cell = sd.group === "cell" && sd.leaderKey ? `Célula ${leaders.get(sd.leaderKey)?.name ?? sd.leaderKey}` : "Sin célula";
      sdrRows.set(s, { key: s, name: sd.name, cell, yesterday: sdrY.get(s) ?? 0, min: 0, raw: 0, focus: [], level: "ok" });
    }
    const r = sdrRows.get(s)!;
    r.raw += min;
    if (min > 0 || (pairY.get(k) ?? 0) > 0) r.focus.push({ client: nameOf(c), calls: pairY.get(k) ?? 0, min });
  }
  let deficit = 0;
  for (const r of sdrRows.values()) {
    r.min = Math.min(r.raw, CAP_SDR);
    deficit += r.raw - r.min;
    r.focus.sort((a, b) => (b.min - b.calls) - (a.min - a.calls));
    r.focus = r.focus.slice(0, 2);
    r.level = r.min === 0 ? "ok" : levelOf(r.yesterday, r.min);
  }
  const cellMap = new Map<string, SdrRow[]>();
  for (const r of sdrRows.values()) cellMap.set(r.cell, [...(cellMap.get(r.cell) ?? []), r]);
  const cells = [...cellMap.entries()]
    .sort(([a], [b]) => (a === "Sin célula" ? 1 : b === "Sin célula" ? -1 : a.localeCompare(b)))
    .map(([name, list]) => ({
      name,
      yesterday: list.reduce((s, r) => s + r.yesterday, 0),
      min: list.reduce((s, r) => s + r.min, 0),
      rows: list.sort((a, b) => (a.min ? a.yesterday / a.min : 9) - (b.min ? b.yesterday / b.min : 9)),
    }));

  // ── Ayer y hoy ──
  const ySum = { scheduled: 0, held: 0, noshow: 0, resch: 0 };
  const todayMeetings: Report360["todayMeetings"] = [];
  const pastPending: Report360["quality"]["pastPending"] = [];
  for (const m of meetings) {
    if (m.sd === prevDay) ySum.scheduled++;
    if (m.md === prevDay) { if (m.st === "held") ySum.held++; if (m.st === "noshow") ySum.noshow++; if (m.st === "resch") ySum.resch++; }
    if (m.md === today && m.st === "pending") todayMeetings.push({ sdr: sdrs.get(m.sdr)?.name ?? m.sdr, company: m.company, client: nameOf(m.client) });
    if (m.st === "pending" && m.md && m.md < today && m.md >= monthStart(shiftMonth(month, -1))) pastPending.push({ sdr: sdrs.get(m.sdr)?.name ?? m.sdr, company: m.company, date: m.md });
  }
  todayMeetings.sort((a, b) => a.client.localeCompare(b.client));
  pastPending.sort((a, b) => a.date.localeCompare(b.date));
  const offAssignment: Report360["quality"]["offAssignment"] = [];
  for (const [k, n] of pairY) {
    const [s, c] = k.split("|");
    if (n >= 5 && eligible(s) && !pairGoal.has(k)) offAssignment.push({ sdr: sdrs.get(s)?.name ?? s, client: nameOf(c), calls: n });
  }

  // ── Stock (Centro de prospección, cálculo del viernes) ──
  const stock = inp.stock.map((s) => {
    const elapsed = s.at < today ? businessDaysBetween(addDays(s.at, 1), today).length : 0;
    const days = s.diasStock == null ? null : Math.max(0, Math.round((s.diasStock - elapsed) * 10) / 10);
    const level: Level | "none" = days == null ? "none" : days < STOCK_BAD ? "bad" : days < STOCK_MID ? "mid" : "ok";
    return { client: s.client, days, sinGestion: s.sinGestion, level };
  }).sort((a, b) => (a.days ?? 999) - (b.days ?? 999));

  // ── Totales y alertas ──
  const totals = {
    goal: rows.reduce((s, r) => s + r.goal, 0),
    held: rows.reduce((s, r) => s + r.held, 0),
    projected: rows.reduce((s, r) => s + r.projected, 0),
    missing: rows.reduce((s, r) => s + r.missing, 0),
    toSchedule: rows.reduce((s, r) => s + r.toSchedule, 0),
    need: rows.reduce((s, r) => s + r.need, 0),
    yesterday: totalY,
    avg5: hasCalls5 ? Math.round(total5 / 5) : null,
  };
  const alerts: Alert[] = [];
  const behind = pendingRows.filter((r) => r.level !== "ok");
  if (daysLeft > 0 && totals.need > 0 && totalY < 0.8 * totals.need) {
    alerts.push({ level: "bad", text: `Ayer se hicieron ${fmt(totalY)} llamadas de ~${fmt(totals.need)} necesarias, con ${daysLeft} ${daysLeft === 1 ? "día hábil" : "días hábiles"} para agendar.`, action: `Concentrar el volumen en ${behind.slice(0, 4).map((r) => r.name).join(", ") || "los clientes atrasados"}.`, owner: "Líderes de célula" });
  }
  if (daysLeft === 0 && totals.toSchedule > 0) {
    alerts.push({ level: "mid", text: `Ya pasó el último día para agendar reuniones de este mes; faltan ~${fmt(totals.missing)} realizadas.`, action: "Confirmar cada reunión pendiente y adelantar la agenda del mes siguiente.", owner: "Líderes de célula" });
  }
  const silent = [...sdrRows.values()].filter((r) => r.min > 0 && r.yesterday === 0);
  const byCell = new Map<string, string[]>();
  for (const r of silent) byCell.set(r.cell, [...(byCell.get(r.cell) ?? []), r.name]);
  for (const [cell, names] of byCell) {
    alerts.push({ level: "bad", text: `Sin llamadas en Allo ayer: ${names.join(", ")}.`, action: "Confirmar disponibilidad y cubrir sus clientes hoy.", owner: cell.startsWith("Célula ") ? cell.slice(7) : "Jefatura" });
  }
  const noAnswer = behind.filter((r) => r.diag === "No contestan").map((r) => r.name);
  if (noAnswer.length) alerts.push({ level: "mid", text: `Contestan menos de 1 de cada 12 llamadas: ${noAnswer.join(", ")}.`, action: "Revisar teléfonos de la base, priorizar celulares y probar otros horarios.", owner: "Prospección" });
  const noConv = behind.filter((r) => r.diag === "No convierte").map((r) => r.name);
  if (noConv.length) alerts.push({ level: "mid", text: `Conversan pero agendan poco: ${noConv.join(", ")}.`, action: "Escuchar 3 grabaciones por cliente en Allo y ajustar la apertura y la objeción principal.", owner: "Líderes de célula" });
  const lowStock = stock.filter((s) => s.level === "bad" || s.level === "mid");
  if (lowStock.length) alerts.push({ level: lowStock.some((s) => s.level === "bad") ? "bad" : "mid", text: `Stock de contactos para menos de 2 semanas: ${lowStock.map((s) => s.client).join(", ")}.`, action: "Priorizar la búsqueda de empresas y contactos de estos clientes esta semana.", owner: "Prospección" });
  if (todayMeetings.length) alerts.push({ level: "ok", text: `Hoy hay ${todayMeetings.length} ${todayMeetings.length === 1 ? "reunión pendiente" : "reuniones pendientes"} de confirmar.`, action: "Confirmar por WhatsApp o correo antes de las 10:00.", owner: "SDR responsables" });
  if (deficit > 0) alerts.push({ level: "mid", text: `Hay ${fmt(deficit)} llamadas diarias que ningún SDR alcanza a cubrir (tope de ${CAP_SDR} por SDR).`, action: "Decidir a quién se reasignan clientes o cuáles se priorizan.", owner: "Jefatura" });
  if (pastPending.length) alerts.push({ level: "mid", text: `${pastPending.length} ${pastPending.length === 1 ? "reunión pasada sigue" : "reuniones pasadas siguen"} como «Pendiente» en la planilla.`, action: "Marcar Realizado (Si / No / Reagendar) en el Registro de reuniones.", owner: "SDR responsables" });

  return {
    day: today, prevDay, month, cutoff, daysLeft, totals,
    yesterday: ySum,
    alerts: alerts.slice(0, 7),
    todayMeetings,
    clients: pendingRows,
    covered,
    stock,
    cells,
    deficit,
    quality: { pastPending: pastPending.slice(0, 8), offAssignment },
  };
}

export function fmt(n: number): string {
  return Math.round(n).toLocaleString("es-CL");
}
