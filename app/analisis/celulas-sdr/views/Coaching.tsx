"use client";

// Score y coaching (22-dic-2026, pedido de Ingri para Tatiana Zavala,
// habilitadora comercial). Reemplaza la planilla «Feedback SDR» de Tati:
// llamadas con score de Allo, las que el equipo marca para revisar (más la
// mejor, la más baja y una al azar de cada SDR en la última quincena cerrada),
// la evaluación con su formato, los acuerdos con su estado y las sesiones
// quincenales. Lo registrado se copia a la planilla «Coaching SDR».
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ReferenceDot } from "recharts";
import { COLORS, QBN, makeFilter, fmt, qBand, type Alert } from "@/lib/celulasSdr/engine";
import { MN, MNL, addDays, isBusinessDay, weekStart } from "@/lib/celulasSdr/calendar";
import {
  AGREEMENT_STATES, AUTO_LABEL, CALL_RESULTS, CALL_TYPES, COACH_CRIT, REVIEW_STATUS_LABEL, RESPONSIBLES,
  ALLO_ITEMS, autoPicks, beforeAfter, coachingAlerts, critAvg, daysBetween, isOverdue, itemExtremes, itemsBeforeAfter, lastClosedQuincena,
  monthReport, monthReportText, prevMonth,
  type Agreement, type Evolution, type Review, type Session,
} from "@/lib/celulasSdr/coaching";
import { HIST_REVIEWS, HIST_SESSIONS } from "@/lib/celulasSdr/coachingHistory";
import { AlertItem, CardH, Crit5, Ic, Pending, QChip, Seg, crit5Color, useCells } from "../components/ui";

type Data = { reviews: Review[]; sessions: Session[]; canEdit: boolean; me: string; historyPending?: boolean; sheet: { url: string; state: { ok: boolean; at: string; error?: string } | null } | null };
type Tab = "rev" | "calls" | "agr" | "ses" | "sdr" | "rep";
const monthL = (m: string) => `${MNL[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

const dmy = (d: string | null | undefined) => (d ? `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}` : "—");
const mmss = (s: number | null) => (s == null ? "—" : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`);
const stTag = (r: Review) => (r.status === "feedback" ? "g" : r.status === "evaluada" ? "y" : "p");

// SDR para elegir: activos primero y, al final, los inactivos en la Maestra
// marcados (pedido de Ingri, 23-dic-2026: revisar el coaching de quien ya salió).
function sdrChoices(M: ReturnType<typeof useCells>["M"]) {
  const xs = M.sdrs.filter((s) => !s.nodata || s.active === false);
  const act = xs.filter((s) => s.active !== false).sort((a, b) => a.name.localeCompare(b.name));
  const ina = xs.filter((s) => s.active === false).sort((a, b) => a.name.localeCompare(b.name));
  return [...act.map((s) => ({ key: s.key, label: s.name })), ...ina.map((s) => ({ key: s.key, label: `${s.name} (Inactivo)` }))];
}
function SdrOptions({ M }: { M: ReturnType<typeof useCells>["M"] }) {
  return <>{sdrChoices(M).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</>;
}
function InactiveTag({ M, sdr }: { M: ReturnType<typeof useCells>["M"]; sdr: string }) {
  return M.SD[sdr]?.active === false ? <span className="cs-tag" style={{ marginLeft: 6 }}>Inactivo</span> : null;
}

// La semana (lun–dom) de la llamada: puntaje de Allo del SDR, llamadas por día
// hábil y reuniones generadas (por fecha de agendamiento). Pedido de Tati
// (23-dic-2026) para reforzar el feedback con el contexto de esa semana.
function weekOfCall(M: ReturnType<typeof useCells>["M"], sdr: string, day: string) {
  const from = weekStart(day), to = addDays(from, 6);
  const inW = (d: string | null | undefined) => !!d && d >= from && d <= to;
  const loaded = M.alloMonths.has(from.slice(0, 7)) && M.alloMonths.has(to.slice(0, 7));
  const ev = M.evals.filter((e) => e.s === sdr && inW(e.d) && e.score != null);
  const calls = M.calls.filter((c) => c.s === sdr && inW(c.d)).reduce((a, c) => a + c.calls, 0);
  let bd = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) if (isBusinessDay(d) && d <= M.today) bd++;
  const mtgs = M.meetings.filter((m) => m.sdr === sdr && inW(m.sd)).length;
  return {
    from, to, loaded, evals: ev.length,
    score: ev.length ? ev.reduce((a, e) => a + e.score, 0) / ev.length : null,
    calls, perDay: bd ? calls / bd : null, mtgs,
  };
}

async function api(body: unknown) {
  const r = await fetch("/api/celulas-sdr/coaching", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error ?? `Error ${r.status}`), { data: j });
  return j;
}

export function ViewCoaching() {
  const { M, f, P } = useCells();
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("rev");
  const [open, setOpen] = useState<Review | null>(null);
  const [revF, setRevF] = useState<"pend" | "all">("pend");
  const [agrF, setAgrF] = useState<"open" | "late" | "all">("open");
  const [band, setBand] = useState<"all" | "g" | "y" | "r">("all");
  const [nCalls, setNCalls] = useState(40);
  const [busy, setBusy] = useState("");
  const [newAgr, setNewAgr] = useState(false);
  const autoRan = useRef(false);
  // Evolución mensual (6 meses de Allo, se pide al abrir Por SDR o el reporte)
  const [evo, setEvo] = useState<Evolution | null>(null);
  const [evoErr, setEvoErr] = useState<string | null>(null);
  const evoAsked = useRef(false);
  useEffect(() => {
    if ((tab !== "sdr" && tab !== "rep") || evoAsked.current) return;
    evoAsked.current = true;
    fetch("/api/celulas-sdr/coaching/evolucion?months=6", { cache: "no-store" })
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? `Error ${r.status}`); setEvo(j); })
      .catch((e) => setEvoErr(e instanceof Error ? e.message : String(e)));
  }, [tab]);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/celulas-sdr/coaching", { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? `Error ${r.status}`);
      setData(j);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const fl = useMemo(() => makeFilter(M, f), [M, f]);
  const today = M.today;
  const leaderOf = useCallback((sdr: string) => { const s = M.SD[sdr]; return s?.leaderKey ? M.LD[s.leaderKey]?.name ?? null : null; }, [M]);
  const callPayload = useCallback((e: (typeof M.evals)[number]) => ({
    callId: e.id, sdr: e.s, sdrName: M.SD[e.s]?.name ?? e.s, leader: leaderOf(e.s), client: e.c, clientName: e.c ? M.CL[e.c]?.name ?? null : null,
    callDate: e.d, dur: e.dur, alloScore: e.score, alloCrit: e.crit, alloStrength: e.strength, alloImprove: e.improve,
  }), [M, leaderOf]);

  // Selección automática de la última quincena cerrada (una vez por apertura).
  const period = useMemo(() => lastClosedQuincena(today), [today]);
  const periodLoaded = M.alloMonths.has(period.from.slice(0, 7)) && M.alloMonths.has(period.to.slice(0, 7));
  useEffect(() => {
    if (!data || autoRan.current || !periodLoaded) return;
    autoRan.current = true;
    const team = M.sdrs.filter((s) => s.group === "cell" && s.active !== false && !s.nodata);
    const picks = team.flatMap((s) => autoPicks(M.evals, s.key, period).map((p) => ({ ...callPayload(p.e), kind: p.kind })));
    if (!picks.length) return;
    api({ action: "auto", period: period.key, picks }).then((j) => { if (j.added?.length) load(); }).catch(() => {});
  }, [data, periodLoaded, M, period, callPayload, load]);

  // Historial de las planillas de Tati: se importa una vez (la primera
  // persona con permiso que abre la vista), con los nombres de la Maestra.
  const histRan = useRef(false);
  useEffect(() => {
    if (!data?.historyPending || !data.canEdit || histRan.current || !M.sdrs.length) return;
    histRan.current = true;
    const people: Record<string, { key: string; name: string }> = {};
    for (const n of new Set([...HIST_REVIEWS, ...HIST_SESSIONS].map((h) => h.sdr))) {
      const p = matchPerson(M.sdrs, n);
      if (p) people[n] = { key: p.key, name: p.name };
    }
    const clients: Record<string, { id: string; name: string }> = {};
    for (const n of new Set(HIST_REVIEWS.map((h) => h.client).filter((x): x is string => !!x))) {
      const c = matchClient(Object.entries(M.CL).map(([id, c]) => ({ id, name: c.name })), n);
      if (c) clients[n] = c;
    }
    api({ action: "history", people, clients }).then((j) => { if (j.added) load(); }).catch(() => {});
  }, [data, M, load]);

  // Prospecto de las llamadas que aún no lo tienen (lo lee el servidor de Allo).
  const fillRan = useRef(0);
  useEffect(() => {
    if (!data || fillRan.current >= 5 || !data.reviews.some((r) => r.callId && !r.prospect && !r.prospectTried)) return;
    fillRan.current++;
    api({ action: "fill_prospects" }).then((j) => { if (j.checked) load(); }).catch(() => {});
  }, [data, load]);

  const reviews = useMemo(() => (data?.reviews ?? [])
    .filter((r) => fl.sdrOk(r.sdr) && (!f.client || r.client === f.client))
    .sort((a, b) => (b.markedAt > a.markedAt ? 1 : -1)), [data, fl, f.client]);
  const byCall = useMemo(() => new Map((data?.reviews ?? []).filter((r) => r.callId).map((r) => [r.callId!, r])), [data]);
  const sessions = useMemo(() => (data?.sessions ?? []).filter((s) => fl.sdrOk(s.sdr)), [data, fl]);
  const activeSdrs = useMemo(() => new Set(M.sdrs.filter((s) => s.group !== "none" && s.active !== false).map((s) => s.key)), [M]);
  const alerts = useMemo(() => coachingAlerts(reviews, sessions, today, activeSdrs), [reviews, sessions, today, activeSdrs]);

  if (err) return <div className="cs-card"><p className="cs-rt">No se pudo cargar el coaching: {err}</p></div>;
  if (!data) return <div className="cs-card"><p className="cs-muted">Cargando…</p></div>;

  const canEdit = data.canEdit;
  const agreements = reviews.flatMap((r) => r.agreements.map((a) => ({ a, r })));
  const pend = reviews.filter((r) => r.status === "por_revisar").length;
  const noFb = reviews.filter((r) => r.status === "evaluada").length;
  const openA = agreements.filter((x) => x.a.state === "En curso").length;
  const late = agreements.filter((x) => isOverdue(x.a, today)).length;
  const next = sessions.filter((s) => s.date >= today && !s.done).sort((a, b) => (a.date + (a.time ?? "") > b.date + (b.time ?? "") ? 1 : -1))[0];

  const mark = async (e: (typeof M.evals)[number]) => {
    const reason = window.prompt("¿Por qué revisar esta llamada? (opcional)") ;
    if (reason === null) return;
    setBusy(e.id);
    try { await api({ action: "mark", call: callPayload(e), reason }); await load(); }
    catch (x) { alert(x instanceof Error ? x.message : String(x)); }
    finally { setBusy(""); }
  };
  const unmark = async (r: Review) => {
    if (!confirm("¿Quitar esta llamada de la lista para revisar?")) return;
    try { await api({ action: "unmark", id: r.id }); await load(); } catch (x) { alert(x instanceof Error ? x.message : String(x)); }
  };

  // Cambiar el estado de un acuerdo directo desde la tabla.
  const setAgrState = async (r: Review, id: string, state: Agreement["state"]) => {
    setBusy(r.id + id);
    try {
      await api({ action: "save", review: { ...r, agreements: r.agreements.map((a) => (a.id === id ? { ...a, state } : a)), feedbackGiven: r.status === "feedback" } });
      await load();
    } catch (x) { alert(x instanceof Error ? x.message : String(x)); await load(); }
    finally { setBusy(""); }
  };

  const toAlert = (a: ReturnType<typeof coachingAlerts>[number]): Alert => ({ lvl: a.lvl, score: 0, cat: "Coaching", sdr: a.sdr ?? undefined, text: a.text, hint: a.hint });

  return (
    <>
      <div className="cs-counts">
        {([
          ["var(--primary)", <b key="b">{pend}</b>, "Llamadas por revisar", () => { setTab("rev"); setRevF("pend"); }],
          ["#EF9F27", <b key="b">{noFb}</b>, "Evaluadas sin feedback", () => { setTab("rev"); setRevF("pend"); }],
          ["#1D9E75", <b key="b">{openA}</b>, "Acuerdos en curso", () => { setTab("agr"); setAgrF("open"); }],
          ["#D85A30", <b key="b">{late}</b>, "Acuerdos vencidos", () => { setTab("agr"); setAgrF("late"); }],
          ["#7F77DD", <b key="b" style={{ fontSize: 17 }}>{next ? `${dmy(next.date)}${next.time ? " " + next.time : ""}` : "—"}</b>, next ? `Próxima sesión: ${next.sdrName}` : "Sin sesiones agendadas", () => setTab("ses")],
        ] as const).map(([c, b, l, on]) => (
          <button key={l} type="button" className="cs-cnt" style={{ ["--c" as any]: c, textAlign: "left", cursor: "pointer", border: 0, font: "inherit", color: "inherit" }} title="Ver la lista" onClick={() => { on(); document.getElementById("cs-coach-tabs")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>{b}<span>{l}</span></button>
        ))}
      </div>

      {alerts.length ? (
        <div className="cs-card">
          <CardH t="Alertas de coaching" p="Acuerdos vencidos, llamadas sin revisar, feedback pendiente y SDR sin sesión quincenal" />
          <div className="cs-att">{alerts.slice(0, 8).map((a, i) => (
            <div key={i} style={{ cursor: "pointer" }} title="Ver la lista" onClick={() => {
              const rv = a.review ? reviews.find((x) => x.id === a.review) : null;
              if (rv) { setOpen(rv); return; }
              const t = /acuerdo/i.test(a.text) ? "agr" : /sesi/i.test(a.text) ? "ses" : "rev";
              setTab(t);
              if (t === "agr") setAgrF("late");
              document.getElementById("cs-coach-tabs")?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}><AlertItem a={toAlert(a)} /></div>
          ))}</div>
          {alerts.length > 8 ? <p className="cs-note">Y {alerts.length - 8} más.</p> : null}
        </div>
      ) : null}

      <div id="cs-coach-tabs" style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "16px 0 12px", alignItems: "center" }}>
        <Seg value={tab} sm={false} onChange={setTab} opts={[["rev", `Para revisar (${reviews.length})`], ["calls", "Llamadas con score"], ["agr", `Acuerdos (${agreements.length})`], ["ses", "Sesiones"], ["sdr", "Por SDR"], ["rep", "Reporte del mes"]]} />
        {canEdit && tab === "rev" ? <button className="cs-btn" onClick={() => setOpen(newManual(M, f.sdr, leaderOf))}><Ic n="check" s={14} /> Agregar revisión sin Allo</button> : null}
        {canEdit && tab === "agr" ? <button className="cs-btn pri" onClick={() => setNewAgr(true)}>+ Nuevo acuerdo</button> : null}
      </div>

      {tab === "rev" ? (
        <div className="cs-card">
          <CardH t="Llamadas para revisar" p={`Las que marca el equipo y, cada quincena, la mejor, la más baja y una al azar de cada SDR según el puntaje de Allo (última quincena cerrada: ${dmy(period.from)} a ${dmy(period.to)}${periodLoaded ? "" : "; elige un período que incluya esas fechas para que se agreguen"}). Haz clic para evaluar`} right={<Seg value={revF} opts={[["pend", `Pendientes (${reviews.filter((r) => r.status !== "feedback").length})`], ["all", `Todas, también con feedback (${reviews.length})`]]} onChange={setRevF} />} />
          {revF === "pend" && reviews.some((r) => r.status === "feedback") ? <p className="cs-note" style={{ marginTop: 0 }}>Las revisiones con feedback entregado salen de «Pendientes». Para verlas o corregirlas, elige «Todas»: cada una se abre con un clic y se puede editar y volver a guardar.</p> : null}
          <ReviewTable rows={reviews.filter((r) => revF === "all" || r.status !== "feedback")} onOpen={setOpen} onUnmark={unmark} me={data.me} canEdit={canEdit} />
        </div>
      ) : null}

      {tab === "calls" ? (() => {
        const list = M.evals
          .filter((e) => P.dates.has(e.d) && fl.sdrOk(e.s) && fl.cOk(e.c, e.k) && (band === "all" || qBand(M, e.score) === band))
          .sort((a, b) => (b.d > a.d ? 1 : b.d < a.d ? -1 : b.score - a.score));
        return (
          <div className="cs-card">
            <CardH t="Llamadas con score de Allo" p={`${fmt(list.length)} llamadas evaluadas en el período. Marca «Revisar» y la llamada pasa a la lista del coaching; a la habilitadora le llega un correo`} right={<Seg value={band} opts={[["all", "Todas"], ["g", "Buenas"], ["y", "Regulares"], ["r", "Deficientes"]]} onChange={setBand} />} />
            {list.length ? (
              <div className="cs-tw">
                <table>
                  <thead><tr><th className="l">Fecha</th><th className="l">SDR</th><th className="l">Cliente</th><th>Duración</th><th>Puntaje</th><th className="l">Ítems de la pauta</th><th className="l">Oportunidad de mejora según Allo</th><th className="l">Revisar</th></tr></thead>
                  <tbody>
                    {list.slice(0, nCalls).map((e) => {
                      const r = byCall.get(e.id);
                      return (
                        <tr key={e.id}>
                          <td className="l">{dmy(e.d)}</td>
                          <td className="l">{M.SD[e.s]?.name ?? e.s}</td>
                          <td className="l cs-muted">{e.c ? M.CL[e.c]?.name ?? "—" : "—"}</td>
                          <td>{mmss(e.dur)}</td>
                          <td><QChip v={e.score} withNum /></td>
                          <td className="l"><ItemStrip crit={e.crit} /></td>
                          <td className="l" style={{ maxWidth: 420, whiteSpace: "normal" }}><small>{e.improve ?? "—"}</small></td>
                          <td className="l" style={{ whiteSpace: "nowrap" }}>
                            <label style={{ display: "inline-flex", gap: 6, alignItems: "center", cursor: "pointer" }} title="Marcar para revisar: le llega un correo a la habilitadora">
                              <input type="checkbox" checked={!!r} disabled={busy === e.id || (!!r && r.status !== "por_revisar")} onChange={(ev) => (ev.target.checked ? mark(e) : r && unmark(r))} /> Revisar
                            </label>
                            {r ? <> <span className={`cs-tag ${stTag(r)}`} style={{ cursor: "pointer" }} onClick={() => setOpen(r)}>{r.auto ? AUTO_LABEL[r.auto] : REVIEW_STATUS_LABEL[r.status]}</span></> : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : <Pending>Sin llamadas con score en el período y filtros elegidos.</Pending>}
            {list.length > nCalls ? <div style={{ marginTop: 10 }}><button className="cs-btn" onClick={() => setNCalls(nCalls + 60)}>Ver más</button></div> : null}
          </div>
        );
      })() : null}

      {tab === "agr" ? (() => {
        const list = agreements
          .filter((x) => agrF === "all" || (agrF === "open" ? x.a.state === "En curso" : isOverdue(x.a, today)))
          .sort((x, y) => (x.a.due ?? "9") > (y.a.due ?? "9") ? 1 : -1);
        return (
          <div className="cs-card">
            <CardH t="Acuerdos y próximos pasos" p={canEdit ? "Agrega un acuerdo con «+ Nuevo acuerdo» (de una llamada revisada o de una sesión) o al evaluar una llamada. Cambia el estado aquí mismo; clic en la fila abre la revisión" : "De todas las revisiones. Vencido = en curso con la fecha límite pasada. Haz clic para abrir la revisión"} right={<Seg value={agrF} opts={[["open", "En curso"], ["late", "Vencidos"], ["all", "Todos"]]} onChange={setAgrF} />} />
            {list.length ? (
              <div className="cs-tw">
                <table>
                  <thead><tr><th className="l">SDR</th><th className="l">Acuerdo</th><th className="l">Responsable</th><th>Fecha límite</th><th className="l">Estado</th><th>Feedback</th></tr></thead>
                  <tbody>
                    {list.map(({ a, r }) => {
                      const lt = isOverdue(a, today);
                      return (
                        <tr key={r.id + a.id} className="click" onClick={() => setOpen(r)}>
                          <td className="l">{r.sdrName}</td>
                          <td className="l" style={{ maxWidth: 460, whiteSpace: "normal" }}>{a.text}</td>
                          <td className="l">{a.resp}</td>
                          <td className={lt ? "cs-rt" : ""}>{dmy(a.due)}</td>
                          <td className="l" onClick={(e) => canEdit && e.stopPropagation()}>
                            {canEdit ? (
                              <select className="cs-select" style={{ paddingRight: 26 }} value={a.state} disabled={busy === r.id + a.id} onChange={(e) => setAgrState(r, a.id, e.target.value as Agreement["state"])}>
                                {AGREEMENT_STATES.map((x) => <option key={x}>{x}</option>)}
                              </select>
                            ) : null}
                            {lt || !canEdit ? <> <span className={`cs-tag ${a.state === "Cumplido" ? "g" : a.state === "No cumplido" || lt ? "r" : "y"}`}>{lt ? `Vencido hace ${daysBetween(a.due!, today)} d` : a.state}</span></> : null}
                          </td>
                          <td>{dmy(r.feedbackDate)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : <Pending>{canEdit ? "Sin acuerdos con este filtro. Agrega uno con «+ Nuevo acuerdo»." : "Sin acuerdos con este filtro."}</Pending>}
          </div>
        );
      })() : null}

      {tab === "ses" ? <Sessions list={sessions} canEdit={canEdit} reload={load} /> : null}

      {tab === "sdr" ? <BySdr reviews={reviews} sessions={sessions} onPick={(r) => setOpen(r)} evo={evo} evoErr={evoErr} sdr0={f.sdr} /> : null}

      {tab === "rep" ? <MonthReport reviews={reviews} sessions={sessions} evo={evo} evoErr={evoErr} sdrOk={fl.sdrOk} /> : null}

      <SheetLine sheet={data.sheet} canEdit={canEdit} reload={load} />

      {newAgr ? <NewAgreement reviews={data.reviews} sdr0={f.sdr} leaderOf={leaderOf} onClose={() => setNewAgr(false)} onSaved={load} /> : null}
      {open ? <ReviewForm r={open} canEdit={canEdit} onClose={() => setOpen(null)} onSaved={async () => { await load(); }} /> : null}
    </>
  );
}

// Acuerdo nuevo desde la pestaña Acuerdos: se cuelga de una revisión del SDR
// o, si viene de una sesión sin llamada, de una revisión sin Allo que queda
// con el feedback entregado hoy.
function NewAgreement({ reviews, sdr0, leaderOf, onClose, onSaved }: { reviews: Review[]; sdr0: string; leaderOf: (s: string) => string | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const { M } = useCells();
  const [sdr, setSdr] = useState(sdr0 || "");
  const [link, setLink] = useState("ses");
  const [text, setText] = useState("");
  const [resp, setResp] = useState<string>("SDR");
  const [due, setDue] = useState(new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const own = reviews.filter((r) => r.sdr === sdr).sort((a, b) => ((b.callDate ?? b.markedAt) > (a.callDate ?? a.markedAt) ? 1 : -1)).slice(0, 40);
  const inp = { className: "cs-select", style: { paddingRight: 11, width: "100%", fontWeight: 400 } as const };
  const save = async () => {
    setSaving(true);
    setMsg(null);
    try {
      if (!sdr) throw new Error("Elige el SDR");
      if (!text.trim()) throw new Error("Escribe el acuerdo");
      const ag: Agreement = { id: Math.random().toString(36).slice(2, 10), text: text.trim(), resp, due: due || null, state: "En curso" };
      let base: Review | undefined = link === "ses" ? undefined : own.find((r) => r.id === link);
      let fb = base ? base.status === "feedback" : true;
      if (!base) {
        const j = await api({ action: "mark", reason: "Acuerdo de sesión de coaching", call: { callId: null, sdr, sdrName: M.SD[sdr]?.name ?? sdr, leader: leaderOf(sdr), client: null, clientName: null, callDate: null } });
        base = j.review as Review;
        fb = true;
      }
      await api({ action: "save", review: { ...base, agreements: [...base.agreements, ag], feedbackGiven: fb, feedbackDate: base.feedbackDate ?? new Date().toISOString().slice(0, 10) } });
      await onSaved();
      onClose();
    } catch (e: any) {
      setMsg(e?.message ?? String(e));
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="cs-modal" onClick={onClose}>
      <div className="cs-mbox" style={{ maxWidth: 620 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
          <h2>Nuevo acuerdo</h2>
          <button className="cs-btn ghost" onClick={onClose}><Ic n="x" s={16} /></button>
        </div>
        <div className="cs-fgrid" style={{ marginTop: 12 }}>
          <label>SDR
            <select {...inp} value={sdr} onChange={(e) => { setSdr(e.target.value); setLink("ses"); }}>
              <option value="">Elige…</option>
              <SdrOptions M={M} />
            </select>
          </label>
          <label>Viene de
            <select {...inp} value={link} onChange={(e) => setLink(e.target.value)} disabled={!sdr}>
              <option value="ses">Sesión de coaching (sin llamada)</option>
              {own.map((r) => <option key={r.id} value={r.id}>Llamada {dmy(r.callDate)}{r.clientName ? ` · ${r.clientName}` : ""}{r.prospectCompany ? ` · ${r.prospectCompany}` : ""}</option>)}
            </select>
          </label>
        </div>
        <label style={{ display: "grid", gap: 5, fontSize: 12.5, color: "var(--muted)", fontWeight: 500, marginTop: 10 }}>Acuerdo
          <textarea className="cs-select" style={{ width: "100%", minHeight: 70, padding: "8px 10px", background: "var(--surface-2)", fontWeight: 400 }} value={text} placeholder="Qué se acordó" onChange={(e) => setText(e.target.value)} />
        </label>
        <div className="cs-fgrid" style={{ marginTop: 10 }}>
          <label>Responsable<select {...inp} value={resp} onChange={(e) => setResp(e.target.value)}>{RESPONSIBLES.map((x) => <option key={x}>{x}</option>)}</select></label>
          <label>Fecha límite<input type="date" {...inp} value={due} onChange={(e) => setDue(e.target.value)} /></label>
        </div>
        {msg ? <p className="cs-rt" style={{ marginTop: 10 }}>{msg}</p> : null}
        <div className="cs-mfoot">
          <button className="cs-btn" onClick={onClose}>Cancelar</button>
          <button className="cs-btn pri" disabled={saving} onClick={save}>{saving ? "Guardando…" : "Guardar acuerdo"}</button>
        </div>
      </div>
    </div>
  );
}

function newManual(M: ReturnType<typeof useCells>["M"], sdr: string, leaderOf: (s: string) => string | null): Review {
  const now = new Date().toISOString();
  const s = sdr || "";
  return {
    id: "", callId: null, sdr: s, sdrName: s ? M.SD[s]?.name ?? s : "", leader: s ? leaderOf(s) : null, client: null, clientName: null,
    callDate: null, dur: null, prospect: null, prospectJob: null, prospectCompany: null, alloScore: null, alloCrit: [], alloStrength: null,
    alloImprove: null, reason: null, markedBy: "", markedAt: now, status: "por_revisar", evalDate: null, evaluator: null, callType: null,
    result: null, crit: {}, strengths: null, improve: null, feedbackDate: null, agreements: [], leaderComment: null, updatedAt: "", updatedBy: "",
  };
}

function ReviewTable({ rows, onOpen, onUnmark, me, canEdit }: { rows: Review[]; onOpen: (r: Review) => void; onUnmark: (r: Review) => void; me: string; canEdit: boolean }) {
  const { M } = useCells();
  if (!rows.length) return <Pending>No hay llamadas para revisar. Márcalas en «Llamadas con score».</Pending>;
  return (
    <div className="cs-tw">
      <table>
        <thead><tr><th className="l">Llamada</th><th className="l">SDR</th><th className="l">Cliente</th><th className="l">Prospecto</th><th className="l">Tipo de llamada</th><th>Allo</th><th>Promedio</th><th className="l">Origen</th><th className="l">Estado</th><th>Acuerdos</th><th /></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="click" onClick={() => onOpen(r)}>
              <td className="l">{dmy(r.callDate)}</td>
              <td className="l"><b>{r.sdrName}</b><InactiveTag M={M} sdr={r.sdr} /></td>
              <td className="l cs-muted">{r.clientName ?? "—"}</td>
              <td className="l">{r.prospect ?? <span className="cs-muted">—</span>}{r.prospectCompany ? <small className="cs-muted"> · {r.prospectCompany}</small> : null}</td>
              <td className="l">{r.callType ?? <span className="cs-muted">—</span>}</td>
              <td>{r.alloScore != null ? <QChip v={r.alloScore} withNum /> : "—"}</td>
              <td>{critAvg(r) ?? "—"}</td>
              <td className="l">{r.auto ? <span className="cs-tag">{AUTO_LABEL[r.auto]}</span> : <small title={r.reason ?? ""}>{r.markedBy.split("@")[0]}{r.reason ? `: ${r.reason.slice(0, 40)}` : ""}</small>}</td>
              <td className="l"><span className={`cs-tag ${stTag(r)}`}>{REVIEW_STATUS_LABEL[r.status]}</span></td>
              <td>{r.agreements.length || "—"}</td>
              <td onClick={(e) => e.stopPropagation()}>{r.status === "por_revisar" && (canEdit || r.markedBy === me) ? <button className="cs-btn ghost" title="Quitar" onClick={() => onUnmark(r)}><Ic n="x" s={14} /></button> : null}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ReviewForm({ r: r0, canEdit, onClose, onSaved }: { r: Review; canEdit: boolean; onClose: () => void; onSaved: () => Promise<void> }) {
  const { M } = useCells();
  const isNew = !r0.id;
  const [r, setR] = useState<Review>(r0);
  const [fb, setFb] = useState(r0.status === "feedback");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const set = (p: Partial<Review>) => setR((x) => ({ ...x, ...p }));
  const setA = (i: number, p: Partial<Agreement>) => set({ agreements: r.agreements.map((a, j) => (j === i ? { ...a, ...p } : a)) });

  // Prospecto desde Allo (selección automática o si no se trajo al marcar)
  useEffect(() => {
    if (!r0.id || !r0.callId || r0.prospect) return;
    api({ action: "prospect", id: r0.id }).then((j) => j.review && setR((x) => ({ ...x, prospect: j.review.prospect, prospectJob: j.review.prospectJob, prospectCompany: j.review.prospectCompany, updatedAt: j.review.updatedAt }))).catch(() => {});
  }, [r0]);

  const save = async () => {
    setSaving(true);
    setMsg(null);
    try {
      let base = r;
      if (isNew) {
        if (!r.sdr) throw new Error("Elige el SDR");
        const j = await api({ action: "mark", call: { callId: null, sdr: r.sdr, sdrName: M.SD[r.sdr]?.name ?? r.sdr, leader: r.leader, client: r.client, clientName: r.client ? M.CL[r.client]?.name ?? null : null, callDate: r.callDate, prospect: r.prospect, prospectJob: r.prospectJob, prospectCompany: r.prospectCompany } });
        base = { ...r, id: j.review.id, updatedAt: j.review.updatedAt };
      }
      const j = await api({ action: "save", review: { ...base, feedbackGiven: fb } });
      if (j.sheet && !j.sheet.ok) setMsg(`Guardado en la app. No se pudo copiar a la planilla: ${j.sheet.error}`);
      await onSaved();
      if (!j.sheet || j.sheet.ok) onClose();
    } catch (e: any) {
      setMsg(e?.message ?? String(e));
      if (e?.data?.review) setR(e.data.review);
    } finally {
      setSaving(false);
    }
  };

  const ro = !canEdit;
  const ta = { className: "cs-select", style: { width: "100%", minHeight: 70, padding: "8px 10px", background: "var(--surface-2)", fontWeight: 400 } as const, disabled: ro };
  const inp = { className: "cs-select", style: { paddingRight: 11, width: "100%", fontWeight: 400 } as const, disabled: ro };
  return (
    <div className="cs-modal" onClick={onClose}>
      <div className="cs-mbox" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "flex-start" }}>
          <div>
            <h2>{isNew ? "Revisión sin llamada de Allo" : `Revisión: ${r.sdrName}`}</h2>
            <small className="cs-muted">
              {r.callDate ? `Llamada del ${dmy(r.callDate)}` : ""}{r.dur ? ` · ${mmss(r.dur)}` : ""}{r.clientName ? ` · ${r.clientName}` : ""}{r.leader ? ` · Célula de ${r.leader}` : ""}
              {r.auto ? ` · ${AUTO_LABEL[r.auto]}` : r.markedBy && !isNew ? ` · marcada por ${r.markedBy}` : ""}
            </small>
          </div>
          <button className="cs-btn ghost" onClick={onClose}><Ic n="x" s={16} /></button>
        </div>
        {r.reason ? <p className="cs-note">Motivo para revisar: {r.reason}</p> : null}
        {r.callType ? <p style={{ margin: "4px 0 8px", fontSize: 13 }}>Tipo de llamada: <b>{r.callType}</b> <small className="cs-muted">(no todas las llamadas se evalúan igual)</small></p> : null}
        {r.sdr && r.callDate ? (() => {
          const w = weekOfCall(M, r.sdr, r.callDate);
          return (
            <div style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "10px 12px", margin: "4px 0 12px" }}>
              <small className="cs-muted">Semana de la llamada ({dmy(w.from)} al {dmy(w.to)})</small>
              {w.loaded ? (
                <div style={{ display: "flex", gap: 22, flexWrap: "wrap", marginTop: 4 }}>
                  <div><small className="cs-muted">Puntaje general de Allo</small><div style={{ fontSize: 18, fontWeight: 600 }}>{w.score != null ? `${fmt(w.score)} pts` : "—"}</div><small className="cs-muted">{w.evals} llamada{w.evals === 1 ? "" : "s"} evaluada{w.evals === 1 ? "" : "s"}</small></div>
                  <div><small className="cs-muted">Promedio de llamadas por día hábil</small><div style={{ fontSize: 18, fontWeight: 600 }}>{w.perDay != null ? fmt(w.perDay, 1) : "—"}</div><small className="cs-muted">{w.calls} llamadas en la semana</small></div>
                  <div><small className="cs-muted">Reuniones generadas</small><div style={{ fontSize: 18, fontWeight: 600 }}>{w.mtgs}</div><small className="cs-muted">agendadas esa semana</small></div>
                </div>
              ) : <p className="cs-muted" style={{ margin: "4px 0 0", fontSize: 13 }}>Elige arriba un período que incluya esa semana para ver su puntaje, llamadas y reuniones.</p>}
              {M.SD[r.sdr]?.active === false ? <small className="cs-muted">SDR inactivo en la Maestra: sus llamadas y puntaje de Allo ya no se cargan.</small> : null}
            </div>
          );
        })() : null}

        {isNew ? (
          <div className="cs-fgrid">
            <label>SDR<select {...inp} value={r.sdr} onChange={(e) => set({ sdr: e.target.value, sdrName: M.SD[e.target.value]?.name ?? e.target.value })}>
              <option value="">Elegir…</option>
              <SdrOptions M={M} />
            </select></label>
            <label>Cliente<select {...inp} value={r.client ?? ""} onChange={(e) => set({ client: e.target.value || null })}>
              <option value="">—</option>
              {M.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select></label>
            <label>Fecha de la llamada<input type="date" {...inp} value={r.callDate ?? ""} onChange={(e) => set({ callDate: e.target.value || null })} /></label>
          </div>
        ) : null}

        <div className="cs-fgrid">
          <label>Nombre del prospecto<input {...inp} value={r.prospect ?? ""} onChange={(e) => set({ prospect: e.target.value })} /></label>
          <label>Cargo<input {...inp} value={r.prospectJob ?? ""} onChange={(e) => set({ prospectJob: e.target.value })} /></label>
          <label>Empresa<input {...inp} value={r.prospectCompany ?? ""} onChange={(e) => set({ prospectCompany: e.target.value })} /></label>
          <label>Tipo de llamada<select {...inp} value={r.callType ?? ""} onChange={(e) => set({ callType: e.target.value || null })}><option value="">—</option>{CALL_TYPES.map((x) => <option key={x}>{x}</option>)}</select></label>
          <label>Resultado de la llamada<select {...inp} value={r.result ?? ""} onChange={(e) => set({ result: e.target.value || null })}><option value="">—</option>{CALL_RESULTS.map((x) => <option key={x}>{x}</option>)}</select></label>
        </div>

        {r.callId ? (
          <div style={{ margin: "6px 0 12px" }}>
            <audio controls preload="none" style={{ width: "100%" }} src={`/api/allo/calls/${encodeURIComponent(r.callId)}/recording`} />
            {r.alloScore != null ? <small className="cs-muted">Puntaje de Allo: {fmt(r.alloScore)} pts ({QBN[qBand(M, r.alloScore)]})</small> : null}
            {r.alloCrit?.some((x) => x != null) ? <ItemBreakdown crit={r.alloCrit} /> : null}
          </div>
        ) : null}

        <h3 style={{ fontSize: 14, fontWeight: 600, margin: "10px 0 6px" }}>Criterios (1 a 5)</h3>
        <div className="cs-fgrid">
          {COACH_CRIT.map((c) => {
            const sug = r.alloCrit?.[c.allo];
            return (
              <label key={c.k}>{c.l}{sug != null ? <small className="cs-muted"> · Allo: {fmt(sug, 1)}</small> : null}
                <select {...inp} value={r.crit[c.k] ?? ""} onChange={(e) => set({ crit: { ...r.crit, [c.k]: e.target.value ? Number(e.target.value) : null } })}>
                  <option value="">—</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
            );
          })}
          <label>Puntaje promedio<div style={{ fontSize: 20, fontWeight: 600, color: "var(--text)" }}>{critAvg(r) ?? "—"}</div></label>
        </div>
        {canEdit && r.alloCrit?.some((x) => x != null) && !COACH_CRIT.some((c) => r.crit[c.k]) ? (
          <button className="cs-btn" style={{ marginBottom: 8 }} onClick={() => set({ crit: Object.fromEntries(COACH_CRIT.map((c) => [c.k, r.alloCrit[c.allo] != null ? Math.min(5, Math.max(1, Math.round(r.alloCrit[c.allo]!))) : null])) })}>Usar los puntajes de Allo como punto de partida</button>
        ) : null}

        <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))" }}>
          <label style={{ display: "grid", gap: 5, fontSize: 12.5, color: "var(--muted)", fontWeight: 500 }}>Fortalezas
            <textarea {...ta} value={r.strengths ?? ""} placeholder={r.alloStrength ? `Allo: ${r.alloStrength}` : ""} onChange={(e) => set({ strengths: e.target.value })} />
            {canEdit && r.alloStrength && !r.strengths ? <button className="cs-btn ghost" style={{ justifySelf: "start" }} onClick={() => set({ strengths: r.alloStrength })}>Copiar lo de Allo</button> : null}
          </label>
          <label style={{ display: "grid", gap: 5, fontSize: 12.5, color: "var(--muted)", fontWeight: 500 }}>Oportunidades de mejora
            <textarea {...ta} value={r.improve ?? ""} placeholder={r.alloImprove ? `Allo: ${r.alloImprove}` : ""} onChange={(e) => set({ improve: e.target.value })} />
            {canEdit && r.alloImprove && !r.improve ? <button className="cs-btn ghost" style={{ justifySelf: "start" }} onClick={() => set({ improve: r.alloImprove })}>Copiar lo de Allo</button> : null}
          </label>
        </div>

        <div className="cs-fgrid">
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}><input type="checkbox" checked={fb} disabled={ro} onChange={(e) => { setFb(e.target.checked); if (e.target.checked && !r.feedbackDate) set({ feedbackDate: new Date().toISOString().slice(0, 10) }); }} /> ¿Feedback entregado al SDR?</label>
          {fb ? <label>Fecha del feedback<input type="date" {...inp} value={r.feedbackDate ?? ""} onChange={(e) => set({ feedbackDate: e.target.value || null })} /></label> : null}
        </div>

        <h3 style={{ fontSize: 14, fontWeight: 600, margin: "10px 0 6px" }}>Acuerdos y próximos pasos</h3>
        {r.agreements.map((a, i) => (
          <div key={a.id} style={{ display: "grid", gridTemplateColumns: "minmax(220px, 1fr) 130px 150px 140px auto", gap: 8, marginBottom: 8, alignItems: "start" }}>
            <textarea {...ta} style={{ ...ta.style, minHeight: 40 }} value={a.text} placeholder="Qué se acordó" onChange={(e) => setA(i, { text: e.target.value })} />
            <select {...inp} value={a.resp} onChange={(e) => setA(i, { resp: e.target.value })}>{RESPONSIBLES.map((x) => <option key={x}>{x}</option>)}</select>
            <input type="date" {...inp} value={a.due ?? ""} onChange={(e) => setA(i, { due: e.target.value || null })} />
            <select {...inp} value={a.state} onChange={(e) => setA(i, { state: e.target.value as Agreement["state"] })}>{AGREEMENT_STATES.map((x) => <option key={x}>{x}</option>)}</select>
            {canEdit ? <button className="cs-btn ghost" onClick={() => set({ agreements: r.agreements.filter((_, j) => j !== i) })}><Ic n="x" s={14} /></button> : <span />}
          </div>
        ))}
        {canEdit ? <button className="cs-btn" onClick={() => {
          const due = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
          set({ agreements: [...r.agreements, { id: Math.random().toString(36).slice(2, 10), text: "", resp: "SDR", due, state: "En curso" }] });
        }}>+ Agregar acuerdo</button> : null}

        <label style={{ display: "grid", gap: 5, fontSize: 12.5, color: "var(--muted)", fontWeight: 500, marginTop: 12 }}>Comentarios del líder
          <textarea {...ta} value={r.leaderComment ?? ""} onChange={(e) => set({ leaderComment: e.target.value })} />
        </label>

        {msg ? <p className="cs-rt" style={{ marginTop: 10 }}>{msg}</p> : null}
        <div className="cs-mfoot">
          {r.evaluator ? <small className="cs-muted" style={{ marginRight: "auto" }}>Evaluó {r.evaluator} el {dmy(r.evalDate)}. Última edición: {r.updatedBy}</small> : null}
          <button className="cs-btn" onClick={onClose}>{canEdit ? "Cancelar" : "Cerrar"}</button>
          {canEdit ? <button className="cs-btn pri" disabled={saving} onClick={save}>{saving ? "Guardando…" : "Guardar"}</button> : null}
        </div>
        {!canEdit ? <p className="cs-note">Evalúan y registran acuerdos la habilitadora comercial, las líderes de célula e Ingri.</p> : null}
      </div>
    </div>
  );
}

function Sessions({ list, canEdit, reload }: { list: Session[]; canEdit: boolean; reload: () => Promise<void> }) {
  const { M } = useCells();
  const [form, setForm] = useState({ sdr: "", date: "", time: "", note: "" });
  const [busy, setBusy] = useState(false);
  const today = M.today;
  const sorted = [...list].sort((a, b) => (a.date + (a.time ?? "") > b.date + (b.time ?? "") ? 1 : -1));
  const up = sorted.filter((s) => s.date >= today);
  const past = sorted.filter((s) => s.date < today).reverse();
  const run = async (body: unknown) => {
    setBusy(true);
    try { await api(body); await reload(); } catch (e) { alert(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  const row = (s: Session) => (
    <tr key={s.id}>
      <td className="l">{dmy(s.date)} {s.time ?? ""}</td>
      <td className="l"><b>{s.sdrName}</b></td>
      <td className="l" style={{ whiteSpace: "normal" }}>{s.note ?? ""}</td>
      <td className="l">{canEdit ? <label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={s.done} disabled={busy} onChange={(e) => run({ action: "session", session: { ...s, done: e.target.checked } })} /> Realizada</label> : s.done ? "Realizada" : "—"}</td>
      <td>{canEdit ? <button className="cs-btn ghost" disabled={busy} onClick={() => confirm("¿Borrar la sesión?") && run({ action: "session_delete", id: s.id })}><Ic n="x" s={14} /></button> : null}</td>
    </tr>
  );
  return (
    <div className="cs-card">
      <CardH t="Sesiones de coaching" p="Calendario de las sesiones quincenales con cada SDR" />
      {canEdit ? (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
          <select className="cs-select" value={form.sdr} onChange={(e) => setForm({ ...form, sdr: e.target.value })}>
            <option value="">SDR…</option>
            <SdrOptions M={M} />
          </select>
          <input type="date" className="cs-select" style={{ paddingRight: 11 }} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          <input type="time" className="cs-select" style={{ paddingRight: 11 }} value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} />
          <input className="cs-select" style={{ paddingRight: 11, minWidth: 220 }} placeholder="Nota (opcional)" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          <button className="cs-btn pri" disabled={busy || !form.sdr || !form.date} onClick={async () => {
            await run({ action: "session", session: { sdr: form.sdr, sdrName: M.SD[form.sdr]?.name ?? form.sdr, date: form.date, time: form.time || null, note: form.note } });
            setForm({ sdr: "", date: "", time: "", note: "" });
          }}>Agendar</button>
        </div>
      ) : null}
      {sorted.length ? (
        <div className="cs-tw">
          <table>
            <thead><tr><th className="l">Fecha</th><th className="l">SDR</th><th className="l">Nota</th><th className="l">Estado</th><th /></tr></thead>
            <tbody>
              {up.length ? <tr><td colSpan={5} className="l cs-muted"><b>Próximas</b></td></tr> : null}
              {up.map(row)}
              {past.length ? <tr><td colSpan={5} className="l cs-muted"><b>Anteriores</b></td></tr> : null}
              {past.slice(0, 40).map(row)}
            </tbody>
          </table>
        </div>
      ) : <Pending>Sin sesiones registradas.</Pending>}
    </div>
  );
}

function BySdr({ reviews, sessions, onPick, evo, evoErr, sdr0 }: { reviews: Review[]; sessions: Session[]; onPick: (r: Review) => void; evo: Evolution | null; evoErr: string | null; sdr0: string }) {
  const { M } = useCells();
  const [sel, setSel] = useState<string>(sdr0);
  useEffect(() => { if (sdr0) setSel(sdr0); }, [sdr0]);
  const today = M.today;
  const keys = [...new Set([...reviews.map((r) => r.sdr), ...sessions.map((s) => s.sdr)])];
  const rows = keys.map((k) => {
    const rs = reviews.filter((r) => r.sdr === k);
    const ag = rs.flatMap((r) => r.agreements);
    const lastFb = rs.map((r) => r.feedbackDate).filter(Boolean).sort().pop() ?? null;
    const ba = beforeAfter(M.evals, k, lastFb);
    const nx = sessions.filter((s) => s.sdr === k && s.date >= today && !s.done).map((s) => s.date).sort()[0] ?? null;
    return {
      k, name: M.SD[k]?.name ?? rs[0]?.sdrName ?? sessions.find((s) => s.sdr === k)?.sdrName ?? k, rs,
      pend: rs.filter((r) => r.status === "por_revisar").length, ev: rs.filter((r) => r.status !== "por_revisar").length,
      open: ag.filter((a) => a.state === "En curso").length, late: ag.filter((a) => isOverdue(a, today)).length, lastFb, ba, nx,
    };
  }).sort((a, b) => Number(M.SD[a.k]?.active === false) - Number(M.SD[b.k]?.active === false) || b.late - a.late || b.pend - a.pend || a.name.localeCompare(b.name));
  if (!rows.length) return <div className="cs-card"><Pending>Todavía no hay revisiones ni sesiones.</Pending></div>;
  return (
    <div className="cs-card">
      <CardH t="Avance por SDR" p="¿Mejoró después del feedback? Puntaje promedio de Allo en los 30 días anteriores al último feedback vs después (solo con los meses cargados en el período). Clic en un SDR = su evolución mes a mes, ítem por ítem y por cliente" />
      <div className="cs-tw">
        <table>
          <thead><tr><th className="l">SDR</th><th>Por revisar</th><th>Revisadas</th><th>Último feedback</th><th>Acuerdos en curso</th><th>Vencidos</th><th>Allo antes → después</th><th>Próxima sesión</th></tr></thead>
          <tbody>
            {rows.map((x) => {
              const d = x.ba && x.ba.pre != null && x.ba.post != null ? x.ba.post - x.ba.pre : null;
              return (
                <tr key={x.k} className="click" onClick={() => setSel(sel === x.k ? "" : x.k)} style={sel === x.k ? { background: "var(--surface-2)" } : undefined}>
                  <td className="l"><b>{x.name}</b><InactiveTag M={M} sdr={x.k} /></td>
                  <td>{x.pend || "—"}</td><td>{x.ev || "—"}</td><td>{dmy(x.lastFb)}</td><td>{x.open || "—"}</td>
                  <td className={x.late ? "cs-rt" : ""}>{x.late || "—"}</td>
                  <td>{x.ba ? <>{fmt(x.ba.pre)} → {fmt(x.ba.post)} {d != null ? <b className={d >= 0 ? "cs-gt" : "cs-rt"}>({d >= 0 ? "+" : ""}{fmt(d, 1)})</b> : null}<small className="cs-muted"> {x.ba.preN}/{x.ba.postN} llam.</small></> : "—"}</td>
                  <td>{dmy(x.nx)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {sel ? <SdrDetail sdr={sel} name={M.SD[sel]?.name ?? rows.find((x) => x.k === sel)?.name ?? sel} reviews={reviews.filter((r) => r.sdr === sel)} evo={evo} evoErr={evoErr} onPick={onPick} /> : null}
    </div>
  );
}

function SheetLine({ sheet, canEdit, reload }: { sheet: Data["sheet"]; canEdit: boolean; reload: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  if (!sheet) return <p className="cs-note">La copia a la planilla «Coaching SDR» aún no está conectada (variable COACHING_SHEET_ID). Mientras tanto todo queda guardado en la app.</p>;
  const st = sheet.state;
  return (
    <p className="cs-note">
      Todo lo registrado se copia a la planilla <a href={sheet.url} target="_blank" rel="noreferrer">Coaching SDR</a> (pestañas Revisiones y Sesiones). Se edita aquí: los cambios hechos a mano en la planilla se reemplazan.
      {st ? (st.ok ? ` Última copia: ${new Date(st.at).toLocaleString("es-CL", { timeZone: "America/Santiago", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.` : ` ⚠️ La última copia falló: ${st.error}`) : null}
      {canEdit ? <> <button className="cs-btn ghost" disabled={busy} onClick={async () => { setBusy(true); try { await api({ action: "sync" }); await reload(); } finally { setBusy(false); } }}>Copiar ahora</button></> : null}
    </p>
  );
}

// Nombre corto de la planilla de Tati («Jacque», «Matias», «María José») →
// SDR de la Maestra: nombre completo igual, o primer(os) nombre(s) que calzan
// con un solo SDR (prefiere los activos).
const normN = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
function matchPerson<T extends { key: string; name: string; active?: boolean | null }>(xs: T[], raw: string): T | null {
  const n = normN(raw).replace(/^jacque|^jaque/, "jacqueline");
  const full = xs.filter((x) => normN(x.name) === n);
  if (full.length) return full[0];
  const alt = n.replace("jacqueline", "jaqueline");
  const pre = xs.filter((x) => { const m = normN(x.name); return m.startsWith(n + " ") || m.startsWith(alt + " ") || m === alt; });
  if (pre.length === 1) return pre[0];
  const act = pre.filter((x) => x.active !== false);
  return act.length === 1 ? act[0] : null;
}
function matchClient(xs: { id: string; name: string }[], raw: string): { id: string; name: string } | null {
  const c = (x: string) => normN(x).replace(/[^a-z0-9]/g, "");
  const n = c(raw);
  return xs.find((x) => c(x.name) === n) ?? xs.find((x) => c(x.name).startsWith(n) || n.startsWith(c(x.name))) ?? null;
}

// ── Desglose por ítem (pedido de Tati, 23-dic-2026) ───────────────────────
// Los 8 ítems de la pauta de Allo en una fila de cuadritos (/5), con el más
// bajo y el más alto destacados.
function ItemStrip({ crit }: { crit: (number | null)[] }) {
  if (!crit?.some((x) => x != null)) return <span className="cs-muted">—</span>;
  const { low, high } = itemExtremes(crit);
  return (
    <div style={{ display: "flex", gap: 3, alignItems: "center", flexWrap: "wrap" }}>
      {ALLO_ITEMS.map((l, i) => {
        const v = crit[i];
        const c = v == null ? COLORS.n : crit5Color(v);
        const mark = low?.i === i ? "▼" : high?.i === i ? "▲" : "";
        return (
          <span key={i} title={`${l}: ${v == null ? "sin dato" : fmt(v, 1) + " / 5"}${low?.i === i ? " (más bajo)" : high?.i === i ? " (más alto)" : ""}`}
            style={{ minWidth: 26, textAlign: "center", fontSize: 11, fontWeight: 600, borderRadius: 5, padding: "2px 3px", color: c, background: `color-mix(in srgb, ${c} 14%, transparent)`, outline: mark ? `1.5px solid ${c}` : undefined }}>
            {v == null ? "·" : fmt(v, 1)}{mark ? <small> {mark}</small> : null}
          </span>
        );
      })}
      {low ? <small className="cs-muted" style={{ marginLeft: 4 }}>▼ {low.l}{high ? ` · ▲ ${high.l}` : ""}</small> : null}
    </div>
  );
}

function ItemBreakdown({ crit }: { crit: (number | null)[] }) {
  const { low, high } = itemExtremes(crit);
  return (
    <div style={{ marginTop: 8 }}>
      <small className="cs-muted">Desglose de la pauta de Allo (1 a 5){low ? ` · más bajo: ${low.l}` : ""}{high ? ` · más alto: ${high.l}` : ""}</small>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "4px 14px", marginTop: 4 }}>
        {ALLO_ITEMS.map((l, i) => (
          <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 12.5, fontWeight: low?.i === i || high?.i === i ? 600 : 400 }}>
            <span>{l}{low?.i === i ? " ▼" : high?.i === i ? " ▲" : ""}</span><Crit5 v={crit[i]} />
          </div>
        ))}
      </div>
    </div>
  );
}

// Evolución de un SDR: puntaje de Allo mes a mes (con los meses en que tuvo
// feedback), cada ítem de la pauta por mes, el antes y después del último
// feedback por ítem y el puntaje por cliente (marca las cuentas nuevas).
function SdrDetail({ sdr, name, reviews, evo, evoErr, onPick }: { sdr: string; name: string; reviews: Review[]; evo: Evolution | null; evoErr: string | null; onPick: (r: Review) => void }) {
  const { M } = useCells();
  if (evoErr) return <p className="cs-rt cs-mt">No se pudo cargar la evolución: {evoErr}</p>;
  if (!evo) return <p className="cs-muted cs-mt">Cargando la evolución de los últimos 6 meses de Allo…</p>;
  const ms = evo.months;
  const cells = evo.sdr[sdr] ?? {};
  const fbMonths = new Map<string, number>();
  for (const r of reviews) if (r.feedbackDate) fbMonths.set(r.feedbackDate.slice(0, 7), (fbMonths.get(r.feedbackDate.slice(0, 7)) ?? 0) + 1);
  const chart = ms.map((m) => ({ m, l: MN[Number(m.slice(5, 7)) - 1], avg: cells[m]?.avg ?? null, n: cells[m]?.n ?? 0, fb: fbMonths.get(m) ?? 0 }));
  const lastM = [...ms].reverse().find((m) => cells[m]) ?? null;
  const ex = lastM ? itemExtremes(cells[lastM].crit) : { low: null, high: null };
  const lastFb = reviews.map((r) => r.feedbackDate).filter(Boolean).sort().pop() ?? null;
  const iba = itemsBeforeAfter(M.evals, sdr, lastFb);
  const byClient = evo.client[sdr] ?? {};
  const clientRows = Object.entries(byClient).map(([c, mm]) => {
    const first = ms.find((m) => mm[m]) ?? null;
    return { c, name: c === "—" ? "Sin cliente" : M.CL[c]?.name ?? c, mm, first, isNew: !!first && first !== ms[0] };
  }).sort((a, b) => (b.first ?? "").localeCompare(a.first ?? "") || a.name.localeCompare(b.name));
  const done = reviews.filter((r) => r.status !== "por_revisar").sort((a, b) => ((b.evalDate ?? "") > (a.evalDate ?? "") ? 1 : -1));
  return (
    <div className="cs-mt" style={{ borderTop: "1px solid var(--border)", paddingTop: 14 }}>
      <CardH t={`Evolución de ${name}`} p="Puntaje promedio de Allo por mes (últimos 6 meses) y meses con feedback entregado" />
      {Object.keys(cells).length ? (
        <div className="cs-cw" style={{ height: 240 }}>
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chart} margin={{ top: 16, right: 8, left: -8, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={COLORS.border} />
              <XAxis dataKey="l" tick={{ fontSize: 12 }} tickLine={false} axisLine={false} />
              <YAxis yAxisId="s" domain={[0, 100]} tick={{ fontSize: 12 }} tickLine={false} axisLine={false} />
              <YAxis yAxisId="n" orientation="right" tick={{ fontSize: 12 }} tickLine={false} axisLine={false} />
              <Tooltip formatter={(v: any, n: any) => [n === "Puntaje promedio" ? fmt(Number(v), 1) : fmt(Number(v)), n]} labelFormatter={(_, p: any) => { const x = p?.[0]?.payload; return x ? `${monthL(x.m)}${x.fb ? ` · ${x.fb} feedback entregado${x.fb > 1 ? "s" : ""}` : ""}` : ""; }} />
              <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
              <Bar yAxisId="n" dataKey="n" name="Llamadas con score" fill={COLORS.violet} fillOpacity={0.3} radius={[5, 5, 0, 0]} maxBarSize={36} />
              <Line yAxisId="s" dataKey="avg" name="Puntaje promedio" stroke={COLORS.primary} strokeWidth={3} type="monotone" connectNulls />
              {chart.filter((x) => x.fb && x.avg != null).map((x) => <ReferenceDot key={x.m} yAxisId="s" x={x.l} y={x.avg!} r={7} fill={COLORS.teal} stroke="#fff" />)}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      ) : <Pending>Sin llamadas con score de Allo en los últimos 6 meses.</Pending>}
      {chart.some((x) => x.fb) ? <small className="cs-muted">● verde = mes con feedback entregado</small> : null}
      {evo.warnings.length ? <p className="cs-note">{evo.warnings.join(" · ")}</p> : null}

      {Object.keys(cells).length ? (
        <>
          <h3 style={{ fontSize: 14, fontWeight: 600, margin: "16px 0 6px" }}>Ítem por ítem, mes a mes{lastM && ex.low ? ` · en ${monthL(lastM)} lo más bajo es ${ex.low.l}${ex.high ? ` y lo más alto ${ex.high.l}` : ""}` : ""}</h3>
          <div className="cs-tw">
            <table>
              <thead><tr><th className="l">Ítem de la pauta</th>{ms.map((m) => <th key={m}>{MN[Number(m.slice(5, 7)) - 1]}</th>)}<th>Cambio vs mes anterior</th>{iba ? <th>Antes → después del último feedback</th> : null}</tr></thead>
              <tbody>
                {ALLO_ITEMS.map((l, i) => {
                  const vals = ms.map((m) => cells[m]?.crit[i] ?? null);
                  const known = vals.map((v, j) => ({ v, j })).filter((x) => x.v != null);
                  const d = known.length >= 2 ? known[known.length - 1].v! - known[known.length - 2].v! : null;
                  const pre = iba?.pre[i], post = iba?.post[i];
                  return (
                    <tr key={l} style={ex.low?.i === i ? { background: "color-mix(in srgb, " + COLORS.r + " 7%, transparent)" } : ex.high?.i === i ? { background: "color-mix(in srgb, " + COLORS.g + " 7%, transparent)" } : undefined}>
                      <td className="l"><b>{l}</b>{ex.low?.i === i ? <small className="cs-rt"> · más bajo</small> : ex.high?.i === i ? <small className="cs-gt"> · más alto</small> : null}</td>
                      {vals.map((v, j) => <td key={j}><Crit5 v={v} /></td>)}
                      <td>{d == null ? "—" : <b className={d >= 0 ? "cs-gt" : "cs-rt"}>{d >= 0 ? "+" : ""}{fmt(d, 1)}</b>}</td>
                      {iba ? <td>{pre == null && post == null ? "—" : <>{pre == null ? "—" : fmt(pre, 1)} → {post == null ? "—" : fmt(post, 1)}{pre != null && post != null ? <b className={post >= pre ? "cs-gt" : "cs-rt"}> ({post >= pre ? "+" : ""}{fmt(post - pre, 1)})</b> : null}</>}</td> : null}
                    </tr>
                  );
                })}
                <tr><td className="l"><b>Puntaje general (0-100)</b></td>{ms.map((m) => <td key={m}>{cells[m] ? <QChip v={cells[m].avg} withNum /> : <span className="cs-muted">—</span>}</td>)}<td />{iba ? <td><small className="cs-muted">{iba.preN}/{iba.postN} llam. · desde el feedback del {dmy(lastFb)}</small></td> : null}</tr>
              </tbody>
            </table>
          </div>

          <h3 style={{ fontSize: 14, fontWeight: 600, margin: "16px 0 6px" }}>Puntaje por cliente</h3>
          <p className="cs-muted" style={{ fontSize: 12.5, margin: "0 0 6px" }}>Una cuenta nueva suele bajar el puntaje los primeros meses (curva de aprendizaje). «Cuenta nueva» = el primer mes con llamadas de ese cliente dentro de los 6 meses.</p>
          <div className="cs-tw">
            <table>
              <thead><tr><th className="l">Cliente</th>{ms.map((m) => <th key={m}>{MN[Number(m.slice(5, 7)) - 1]}</th>)}</tr></thead>
              <tbody>
                {clientRows.map((x) => (
                  <tr key={x.c}>
                    <td className="l"><b>{x.name}</b>{x.isNew ? <small className="cs-tag y" style={{ marginLeft: 6 }}>Cuenta nueva ({MN[Number(x.first!.slice(5, 7)) - 1]})</small> : null}</td>
                    {ms.map((m) => <td key={m}>{x.mm[m] ? <><QChip v={x.mm[m].avg} withNum /> <small className="cs-muted">{x.mm[m].n}</small></> : <span className="cs-muted">—</span>}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      {done.length ? (
        <>
          <h3 style={{ fontSize: 14, fontWeight: 600, margin: "16px 0 6px" }}>Revisiones de {name}</h3>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {done.slice(0, 20).map((r) => <button key={r.id} className="cs-btn ghost" onClick={() => onPick(r)}>{dmy(r.callDate ?? r.evalDate)} · {r.clientName ?? "sin cliente"} · {REVIEW_STATUS_LABEL[r.status]}</button>)}
          </div>
        </>
      ) : null}
    </div>
  );
}

// Reporte del mes (para el reporte de fin de mes de Tati): por SDR, puntaje
// de Allo vs el mes anterior, el ítem más bajo del mes anterior y si subió,
// revisiones, feedback, sesiones y acuerdos; si no mejoró, qué acuerdos
// quedaron sin cumplir. «Copiar reporte» lo deja en texto.
function MonthReport({ reviews, sessions, evo, evoErr, sdrOk }: { reviews: Review[]; sessions: Session[]; evo: Evolution | null; evoErr: string | null; sdrOk: (s: string) => boolean }) {
  const { M } = useCells();
  const today = M.today;
  const def = Number(today.slice(8, 10)) <= 5 ? prevMonth(today.slice(0, 7)) : today.slice(0, 7);
  const [month, setMonth] = useState(def);
  const [copied, setCopied] = useState(false);
  if (evoErr) return <div className="cs-card"><p className="cs-rt">No se pudo cargar el puntaje de Allo: {evoErr}</p></div>;
  if (!evo) return <div className="cs-card"><p className="cs-muted">Cargando los últimos 6 meses de Allo…</p></div>;
  const opts = [...evo.months].reverse().slice(0, 5);
  const keys = new Set([...M.sdrs.filter((s) => s.group === "cell" && s.active !== false && !s.nodata).map((s) => s.key), ...reviews.map((r) => r.sdr)]);
  const sdrs = [...keys].filter(sdrOk).map((k) => ({ key: k, name: M.SD[k]?.name ?? reviews.find((r) => r.sdr === k)?.sdrName ?? k })).sort((a, b) => a.name.localeCompare(b.name));
  const rows = monthReport(evo, month, sdrs, reviews, sessions, today).filter((r) => r.cur || r.prev || r.reviewed || r.feedbacks || r.sessions || r.agrOpen);
  const tot = (k: "reviewed" | "feedbacks" | "sessions" | "agrDone" | "agrNot" | "agrLate") => rows.reduce((a, r) => a + r[k], 0);
  const improved = rows.filter((r) => r.improved === true).length, worse = rows.filter((r) => r.improved === false).length;
  const copy = async () => { await navigator.clipboard.writeText(monthReportText(rows, monthL(month))); setCopied(true); setTimeout(() => setCopied(false), 2000); };
  return (
    <div className="cs-card">
      <CardH t={`Reporte de coaching · ${monthL(month)}`} p={`Puntaje de Allo del mes vs ${monthL(prevMonth(month))}, el ítem más bajo del mes anterior y si subió, y lo gestionado en el coaching. Respeta los filtros de célula y SDR`}
        right={<div style={{ display: "flex", gap: 8 }}><Seg value={month} opts={opts.map((m) => [m, MN[Number(m.slice(5, 7)) - 1]] as [string, string])} onChange={setMonth} /><button className="cs-btn pri" onClick={copy}>{copied ? "¡Copiado!" : "Copiar reporte"}</button></div>} />
      <div style={{ display: "flex", gap: 18, flexWrap: "wrap", margin: "4px 0 12px", fontSize: 13 }}>
        <span>Revisiones: <b>{tot("reviewed")}</b></span><span>Feedback entregados: <b>{tot("feedbacks")}</b></span><span>Sesiones: <b>{tot("sessions")}</b></span>
        <span>Acuerdos cumplidos: <b className="cs-gt">{tot("agrDone")}</b></span><span>No cumplidos: <b className="cs-rt">{tot("agrNot")}</b></span><span>Vencidos: <b className="cs-rt">{tot("agrLate")}</b></span>
        <span>Mejoraron: <b className="cs-gt">{improved}</b></span><span>No mejoraron: <b className="cs-rt">{worse}</b></span>
      </div>
      {rows.length ? (
        <div className="cs-tw">
          <table>
            <thead><tr><th className="l">SDR</th><th>Allo mes anterior → mes</th><th className="l">Ítem más bajo del mes anterior</th><th className="l">Este mes: más bajo / más alto</th><th>Revisiones</th><th>Feedback</th><th>Sesiones</th><th>Acuerdos ✓ / ✗ / en curso</th><th className="l">Si no mejoró: acuerdos pendientes</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.sdr}>
                  <td className="l"><b>{r.name}</b></td>
                  <td>{r.prev ? fmt(r.prev.avg, 1) : "—"} → {r.cur ? fmt(r.cur.avg, 1) : "—"}{r.delta != null ? <b className={r.delta >= 0 ? "cs-gt" : "cs-rt"}> ({r.delta >= 0 ? "+" : ""}{fmt(r.delta, 1)})</b> : null}</td>
                  <td className="l">{r.low ? <>{r.low.l}: {fmt(r.low.v, 1)} → {r.lowNow == null ? "—" : <b className={r.lowNow > r.low.v ? "cs-gt" : r.lowNow < r.low.v ? "cs-rt" : ""}>{fmt(r.lowNow, 1)}</b>}</> : "—"}</td>
                  <td className="l"><small>{r.lowCur ? <>▼ {r.lowCur.l} {fmt(r.lowCur.v, 1)}</> : "—"}{r.high ? <><br />▲ {r.high.l} {fmt(r.high.v, 1)}</> : null}</small></td>
                  <td>{r.reviewed || "—"}</td><td>{r.feedbacks || "—"}</td><td>{r.sessions || "—"}</td>
                  <td><span className="cs-gt">{r.agrDone}</span> / <span className={r.agrNot ? "cs-rt" : ""}>{r.agrNot}</span> / {r.agrOpen}{r.agrLate ? <small className="cs-rt"> ({r.agrLate} vencidos)</small> : null}</td>
                  <td className="l" style={{ maxWidth: 320, whiteSpace: "normal" }}><small>{r.improved === false ? (r.notDone.length ? r.notDone.map((t) => `«${t}»`).join("; ") : "Sin acuerdos pendientes registrados") : r.improved ? <span className="cs-gt">Mejoró</span> : "—"}</small></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <Pending>Sin datos para el mes y filtros elegidos.</Pending>}
    </div>
  );
}
