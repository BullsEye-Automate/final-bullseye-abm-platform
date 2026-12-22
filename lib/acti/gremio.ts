import type { SupabaseClient } from "@supabase/supabase-js";
import { listActiMembers, loadActiConfig, type ActiMember } from "@/lib/acti/server";
import { billForMonth, closedBillRows, closedBills, monthOverview } from "@/lib/acti/billingServer";
import { revenueShareReleased, revenueShareReport, splitRevenueShare, type PaymentStatus } from "@/lib/acti/payments";
import { lastDayOf, prevMonth, round2 } from "@/lib/acti/billing";
import { monthlyCompanyQuota, PLAN_IDS, type ActiPlanId } from "@/lib/acti/plans";
import { chileToday } from "@/lib/acti/home";
import { loadBoard } from "@/lib/acti/requests";
import { meetingStatus } from "@/lib/acti/meetings";

// ACTI · datos agregados de los socios para el administrador ACTI (/acti-gremio)
// y para el equipo (avance de cada socio contra su garantía).
//
// Regla: nunca nombre, correo ni teléfono de los prospectos. Las reuniones se
// muestran con empresa, fecha, estado y cargo del contacto.

export type SocioRow = {
  clientId: string;
  name: string;
  plan: ActiPlanId;
  planName: string;
  status: string;
  joinedAt: string;
  guaranteed: number;
  done: number;
  scheduled: number;     // por realizar en el mes
  noShows: number;
  progressPct: number | null;   // realizadas ÷ garantía
  onTrack: "al_dia" | "en_riesgo" | "atrasado" | null;
  expectedToDate: number;
  requested: number;     // empresas pedidas en el mes
  companyQuota: number;
  avgRating: number | null;
  opportunities: number;
  totalUf: number;
  revenueShareUf: number;
  billClosed: boolean;
  paymentStatus: PaymentStatus | null;   // null = mes en curso o sin cerrar
  paidAt: string | null;
  revenueShareReleased: boolean;         // el 10% se libera solo con la factura pagada
};

const monthOf = (iso: string) => iso.slice(0, 7);

// Días hábiles simples (lun–vie) transcurridos del mes, para el "esperado a la fecha"
function businessShare(month: string, today: string): number {
  const end = lastDayOf(month);
  const until = today < end ? today : end;
  let total = 0;
  let done = 0;
  for (let d = new Date(`${month}-01T12:00:00Z`); d.toISOString().slice(0, 10) <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const wd = d.getUTCDay();
    if (wd === 0 || wd === 6) continue;
    total++;
    if (d.toISOString().slice(0, 10) <= until) done++;
  }
  return total ? done / total : 1;
}

export function paceOf(guaranteed: number, done: number, share: number) {
  if (!guaranteed) return { expected: 0, onTrack: null as SocioRow["onTrack"] };
  const expected = Math.round(guaranteed * share * 10) / 10;
  const onTrack: SocioRow["onTrack"] = done >= expected ? "al_dia" : done >= expected * 0.7 ? "en_riesgo" : "atrasado";
  return { expected, onTrack };
}

export async function socioRows(db: SupabaseClient, month: string): Promise<SocioRow[]> {
  const config = await loadActiConfig(db);
  const { members } = await listActiMembers(db);
  const active = members.filter((m) => m.joined_at <= lastDayOf(month));
  if (!active.length) return [];
  const ids = active.map((m) => m.client_id);
  const from = `${month}-01`;
  const to = lastDayOf(month);
  const [overview, { data: clients }, { data: meetings }, { data: reqs }] = await Promise.all([
    monthOverview(db, month),
    db.from("clients").select("id, name").in("id", ids),
    db.from("meetings").select("id, client_id, realizado, fecha_reunion").in("client_id", ids).gte("fecha_reunion", from).lte("fecha_reunion", to).limit(10000),
    db.from("acti_requests").select("client_id").in("client_id", ids).eq("month", month).neq("status", "cancelada").limit(20000),
  ]);
  const ms = (meetings ?? []) as { id: string; client_id: string; realizado: string | null; fecha_reunion: string }[];
  const { data: fb } = ms.length
    ? await db.from("acti_meeting_feedback").select("client_id, perfil_rating, oportunidad").in("meeting_id", ms.map((m) => m.id))
    : { data: [] };
  const names = new Map(((clients ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name]));
  const billBy = new Map(overview.rows.map((r) => [r.clientId, r]));
  const share = businessShare(month, chileToday());

  return active
    .map((m) => {
      const plan = config.plans[m.plan];
      const mine = ms.filter((x) => x.client_id === m.client_id);
      const done = mine.filter((x) => x.realizado === "Si").length;
      const scheduled = mine.filter((x) => x.realizado === "Pendiente" || x.realizado === "Reagendar").length;
      const noShows = mine.filter((x) => x.realizado === "No").length;
      const feedback = ((fb ?? []) as { client_id: string; perfil_rating: number | null; oportunidad: string | null }[]).filter((f) => f.client_id === m.client_id);
      const ratings = feedback.map((f) => f.perfil_rating).filter((x): x is number => typeof x === "number");
      const pace = paceOf(plan.guaranteedMeetings, done, share);
      const bill = billBy.get(m.client_id);
      return {
        clientId: m.client_id,
        name: names.get(m.client_id) ?? "—",
        plan: m.plan,
        planName: plan.name,
        status: m.status,
        joinedAt: m.joined_at,
        guaranteed: plan.guaranteedMeetings,
        done,
        scheduled,
        noShows,
        progressPct: plan.guaranteedMeetings ? Math.round((done / plan.guaranteedMeetings) * 100) : null,
        onTrack: m.status === "activo" ? pace.onTrack : null,
        expectedToDate: pace.expected,
        requested: ((reqs ?? []) as { client_id: string }[]).filter((r) => r.client_id === m.client_id).length,
        companyQuota: monthlyCompanyQuota(plan, config.params),
        avgRating: ratings.length ? Math.round((ratings.reduce((s, x) => s + x, 0) / ratings.length) * 10) / 10 : null,
        opportunities: feedback.filter((f) => f.oportunidad === "si").length,
        totalUf: bill?.totalUf ?? 0,
        revenueShareUf: bill?.revenueShareUf ?? 0,
        billClosed: bill?.closed ?? false,
        paymentStatus: bill?.closed ? bill.paymentStatus : null,
        paidAt: bill?.paidAt ?? null,
        revenueShareReleased: bill ? revenueShareReleased(bill) : false,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

// Resumen del gremio para el mes
export async function gremioOverview(db: SupabaseClient, month: string) {
  const rows = await socioRows(db, month);
  const live = rows.filter((r) => r.status !== "baja");
  const byPlan = PLAN_IDS.map((p) => ({ plan: p, socios: live.filter((r) => r.plan === p).length }));
  const sum = (k: "done" | "scheduled" | "noShows" | "requested" | "opportunities" | "guaranteed") => live.reduce((s, r) => s + r[k], 0);
  const share = splitRevenueShare(live.map((r) => ({ closed: r.billClosed, paymentStatus: r.paymentStatus, revenueShareUf: r.revenueShareUf })));
  const today = chileToday();
  const { data: events } = await db
    .from("acti_events")
    .select("id, title, starts_at, modality, has_matchmaking, status")
    .neq("status", "borrador")
    .gte("starts_at", `${prevMonth(monthOf(today))}-01T00:00:00Z`)
    .order("starts_at", { ascending: true })
    .limit(30);
  const evs = (events ?? []) as { id: string; title: string; starts_at: string; modality: string; has_matchmaking: boolean; status: string }[];
  let regCount = new Map<string, number>();
  let mtgCount = new Map<string, number>();
  if (evs.length) {
    const ids = evs.map((e) => e.id);
    const [{ data: regs }, { data: mtgs }] = await Promise.all([
      db.from("acti_event_registrations").select("event_id").in("event_id", ids).eq("status", "inscrito"),
      db.from("acti_event_meetings").select("event_id").in("event_id", ids).eq("status", "confirmada"),
    ]);
    regCount = countBy((regs ?? []) as { event_id: string }[]);
    mtgCount = countBy((mtgs ?? []) as { event_id: string }[]);
  }
  return {
    month,
    socios: live.length,
    byPlan,
    totals: {
      guaranteed: sum("guaranteed"),
      done: sum("done"),
      scheduled: sum("scheduled"),
      noShows: sum("noShows"),
      requested: sum("requested"),
      opportunities: sum("opportunities"),
      revenueShareUf: round2(live.reduce((s, r) => s + r.revenueShareUf, 0)),
      revenueShareReleasedUf: share.releasedUf,
      revenueSharePendingUf: share.pendingUf,
    },
    rows,
    events: evs.map((e) => ({ ...e, attendees: regCount.get(e.id) ?? 0, meetingsConfirmed: mtgCount.get(e.id) ?? 0 })),
  };
}

function countBy(rows: { event_id: string }[]) {
  const m = new Map<string, number>();
  for (const r of rows) m.set(r.event_id, (m.get(r.event_id) ?? 0) + 1);
  return m;
}

// Revenue share de ACTI mes a mes (últimos n meses, el actual en vivo)
export async function revenueShareSeries(db: SupabaseClient, months = 6) {
  const out: { month: string; closed: boolean; socios: number; baseUf: number; revenueShareUf: number; revenueShareClp: number | null; releasedUf: number; pendingUf: number; paidInvoices: number }[] = [];
  let m = monthOf(chileToday());
  for (let i = 0; i < Math.max(1, Math.min(12, months)); i++) {
    const o = await monthOverview(db, m);
    const paying = o.rows.filter((r) => r.baseUf > 0);
    const clp = paying.map((r) => r.revenueShareClp);
    out.push({
      month: m,
      closed: o.closed,
      socios: paying.length,
      baseUf: o.totals.baseUf,
      revenueShareUf: o.totals.revenueShareUf,
      revenueShareClp: clp.length && clp.every((x) => x !== null) ? Math.round(clp.reduce((s, x) => s + (x ?? 0), 0)) : null,
      ...splitRevenueShare(o.rows),
      paidInvoices: paying.filter((r) => r.closed && r.paymentStatus === "pagada").length,
    });
    m = prevMonth(m);
  }
  return out;
}

// Detalle de un socio para el administrador ACTI: sin datos personales de prospectos
export async function gremioSocioDetail(db: SupabaseClient, member: ActiMember, month: string) {
  const config = await loadActiConfig(db);
  const plan = config.plans[member.plan];
  const today = chileToday();
  const since = `${prevMonth(prevMonth(prevMonth(prevMonth(prevMonth(month)))))}-01`;
  const [{ data: client }, { data: meetings }, board, bill, history] = await Promise.all([
    db.from("clients").select("name").eq("id", member.client_id).maybeSingle(),
    db.from("meetings").select("id, empresa, contacto_cargo, fecha_reunion, realizado").eq("client_id", member.client_id).gte("fecha_reunion", since).order("fecha_reunion", { ascending: false }).limit(300),
    loadBoard(db, member.client_id),
    billForMonth(db, member, config, month),
    closedBills(db, member.client_id),
  ]);
  const ms = (meetings ?? []) as { id: string; empresa: string; contacto_cargo: string | null; fecha_reunion: string | null; realizado: string | null }[];
  const { data: fb } = ms.length
    ? await db.from("acti_meeting_feedback").select("meeting_id, perfil_rating, perfil_ok, oportunidad").in("meeting_id", ms.map((x) => x.id))
    : { data: [] };
  const fbBy = new Map(((fb ?? []) as { meeting_id: string; perfil_rating: number | null; perfil_ok: boolean | null; oportunidad: string | null }[]).map((f) => [f.meeting_id, f]));
  return {
    socio: { clientId: member.client_id, name: (client?.name as string) ?? "—", plan: member.plan, planName: plan.name, status: member.status, joinedAt: member.joined_at, guaranteed: plan.guaranteedMeetings, companyQuota: monthlyCompanyQuota(plan, config.params) },
    meetings: ms.map((x) => {
      const f = fbBy.get(x.id);
      return {
        company: x.empresa,
        contactTitle: x.contacto_cargo,
        date: x.fecha_reunion,
        status: meetingStatus(x.realizado, x.fecha_reunion, today),
        rating: f?.perfil_rating ?? null,
        perfilOk: f?.perfil_ok ?? null,
        oportunidad: f?.oportunidad ?? null,
      };
    }),
    requests: board.map((b) => ({ company: b.company, stage: b.stage, detail: b.detail, requestedAt: b.requestedAt, meetingDate: b.meetingDate, personas: b.personas })),
    bill: { ...bill, lines: bill.lines.map((l) => ({ ...l })), revenueShareReleased: revenueShareReleased(bill) },
    history: history.map((h) => ({ ...h, revenueShareReleased: revenueShareReleased(h) })),
  };
}

// Reporte mensual del revenue share (al cerrar el mes, cron acti-facturacion):
// a los administradores ACTI activos y al equipo. Solo totales por socio, sin
// reuniones ni prospectos.
//
// Convenio BullsEye–ACTI: el 10% se libera solo cuando el socio pagó esa
// factura. El correo separa (revenueShareReport en payments.ts):
//   1. Liberado para pago = facturas que el socio pagó durante `month`.
//   2. Por liberar = facturas cerradas aún pendientes o atrasadas (informativo).
//   3. Generado por las facturas de `month` (informativo).
export async function sendRevenueShareReport(db: SupabaseClient, month: string) {
  const { activeAdminEmails } = await import("@/lib/acti/admins");
  const { teamAlertRecipients } = await import("@/lib/acti/demand");
  const { escHtml, sendActiMail } = await import("@/lib/acti/mail");
  const [o, all] = await Promise.all([monthOverview(db, month), closedBillRows(db)]);
  const ids = [...new Set(all.map((r) => r.clientId))];
  const { data: clients } = ids.length ? await db.from("clients").select("id, name").in("id", ids) : { data: [] };
  const names = new Map(((clients ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name]));
  const report = revenueShareReport(all.map((r) => ({ ...r, clientName: names.get(r.clientId) ?? "—" })), month);

  const fmt = (n: number) => `${n.toLocaleString("es-CL", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} UF`;
  const clp = (n: number | null) => (n === null ? "—" : `$${Math.round(n).toLocaleString("es-CL")}`);
  const td = (v: string, right = false) => `<td style="padding:4px 8px${right ? ";text-align:right" : ""}">${v}</td>`;
  const th = (v: string, right = false) => `<th align="${right ? "right" : "left"}" style="padding:4px 8px">${v}</th>`;
  const table = (head: string, body: string) => `<table style="border-collapse:collapse;font-size:13px"><tr style="color:#666">${head}</tr>${body}</table>`;
  const releasedRows = report.released
    .map((r) => `<tr>${td(escHtml(r.clientName))}${td(escHtml(r.month))}${td(escHtml(r.paidAt ?? "—"))}${td(fmt(r.revenueShareUf), true)}${td(clp(r.revenueShareClp), true)}</tr>`)
    .join("");
  const pendingRows = report.pending
    .map((r) => `<tr>${td(escHtml(r.clientName))}${td(escHtml(r.month))}${td(r.paymentStatus === "atrasada" ? "Atrasada" : "Pendiente")}${td(fmt(r.revenueShareUf), true)}</tr>`)
    .join("");
  const html =
    `<p><b>Revenue share de ACTI liberado para pago en ${escHtml(month)}: ${fmt(report.releasedUf)}</b> (${clp(report.releasedClp)}). ` +
    `Es el 10% del fee fijo de las facturas que los socios pagaron durante el mes.</p>` +
    (releasedRows
      ? table(`${th("Socio")}${th("Factura de")}${th("Pagada el")}${th("10% ACTI", true)}${th("CLP", true)}`, releasedRows)
      : "<p>Ningún socio pagó facturas en el mes.</p>") +
    `<p style="margin-top:18px"><b>Por liberar: ${fmt(report.pendingUf)}</b> en ${report.pending.length} ${report.pending.length === 1 ? "factura" : "facturas"} aún sin pagar. ` +
    `<i>No es pagable todavía:</i> se libera cuando el socio pague cada factura.</p>` +
    (pendingRows ? table(`${th("Socio")}${th("Factura de")}${th("Estado")}${th("10% ACTI", true)}`, pendingRows) : "") +
    `<p style="margin-top:18px;color:#666">Generado por las facturas de ${escHtml(month)}${o.closed ? " (mes cerrado)" : " (en vivo)"}: ${fmt(o.totals.revenueShareUf)}; se libera a medida que los socios paguen.</p>`;
  const admins = await activeAdminEmails().catch(() => [] as string[]);
  return sendActiMail([...admins, ...teamAlertRecipients()], `ACTI · Revenue share liberado en ${month}: ${fmt(report.releasedUf)}`, html, {
    href: "/acti-gremio",
    label: "Abrir la vista ACTI",
  });
}
