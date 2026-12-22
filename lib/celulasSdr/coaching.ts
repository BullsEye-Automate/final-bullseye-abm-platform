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
  "Nombre de prospecto", "Cargo", "Empresa", "ID llamada Allo", "Puntaje Allo", "Motivo para revisar", "Marcada por", "Selección automática",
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
