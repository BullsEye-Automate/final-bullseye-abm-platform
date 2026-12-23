import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { getAlloCallDetail } from "@/lib/allo";
import { AGREEMENT_STATES, COACH_CRIT, type Agreement, type Review, type Session } from "@/lib/celulasSdr/coaching";
import {
  canEditCoaching, coachingSheetId, coachingSheetUrl, deleteReview, deleteSession, getReview, loadReviews, loadSessions,
  saveReview, saveSession, sheetState, syncCoachingSheet, autoDone, setAutoDone, notifyMarked, historyImportedIds, setHistoryImported,
} from "@/lib/celulasSdr/server/coaching";
import { HIST_REVIEWS, HIST_SESSIONS, histReviewId } from "@/lib/celulasSdr/coachingHistory";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Score y coaching de Células SDR (ver lib/celulasSdr/coaching.ts).
// GET  = revisiones, sesiones, permisos y estado de la planilla.
// POST = { action: mark | auto | unmark | save | prospect | session | session_delete | sync | history }.
// Marcar para revisar: cualquier persona del equipo. El resto: habilitadora,
// líderes e Ingri (canEditCoaching). Nunca se guarda teléfono ni correo del
// prospecto.

async function sessionEmail(): Promise<string | null> {
  try {
    const u = (await supabaseServer().auth.getUser()).data.user;
    if (!u || (u.app_metadata as any)?.role) return null; // clientes, socios ACTI, etc.
    return u.email?.toLowerCase() ?? null;
  } catch {
    return null;
  }
}
const str = (v: unknown, max = 4000) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const num = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : null);
const rid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export async function GET() {
  const email = await sessionEmail();
  if (!email) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
  try {
    const [reviews, sessions, st, hist] = await Promise.all([loadReviews(), loadSessions(), sheetState(), historyImportedIds()]);
    const id = coachingSheetId();
    return NextResponse.json({ reviews, sessions, canEdit: canEditCoaching(email), me: email, historyPending: [...HIST_REVIEWS, ...HIST_SESSIONS].some((h) => !hist.has(h.id)), sheet: id ? { url: coachingSheetUrl(id), state: st } : null });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Error leyendo el coaching" }, { status: 500 });
  }
}

// Datos de la llamada que manda la vista (vienen del score de Allo ya cargado).
function callFields(c: any) {
  return {
    callId: str(c?.callId, 80),
    sdr: str(c?.sdr, 120) ?? "",
    sdrName: str(c?.sdrName, 120) ?? "",
    leader: str(c?.leader, 120),
    client: str(c?.client, 120),
    clientName: str(c?.clientName, 120),
    callDate: day(c?.callDate),
    dur: num(c?.dur),
    alloScore: num(c?.alloScore),
    alloCrit: Array.isArray(c?.alloCrit) ? c.alloCrit.slice(0, 12).map((x: unknown) => num(x)) : [],
    alloStrength: str(c?.alloStrength, 600),
    alloImprove: str(c?.alloImprove, 600),
  };
}
function newReview(c: ReturnType<typeof callFields>, by: string, extra: Partial<Review>): Review {
  const now = new Date().toISOString();
  return {
    id: c.callId ? `c-${c.callId}` : `m-${rid()}`, ...c, prospect: null, prospectJob: null, prospectCompany: null,
    reason: null, auto: null, autoPeriod: null, markedBy: by, markedAt: now, status: "por_revisar", evalDate: null, evaluator: null,
    callType: null, result: null, crit: {}, strengths: null, improve: null, feedbackDate: null, agreements: [],
    leaderComment: null, updatedAt: now, updatedBy: by, ...extra,
  };
}
async function fillProspect(r: Review): Promise<Review> {
  if (!r.callId || r.prospect) return r;
  r.prospectTried = true;
  try {
    const d = await getAlloCallDetail(r.callId);
    r.prospect = d.crm_contact?.name || d.extracted_contact.name || null;
    r.prospectCompany = d.crm_contact?.company || d.extracted_contact.company || null;
    r.prospectJob = d.extracted_contact.job_title || null;
  } catch { /* sin datos del contacto: se completa a mano */ }
  return r;
}

export async function POST(req: NextRequest) {
  const email = await sessionEmail();
  if (!email) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
  const body = await req.json().catch(() => null);
  const action = body?.action;
  const editor = canEditCoaching(email);
  const needEdit = () => NextResponse.json({ error: "Solo la habilitadora comercial, las líderes de célula e Ingri pueden hacer esto" }, { status: 403 });
  try {
    if (action === "mark") {
      const c = callFields(body.call);
      if (!c.sdr) return NextResponse.json({ error: "Falta el SDR" }, { status: 400 });
      if (!c.callId && !editor) return needEdit(); // agregar a mano una llamada sin Allo
      if (c.callId) {
        const prev = await getReview(`c-${c.callId}`);
        if (prev) {
          if (prev.auto && str(body.reason)) { prev.reason = str(body.reason, 500); prev.markedBy = email; await saveReview(prev); }
          return NextResponse.json({ review: prev, already: true });
        }
      }
      const r = await fillProspect(newReview(c, email, {
        reason: str(body.reason, 500),
        prospect: str(body.call?.prospect, 160), prospectJob: str(body.call?.prospectJob, 160), prospectCompany: str(body.call?.prospectCompany, 160),
      }));
      await saveReview(r);
      const [, mailError] = await Promise.all([syncCoachingSheet(), notifyMarked(r)]);
      return NextResponse.json({ review: r, mailError });
    }
    if (action === "auto") {
      // Selección automática de la quincena: idempotente (id por llamada).
      const period = str(body.period, 20);
      const picks = Array.isArray(body.picks) ? body.picks.slice(0, 300) : [];
      if (!period) return NextResponse.json({ error: "Falta la quincena" }, { status: 400 });
      const [all, done] = await Promise.all([loadReviews(), autoDone(period)]);
      const existing = new Set(all.map((r) => r.id));
      const added: Review[] = [];
      const seen = new Set(done);
      for (const p of picks) {
        const c = callFields(p);
        const kind = p?.kind === "mejor" || p?.kind === "peor" || p?.kind === "azar" ? p.kind : null;
        if (!c.callId || !c.sdr || !kind) continue;
        seen.add(c.sdr);
        if (done.has(c.sdr) || existing.has(`c-${c.callId}`)) continue;
        const r = newReview(c, "Selección automática", { auto: kind, autoPeriod: period });
        await saveReview(r);
        existing.add(r.id);
        added.push(r);
      }
      if (seen.size !== done.size) await setAutoDone(period, seen);
      if (added.length) await syncCoachingSheet();
      return NextResponse.json({ added });
    }
    if (action === "prospect") {
      const r = await getReview(String(body.id ?? ""));
      if (!r) return NextResponse.json({ error: "No existe" }, { status: 404 });
      const before = r.prospect;
      await fillProspect(r);
      if (r.prospect !== before) await saveReview(r);
      return NextResponse.json({ review: r });
    }
    if (action === "fill_prospects") {
      // Completa el prospecto (nombre, cargo y empresa leídos de Allo) de las
      // llamadas que aún no lo tienen: la selección automática las guarda sin
      // consultar a Allo. Hasta 60 por llamada, de a 6 en paralelo.
      const todo = (await loadReviews()).filter((r) => r.callId && !r.prospect && !r.prospectTried).slice(0, 60);
      let filled = 0;
      for (let i = 0; i < todo.length; i += 6) {
        await Promise.all(todo.slice(i, i + 6).map(async (r) => {
          await fillProspect(r);
          if (r.prospect) filled++;
          await saveReview(r);
        }));
      }
      if (filled) await syncCoachingSheet();
      return NextResponse.json({ checked: todo.length, filled, more: todo.length === 60 });
    }
    if (action === "unmark") {
      const r = await getReview(String(body.id ?? ""));
      if (!r) return NextResponse.json({ ok: true });
      if (r.status !== "por_revisar") return NextResponse.json({ error: "Ya tiene evaluación: no se puede quitar" }, { status: 409 });
      if (!editor && r.markedBy !== email) return needEdit();
      await deleteReview(r.id);
      await syncCoachingSheet();
      return NextResponse.json({ ok: true });
    }
    if (action === "save") {
      if (!editor) return needEdit();
      const v = body.review ?? {};
      const r = await getReview(String(v.id ?? ""));
      if (!r) return NextResponse.json({ error: "La revisión ya no existe" }, { status: 404 });
      if (v.updatedAt && v.updatedAt !== r.updatedAt) return NextResponse.json({ error: `${r.updatedBy} la cambió mientras la editabas. Se recargó la última versión.`, review: r }, { status: 409 });
      const crit: Review["crit"] = {};
      for (const c of COACH_CRIT) {
        const x = num(v.crit?.[c.k]);
        crit[c.k] = x != null && x >= 1 && x <= 5 ? Math.round(x) : null;
      }
      const agreements: Agreement[] = (Array.isArray(v.agreements) ? v.agreements : []).slice(0, 20)
        .map((a: any): Agreement => {
          const prevA = r.agreements.find((x) => x.id === a?.id);
          const state = AGREEMENT_STATES.includes(a?.state) ? a.state : "En curso";
          return {
            id: str(a?.id, 40) ?? rid(), text: str(a?.text, 1000) ?? "", resp: str(a?.resp, 60) ?? "SDR", due: day(a?.due), state,
            doneAt: state === "En curso" ? null : prevA && prevA.state === state ? prevA.doneAt ?? null : new Date().toISOString().slice(0, 10),
          };
        })
        .filter((a: Agreement) => a.text);
      const feedbackGiven = !!v.feedbackGiven;
      const evaluated = Object.values(crit).some((x) => x) || !!str(v.strengths) || !!str(v.improve) || agreements.length > 0 || feedbackGiven;
      const today = new Date().toISOString().slice(0, 10);
      Object.assign(r, {
        callType: str(v.callType, 80), result: str(v.result, 80), crit, strengths: str(v.strengths), improve: str(v.improve),
        agreements, leaderComment: str(v.leaderComment), prospect: str(v.prospect, 160) ?? r.prospect,
        prospectJob: str(v.prospectJob, 160) ?? r.prospectJob, prospectCompany: str(v.prospectCompany, 160) ?? r.prospectCompany,
        status: feedbackGiven ? "feedback" : evaluated ? "evaluada" : "por_revisar",
        evalDate: evaluated ? r.evalDate ?? today : null, evaluator: evaluated ? r.evaluator ?? email : null,
        feedbackDate: feedbackGiven ? day(v.feedbackDate) ?? r.feedbackDate ?? today : null,
        updatedAt: new Date().toISOString(), updatedBy: email,
      } satisfies Partial<Review>);
      await saveReview(r);
      const sheet = await syncCoachingSheet();
      return NextResponse.json({ review: r, sheet });
    }
    if (action === "session") {
      if (!editor) return needEdit();
      const v = body.session ?? {};
      const date = day(v.date);
      const sdr = str(v.sdr, 120);
      if (!date || !sdr) return NextResponse.json({ error: "Falta fecha o SDR" }, { status: 400 });
      const s: Session = {
        id: str(v.id, 40) ?? rid(), sdr, sdrName: str(v.sdrName, 120) ?? sdr, date,
        time: typeof v.time === "string" && /^\d{2}:\d{2}$/.test(v.time) ? v.time : null,
        done: !!v.done, note: str(v.note, 1000), by: email, at: new Date().toISOString(),
      };
      await saveSession(s);
      await syncCoachingSheet();
      return NextResponse.json({ session: s });
    }
    if (action === "session_delete") {
      if (!editor) return needEdit();
      await deleteSession(String(body.id ?? ""));
      await syncCoachingSheet();
      return NextResponse.json({ ok: true });
    }
    if (action === "history") {
      // Evaluaciones y sesiones de las planillas de Tati (una sola vez). La
      // vista manda cómo se llama cada SDR y cliente en la Maestra.
      if (!editor) return needEdit();
      const done = await historyImportedIds();
      if ([...HIST_REVIEWS, ...HIST_SESSIONS].every((h) => done.has(h.id))) return NextResponse.json({ added: 0, already: true });
      const people = (body.people ?? {}) as Record<string, { key?: string; name?: string }>;
      const clients = (body.clients ?? {}) as Record<string, { id?: string; name?: string }>;
      const who = (n: string) => ({ key: str(people[n]?.key, 120) ?? n.toLowerCase(), name: str(people[n]?.name, 120) ?? n });
      const [all, allS] = await Promise.all([loadReviews(), loadSessions()]);
      const have = new Set([...all.map((r) => r.id), ...allS.map((s) => s.id)]);
      const today = new Date().toISOString().slice(0, 10);
      let added = 0;
      for (const h of HIST_REVIEWS) {
        const id = histReviewId(h);
        if (done.has(h.id) || have.has(id)) { done.add(h.id); continue; }
        const p = who(h.sdr);
        const c = h.client ? clients[h.client] : null;
        const at = `${h.evalDate}T12:00:00.000Z`;
        const evaluated = !!(h.strengths || h.improve || h.agreements.length || h.feedbackDate || h.callType);
        await saveReview({
          id, callId: h.callId ?? null, sdr: p.key, sdrName: p.name, leader: h.leader, client: str(c?.id, 120), clientName: str(c?.name, 120) ?? h.client,
          callDate: h.callDate, dur: null, prospect: h.prospect, prospectJob: null, prospectCompany: null, alloScore: h.alloScore ?? null, alloCrit: [],
          alloStrength: null, alloImprove: null, reason: "Planilla de feedback de Tati (antes del panel)", auto: null, autoPeriod: null,
          markedBy: "Planilla de Tati", markedAt: at, status: h.feedbackDate ? "feedback" : evaluated ? "evaluada" : "por_revisar",
          evalDate: evaluated ? h.evalDate : null, evaluator: evaluated ? "tzavala@bullseye-abm.com" : null, callType: h.callType, result: h.result,
          crit: {}, strengths: h.strengths, improve: h.improve, feedbackDate: h.feedbackDate,
          agreements: h.agreements.map((a, i) => ({ id: `${h.id}-${i + 1}`, text: a.text, resp: "SDR", due: a.due ?? null, state: "En curso" })),
          leaderComment: h.comment, updatedAt: at, updatedBy: "Planilla de Tati",
        });
        done.add(h.id);
        added++;
      }
      for (const h of HIST_SESSIONS) {
        if (done.has(h.id) || have.has(h.id)) { done.add(h.id); continue; }
        const p = who(h.sdr);
        await saveSession({ id: h.id, sdr: p.key, sdrName: p.name, date: h.date, time: h.time, done: h.date < today, note: "Del calendario de la planilla de Tati", by: "Planilla de Tati", at: new Date().toISOString() });
        done.add(h.id);
        added++;
      }
      await setHistoryImported(email, done);
      const sheet = await syncCoachingSheet();
      return NextResponse.json({ added, sheet });
    }
    if (action === "sync") {
      return NextResponse.json({ sheet: await syncCoachingSheet() });
    }
    return NextResponse.json({ error: "Acción no válida" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Error guardando" }, { status: 500 });
  }
}
