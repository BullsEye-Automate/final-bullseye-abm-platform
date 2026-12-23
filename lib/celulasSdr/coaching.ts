// Score y coaching (Células SDR, 22-dic-2026, pedido de Ingri para Tatiana
// Zavala, habilitadora comercial): las llamadas con score de Allo que el
// equipo marca para revisar, la revisión con el formato de la planilla de
// Tati («Feedback SDR»: criterios 1-5, fortalezas, oportunidades, feedback
// entregado, acuerdos con responsable, fecha límite y estado) y las sesiones
// de coaching quincenales. Lógica pura: la usan la vista y el servidor.

export const CALL_TYPES = ["Llamada en frío", "Seguimiento", "Llamada entrante", "Otro"] as const;
export const CALL_RESULTS = ["Reunión agendada", "Seguimiento pactado", "Sin interés", "No es la persona", "No era buen momento", "Otro"] as const;
export const AGREEMENT_STATES = ["En curso", "Cumplido", "No cumplido"] as const;
export type AgreementState = (typeof AGREEMENT_STATES)[number];
export const RESPONSIBLES = ["SDR", "Líder", "Habilitadora"] as const;

// Criterios de la planilla de Tati (1-5) y el ítem de la pauta de Allo que se
// sugiere como punto de partida (índice en SCORE_CARD_CATEGORIES).
export const COACH_CRIT: { k: "ap" | "de" | "ob" | "ci"; l: string; allo: number }[] = [
  { k: "ap", l: "Apertura", allo: 0 },
  { k: "de", l: "Descubrimiento", allo: 2 },
  { k: "ob", l: "Manejo de objeciones", allo: 5 },
  { k: "ci", l: "Cierre / próximo paso", allo: 6 },
];

export type Agreement = {
  id: string;
  text: string;
  resp: string;        // SDR / Líder / Habilitadora
  due: string | null;  // YYYY-MM-DD
  state: AgreementState;
  doneAt?: string | null;
};

export type ReviewStatus = "por_revisar" | "evaluada" | "feedback";
export const REVIEW_STATUS_LABEL: Record<ReviewStatus, string> = {
  por_revisar: "Por revisar",
  evaluada: "Evaluada, falta feedback",
  feedback: "Feedback entregado",
};

export type Review = {
  id: string;
  callId: string | null;       // llamada de Allo (null = revisión agregada a mano)
  sdr: string;                 // Sdr.key
  sdrName: string;
  leader: string | null;       // nombre de la líder de su célula
  client: string | null;       // Client.id
  clientName: string | null;
  callDate: string | null;     // YYYY-MM-DD
  dur: number | null;          // segundos
  prospect: string | null;     // nombre del prospecto (nunca teléfono ni correo)
  prospectJob: string | null;
  prospectCompany: string | null;
  prospectTried?: boolean;     // ya se consultó a Allo (aunque no trajera nombre)
  alloScore: number | null;    // 0-100
  alloCrit: (number | null)[]; // pauta de Allo, /5
  alloStrength: string | null;
  alloImprove: string | null;
  reason: string | null;       // por qué se marcó para revisar
  auto?: "mejor" | "peor" | "azar" | null; // selección automática de la quincena
  autoPeriod?: string | null;  // quincena de la selección (YYYY-MM-1 | YYYY-MM-2)
  markedBy: string;
  markedAt: string;
  // evaluación (formato de la planilla de Tati)
  status: ReviewStatus;
  evalDate: string | null;
  evaluator: string | null;
  callType: string | null;
  result: string | null;
  crit: Partial<Record<"ap" | "de" | "ob" | "ci", number | null>>;
  strengths: string | null;
  improve: string | null;
  feedbackDate: string | null;
  agreements: Agreement[];
  leaderComment: string | null;
  updatedAt: string;
  updatedBy: string;
};

export type Session = {
  id: string;
  sdr: string;
  sdrName: string;
  date: string;        // YYYY-MM-DD
  time: string | null; // HH:MM
  done: boolean;
  note: string | null;
  by: string;
  at: string;
};

export function critAvg(r: Pick<Review, "crit">): number | null {
  const v = COACH_CRIT.map((c) => r.crit[c.k]).filter((x): x is number => typeof x === "number" && x > 0);
  return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null;
}

export const isOverdue = (a: Agreement, today: string) => a.state === "En curso" && !!a.due && a.due < today;

// Días corridos entre dos fechas YYYY-MM-DD.
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86_400_000);
}

export type CoachAlert = { lvl: "r" | "y"; sdr: string | null; text: string; hint: string; review?: string };

// Alertas para la habilitadora y las líderes. Reglas fijas:
// - acuerdo vencido (en curso con fecha límite pasada);
// - llamada marcada hace 7+ días sin revisar;
// - revisión evaluada hace 5+ días sin feedback entregado;
// - SDR con revisiones y sin sesión hace 15+ días (ni agendada a futuro).
// `only` = SDR que se alertan (activos en una célula): el historial trae SDR
// que ya no están y no deben generar avisos.
export function coachingAlerts(reviews: Review[], sessions: Session[], today: string, only?: Set<string>): CoachAlert[] {
  const out: CoachAlert[] = [];
  if (only) reviews = reviews.filter((r) => only.has(r.sdr));
  for (const r of reviews) {
    for (const a of r.agreements) {
      if (isOverdue(a, today)) {
        const d = daysBetween(a.due!, today);
        out.push({ lvl: d >= 7 ? "r" : "y", sdr: r.sdr, review: r.id, text: `**${r.sdrName}**: acuerdo vencido hace ${d} día${d === 1 ? "" : "s"}`, hint: `«${a.text.slice(0, 120)}». Revisar si se cumplió y marcarlo, o renovar la fecha.` });
      }
    }
    if (r.status === "por_revisar") {
      const d = daysBetween(r.markedAt.slice(0, 10), today);
      if (d >= 7) out.push({ lvl: d >= 14 ? "r" : "y", sdr: r.sdr, review: r.id, text: `**${r.sdrName}**: llamada marcada hace ${d} días sin revisar`, hint: r.reason ? `Motivo: ${r.reason}` : "Escucharla y dejar la evaluación." });
    }
    if (r.status === "evaluada" && r.evalDate) {
      const d = daysBetween(r.evalDate, today);
      if (d >= 5) out.push({ lvl: "y", sdr: r.sdr, review: r.id, text: `**${r.sdrName}**: evaluación sin feedback hace ${d} días`, hint: "Entregar el feedback al SDR y registrar la fecha." });
    }
  }
  const bySdr = new Map<string, string>();
  for (const r of reviews) bySdr.set(r.sdr, r.sdrName);
  for (const [sdr, name] of bySdr) {
    const ss = sessions.filter((s) => s.sdr === sdr);
    if (ss.some((s) => s.date >= today)) continue;
    const last = ss.filter((s) => s.date < today).map((s) => s.date).sort().pop();
    const fb = reviews.filter((r) => r.sdr === sdr && r.feedbackDate).map((r) => r.feedbackDate!).sort().pop();
    const ref = [last, fb].filter(Boolean).sort().pop();
    const d = ref ? daysBetween(ref, today) : null;
    if (d == null || d >= 15) out.push({ lvl: d == null || d >= 21 ? "r" : "y", sdr, text: `**${name}**: ${d == null ? "sin sesión de coaching registrada" : `${d} días sin sesión de coaching`}`, hint: "Agendar la sesión quincenal en Sesiones." });
  }
  const rank = (a: CoachAlert) => (a.lvl === "r" ? 0 : 1);
  return out.sort((a, b) => rank(a) - rank(b));
}

// Puntaje de Allo antes y después del último feedback del SDR (promedio de
// las llamadas evaluadas en los 30 días anteriores y desde el día siguiente).
export function beforeAfter(evals: { d: string; s: string; score: number }[], sdr: string, since: string | null) {
  if (!since) return null;
  const from = new Date(Date.parse(since + "T12:00:00Z") - 30 * 86_400_000).toISOString().slice(0, 10);
  const pre = evals.filter((e) => e.s === sdr && e.d >= from && e.d <= since);
  const post = evals.filter((e) => e.s === sdr && e.d > since);
  const avg = (x: typeof pre) => (x.length ? x.reduce((a, b) => a + b.score, 0) / x.length : null);
  return { pre: avg(pre), preN: pre.length, post: avg(post), postN: post.length };
}

// Fila de la planilla «Coaching SDR» (mismas columnas que usa Tati).
export const SHEET_HEADERS = [
  "ID", "Estado de la revisión", "Fecha de evaluación", "SDR", "Líder de equipo", "Cliente", "Fecha de la llamada",
  "Nombre de prospecto", "Cargo", "Empresa", "ID llamada Allo", "Puntaje Allo", "Ítem más bajo (Allo)", "Ítem más alto (Allo)", "Motivo para revisar", "Marcada por", "Selección automática",
  "Tipo de llamada", "Resultado de la llamada", ...COACH_CRIT.map((c) => `${c.l} (1-5)`), "Puntaje promedio",
  "Fortalezas", "Oportunidades de mejora", "¿Feedback entregado al SDR?", "Fecha del feedback",
  "Acuerdos y próximos pasos", "Responsable", "Fecha límite", "Estado", "Comentarios del líder", "Evaluó", "Actualizado",
];
const dmy = (d: string | null | undefined) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : "");
export function reviewToRow(r: Review): string[] {
  const ag = r.agreements;
  const lines = (f: (a: Agreement) => string) => ag.map((a, i) => (ag.length > 1 ? `${i + 1}. ` : "") + f(a)).join("\n");
  return [
    r.id, REVIEW_STATUS_LABEL[r.status], dmy(r.evalDate), r.sdrName, r.leader ?? "", r.clientName ?? "", dmy(r.callDate),
    r.prospect ?? "", r.prospectJob ?? "", r.prospectCompany ?? "", r.callId ?? "", r.alloScore == null ? "" : String(r.alloScore),
    ...(() => { const x = itemExtremes(r.alloCrit ?? []); const f = (v: ItemVal | null) => (v ? `${v.l} (${String(Math.round(v.v * 10) / 10).replace(".", ",")})` : ""); return [f(x.low), f(x.high)]; })(),
    r.reason ?? "", r.markedBy, r.auto ? `${AUTO_LABEL[r.auto]} (${r.autoPeriod ?? ""})` : "", r.callType ?? "", r.result ?? "",
    ...COACH_CRIT.map((c) => (r.crit[c.k] ? String(r.crit[c.k]) : "")), critAvg(r)?.toString().replace(".", ",") ?? "",
    r.strengths ?? "", r.improve ?? "", r.status === "feedback" ? "Sí" : "No", dmy(r.feedbackDate),
    lines((a) => a.text), lines((a) => a.resp), lines((a) => dmy(a.due)), lines((a) => a.state),
    r.leaderComment ?? "", r.evaluator ?? "", r.updatedAt.slice(0, 16).replace("T", " "),
  ];
}
export const SESSION_HEADERS = ["Fecha", "Hora", "SDR", "Realizada", "Nota", "Registró"];
export const sessionToRow = (s: Session) => [dmy(s.date), s.time ?? "", s.sdrName, s.done ? "Sí" : "No", s.note ?? "", s.by];

// ── Selección automática (pedido de Ingri, 22-dic-2026) ───────────────────
// Además de lo que marque el equipo, por cada SDR la mejor y la peor llamada
// de la última quincena cerrada según el puntaje de Allo, y una al azar entre
// las demás. Determinística (mismo resultado en cualquier navegador): el
// «azar» sale de un hash de la llamada y la quincena.
export const quincenaOf = (d: string) => `${d.slice(0, 7)}-${Number(d.slice(8, 10)) <= 15 ? 1 : 2}`;
export function lastClosedQuincena(today: string): { key: string; from: string; to: string } {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7)), day = Number(today.slice(8, 10));
  const pad = (n: number) => String(n).padStart(2, "0");
  if (day > 15) return { key: `${y}-${pad(m)}-1`, from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-15` };
  const pm = m === 1 ? 12 : m - 1, py = m === 1 ? y - 1 : y;
  const last = new Date(Date.UTC(py, pm, 0)).getUTCDate();
  return { key: `${py}-${pad(pm)}-2`, from: `${py}-${pad(pm)}-16`, to: `${py}-${pad(pm)}-${pad(last)}` };
}
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
export function autoPicks<E extends { id: string; d: string; s: string; score: number }>(evals: E[], sdr: string, period: { key: string; from: string; to: string }): { e: E; kind: "mejor" | "peor" | "azar" }[] {
  const xs = evals.filter((e) => e.s === sdr && e.d >= period.from && e.d <= period.to).sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
  if (!xs.length) return [];
  const out: { e: E; kind: "mejor" | "peor" | "azar" }[] = [{ e: xs[0], kind: "mejor" }];
  if (xs.length > 1) out.push({ e: xs[xs.length - 1], kind: "peor" });
  const rest = xs.slice(1, -1);
  if (rest.length) out.push({ e: rest[hash(period.key + sdr) % rest.length], kind: "azar" });
  return out;
}
export const AUTO_LABEL = { mejor: "Mejor de la quincena", peor: "Más baja de la quincena", azar: "Al azar" } as const;

// ── Desglose por ítem, evolución mensual y reporte del mes ────────────────
// Reunión con Tati (23-dic-2026): no basta el puntaje total; quiere ver cada
// ítem de la pauta de Allo (discovery, propuesta de valor, comunicación…),
// el más bajo y el más alto, si suben después del feedback, la evolución mes
// a mes por SDR y por cliente (una cuenta nueva suele bajar el puntaje) y un
// reporte de fin de mes que salga solo.
// Ítems de la pauta de Allo en el orden de SCORE_CARD_CATEGORIES (callScoreCard.ts).
export const ALLO_ITEMS = [
  "Apertura", "Permiso y engagement", "Discovery", "Escucha activa",
  "Propuesta de valor", "Manejo de objeciones", "Cierre y siguiente paso", "Comunicación",
] as const;

export type ItemVal = { i: number; l: string; v: number };
// Ítem más bajo y más alto de un desglose (/5). Empates: el primero de la pauta.
export function itemExtremes(crit: (number | null | undefined)[]): { low: ItemVal | null; high: ItemVal | null } {
  const xs: ItemVal[] = [];
  crit.forEach((v, i) => { if (typeof v === "number" && isFinite(v)) xs.push({ i, l: ALLO_ITEMS[i] ?? `Ítem ${i + 1}`, v }); });
  if (!xs.length) return { low: null, high: null };
  let low = xs[0], high = xs[0];
  for (const x of xs) { if (x.v < low.v) low = x; if (x.v > high.v) high = x; }
  return { low, high: high.i === low.i && xs.length > 1 ? null : high };
}

// Promedio por ítem de un grupo de llamadas.
export function critMean(list: { crit: (number | null)[] }[]): (number | null)[] {
  return ALLO_ITEMS.map((_, i) => {
    const v = list.map((e) => e.crit[i]).filter((x): x is number => typeof x === "number" && isFinite(x));
    return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100 : null;
  });
}

export type EvoCell = { n: number; avg: number; crit: (number | null)[] };
export type Evolution = {
  months: string[];                                                    // YYYY-MM, del más antiguo al más reciente
  sdr: Record<string, Record<string, EvoCell>>;                        // sdr → mes → promedio
  client: Record<string, Record<string, Record<string, { n: number; avg: number }>>>; // sdr → cliente → mes
  warnings: string[];
};
export function buildEvolution(evals: { d: string; s: string; c: string | null; score: number; crit: (number | null)[] }[], months: string[]): Evolution {
  const out: Evolution = { months, sdr: {}, client: {}, warnings: [] };
  const groups = new Map<string, typeof evals>();
  const cg = new Map<string, number[]>();
  for (const e of evals) {
    const m = e.d.slice(0, 7);
    if (!months.includes(m) || !e.s) continue;
    const k = `${e.s}|${m}`;
    groups.set(k, [...(groups.get(k) ?? []), e]);
    const ck = `${e.s}|${e.c ?? ""}|${m}`;
    cg.set(ck, [...(cg.get(ck) ?? []), e.score]);
  }
  for (const [k, list] of groups) {
    const [s, m] = k.split("|");
    (out.sdr[s] ??= {})[m] = { n: list.length, avg: Math.round((list.reduce((a, b) => a + b.score, 0) / list.length) * 10) / 10, crit: critMean(list) };
  }
  for (const [k, xs] of cg) {
    const [s, c, m] = k.split("|");
    ((out.client[s] ??= {})[c || "—"] ??= {})[m] = { n: xs.length, avg: Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 };
  }
  return out;
}

// Ítems antes y después del último feedback (30 días antes vs desde el día siguiente).
export function itemsBeforeAfter(evals: { d: string; s: string; crit: (number | null)[] }[], sdr: string, since: string | null) {
  if (!since) return null;
  const from = new Date(Date.parse(since + "T12:00:00Z") - 30 * 86_400_000).toISOString().slice(0, 10);
  const pre = evals.filter((e) => e.s === sdr && e.d >= from && e.d <= since);
  const post = evals.filter((e) => e.s === sdr && e.d > since);
  return { pre: critMean(pre), post: critMean(post), preN: pre.length, postN: post.length };
}

export const prevMonth = (m: string) => {
  const y = Number(m.slice(0, 4)), mo = Number(m.slice(5, 7));
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, "0")}`;
};
const inMonth = (d: string | null | undefined, m: string) => !!d && d.slice(0, 7) === m;

export type MonthReportRow = {
  sdr: string; name: string;
  prev: EvoCell | null; cur: EvoCell | null; delta: number | null;
  low: ItemVal | null; lowNow: number | null;   // ítem más bajo del mes anterior y su valor este mes
  high: ItemVal | null;                         // ítem más alto del mes
  lowCur: ItemVal | null;                       // ítem más bajo del mes
  reviewed: number; feedbacks: number; sessions: number;
  agrDone: number; agrNot: number; agrOpen: number; agrLate: number;
  notDone: string[];                            // acuerdos no cumplidos o vencidos (por qué no mejoró)
  improved: boolean | null;
};
// Reporte del mes por SDR: puntaje de Allo vs el mes anterior, ítem más bajo
// (¿subió?), revisiones, feedback y sesiones del mes, y los acuerdos (estado
// actual; los cerrados cuentan en el mes en que se marcaron).
export function monthReport(evo: Evolution, month: string, sdrs: { key: string; name: string }[], reviews: Review[], sessions: Session[], today: string): MonthReportRow[] {
  const pm = prevMonth(month);
  const end = `${month}-31`;
  return sdrs.map((s) => {
    const cur = evo.sdr[s.key]?.[month] ?? null;
    const prev = evo.sdr[s.key]?.[pm] ?? null;
    const rs = reviews.filter((r) => r.sdr === s.key);
    const ag = rs.filter((r) => (r.feedbackDate ?? r.evalDate ?? r.markedAt.slice(0, 10)) <= end).flatMap((r) => r.agreements);
    const closedIn = (a: Agreement) => (a.doneAt ? inMonth(a.doneAt, month) : true);
    const low = prev ? itemExtremes(prev.crit).low : null;
    const lowNow = low && cur ? cur.crit[low.i] ?? null : null;
    const ex = cur ? itemExtremes(cur.crit) : { low: null, high: null };
    const delta = cur && prev ? Math.round((cur.avg - prev.avg) * 10) / 10 : null;
    const late = ag.filter((a) => isOverdue(a, today));
    const not = ag.filter((a) => a.state === "No cumplido" && closedIn(a));
    const improved = delta == null ? null : delta > 0 || (!!low && lowNow != null && lowNow > low.v);
    return {
      sdr: s.key, name: s.name, prev, cur, delta, low, lowNow, high: ex.high, lowCur: ex.low,
      reviewed: rs.filter((r) => inMonth(r.evalDate, month)).length,
      feedbacks: rs.filter((r) => inMonth(r.feedbackDate, month)).length,
      sessions: sessions.filter((x) => x.sdr === s.key && x.done && inMonth(x.date, month)).length,
      agrDone: ag.filter((a) => a.state === "Cumplido" && closedIn(a)).length,
      agrNot: not.length, agrOpen: ag.filter((a) => a.state === "En curso").length, agrLate: late.length,
      notDone: [...not, ...late].map((a) => a.text),
      improved,
    };
  });
}

export function monthReportText(rows: MonthReportRow[], monthLabel: string): string {
  const f1 = (v: number | null | undefined) => (v == null ? "—" : String(Math.round(v * 10) / 10).replace(".", ","));
  const L: string[] = [`Reporte de coaching SDR · ${monthLabel}`, ""];
  const tot = (k: keyof MonthReportRow) => rows.reduce((a, r) => a + (r[k] as number), 0);
  L.push(`Revisiones: ${tot("reviewed")} · Feedback entregados: ${tot("feedbacks")} · Sesiones: ${tot("sessions")} · Acuerdos cumplidos: ${tot("agrDone")} · No cumplidos: ${tot("agrNot")} · Vencidos: ${tot("agrLate")}`, "");
  for (const r of rows) {
    if (!r.cur && !r.prev && !r.reviewed && !r.feedbacks && !r.sessions) continue;
    L.push(`${r.name}: puntaje Allo ${f1(r.prev?.avg)} → ${f1(r.cur?.avg)}${r.delta != null ? ` (${r.delta >= 0 ? "+" : ""}${f1(r.delta)})` : ""}`);
    if (r.low) L.push(`  Ítem más bajo del mes anterior: ${r.low.l} ${f1(r.low.v)} → ${f1(r.lowNow)}`);
    if (r.lowCur || r.high) L.push(`  Este mes: más bajo ${r.lowCur ? `${r.lowCur.l} ${f1(r.lowCur.v)}` : "—"} · más alto ${r.high ? `${r.high.l} ${f1(r.high.v)}` : "—"}`);
    L.push(`  Revisiones ${r.reviewed} · feedback ${r.feedbacks} · sesiones ${r.sessions} · acuerdos cumplidos ${r.agrDone}, no cumplidos ${r.agrNot}, en curso ${r.agrOpen}`);
    if (r.improved === false && r.notDone.length) L.push(`  No mejoró. Acuerdos pendientes: ${r.notDone.map((t) => `«${t}»`).join("; ")}`);
    L.push("");
  }
  return L.join("\n").trim();
}
