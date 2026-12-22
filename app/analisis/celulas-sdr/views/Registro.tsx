"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { fmt, isExcludedSdr, makeFilter, pct } from "@/lib/celulasSdr/engine";
import { addDays, dayShort, monthEnd, monthStart, shiftMonth, weekStart } from "@/lib/celulasSdr/calendar";
import type { MeetingRecord, MeetingRecordsResponse, MeetingStatus } from "@/lib/celulasSdr/types";
import { CardH, KGrid, Pending, Seg, useCells, type KCard } from "../components/ui";
import { chileNow, reconfState, reconfWindow, STATE_LABEL, type ReconfState } from "@/lib/reconfirmacion/rules";

// ─── Registro de reuniones ──────────────────────────────────────────────────
// Espejo de la pestaña API Reuniones, con filtros. Las líderes de célula e
// Ingri pueden cambiar el estado ("Realizado"): se escribe en la planilla
// (ver /api/celulas-sdr/records/status); el resto es solo lectura. Por
// defecto: este mes por fecha de la reunión. Respeta además los filtros
// globales de célula, SDR, cliente y país. Sin teléfono ni correo del
// prospecto (ver lib/celulasSdr/server/records.ts).

type Preset = "hoy" | "ayer" | "sem" | "semp" | "mes" | "mesp" | "rango";
type SortK = "md" | "sd" | "sdr" | "client" | "company" | "st";

const ST_LABEL: Record<MeetingStatus, string> = { held: "Realizada", pending: "Pendiente", resch: "Reagendar", noshow: "No-show" };
const ST_CLS: Record<MeetingStatus, string> = { held: "g", pending: "", resch: "y", noshow: "r" };
const PAGE = 100;

// Reconfirmación (piloto Simplex): estado según la hora actual de Chile
const RC_CLS: Record<ReconfState, string> = { ok: "g", upcoming: "", due: "y", late: "r", past: "", na: "" };
function rcInfo(r: MeetingRecord, now: { day: string; time: string }): { st: ReconfState; label: string; title: string } | null {
  if (!r.rc) return null;
  const st = reconfState({ md: r.md, hour: r.hour, reconfirmed: r.rc.ok, pending: r.st === "pending" }, now);
  if (st === "ok") return { st, label: r.rc.at ? `Reconfirmada · ${r.rc.at}` : "Reconfirmada", title: "Reconfirmada con el prospecto" };
  const w = reconfWindow(r.md, r.hour);
  const when = w ? `${w.day === now.day ? "hoy" : dayShort(w.day)} ${w.remind}–${w.deadline}` : "";
  if (st === "upcoming" || st === "due") return { st, label: `${STATE_LABEL[st]} · ${when}`, title: "Ventana para reconfirmar con el prospecto" };
  if (st === "late") return { st, label: `${STATE_LABEL[st]} (${w?.deadline})`, title: "Venció el plazo sin reconfirmar" };
  return { st, label: STATE_LABEL[st], title: "" };
}

const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toLowerCase();
const isOpp = (v: string) => ["si", "yes"].includes(norm(v));

function presetRange(p: Preset, today: string): [string, string] {
  const m = today.slice(0, 7);
  switch (p) {
    case "hoy": return [today, today];
    case "ayer": return [addDays(today, -1), addDays(today, -1)];
    case "sem": { const w = weekStart(today); return [w, addDays(w, 6)]; }
    case "semp": { const w = addDays(weekStart(today), -7); return [w, addDays(w, 6)]; }
    case "mesp": { const pm = shiftMonth(m, -1); return [monthStart(pm), monthEnd(pm)]; }
    default: return [monthStart(m), monthEnd(m)];
  }
}

export function ViewRegistro() {
  const { M, f } = useCells();
  const today = M.today;
  const [preset, setPreset] = useState<Preset>("mes");
  const [field, setField] = useState<"md" | "sd">("md");
  const [range, setRange] = useState<[string, string]>(() => presetRange("mes", today));
  const [data, setData] = useState<MeetingRecordsResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [sts, setSts] = useState<MeetingStatus[]>([]);
  const [origin, setOrigin] = useState("");
  const [opp, setOpp] = useState<"" | "si" | "no">("");
  const [q, setQ] = useState("");
  const [todo, setTodo] = useState(false);
  const [rcTodo, setRcTodo] = useState(false);
  const now = useMemo(() => chileNow(), [data]);
  const [sort, setSort] = useState<{ k: SortK; d: 1 | -1 }>({ k: "md", d: -1 });
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ t: string; err: boolean } | null>(null);

  const setRowStatus = (id: string, st: MeetingStatus) =>
    setData((x) => (x ? { ...x, rows: x.rows.map((r) => (r.id === id ? { ...r, st } : r)) } : x));

  const changeStatus = async (r: MeetingRecord, st: MeetingStatus) => {
    if (st === r.st) return;
    // «Reagendar» y «No» llevan motivo obligatorio (columna propia en la planilla).
    let motivo: string | undefined;
    if (st === "resch" || st === "noshow") {
      const ask = st === "resch" ? "Motivo del reagendamiento" : "Motivo por el que no se realizó";
      const v = window.prompt(`${r.company || "Reunión"}: ${ask} (obligatorio)`, "");
      if (v === null) return;
      motivo = v.replace(/\s+/g, " ").trim();
      if (motivo.length < 10) {
        setMsg({ t: `${ask}: escribe al menos 10 caracteres. El estado no se cambió.`, err: true });
        return;
      }
    }
    setSavingId(r.id);
    setMsg(null);
    try {
      const res = await fetch("/api/celulas-sdr/records/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: r.id, status: st, from: r.st, motivo }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.status === 409 && j.current) setRowStatus(r.id, j.current);
      if (!res.ok) throw new Error(j.error || `Error ${res.status}`);
      setRowStatus(r.id, st);
      setMsg(j.warning ? { t: `${r.company || "Reunión"}: ${j.warning}`, err: true } : { t: `${r.company || "Reunión"}: estado cambiado a "${ST_LABEL[st]}" en la planilla${motivo ? " con su motivo" : ""}.`, err: false });
    } catch (e) {
      setMsg({ t: (e as Error).message, err: true });
    } finally {
      setSavingId(null);
    }
  };

  // Reconfirmación (piloto): el SDR responsable, las líderes o Ingri la marcan
  // aquí; se escribe en la planilla (/api/celulas-sdr/records/reconfirm)
  const [rcSaving, setRcSaving] = useState<string | null>(null);
  const toggleReconf = async (r: MeetingRecord, value: boolean) => {
    setRcSaving(r.id);
    setMsg(null);
    try {
      const res = await fetch("/api/celulas-sdr/records/reconfirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: r.id, value }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `Error ${res.status}`);
      setData((x) => (x ? { ...x, rows: x.rows.map((y) => (y.id === r.id && y.rc ? { ...y, rc: { ...y.rc, ok: j.rc.ok, at: j.rc.at } } : y)) } : x));
      setMsg({ t: `${r.company || "Reunión"}: ${value ? "marcada como reconfirmada con el prospecto" : "reconfirmación quitada"}. El cliente lo ve en Pulso ABM.`, err: false });
    } catch (e) {
      setMsg({ t: (e as Error).message, err: true });
    } finally {
      setRcSaving(null);
    }
  };

  const pickPreset = (p: Preset) => {
    setPreset(p);
    if (p !== "rango") setRange(presetRange(p, today));
  };

  useEffect(() => {
    const [from, to] = range;
    if (!from || !to || from > to) return;
    let cancel = false;
    setLoading(true);
    setErr(null);
    fetch(`/api/celulas-sdr/records?from=${from}&to=${to}&field=${field}`, { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok || j.error) throw new Error(j.error || `Error ${r.status}`);
        if (!cancel) setData(j);
      })
      .catch((e) => !cancel && setErr((e as Error).message))
      .finally(() => !cancel && setLoading(false));
    return () => { cancel = true; };
  }, [range, field]);

  useEffect(() => setPage(0), [range, field, sts, origin, opp, q, todo, rcTodo, f, sort]);

  const sdrName = (k: string) => M.SD[k]?.name ?? data?.sdrNames[k] ?? k;
  const clientName = (c: string | null) => (c ? M.CL[c]?.name ?? data?.clientNames[c] ?? "—" : "—");

  const d = useMemo(() => {
    if (!data) return null;
    const fl = makeFilter(M, f);
    const qq = norm(q);
    const base = data.rows.filter((r) => !isExcludedSdr(r.sdr) && fl.sdrOk(r.sdr) && fl.cOk(r.client, r.country));
    const origins = [...new Set(base.map((r) => r.origin).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
    const rows = base.filter((r) =>
      (!sts.length || sts.includes(r.st)) &&
      (!origin || r.origin === origin) &&
      (!opp || (opp === "si" ? isOpp(r.opp) : !isOpp(r.opp))) &&
      (!todo || (r.st === "pending" && !!r.md && r.md < today)) &&
      (!rcTodo || ["upcoming", "due", "late"].includes(rcInfo(r, now)?.st ?? "")) &&
      (!qq || norm(`${r.company} ${r.contact} ${r.title} ${r.comment}`).includes(qq)));
    const val = (r: MeetingRecord): string => {
      switch (sort.k) {
        case "sdr": return sdrName(r.sdr);
        case "client": return clientName(r.client);
        case "company": return r.company;
        case "st": return ST_LABEL[r.st];
        case "sd": return r.sd ?? "";
        default: return `${r.md ?? ""} ${r.hour ?? ""}`;
      }
    };
    rows.sort((a, b) => val(a).localeCompare(val(b), "es") * sort.d);
    const n = (st: MeetingStatus) => rows.filter((r) => r.st === st).length;
    const held = n("held"), noshow = n("noshow");
    const late = base.filter((r) => r.st === "pending" && !!r.md && r.md < today).length;
    const hasRc = base.some((r) => !!r.rc);
    const rcOpen = base.filter((r) => ["due", "late"].includes(rcInfo(r, now)?.st ?? "")).length;
    return { rows, origins, hasRc, rcOpen, held, noshow, pending: n("pending"), resch: n("resch"), opps: rows.filter((r) => r.st === "held" && isOpp(r.opp)).length, late };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, M, f, sts, origin, opp, q, todo, rcTodo, sort, today, now]);

  const toggleSt = (s: MeetingStatus) => setSts((x) => (x.includes(s) ? x.filter((y) => y !== s) : [...x, s]));
  const th = (k: SortK, l: string, cls = "l") => (
    <th className={`${cls} s ${sort.k === k ? "on" : ""}`} onClick={() => setSort((x) => ({ k, d: x.k === k ? ((-x.d) as 1 | -1) : k === "md" || k === "sd" ? -1 : 1 }))}>
      {l}{sort.k === k ? (sort.d === 1 ? " ▴" : " ▾") : ""}
    </th>
  );

  const cards: KCard[] = d ? [
    { ic: "cal", l: "Reuniones", v: fmt(d.rows.length), sub: field === "md" ? "Por fecha de la reunión" : "Por fecha de agendamiento", hl: true },
    { ic: "check", l: "Realizadas", v: fmt(d.held) },
    { ic: "clock", l: "Pendientes", v: fmt(d.pending) },
    { ic: "repeat", l: "Reagendar", v: fmt(d.resch) },
    { ic: "x", l: "No-show", v: fmt(d.noshow) },
    { ic: "users", l: "Asistencia", v: pct(d.held + d.noshow ? d.held / (d.held + d.noshow) : null), sub: "Realizadas ÷ (realizadas + no-show)" },
    { ic: "zap", l: "Oportunidades", v: fmt(d.opps), sub: "Realizadas con Propuesta/Oportunidad = Si" },
  ] : [];

  const pages = d ? Math.max(1, Math.ceil(d.rows.length / PAGE)) : 1;
  const shown = d ? d.rows.slice(page * PAGE, page * PAGE + PAGE) : [];

  return (
    <>
      <div className="cs-card" style={{ marginBottom: 16 }}>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <Seg<"md" | "sd"> value={field} opts={[["md", "Fecha de la reunión"], ["sd", "Fecha de agendamiento"]]} onChange={setField} />
          <Seg<Preset> value={preset} opts={[["hoy", "Hoy"], ["ayer", "Ayer"], ["sem", "Esta semana"], ["semp", "Semana pasada"], ["mes", "Este mes"], ["mesp", "Mes pasado"], ["rango", "Rango"]]} onChange={pickPreset} />
          <span style={{ display: "inline-flex", gap: 6, alignItems: "center", fontSize: 13 }}>
            Desde <input type="date" className="cs-select" style={{ paddingRight: 11 }} value={range[0]} onChange={(e) => { setPreset("rango"); setRange([e.target.value, range[1]]); }} />
            hasta <input type="date" className="cs-select" style={{ paddingRight: 11 }} value={range[1]} onChange={(e) => { setPreset("rango"); setRange([range[0], e.target.value]); }} />
          </span>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 10 }}>
          {(Object.keys(ST_LABEL) as MeetingStatus[]).map((s) => (
            <button key={s} className={`cs-tag ${sts.includes(s) ? ST_CLS[s] || "p" : ""}`} style={{ cursor: "pointer", border: sts.includes(s) ? "1px solid currentColor" : "1px solid transparent" }} onClick={() => toggleSt(s)}>{ST_LABEL[s]}</button>
          ))}
          <select className={`cs-select ${origin ? "act" : ""}`} value={origin} onChange={(e) => setOrigin(e.target.value)}>
            <option value="">Todos los orígenes</option>
            {d?.origins.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
          <select className={`cs-select ${opp ? "act" : ""}`} value={opp} onChange={(e) => setOpp(e.target.value as "" | "si" | "no")}>
            <option value="">Oportunidad: todas</option>
            <option value="si">Con oportunidad</option>
            <option value="no">Sin oportunidad</option>
          </select>
          <input className="cs-select" style={{ paddingRight: 11, minWidth: 220 }} placeholder="Buscar empresa, contacto, cargo o comentario" value={q} onChange={(e) => setQ(e.target.value)} />
          <label style={{ display: "inline-flex", gap: 6, alignItems: "center", fontSize: 13, cursor: "pointer" }}>
            <input type="checkbox" checked={todo} onChange={(e) => setTodo(e.target.checked)} /> Solo por actualizar
          </label>
          {d?.hasRc ? (
            <label style={{ display: "inline-flex", gap: 6, alignItems: "center", fontSize: 13, cursor: "pointer" }} title="Reuniones del piloto de reconfirmación que aún no se reconfirman con el prospecto">
              <input type="checkbox" checked={rcTodo} onChange={(e) => setRcTodo(e.target.checked)} /> Solo por reconfirmar
            </label>
          ) : null}
        </div>
        <p className="cs-note">Espejo de la pestaña API Reuniones (se sincroniza cada hora en horario laboral; la reconfirmación del piloto, cada 15 min). {data?.canEdit ? "Puedes cambiar el estado de cada reunión: se guarda directo en la planilla." : "Solo lectura."}{d?.hasRc ? " Reconfirmación (piloto): el SDR de la reunión, las líderes e Ingri marcan el check cuando reconfirman con el prospecto." : ""} Los filtros de célula, SDR, cliente y país de arriba también aplican.</p>
      </div>

      {err ? <div className="cs-banner err">{err}</div> : null}
      {!data || !d ? (
        <div className="cs-card"><Pending>{loading ? "Cargando reuniones…" : "Sin datos"}</Pending></div>
      ) : (
        <>
          {d.late > 0 && !todo ? (
            <div className="cs-banner warn" style={{ cursor: "pointer" }} onClick={() => setTodo(true)}>
              <span>⚠️ {d.late} {d.late === 1 ? "reunión ya pasó y sigue" : "reuniones ya pasaron y siguen"} en "Pendiente" en este rango: hay que actualizar su estado en la planilla. Clic para verlas.</span>
            </div>
          ) : null}
          {d.rcOpen > 0 && !rcTodo ? (
            <div className="cs-banner warn" style={{ cursor: "pointer" }} onClick={() => setRcTodo(true)}>
              <span>📞 {d.rcOpen} {d.rcOpen === 1 ? "reunión hay que reconfirmarla" : "reuniones hay que reconfirmarlas"} ahora o ya venció su plazo. Márcalas en la columna Reconfirmación apenas las reconfirmes. Clic para verlas.</span>
            </div>
          ) : null}
          {msg ? <div className={`cs-banner ${msg.err ? "err" : "info"}`}>{msg.t}</div> : null}
          {data.truncated ? <div className="cs-banner warn">El rango tiene demasiadas reuniones: se muestran las primeras 5.000. Acota las fechas.</div> : null}
          <KGrid cards={cards} />
          <div className="cs-card cs-mt" style={{ opacity: loading ? 0.6 : 1 }}>
            <CardH t={`Detalle de reuniones (${fmt(d.rows.length)})`} p="Clic en un encabezado para ordenar y en una fila para ver el comentario completo" />
            <div className="cs-tw">
              <table>
                <thead>
                  <tr>
                    {th("md", "Fecha reunión")}<th className="l">Hora</th>{th("sd", "Agendada el")}{th("sdr", "SDR")}{th("client", "Cliente")}{th("company", "Empresa")}
                    <th className="l">Contacto</th><th className="l">Cargo</th><th className="l">País</th>{th("st", "Estado")}{d.hasRc ? <th className="l">Reconfirmación</th> : null}<th className="l">Oportunidad</th><th className="l">Origen</th><th className="l">Comentario</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => {
                    const late = r.st === "pending" && !!r.md && r.md < today;
                    return (
                      <Fragment key={r.id}>
                        <tr className="click" onClick={() => setOpen(open === r.id ? null : r.id)}>
                          <td className="l">{r.md ? dayShort(r.md) : <span className="cs-tag r">Sin fecha</span>}</td>
                          <td className="l">{r.hour ?? "—"}</td>
                          <td className="l">{r.sd ? dayShort(r.sd) : "—"}</td>
                          <td className="l">{sdrName(r.sdr)}</td>
                          <td className="l">{clientName(r.client)}</td>
                          <td className="l"><b>{r.company || "—"}</b></td>
                          <td className="l">{r.contact || "—"}</td>
                          <td className="l" style={{ maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis" }} title={r.title}>{r.title || "—"}</td>
                          <td className="l">{r.country ?? "—"}</td>
                          <td className="l" onClick={(e) => data.canEdit && r.editable && e.stopPropagation()}>
                            {data.canEdit && r.editable ? (
                              <select className={`cs-select ${late ? "act" : ""}`} style={{ padding: "4px 26px 4px 8px", fontSize: 12.5 }} value={r.st} disabled={savingId === r.id} onChange={(e) => changeStatus(r, e.target.value as MeetingStatus)} title={late ? "Por actualizar: la fecha ya pasó" : ""}>
                                {(Object.keys(ST_LABEL) as MeetingStatus[]).map((s2) => <option key={s2} value={s2}>{ST_LABEL[s2]}</option>)}
                              </select>
                            ) : (
                              <span className={`cs-tag ${late ? "r" : ST_CLS[r.st]}`}>{ST_LABEL[r.st]}{late ? " · por actualizar" : ""}</span>
                            )}
                            {savingId === r.id ? <span className="cs-muted" style={{ marginLeft: 6 }}>Guardando…</span> : null}
                          </td>
                          {d.hasRc ? (() => {
                            const rc = rcInfo(r, now);
                            const canMark = !!r.rc?.edit && (r.rc.ok || r.st === "pending");
                            return (
                              <td className="l" onClick={(e) => canMark && e.stopPropagation()} style={{ whiteSpace: "nowrap" }}>
                                {canMark ? (
                                  <label style={{ display: "inline-flex", gap: 6, alignItems: "center", cursor: "pointer", marginRight: 6 }} title="Reunión reconfirmada con el prospecto">
                                    <input type="checkbox" checked={!!r.rc?.ok} disabled={rcSaving === r.id} onChange={(e) => toggleReconf(r, e.target.checked)} />
                                  </label>
                                ) : null}
                                {rc ? <span className={`cs-tag ${RC_CLS[rc.st]}`} title={rc.title}>{rc.label}</span> : <span className="cs-muted">—</span>}
                                {rcSaving === r.id ? <span className="cs-muted" style={{ marginLeft: 6 }}>Guardando…</span> : null}
                              </td>
                            );
                          })() : null}
                          <td className="l">{r.opp || "—"}</td>
                          <td className="l">{r.origin || "—"}</td>
                          <td className="l" style={{ maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis" }}>{r.comment || <span className="cs-muted">—</span>}</td>
                        </tr>
                        {open === r.id ? (
                          <tr><td className="l fb" colSpan={d.hasRc ? 14 : 13} style={{ maxWidth: "none", background: "var(--surface-3)" }}>
                            <b>{r.company}</b>{r.contact ? ` · ${r.contact}` : ""}{r.title ? ` (${r.title})` : ""}<br />
                            {r.comment ? r.comment : <span className="cs-muted">Sin comentario en la planilla.</span>}
                          </td></tr>
                        ) : null}
                      </Fragment>
                    );
                  })}
                  {!shown.length ? <tr><td className="l cs-muted" colSpan={d.hasRc ? 14 : 13}>No hay reuniones con estos filtros.</td></tr> : null}
                </tbody>
              </table>
            </div>
            {pages > 1 ? (
              <div style={{ display: "flex", gap: 8, alignItems: "center", justifyContent: "flex-end", marginTop: 10, fontSize: 13 }}>
                <button className="cs-btn" disabled={page === 0} onClick={() => setPage(page - 1)}>Anterior</button>
                <span>Página {page + 1} de {pages}</span>
                <button className="cs-btn" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Siguiente</button>
              </div>
            ) : null}
          </div>
        </>
      )}
    </>
  );
}
