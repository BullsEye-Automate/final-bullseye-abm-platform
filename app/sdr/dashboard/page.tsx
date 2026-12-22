"use client";

// Dashboard SDR (ver CLAUDE.md → "Dashboard SDR"). Dos vistas:
//  - Mi cartera: un SDR (por defecto el de la sesión) con su cartera total y
//    por cliente, lo que tiene por corregir, disponibilidad de datos, calidad
//    de la gestión, reuniones y el detalle de empresas y contactos.
//  - Célula: la líder ve a su célula (ranking por SDR, cuentas estancadas
//    más antiguas y disponibilidad por cliente).
// Datos de Pulso ABM (lib/dashboardSdr/server.ts); cálculo en
// lib/dashboardSdr/compute.ts (el mismo del correo semanal). Por ahora no
// suma actividades. ?sdr=<clave>&estancadas=1 / ?vista=celula (links del correo).
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { IconAlertCircle, IconAlertTriangle, IconExternalLink, IconChevronDown, IconChevronRight, IconLoader2, IconRefresh, IconSearch, IconUserCircle, IconUsersGroup } from "@tabler/icons-react";
import type { SdrCompany, SdrContact, SdrDashboardResponse, SdrIndexRow, SdrMeeting, SdrSlice } from "@/lib/dashboardSdr/types";
import type { LiveContactsResponse, LiveResponse } from "@/lib/dashboardSdr/live";
import { analyze, monthRef, CO_GROUP_LABEL, CO_LISTS, companyList, FIX_KINDS, isPendingContact as isPendingContactUi, type CoList, goalStatus, monthProgress, type CoGroup, type FixKind, type Pace } from "@/lib/dashboardSdr/compute";
import { STALE_BUSINESS_DAYS } from "@/lib/dashboardSdr/stale";
import FichaDrawer from "./Ficha";
import { ALLO_LINKS_HELP, callNow } from "./callNow";
import Compromisos from "./Compromisos";
import Recibido from "./Recibido";
import type { DayTask, DayTasks } from "@/lib/dashboardSdr/miDia";
import { IconCalendarEvent, IconCheck, IconChecklist, IconPhone } from "@tabler/icons-react";
import { sdrFetch } from "@/lib/demoMode/sdrFetch";
import { useClient } from "@/lib/clientContext";

const nf = new Intl.NumberFormat("es-CL");
const fmt = (n: number) => nf.format(n);
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : "0%");
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const MONTHS_L = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const fmtDay = (d: string | null | undefined) => (d ? `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}` : "—");
const timeCL = (iso: string) =>
  new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const GROUP_COLOR: Record<CoGroup, string> = { por_gestionar: "#185FA5", en_gestion: "#D39B1F", reunion: "#0F6E56", cerradas: "#B9B4CC" };
const GROUPS: CoGroup[] = ["por_gestionar", "en_gestion", "reunion", "cerradas"];

function pillClass(st: string): string {
  const t = norm(st);
  if (t.includes("reuni") || t.includes("oportunidad") || t.startsWith("en conversaciones")) return "bg-success-bg text-success-fg";
  if (t.includes("seguimiento") || t.includes("en gesti") || t.includes("hot calling")) return "bg-warning-bg text-warning-fg";
  if (t.includes("no fit") || t.includes("no califica") || t.includes("sin informaci") || t.includes("no interes")) return "bg-danger-bg text-danger-fg";
  if (t === "asignada" || t.includes("por gestionar") || t.includes("por llamar")) return "bg-info-bg text-info-fg";
  return "bg-black/5 text-ink";
}

type SortState = { k: string; dir: 1 | -1 };
function useSort(initial: SortState) {
  const [s, set] = useState<SortState>(initial);
  const toggle = (k: string) => set((p) => ({ k, dir: p.k === k ? ((-p.dir) as 1 | -1) : -1 }));
  return [s, toggle] as const;
}
function sortRows<T>(rows: T[], s: SortState, get: (r: T, k: string) => string | number | null | undefined): T[] {
  return [...rows].sort((a, b) => {
    const x = get(a, s.k) ?? "", y = get(b, s.k) ?? "";
    const r = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
    return r * s.dir;
  });
}

const MAX_ROWS = 500;

// Link a la ficha en HubSpot (empresa 0-2, contacto 0-1) en una pestaña nueva
function HsName({ name, hs, client, type, ed }: { name: string; hs?: string; client: string; type: "company" | "contact"; ed: Editing }) {
  const portal = ed.accts[client]?.portal;
  if (!portal || !hs || !/^\d+$/.test(hs)) return <>{name}</>;
  return (
    <a href={`https://app.hubspot.com/contacts/${portal}/record/${type === "company" ? "0-2" : "0-1"}/${hs}`} target="_blank" rel="noopener noreferrer"
      title="Abrir en HubSpot" className="text-brand hover:underline inline-flex items-center gap-1">
      {name}<IconExternalLink size={12} className="shrink-0 opacity-60" />
    </a>
  );
}

export default function DashboardSdrPage() {
  // Modo Demo: datos de ejemplo (lib/demoMode/sdr.ts vía sdrFetch), solo lectura
  const { demoMode, demoReady } = useClient();
  const [data, setData] = useState<SdrDashboardResponse | null>(null);
  const [sdr, setSdr] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<"dia" | "sdr" | "listas" | "celula" | "facturacion">("dia");
  const [client, setClient] = useState("");
  const [fixTab, setFixTab] = useState<FixKind>("est");
  const [detTab, setDetTab] = useState<"empresas" | "contactos">("empresas");
  const [onlyFix, setOnlyFix] = useState(false);
  // Mes de las metas, reuniones y llamadas ("" = el actual). Dic-2026, pedido de
  // BullsEye: ver cómo cerraron los SDR el mes pasado.
  const [month, setMonth] = useState("");

  const load = useCallback(async (key: string, fresh = false, m = "") => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (key) qs.set("sdr", key);
      if (fresh) qs.set("fresh", "1");
      if (m) qs.set("month", m);
      const res = await sdrFetch(`/api/sdr/dashboard?${qs}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `Error ${res.status}`);
      setData(json);
      setSdr(json.sdr?.key ?? key);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("estancadas") === "1") { setFixTab("est"); setView("sdr"); }
    if (q.get("vista") === "cartera") setView("sdr");
    if (q.get("vista") === "dia") setView("dia");
    if (q.get("vista") === "celula") setView("celula");
    if (q.get("vista") === "listas") setView("listas");
    if (q.get("vista") === "facturacion") setView("facturacion");
    const qm = q.get("mes") ?? "";
    if (/^\d{4}-\d{2}$/.test(qm)) setMonth(qm);
    if (!demoReady) return;
    setData(null); setClient("");
    load(demoMode ? "" : q.get("sdr") ?? "", false, /^\d{4}-\d{2}$/.test(qm) ? qm : "");
  }, [load, demoMode, demoReady]);

  const openSdr = (key: string) => { setView((v) => (v === "listas" || v === "dia" ? v : "sdr")); setClient(""); setSdr(key); load(key, false, month); window.scrollTo({ top: 0 }); };
  const changeMonth = (m: string) => { setMonth(m); load(sdr, false, m); };

  // Status de cada contacto = «Asignación BullsEye por llamar - <cliente>»
  // leído en vivo de HubSpot (2-dic-2026, pedido de BullsEye: el informe de
  // Pulso podía traer un status inferido por actividad o atrasado). Se aplica
  // sobre el informe apenas llega; si falla, queda el de Pulso.
  const [ctLive, setCtLive] = useState<{ sdr: string; at: string; statuses: Record<string, Record<string, string>>; errors: [string, string][] } | null>(null);
  const liveKey = data?.sdr ? `${data.sdr.key}|${data.month ?? ""}` : "";
  useEffect(() => {
    if (!liveKey) return;
    const key = liveKey.split("|")[0];
    let alive = true;
    sdrFetch(`/api/sdr/dashboard/vivo?sdr=${encodeURIComponent(key)}&contactos=status`)
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || `Error ${r.status}`); return j as { at: string; statuses: Record<string, Record<string, string>>; errors: Record<string, string> }; })
      .then((j) => { if (alive) setCtLive({ sdr: key, at: j.at, statuses: j.statuses ?? {}, errors: Object.entries(j.errors ?? {}) }); })
      .catch((e) => { if (alive) setCtLive({ sdr: key, at: "", statuses: {}, errors: [["", (e as Error).message]] }); });
    return () => { alive = false; };
  }, [liveKey]);

  const slice = useMemo(() => {
    const s = data?.sdr ?? null;
    if (!s || !ctLive || ctLive.sdr !== s.key) return s;
    let changed = false;
    const contacts = s.contacts.map((x) => {
      const st = ctLive.statuses[x.c]?.[x.hs];
      if (!st || st === x.st) return x;
      changed = true;
      return { ...x, st };
    });
    return changed ? { ...s, contacts } : s;
  }, [data, ctLive]);
  const today = data?.today ?? new Date().toISOString().slice(0, 10);
  const curMonth = today.slice(0, 7);
  const selMonth = data?.month ?? curMonth;
  const pastMonth = selMonth < curMonth;
  const monthOpts = useMemo(() => Array.from({ length: 6 }, (_, i) => {
    const [y, m] = curMonth.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7);
  }), [curMonth]);
  const A = useMemo(() => (slice ? analyze(slice, today, client, selMonth) : null), [slice, today, client, selMonth]);
  const allClients = useMemo(() => (slice ? analyze(slice, today).clients : []), [slice, today]);
  const myself = !!data?.me.key && data.me.key === slice?.key;
  // Cambiar status: el SDR en su propia cartera, o líder / Ingri en cualquiera
  const ed: Editing = {
    can: !demoMode && !!slice && (myself || !!data?.me.canEditAll),
    accts: slice?.accts ?? {},
    fcReady: !!data?.fcReady,
    canBill: !!data?.me.canBill,
    onFc: (id, v) => setData((d) => (d && d.sdr ? { ...d, sdr: { ...d.sdr, meetings: d.sdr.meetings.map((m) => (m.id === id ? { ...m, fc: v ? 1 : undefined } : m)) } } : d)),
    onSaved: (type, c, hs, st) => { if (type === "contact") setCtLive((v) => (v ? { ...v, statuses: { ...v.statuses, [c]: { ...(v.statuses[c] ?? {}), [hs]: st } } } : v)); setData((d) => (d && d.sdr ? { ...d, sdr: {
      ...d.sdr,
      companies: type === "company" ? d.sdr.companies.map((x) => (x.c === c && x.hs === hs ? { ...x, st } : x)) : d.sdr.companies,
      contacts: type === "contact" ? d.sdr.contacts.map((x) => (x.c === c && x.hs === hs ? { ...x, st } : x)) : d.sdr.contacts,
    } } : d)); },
  };
  const monthName = MONTHS_L[Number(selMonth.slice(5, 7)) - 1] + (selMonth.slice(0, 4) !== curMonth.slice(0, 4) ? ` ${selMonth.slice(0, 4)}` : "");

  return (
    <div className="space-y-6 max-w-6xl">
      <header className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="label">SDR</div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            {view === "sdr" || view === "listas" || view === "dia" ? <IconUserCircle size={24} className="text-brand" /> : <IconUsersGroup size={24} className="text-brand" />}
            {view === "dia" ? (slice ? (myself ? `Mi día · ${slice.name}` : `Día de ${slice.name}`) : "Dashboard SDR · mi día") : view === "celula" ? "Dashboard SDR · células" : view === "listas" ? (slice ? (myself ? `Mis listas · ${slice.name}` : `Listas de ${slice.name}`) : "Dashboard SDR · listas") : view === "facturacion" ? "Dashboard SDR · comisionables" : slice ? (myself ? `Mi dashboard · ${slice.name}` : `Dashboard de ${slice.name}`) : "Dashboard SDR"}
          </h1>
          <p className="text-sm text-ink-muted mt-1">
            {view === "dia" ? "Lo que toca hoy: reuniones, seguimientos (en vivo de HubSpot) y a quién llamar." : view === "sdr" ? "Empresas y contactos asignados por cliente." : view === "listas" ? "Tus empresas por etapa (asignadas, en gestión, en seguimiento, nutridas…), con el status leído en vivo de HubSpot." : view === "celula" ? "Cartera, pendientes y reuniones de cada SDR de la célula." : "Reuniones marcadas «Reunión comisionable» por cliente, con quién las marcó y cuándo."}
            {data && (demoMode ? <> <span className="inline-block text-xs font-medium px-2 py-0.5 rounded-full bg-brand/10 text-brand align-middle">Datos de ejemplo</span></> : <> Datos de Pulso ABM, calculados {timeCL(data.generated)}.</>)}
          </p>
        </div>
        <div className="flex items-end gap-2 flex-wrap">
          <div role="tablist" aria-label="Vista" className="flex rounded-lg border bg-white p-0.5">
            {([["dia", "Mi día"], ["sdr", "Mi cartera"], ["listas", "Mis listas"], ["celula", "Célula"], ...(data?.me.canBill ? [["facturacion", "Comisionables"]] : [])] as [string, string][]).map(([v, l]) => (
              <button key={v} role="tab" aria-selected={view === v} onClick={() => { setView(v as typeof view); if ((v === "dia" || v === "listas") && pastMonth) changeMonth(""); }}
                className={`px-3 py-1.5 rounded-md text-sm ${view === v ? "bg-brand text-white" : "text-ink-muted hover:text-ink"}`}>{l}</button>
            ))}
          </div>
          {(view === "sdr" || view === "celula") && (
            <label className="flex flex-col gap-1 text-xs text-ink-muted">
              Mes
              <select className="input min-w-[150px]" value={selMonth} onChange={(e) => changeMonth(e.target.value === curMonth ? "" : e.target.value)} disabled={!data || loading}>
                {monthOpts.map((m) => <option key={m} value={m}>{MONTHS_L[Number(m.slice(5, 7)) - 1]} {m.slice(0, 4)}{m === curMonth ? " (en curso)" : ""}</option>)}
              </select>
            </label>
          )}
          {(view === "sdr" || view === "listas" || view === "dia") && (
            <>
              <label className="flex flex-col gap-1 text-xs text-ink-muted">
                SDR
                <select className="input min-w-[200px]" value={sdr} onChange={(e) => openSdr(e.target.value)} disabled={!data}>
                  {!slice && <option value="">Elige un SDR…</option>}
                  {(data?.index ?? []).map((r) => (
                    <option key={r.key} value={r.key}>{r.name}{r.key === data?.me.key ? " (yo)" : ""}</option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs text-ink-muted">
                Cliente
                <select className="input min-w-[160px]" value={client} onChange={(e) => setClient(e.target.value)}>
                  <option value="">Todos</option>
                  {allClients.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
            </>
          )}
          <button
            onClick={() => load(sdr, true, month)}
            disabled={loading}
            title="Vuelve a leer los informes de Pulso ABM"
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm border hover:bg-black/5 transition disabled:opacity-50"
          >
            {loading ? <IconLoader2 size={15} className="animate-spin" /> : <IconRefresh size={15} />} Actualizar
          </button>
        </div>
      </header>

      {/* Fuera de la vista del SDR: carga aparte y también sirve a quien no tiene cartera */}
      {view === "dia" && <Recibido />}

      {error && (
        <div className="flex items-center gap-2 text-danger-fg text-sm p-3 rounded-lg bg-danger-bg border border-danger-bg">
          <IconAlertCircle size={16} className="shrink-0" /> {error}
        </div>
      )}

      {loading && !data && (
        <div className="flex items-center justify-center py-16 text-ink-muted gap-2">
          <IconLoader2 size={18} className="animate-spin" /> Leyendo los informes de Pulso ABM de todos los clientes (la primera vez del día puede tardar un par de minutos)…
        </div>
      )}

      {slice && ctLive?.sdr === slice.key && ctLive.errors.length > 0 && (view === "sdr" || view === "listas") && (
        <div className="text-xs text-warning-fg">No se pudo leer en vivo el status de asignación de los contactos{ctLive.errors.map(([c, e]) => ` · ${c ? `${c}: ` : ""}${e}`).join("")}. Ahí se muestra el del informe de Pulso.</div>
      )}
      {data && pastMonth && (view === "sdr" || view === "celula") && (
        <div className="flex items-center gap-2 text-sm p-3 rounded-lg bg-warning-bg text-warning-fg border border-warning-bg">
          <IconCalendarEvent size={16} className="shrink-0" />
          <span>Estás viendo el cierre de <b>{monthName}</b>: SDR con meta ese mes, su meta, reuniones (por fecha de la reunión) y llamadas de ese mes. Empresas, contactos y «Por corregir» son el estado de hoy.</span>
          <button type="button" onClick={() => changeMonth("")} className="ml-auto underline whitespace-nowrap">Volver al mes en curso</button>
        </div>
      )}

      {data && view === "celula" && <CellView data={data} onOpen={openSdr} />}
      {data && view === "facturacion" && data.me.canBill && <BillingView today={today} />}

      {data && <DataCheck data={data} />}

      {data && view === "listas" && slice && A && <ListsView key={slice.key} A={A} sdrKey={slice.key} clients={allClients} client={client} setClient={setClient} ed={ed} data={data} loading={loading} />}

      {data && view === "dia" && slice && A && <DayView key={slice.key} A={A} slice={slice} today={today} ed={ed} myself={myself} onCartera={() => setView("sdr")} />}

      {data && (view === "sdr" || view === "listas" || view === "dia") && !slice && !loading && (
        <div className="card text-sm text-ink-muted">
          {data.me.name
            ? `${data.me.name} no tiene empresas ni contactos asignados en los informes de Pulso ABM. Elige otro SDR arriba.`
            : "No identificamos tu usuario con un SDR de la Maestra. Elige un SDR arriba."}
        </div>
      )}

      {data && view === "sdr" && slice && A && (
        <div className={loading ? "opacity-50 pointer-events-none space-y-6" : "space-y-6"}>
          {/* 1. Cartera */}
          <section className="space-y-2">
            <h2 className="text-base font-semibold">1. Cartera asignada · {client || "total"}</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              <Tile label="Empresas asignadas" value={A.totals.cos} sub={`En ${A.clients.length} cliente${A.clients.length === 1 ? "" : "s"}`} />
              <Tile label="Sin gestionar" value={A.totals.unw} sub={`${pct(A.totals.unw, A.totals.cos)} en Asignada`} />
              <Tile label="Contactos asignados" value={A.totals.cts} sub={A.totals.none ? `${fmt(A.totals.none)} empresas sin contactos` : "Todas las empresas con contactos"} />
              <Tile label="Empresas con reunión" value={A.totals.withMtg} sub={`${pct(A.totals.withMtg, A.totals.cos)} de la cartera`} />
              <Tile label="Por corregir" value={A.totals.fix} sub={`${fmt(A.fixBy.est.length)} estancadas · ${fmt(A.fixBy.seg.length)} seguimientos vencidos`} alert={A.totals.fix > 0} />
            </div>
          </section>

          {!client && A.perClient.length > 0 && (
            <section className="space-y-2">
              <div className="flex flex-wrap gap-2 justify-between items-end">
                <div>
                  <h2 className="text-base font-semibold">Lo que tienes disponible por cliente</h2>
                  <p className="text-xs text-ink-muted">Un cliente por tarjeta. «Ver solo este cliente» filtra todo el dashboard.</p>
                </div>
                <div className="flex flex-wrap gap-3 text-xs text-ink-muted">
                  {GROUPS.map((g) => (
                    <span key={g} className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: GROUP_COLOR[g] }} />{CO_GROUP_LABEL[g]}</span>
                  ))}
                </div>
              </div>
              <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))" }}>
                {A.perClient.map((p) => (
                  <article key={p.client} className="card flex flex-col gap-3">
                    <div className="flex justify-between items-baseline gap-2">
                      <h3 className="text-base font-semibold">{p.client}</h3>
                      <span className="text-xs text-ink-muted">{fmt(p.cos)} empresas</span>
                    </div>
                    {p.cos === 0 && (
                      <div className="rounded-lg bg-warning-bg text-warning-fg px-2.5 py-2 text-sm">
                        Tiene meta en este cliente, pero en Pulso ABM no tiene empresas asignadas a su nombre. Revisa el panel «¿Falta una SDR o un cliente?» al final de la página: puede que en HubSpot figure con otro nombre.
                      </div>
                    )}
                    <div aria-hidden className="flex h-3 rounded-md overflow-hidden bg-black/5">
                      {GROUPS.map((g) => <div key={g} style={{ width: `${p.cos ? (100 * p.groups[g]) / p.cos : 0}%`, background: GROUP_COLOR[g] }} />)}
                    </div>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
                      {GROUPS.map((g) => (
                        <div key={g}><div className="text-xs text-ink-muted">{CO_GROUP_LABEL[g]}</div><div className="text-xl font-semibold tabular-nums">{fmt(p.groups[g])}</div></div>
                      ))}
                    </div>
                    <div className="border-t pt-2.5 flex flex-col gap-1.5 text-sm">
                      <Line l="Contactos disponibles (por gestionar)" v={`${fmt(p.stock)} de ${fmt(p.cts)}`} />
                      <Line l="Con teléfono" v={p.tel === null ? "Sin dato aún" : `${p.tel}%`} />
                      <Line l="Empresas sin contactos" v={fmt(p.none)} bad={p.none > 0} />
                      <Line l={`Llamadas de ${monthName}`} v={`${fmt(p.calls)} · ${fmt(p.conn)} conectadas (${pct(p.conn, p.calls)})`} />
                    </div>
                    <GoalBox goal={p.goal} done={p.re} pct={p.pct} expected={p.expected} pace={p.pace} monthName={monthName} pending={p.pe} />
                    <div className={`rounded-lg px-2.5 py-2 text-sm ${p.fixN ? "bg-warning-bg text-warning-fg" : "bg-success-bg text-success-fg"}`}>
                      {p.fixN ? `Por corregir: ${fmt(p.fixN)} (${fmt(p.fixEst)} estancadas, ${fmt(p.fixSeg)} seguimientos vencidos)` : "Sin pendientes por corregir"}
                    </div>
                    <button onClick={() => setClient(p.client)} className="min-h-[38px] rounded-lg border text-sm hover:bg-black/5">Ver solo este cliente</button>
                  </article>
                ))}
              </div>
            </section>
          )}
          {client && (
            <div className="flex items-center gap-2 text-sm p-2.5 rounded-lg bg-info-bg text-info-fg">
              Viendo solo <b>{client}</b>.
              <button onClick={() => setClient("")} className="underline">Ver todos los clientes</button>
            </div>
          )}

          {/* 2. Por corregir */}
          <section className="card p-0 overflow-hidden">
            <div className="px-4 pt-4 pb-3">
              <h2 className="text-base font-semibold">2. Por corregir</h2>
              <p className="text-xs text-ink-muted">Lo que tienes que gestionar o actualizar, de lo más urgente a lo menos urgente.</p>
            </div>
            <div role="tablist" aria-label="Tipo de alerta" className="flex flex-wrap gap-2 px-4 pb-3">
              {FIX_KINDS.map((k) => (
                <button key={k.id} role="tab" aria-selected={fixTab === k.id} onClick={() => setFixTab(k.id)}
                  className={`px-3 py-1.5 rounded-full text-sm border ${fixTab === k.id ? "bg-brand text-white border-brand" : "bg-white hover:bg-black/5"}`}>
                  {k.label} · <b>{fmt(A.fixBy[k.id].length)}</b>
                </button>
              ))}
            </div>
            <p className="px-4 pb-2 text-xs text-ink-muted">{FIX_KINDS.find((k) => k.id === fixTab)!.help}</p>
            <div className="overflow-auto max-h-[460px]">
              <table className="w-full text-sm">
                <thead className="text-xs text-ink-muted bg-[#FAF9FD] sticky top-0">
                  <tr><Th>Empresa / contacto</Th>{!client && <Th>Cliente</Th>}<Th>Qué pasa</Th><Th>Desde</Th><Th>Qué hacer</Th>{fixTab !== "seg" && fixTab !== "reu" && <Th>Status de la empresa</Th>}</tr>
                </thead>
                <tbody>
                  {A.fixBy[fixTab].slice(0, MAX_ROWS).map((f, i) => (
                    <tr key={`${f.coId}-${i}`} className="border-t">
                      <td className="px-3 py-2 font-medium">{f.ctHs ? <HsName name={f.who} hs={f.ctHs} client={f.client} type="contact" ed={ed} /> : <HsName name={f.who} hs={A.companies.find((x) => x.id === f.coId)?.hs} client={f.client} type="company" ed={ed} />}{f.sub && <div className="text-xs font-normal text-ink-muted">{f.sub}</div>}</td>
                      {!client && <td className="px-3 py-2">{f.client}</td>}
                      <td className="px-3 py-2">{f.what}</td>
                      <td className="px-3 py-2 whitespace-nowrap text-warning-fg font-medium">{f.since}</td>
                      <td className="px-3 py-2">{f.todo}</td>
                      {fixTab !== "seg" && fixTab !== "reu" && (() => {
                        const co = A.companies.find((x) => x.id === f.coId);
                        return <td className="px-3 py-2">{co ? <StatusCell type="company" rec={co} ed={ed} /> : "—"}</td>;
                      })()}
                    </tr>
                  ))}
                  {!A.fixBy[fixTab].length && <tr><td colSpan={5} className="px-3 py-4 text-ink-muted">Nada por corregir aquí.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>

          {/* 3. Disponibilidad */}
          <section className="card p-0 overflow-hidden">
            <div className="px-4 pt-4 pb-3">
              <h2 className="text-base font-semibold">3. Disponibilidad de datos</h2>
              <p className="text-xs text-ink-muted">¿Tienes con qué trabajar? Contactos por empresa y datos de contacto, por cliente. «Sin dato aún» = el informe de Pulso de ese cliente todavía no se sincroniza con teléfono, correo y LinkedIn (se completa en la próxima sincronización).</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-ink-muted bg-[#FAF9FD]">
                  <tr><Th>Cliente</Th><Th n>Empresas</Th><Th n>Sin contactos</Th><Th n>1 solo contacto</Th><Th n>Contactos por gestionar</Th><Th>Con teléfono</Th><Th>Con correo</Th><Th>Con LinkedIn</Th></tr>
                </thead>
                <tbody>
                  {A.perClient.map((p) => (
                    <tr key={p.client} className="border-t">
                      <td className="px-3 py-2 font-medium">{p.client}</td>
                      <Td n>{p.cos}</Td>
                      <td className={`px-3 py-2 text-right tabular-nums ${p.none ? "text-danger-fg font-medium" : ""}`}>{fmt(p.none)}</td>
                      <Td n>{p.one}</Td><Td n>{p.stock}</Td>
                      <td className="px-3 py-2"><PctBar v={p.tel} /></td>
                      <td className="px-3 py-2"><PctBar v={p.mail} /></td>
                      <td className="px-3 py-2"><PctBar v={p.li} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 4. Calidad */}
          <section className="space-y-2">
            <h2 className="text-base font-semibold">4. Calidad de la gestión</h2>
            <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))" }}>
              <div className="card space-y-2">
                <h3 className="text-sm font-semibold">Profundidad</h3>
                <p className="text-xs text-ink-muted">Empresas trabajadas ({fmt(A.quality.worked)}) según cuántos contactos gestionaste en cada una.</p>
                <Bars rows={A.quality.depth} color={(i) => ["#C2562E", "#7F77DD", "#3D2878"][i]} />
              </div>
              <div className="card space-y-2">
                <h3 className="text-sm font-semibold">Devoluciones</h3>
                <p className="text-xs text-ink-muted">Empresas devueltas a prospección (status actual). Entre paréntesis, sin ningún llamado.</p>
                {A.quality.returns.length
                  ? <Bars rows={A.quality.returns.map((r) => ({ label: r.label, n: r.n, extra: `(${fmt(r.none)})` }))} color={() => "#C2562E"} />
                  : <p className="text-sm text-ink-muted">Sin empresas devueltas.</p>}
              </div>
              <div className="card space-y-2">
                <h3 className="text-sm font-semibold">Status de los contactos</h3>
                <p className="text-xs text-ink-muted">Cómo están hoy los {fmt(A.totals.cts)} contactos asignados.</p>
                <Bars rows={A.quality.ctStatus} color={() => "#7F77DD"} />
              </div>
            </div>
          </section>

          {/* 5. Reuniones */}
          <MeetingsSection A={A} client={client} monthName={monthName} ed={ed} month={selMonth} />

          {/* 6. Detalle */}
          <section className="card space-y-3">
            <h2 className="text-base font-semibold">6. Detalle</h2>
            <div role="tablist" className="flex gap-1 border-b">
              {(["empresas", "contactos"] as const).map((t) => (
                <button key={t} role="tab" aria-selected={detTab === t} onClick={() => setDetTab(t)}
                  className={`px-3 py-2 text-sm -mb-px border-b-2 ${detTab === t ? "border-brand text-brand font-medium" : "border-transparent text-ink-muted hover:text-ink"}`}>
                  {t === "empresas" ? `Empresas (${fmt(A.companies.length)})` : `Contactos (${fmt(A.contacts.length)})`}
                </button>
              ))}
            </div>
            {detTab === "empresas"
              ? <CompaniesTable rows={A.companies} flagOf={A.flagOf} showClient={!client} onlyFix={onlyFix} setOnlyFix={setOnlyFix} ed={ed} meetings={A.meetings} />
              : <ContactsTable rows={A.contacts} showClient={!client} ed={ed} />}
          </section>

          <details className="text-xs text-ink-muted">
            <summary className="cursor-pointer">Cómo se calcula y de dónde salen los datos</summary>
            <div className="mt-2 space-y-1.5 leading-relaxed">
              <p>Se leen los informes de <b>Pulso ABM</b> de los clientes activos en la Maestra (se sincronizan con HubSpot cada día). Empresa asignada = su «SDR - &lt;cliente&gt;» es este SDR; contacto asignado = su «SDR Asignado - &lt;cliente&gt;» o, si está vacío, el SDR de su empresa; reunión = «Responsable de la reunión» de la planilla de reuniones; meta = pestaña «Asignación» de la planilla de metas (SDR × cliente × mes, cuenta las realizadas).</p>
              <p><b>Cuenta estancada</b> = empresa en «Asignada» {STALE_BUSINESS_DAYS} días hábiles o más (lunes a viernes sin feriados de Chile) desde su fecha de asignación en HubSpot; si el HubSpot del cliente no tiene «Fecha de asignación», se usa la fecha de creación de la empresa. <b>Seguimiento vencido</b> = fecha de próximo seguimiento (empresa) o próxima actividad (contacto) ya pasada. <b>Status desactualizado</b> = empresa en Asignada con contactos gestionados, o en gestión sin ninguno. Los status son los actuales de HubSpot. Por ahora no se suman actividades.</p>
              {data.sources.length > 0 && <p>Informes leídos: {data.sources.map((s) => `${s.client}${s.syncedAt ? ` (${timeCL(s.syncedAt)})` : ""}`).join(" · ")}.</p>}
              {data.missing.length > 0 && <p className="text-warning-fg">Clientes activos sin informe de Pulso ABM: {data.missing.join(", ")}.</p>}
            </div>
          </details>
        </div>
      )}
    </div>
  );
}

// ── Mis listas ────────────────────────────────────────────────────────────
// Reemplaza las listas de HubSpot (estáticas con la licencia actual): las
// empresas del SDR por etapa, con el status vigente del informe de Pulso ABM
// más los cambios hechos desde el dashboard.
function ListsView({ A, sdrKey, clients, client, setClient, ed, data, loading }: { A: NonNullable<ReturnType<typeof analyze>>; sdrKey: string; clients: string[]; client: string; setClient: (c: string) => void; ed: Editing; data: SdrDashboardResponse; loading: boolean }) {
  // Listas elegidas (se pueden combinar, como el filtro de status de HubSpot); ?lista=asignadas,en_gestion
  const [sel, setSel] = useState<CoList[]>(() => {
    // Por defecto las etapas de trabajo (como el filtro habitual de HubSpot)
    const def: CoList[] = ["asignadas", "en_gestion", "seguimiento", "nutridas"];
    if (typeof window === "undefined") return def;
    const l = (new URLSearchParams(window.location.search).get("lista") ?? "").split(",").filter((x) => CO_LISTS.some((c) => c.id === x)) as CoList[];
    return l.length ? l : def;
  });
  const toggle = (id: CoList) => setSel((p) => (p.includes(id) ? (p.length > 1 ? p.filter((x) => x !== id) : p) : CO_LISTS.map((c) => c.id).filter((x) => x === id || p.includes(x))));
  const allSel = sel.length === CO_LISTS.length;
  const list = sel.join(",");
  const [tab, setTab] = useState<"empresas" | "contactos">("empresas");
  const [onlyFix, setOnlyFix] = useState(false);
  // Lectura en vivo de HubSpot (el informe de Pulso es del último sync)
  const [live, setLive] = useState<LiveResponse | null>(null);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveErr, setLiveErr] = useState<string | null>(null);
  const loadLive = useCallback(async () => {
    setLiveLoading(true); setLiveErr(null);
    try {
      const res = await sdrFetch(`/api/sdr/dashboard/vivo?sdr=${encodeURIComponent(sdrKey)}`);
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || `Error ${res.status}`);
      setLive(j);
    } catch (e) { setLiveErr((e as Error).message); } finally { setLiveLoading(false); }
  }, [sdrKey]);
  useEffect(() => { loadLive(); }, [loadLive]);
  // Contactos en vivo de las empresas que aún no están en el informe de Pulso
  const [liveCts, setLiveCts] = useState<LiveContactsResponse | null>(null);
  const [liveCtsLoading, setLiveCtsLoading] = useState(false);

  // Empresas = informe de Pulso + lo leído en vivo (status actual, empresas
  // nuevas y fuera las que ya no son del SDR) en los clientes que respondieron
  const companies = useMemo(() => {
    if (!live) return A.companies;
    const visible = new Set(A.clients);
    const out: SdrCompany[] = [];
    const seen = new Set<string>();
    for (const co of A.companies) {
      const lc = live.clients[co.c];
      if (!lc || !lc.ok) { out.push(co); continue; }
      const r = lc.rows.find((x) => x.hs === co.hs);
      if (!r) continue;
      seen.add(`${co.c}|${co.hs}`);
      out.push(r.st === co.st ? co : { ...co, st: r.st });
    }
    for (const [c, lc] of Object.entries(live.clients)) {
      if (!lc.ok || (client ? c !== client : !visible.has(c))) continue;
      for (const r of lc.rows) if (!seen.has(`${c}|${r.hs}`)) out.push({ id: `live:${c}:${r.hs}`, hs: r.hs, c, n: r.n, st: r.st, pais: r.pais ?? "", ind: null, nct: 0, nmg: 0, msch: 0, mheld: 0, asg: "", lv: 1 });
    }
    return out;
  }, [A.companies, A.clients, live, client]);
  // Al llegar lo leído en vivo, se piden a HubSpot los contactos de las empresas «nuevas»
  const newCos = useMemo(() => {
    const m: Record<string, { hs: string; n: string; id: string }[]> = {};
    if (!live) return m;
    for (const [c, lc] of Object.entries(live.clients)) {
      if (!lc.ok) continue;
      const known = new Set(A.companies.filter((x) => x.c === c).map((x) => x.hs));
      const arr = lc.rows.filter((r) => !known.has(r.hs)).map((r) => ({ hs: r.hs, n: r.n, id: `live:${c}:${r.hs}` }));
      if (arr.length) m[c] = arr;
    }
    return m;
  }, [live, A.companies]);
  useEffect(() => {
    if (!Object.keys(newCos).length) { setLiveCts(null); return; }
    let alive = true;
    setLiveCtsLoading(true);
    sdrFetch("/api/sdr/dashboard/vivo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sdr: sdrKey, companies: newCos }) })
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || `Error ${r.status}`); if (alive) setLiveCts(j); })
      .catch((e) => { if (alive) setLiveCts({ at: new Date().toISOString(), contacts: [], errors: { "": (e as Error).message } }); })
      .finally(() => { if (alive) setLiveCtsLoading(false); });
    return () => { alive = false; };
  }, [newCos, sdrKey]);
  // Empresas nuevas con sus conteos de contactos leídos en vivo
  const companiesFull = useMemo(() => {
    if (!liveCts?.contacts.length) return companies;
    const by = new Map<string, SdrContact[]>();
    for (const k of liveCts.contacts) by.set(k.co, [...(by.get(k.co) ?? []), k]);
    return companies.map((co) => {
      const ks = co.lv ? by.get(co.id) : undefined;
      return ks ? { ...co, nct: ks.length, nmg: ks.filter((k) => !isPendingContactUi(k)).length } : co;
    });
  }, [companies, liveCts]);
  const listOf = useMemo(() => new Map(companiesFull.map((c) => [c.id, companyList(c.st)])), [companiesFull]);
  const counts = useMemo(() => {
    const m = new Map<CoList, number>();
    for (const l of listOf.values()) m.set(l, (m.get(l) ?? 0) + 1);
    return m;
  }, [listOf]);
  const byClient = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of companiesFull) if (sel.includes(listOf.get(c.id)!)) m.set(c.c, (m.get(c.c) ?? 0) + 1);
    return m;
  }, [companiesFull, listOf, sel]);
  const rows = useMemo(() => companiesFull.filter((c) => sel.includes(listOf.get(c.id)!)), [companiesFull, listOf, sel]);
  const ids = useMemo(() => new Set(rows.map((r) => r.id)), [rows]);
  const cts = useMemo(() => [...A.contacts, ...(liveCts?.contacts ?? [])].filter((k) => ids.has(k.co)), [A.contacts, liveCts, ids]);
  const liveCtsN = (liveCts?.contacts ?? []).filter((k) => ids.has(k.co)).length;
  const liveCtsErr = Object.entries(liveCts?.errors ?? {});
  const liveFail = live ? Object.entries(live.clients).filter(([c, x]) => !x.ok && (!client || c === client)) as [string, { ok: false; error: string }][] : [];
  const newN = companies.filter((c) => c.lv).length;
  // Un cambio de status hecho aquí actualiza también lo leído en vivo
  const edL: Editing = {
    ...ed,
    onSaved: (type, c, hs, st) => {
      ed.onSaved(type, c, hs, st);
      if (type === "contact") setLiveCts((l) => (l ? { ...l, contacts: l.contacts.map((k) => (k.c === c && k.hs === hs ? { ...k, st } : k)) } : l));
      if (type === "company") setLive((l) => {
        const lc = l?.clients[c];
        return l && lc?.ok ? { ...l, clients: { ...l.clients, [c]: { ok: true, rows: lc.rows.map((r) => (r.hs === hs ? { ...r, st } : r)) } } } : l;
      });
    },
  };
  const metas = CO_LISTS.filter((x) => sel.includes(x.id));
  const meta = { label: allSel ? "Todas las empresas" : metas.map((m) => m.label).join(" + "), hint: metas.length === 1 ? metas[0].hint : "" };
  // Fecha del informe más antiguo de los clientes visibles (los status vienen de ahí)
  const synced = data.sources.filter((s) => A.clients.includes(s.client) && s.syncedAt).map((s) => s.syncedAt!).sort()[0];
  return (
    <div className={loading ? "opacity-50 pointer-events-none space-y-4" : "space-y-4"}>
      <div className="flex items-center gap-2 text-xs text-ink-muted flex-wrap">
        <span>Marca o desmarca las etapas que quieres ver (el filtro de status de abajo muestra los status de las etapas marcadas).</span>
        <button type="button" onClick={() => setSel(CO_LISTS.map((c) => c.id))} className="text-brand hover:underline">Ver todas ({fmt(companies.length)})</button>
        <button type="button" onClick={() => setSel(["asignadas", "en_gestion", "seguimiento", "nutridas"])} className="text-brand hover:underline">Asignadas + en gestión + seguimiento + nutridas</button>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        {CO_LISTS.map((l) => (
          <button key={l.id} type="button" onClick={() => toggle(l.id)} title={l.hint} aria-pressed={sel.includes(l.id)}
            className={`text-left rounded-lg border p-3 transition ${sel.includes(l.id) ? "border-brand bg-brand/5 ring-1 ring-brand" : "bg-white hover:bg-black/[0.03]"}`}>
            <div className="text-xs text-ink-muted flex items-center gap-1.5"><input type="checkbox" readOnly checked={sel.includes(l.id)} className="pointer-events-none" tabIndex={-1} />{l.label}</div>
            <div className="text-2xl font-semibold tabular-nums">{fmt(counts.get(l.id) ?? 0)}</div>
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-xs text-ink-muted">Cliente:</span>
        {["", ...clients].map((c) => (
          <button key={c || "todos"} type="button" onClick={() => setClient(c)}
            className={`px-3 py-1 rounded-full text-sm border transition ${client === c ? "bg-brand text-white border-brand" : "bg-white hover:bg-black/[0.03]"}`}>
            {c || "Todos"}{c && byClient.get(c) ? <span className={`ml-1.5 tabular-nums ${client === c ? "text-white/80" : "text-ink-muted"}`}>{fmt(byClient.get(c)!)}</span> : null}
          </button>
        ))}
        <button type="button" onClick={loadLive} disabled={liveLoading} title="Vuelve a leer las empresas desde HubSpot"
          className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm border hover:bg-black/5 disabled:opacity-50">
          {liveLoading ? <IconLoader2 size={14} className="animate-spin" /> : <IconRefresh size={14} />} {liveLoading ? "Leyendo HubSpot…" : "Releer HubSpot"}
        </button>
      </div>
      {liveErr && <div className="text-sm text-warning-fg bg-warning-bg rounded-lg p-2">No se pudo leer HubSpot en vivo ({liveErr}): se muestra el informe de Pulso ABM.</div>}
      {liveCtsErr.length > 0 && <div className="text-xs text-warning-fg">No se pudieron leer los contactos en vivo{liveCtsErr.map(([c, e]) => ` · ${c ? `${c}: ` : ""}${e}`).join("")}</div>}
      {liveFail.length > 0 && <div className="text-xs text-ink-muted">{liveFail.map(([c, x]) => <div key={c}>{c}: {x.error}</div>)}</div>}
      <section className="card space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h2 className="text-base font-semibold">{meta.label} · {client || "todos los clientes"}</h2>
            <p className="text-xs text-ink-muted">{meta.hint} {live ? <>Status leído en vivo de HubSpot ({timeCL(live.at)}){newN > 0 ? `; ${fmt(newN)} empresa${newN === 1 ? "" : "s"} aún no está${newN === 1 ? "" : "n"} en el informe de Pulso: ${liveCtsLoading ? "leyendo sus contactos de HubSpot…" : `sus contactos se leyeron en vivo de HubSpot${liveCtsN ? ` (${fmt(liveCtsN)})` : " (sin contactos del cliente)"}; reuniones hasta el próximo sync`}` : ""}.</> : <>Status del informe de Pulso ABM{synced ? ` (sincronizado ${timeCL(synced)})` : ""}{liveLoading ? "; leyendo HubSpot en vivo…" : ""}.</>}</p>
          </div>
          <div role="tablist" className="flex rounded-lg border bg-white p-0.5">
            {([["empresas", `Empresas (${fmt(rows.length)})`], ["contactos", `Contactos (${fmt(cts.length)})`]] as const).map(([v, l]) => (
              <button key={v} role="tab" aria-selected={tab === v} onClick={() => setTab(v)}
                className={`px-3 py-1.5 rounded-md text-sm ${tab === v ? "bg-brand text-white" : "text-ink-muted hover:text-ink"}`}>{l}</button>
            ))}
          </div>
        </div>
        {tab === "empresas"
          ? <CompaniesTable key={list} rows={rows} flagOf={A.flagOf} showClient={!client} onlyFix={onlyFix} setOnlyFix={setOnlyFix} ed={edL} meetings={A.meetings} />
          : <ContactsTable key={list} rows={cts} showClient={!client} ed={edL} />}
      </section>
    </div>
  );
}

// ── Reuniones ─────────────────────────────────────────────────────────────
function MeetingsSection({ A, client, monthName, ed, month }: { A: NonNullable<ReturnType<typeof analyze>>; client: string; monthName: string; ed: Editing; month: string }) {
  const [dim, setDim] = useState<"sen" | "area">("sen");
  const [openCl, setOpenCl] = useState<string | null>(null);
  const m = A.mtg;
  const occurred = m.re + m.ns;
  return (
    <section className="space-y-2">
      <h2 className="text-base font-semibold">5. Reuniones · {monthName}</h2>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <Tile label="Agendadas" value={m.ag} sub="Por fecha de agendamiento" />
        <Tile label="Realizadas" value={m.re} sub="Por fecha de reunión" tone="ok" />
        <Tile label="No-show" value={m.ns} sub={`${pct(m.ns, occurred)} de las ocurridas`} tone={m.ns ? "bad" : undefined} />
        <Tile label="Pendientes" value={m.pe} sub={m.pePast ? `${fmt(m.pePast)} con fecha pasada` : "Por realizarse"} tone={m.pePast ? "warn" : undefined} />
        <div className={`card py-3 ${PACE[A.goal.pace].tile}`}>
          <div className="text-xs text-ink-muted">Cumplimiento de la meta</div>
          <div className={`text-2xl font-semibold tabular-nums ${PACE[A.goal.pace].fg}`}>{A.goal.pct === null ? "—" : `${A.goal.pct}%`}</div>
          <div className="text-xs text-ink-muted">{A.goal.total ? `${fmt(A.goal.done)} de ${fmt(A.goal.total)} · esperado a la fecha ${fmtDec(A.goal.expected)}` : "Sin meta cargada este mes"}</div>
        </div>
      </div>
      <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))" }}>
        <div className="card p-0 overflow-hidden" style={{ gridColumn: "1 / -1" }}>
          <h3 className="text-sm font-semibold px-4 pt-3.5 pb-2">Meta y reuniones por cliente</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-ink-muted bg-[#FAF9FD]">
                <tr><Th>Cliente</Th><Th n>Meta</Th><Th n>Realizadas</Th><Th n>Cumplimiento</Th><Th n>Esperado a la fecha</Th><Th>Ritmo</Th><Th n>Agendadas</Th><Th n>No-show</Th><Th n>Pendientes</Th>{ed.canBill && <Th n>Comisionables</Th>}</tr>
              </thead>
              <tbody>
                {A.perClient.map((p) => (
                  <Fragment key={p.client}>
                  <tr className="border-t">
                    <td className="px-3 py-2 font-medium">
                      <button type="button" onClick={() => setOpenCl(openCl === p.client ? null : p.client)} aria-expanded={openCl === p.client} className="inline-flex items-center gap-1 hover:text-brand text-left">
                        {openCl === p.client ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}{p.client}
                      </button>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{p.goal ?? "—"}</td><Td n>{p.re}</Td>
                    <td className={`px-3 py-2 text-right tabular-nums font-semibold ${PACE[p.pace].fg}`}>{p.pct === null ? "—" : `${p.pct}%`}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{p.expected === null ? "—" : fmtDec(p.expected)}</td>
                    <td className="px-3 py-2"><PaceBadge pace={p.pace} /></td>
                    <Td n>{p.ag}</Td><Td n>{p.ns}</Td><Td n>{p.pe}</Td>{ed.canBill && <Td n>{p.fc}</Td>}
                  </tr>
                  {openCl === p.client && (
                    <tr className="bg-[#FAF9FD]">
                      <td colSpan={10} className="px-4 py-3">
                        <div className="text-xs font-medium text-ink-muted mb-2">Reuniones de {p.client} con fecha en {monthName} (planilla de reuniones)</div>
                        <MeetingsTable ms={A.meetings.filter((m) => m.c === p.client && m.f.startsWith(month)).sort((x, y) => x.f.localeCompare(y.f))} ed={ed} showCompany hideNotes />
                      </td>
                    </tr>
                  )}
                  </Fragment>
                ))}
                {A.goal.total && A.perClient.length > 1 && (
                  <tr className="border-t bg-[#FAF9FD] font-semibold">
                    <td className="px-3 py-2">Total</td><Td n>{A.goal.total}</Td><Td n>{A.goal.done}</Td>
                    <td className={`px-3 py-2 text-right tabular-nums ${PACE[A.goal.pace].fg}`}>{A.goal.pct}%</td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmtDec(A.goal.expected)}</td>
                    <td className="px-3 py-2"><PaceBadge pace={A.goal.pace} /></td>
                    <Td n>{A.mtg.ag}</Td><Td n>{A.mtg.ns}</Td><Td n>{A.mtg.pe}</Td>{ed.canBill && <Td n>{A.mtg.fc}</Td>}
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="px-4 py-2 text-xs text-ink-muted">Meta del SDR en cada cliente (pestaña «Asignación»). Cumplimiento = realizadas ÷ meta. Esperado a la fecha = meta × días hábiles transcurridos ÷ días hábiles del mes (hoy: {A.goal.elapsed} de {A.goal.days}). Ritmo: al día si las realizadas alcanzan lo esperado, en riesgo desde el 70%, atrasado bajo eso.</p>
        </div>
        <div className="card p-0 overflow-hidden" style={{ gridColumn: "1 / -1" }}>
          <h3 className="text-sm font-semibold px-4 pt-3.5 pb-1">Llamadas y conversión por cliente · {monthName}</h3>
          <p className="px-4 pb-2 text-xs text-ink-muted">Llamadas del mes registradas en HubSpot en las empresas y contactos de la cartera (Pulso ABM); conectada = «Resultado de la llamada» Conectada. Contactos gestionados = status distinto de por gestionar (hoy).</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-ink-muted bg-[#FAF9FD]">
                <tr><Th>Cliente</Th><Th n>Llamadas</Th><Th n>Conectadas</Th><Th n>% conexión</Th><Th n>Contactos llamados</Th><Th n>Contactos gestionados</Th><Th n>Reuniones agendadas</Th><Th n>Conectadas → reunión</Th><Th n>Gestionados → reunión</Th></tr>
              </thead>
              <tbody>
                {[...A.perClient.map((p) => ({ k: p.client, ...p, total: false })), ...(A.perClient.length > 1 ? [{ k: "Total", client: "Total", ...A.funnel, total: true }] : [])].map((p) => (
                  <tr key={p.k} className={`border-t ${p.total ? "bg-[#FAF9FD] font-semibold" : ""}`}>
                    <td className="px-3 py-2 font-medium">{p.client}</td>
                    <Td n>{p.calls}</Td><Td n>{p.conn}</Td>
                    <td className="px-3 py-2 text-right tabular-nums">{pct(p.conn, p.calls)}</td>
                    <Td n>{p.ctsCalled}</Td><Td n>{p.managed}</Td><Td n>{p.ag}</Td>
                    <td className="px-3 py-2 text-right tabular-nums">{pct(p.ag, p.conn)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{pct(p.ag, p.managed)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="card space-y-2">
          <div className="flex justify-between items-center gap-2 flex-wrap">
            <h3 className="text-sm font-semibold">Qué perfiles convierten</h3>
            <select aria-label="Agrupar por" className="input py-1 text-sm" value={dim} onChange={(e) => setDim(e.target.value as "sen" | "area")}>
              <option value="sen">Por seniority</option><option value="area">Por área</option>
            </select>
          </div>
          <p className="text-xs text-ink-muted">{fmt(A.profile.n)} reuniones agendadas en los últimos 90 días{client ? ` en ${client}` : ""}, según el contacto.</p>
          {A.profile[dim].length ? <Bars rows={A.profile[dim]} color={() => "#0F6E56"} /> : <p className="text-sm text-ink-muted">Sin reuniones en los últimos 90 días.</p>}
        </div>
      </div>
    </section>
  );
}

// ── Vista de la líder ─────────────────────────────────────────────────────
function CellView({ data, onOpen }: { data: SdrDashboardResponse; onOpen: (key: string) => void }) {
  const meCell = data.index.find((r) => r.key === data.me.key)?.cell ?? null;
  const prog = monthProgress(monthRef(data.today, data.month));
  const [cell, setCell] = useState<string>(meCell && data.cells.includes(meCell) ? meCell : "");
  const [sort, toggle] = useSort({ k: "est", dir: -1 });
  const rows = data.index.filter((r) => r.key !== "sin-sdr" && (!cell || r.cell === cell));
  const S = (k: keyof SdrIndexRow["summary"]) => rows.reduce((s, r) => s + (r.summary[k] as number), 0);
  const cols: { k: string; l: string; get: (r: SdrIndexRow) => number | string; hot?: boolean }[] = [
    { k: "name", l: "SDR", get: (r) => r.name },
    { k: "goal", l: "Meta del mes", get: (r) => r.summary.goal ?? 0 },
    { k: "re", l: "Realizadas", get: (r) => r.summary.re },
    { k: "gpct", l: "Cumplimiento", get: (r) => (r.summary.goal ? Math.round((100 * (r.summary.goalDone ?? 0)) / r.summary.goal) : -1) },
    { k: "cos", l: "Asignadas", get: (r) => r.summary.cos },
    { k: "unw", l: "Sin gestionar", get: (r) => r.summary.unw },
    { k: "est", l: "Estancadas", get: (r) => r.summary.est, hot: true },
    { k: "seg", l: "Seguim. vencidos", get: (r) => r.summary.seg, hot: true },
    { k: "sta", l: "Status desactualizado", get: (r) => r.summary.sta, hot: true },
    { k: "reu", l: "Reun. por actualizar", get: (r) => r.summary.reu + r.summary.hs, hot: true },
    { k: "ag", l: "Agendadas", get: (r) => r.summary.ag },

    { k: "pctm", l: "% emp. con reunión", get: (r) => (r.summary.cos ? Math.round((100 * r.summary.withMtg) / r.summary.cos) : 0) },
  ];
  const avg = (c: (typeof cols)[number]) => rows.length ? rows.reduce((s, r) => s + Number(c.get(r)), 0) / rows.length : 0;
  const sorted = sortRows(rows, sort, (r, k) => cols.find((c) => c.k === k)!.get(r));
  const oldest = rows.flatMap((r) => r.summary.oldest.map((o) => ({ ...o, sdr: r.name, key: r.key }))).sort((a, b) => b.d - a.d).slice(0, 10);
  const byClient = new Map<string, { cos: number; none: number; stock: number; telN: number; telD: number }>();
  for (const r of rows) for (const p of r.summary.perClient) {
    const x = byClient.get(p.c) ?? { cos: 0, none: 0, stock: 0, telN: 0, telD: 0 };
    x.cos += p.cos; x.none += p.none; x.stock += p.stock; x.telN += p.telN; x.telD += p.telD;
    byClient.set(p.c, x);
  }
  const clients = [...byClient.entries()].sort((a, b) => b[1].cos - a[1].cos);

  return (
    <div className="space-y-6">
      <div className="flex items-end gap-2 flex-wrap">
        <label className="flex flex-col gap-1 text-xs text-ink-muted">
          Célula
          <select className="input min-w-[220px]" value={cell} onChange={(e) => setCell(e.target.value)}>
            <option value="">Todas las células</option>
            {data.cells.map((c) => <option key={c} value={c}>Célula de {c}</option>)}
          </select>
        </label>
        <span className="text-sm text-ink-muted pb-2">{fmt(rows.length)} SDR</span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <Tile label="Empresas asignadas" value={S("cos")} sub={`${fmt(rows.length)} SDR`} />
        <Tile label="Cuentas estancadas" value={S("est")} sub={`${STALE_BUSINESS_DAYS}+ días hábiles en Asignada`} alert={S("est") > 0} />
        <Tile label="Seguimientos vencidos" value={S("seg")} sub="Empresas y contactos" />
        <Tile label="Reuniones del mes" value={S("ag")} sub={`${fmt(S("re"))} realizadas · ${fmt(S("ns"))} no-show · ${pct(S("withMtg"), S("cos"))} de las empresas con reunión`} />
        {(() => {
          const g = goalStatus(S("goal") || null, S("goalDone"), prog.share);
          return (
            <div className="card py-3">
              <div className="text-xs text-ink-muted">Cumplimiento de la meta</div>
              <div className={`text-2xl font-semibold tabular-nums ${PACE[g.pace].fg}`}>{g.pct === null ? "—" : `${g.pct}%`}</div>
              <div className="text-xs text-ink-muted">{S("goal") ? `${fmt(S("goalDone"))} de ${fmt(S("goal"))} · esperado a la fecha ${fmtDec(g.expected)}` : "Sin metas cargadas"}</div>
            </div>
          );
        })()}
      </div>
      <section className="card p-0 overflow-hidden">
        <div className="px-4 pt-4 pb-3">
          <h2 className="text-base font-semibold">Ranking de la célula</h2>
          <p className="text-xs text-ink-muted">Clic en una columna para ordenar; clic en un SDR abre su dashboard. En rojo, lo que está sobre el promedio.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-ink-muted bg-[#FAF9FD]">
              <tr>{cols.map((c) => <Th key={c.k} n={c.k !== "name"} onClick={() => toggle(c.k)} active={sort.k === c.k} dir={sort.dir}>{c.l}</Th>)}</tr>
            </thead>
            <tbody>
              {sorted.map((r) => (
                <tr key={r.key} className="border-t hover:bg-black/[0.02]">
                  {cols.map((c) => {
                    const v = c.get(r);
                    if (c.k === "name") return <td key={c.k} className="px-3 py-2"><button onClick={() => onOpen(r.key)} className="font-medium text-brand hover:underline text-left whitespace-nowrap">{r.name}</button></td>;
                    const hot = c.hot && Number(v) > avg(c);
                    if (c.k === "gpct") {
                      const g = goalStatus(r.summary.goal || null, r.summary.goalDone ?? 0, prog.share);
                      return <td key={c.k} className={`px-3 py-2 text-right tabular-nums font-semibold ${PACE[g.pace].fg}`}>{g.pct === null ? "—" : `${g.pct}%`}</td>;
                    }
                    return <td key={c.k} className={`px-3 py-2 text-right tabular-nums ${hot ? "text-danger-fg font-semibold" : ""}`}>{c.k === "pctm" ? `${v}%` : fmt(Number(v))}</td>;
                  })}
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={cols.length} className="px-3 py-4 text-ink-muted">Sin SDR en esta célula.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))" }}>
        <section className="card p-0 overflow-hidden">
          <h2 className="text-sm font-semibold px-4 pt-3.5 pb-2">Cuentas estancadas más antiguas</h2>
          <table className="w-full text-sm">
            <thead className="text-xs text-ink-muted bg-[#FAF9FD]"><tr><Th>Empresa</Th><Th>SDR</Th><Th>Cliente</Th><Th n>Días hábiles</Th></tr></thead>
            <tbody>
              {oldest.map((o, i) => (
                <tr key={i} className="border-t"><td className="px-3 py-2 font-medium">{o.n}</td><td className="px-3 py-2"><button onClick={() => onOpen(o.key)} className="text-brand hover:underline">{o.sdr}</button></td><td className="px-3 py-2">{o.c}</td><td className="px-3 py-2 text-right text-warning-fg font-semibold">{o.d}</td></tr>
              ))}
              {!oldest.length && <tr><td colSpan={4} className="px-3 py-4 text-ink-muted">Sin cuentas estancadas.</td></tr>}
            </tbody>
          </table>
        </section>
        <section className="card p-0 overflow-hidden">
          <h2 className="text-sm font-semibold px-4 pt-3.5 pb-2">Disponibilidad por cliente</h2>
          <table className="w-full text-sm">
            <thead className="text-xs text-ink-muted bg-[#FAF9FD]"><tr><Th>Cliente</Th><Th n>Empresas</Th><Th n>Sin contactos</Th><Th n>Contactos por gestionar</Th><Th n>Con teléfono</Th></tr></thead>
            <tbody>
              {clients.map(([c, x]) => (
                <tr key={c} className="border-t"><td className="px-3 py-2 font-medium">{c}</td><Td n>{x.cos}</Td><Td n>{x.none}</Td><Td n>{x.stock}</Td><td className="px-3 py-2 text-right">{x.telD ? pct(x.telN, x.telD) : "Sin dato aún"}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}

// ── Diagnóstico: por qué falta una SDR o un cliente ─────────────────────
function DataCheck({ data }: { data: SdrDashboardResponse }) {
  const un = data.unmatched ?? [];
  const n = un.length + data.missing.length + (data.notActive?.length ?? 0);
  if (!n) return null;
  return (
    <details className="card text-sm">
      <summary className="cursor-pointer font-medium">¿Falta una SDR o un cliente? Revisa los datos que no calzan ({fmt(n)})</summary>
      <div className="mt-3 space-y-4">
        {data.missing.length > 0 && (
          <p><b>Clientes activos sin informe de Pulso ABM</b> (hay que sincronizarlos en Pulso): {data.missing.join(", ")}.</p>
        )}
        {(data.notActive?.length ?? 0) > 0 && (
          <p><b>Clientes con informe de Pulso pero sin Status Cliente = Activo en la Maestra</b> (no entran al dashboard): {data.notActive!.join(", ")}.</p>
        )}
        {un.length > 0 && (
          <div>
            <p className="mb-2"><b>SDR de HubSpot que no quedan en una SDR activa.</b> Sus empresas y contactos no aparecen en el dashboard de nadie. Se corrige poniendo en HubSpot el nombre de la SDR como está en la Maestra, o avisando para agregar el apodo.</p>
            <div className="overflow-auto max-h-[420px] border rounded-lg">
              <table className="w-full text-sm">
                <thead className="text-xs text-ink-muted bg-[#FAF9FD] sticky top-0">
                  <tr><Th>Cliente</Th><Th>Valor en HubSpot</Th><Th>Se interpreta como</Th><Th>Motivo</Th><Th n>Empresas</Th><Th n>Contactos</Th></tr>
                </thead>
                <tbody>
                  {un.map((u, i) => (
                    <tr key={i} className="border-t">
                      <td className="px-3 py-2">{u.client}</td><td className="px-3 py-2 font-medium">{u.raw}</td><td className="px-3 py-2">{u.name}</td>
                      <td className="px-3 py-2 text-warning-fg">{u.why}</td><Td n>{u.companies}</Td><Td n>{u.contacts}</Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </details>
  );
}

// ── Meta del mes ──────────────────────────────────────────────────────────
const fmtDec = (n: number | null) => (n === null ? "—" : n.toLocaleString("es-CL", { maximumFractionDigits: 1 }));
const PACE: Record<Pace, { label: string; fg: string; badge: string; bar: string; tile: string }> = {
  ok: { label: "Al día", fg: "text-success-fg", badge: "bg-success-bg text-success-fg", bar: "#0F6E56", tile: "" },
  risk: { label: "En riesgo", fg: "text-warning-fg", badge: "bg-warning-bg text-warning-fg", bar: "#D39B1F", tile: "" },
  late: { label: "Atrasado", fg: "text-danger-fg", badge: "bg-danger-bg text-danger-fg", bar: "#C2562E", tile: "" },
  none: { label: "Sin meta", fg: "", badge: "bg-black/5 text-ink-muted", bar: "#B9B4CC", tile: "" },
};
function PaceBadge({ pace }: { pace: Pace }) {
  return <span className={`inline-block px-2 py-0.5 rounded-full text-xs whitespace-nowrap ${PACE[pace].badge}`}>{PACE[pace].label}</span>;
}
// Meta del SDR en un cliente: barra de realizadas vs meta con la marca de lo esperado a la fecha
function GoalBox({ goal, done, pct: p, expected, pace, monthName, pending }: { goal: number | null; done: number; pct: number | null; expected: number | null; pace: Pace; monthName: string; pending: number }) {
  if (!goal) {
    return (
      <div className="rounded-lg border border-dashed px-2.5 py-2 text-sm text-ink-muted">
        Sin meta cargada para {monthName} · {fmt(done)} realizada{done === 1 ? "" : "s"}
      </div>
    );
  }
  const w = Math.min(100, (100 * done) / goal);
  const mark = expected === null ? 0 : Math.min(100, (100 * expected) / goal);
  return (
    <div className="rounded-lg bg-[#FAF9FD] border px-2.5 py-2 flex flex-col gap-1.5 text-sm">
      <div className="flex justify-between items-center gap-2">
        <span className="font-medium">Meta de {monthName}</span>
        <PaceBadge pace={pace} />
      </div>
      <div className="flex items-baseline gap-2">
        <span className={`text-2xl font-semibold tabular-nums ${PACE[pace].fg}`}>{p}%</span>
        <span className="text-ink-muted">{fmt(done)} de {fmt(goal)} realizadas</span>
      </div>
      <div className="relative h-2.5 rounded bg-black/10" aria-hidden>
        <div className="h-full rounded" style={{ width: `${w}%`, background: PACE[pace].bar }} />
        <div className="absolute -top-1 h-[18px] w-0.5 bg-ink" style={{ left: `calc(${mark}% - 1px)` }} title="Esperado a la fecha" />
      </div>
      <div className="flex justify-between text-xs text-ink-muted">
        <span>Esperado a la fecha: <b className="text-ink">{fmtDec(expected)}</b></span>
        <span>{pending ? `${fmt(pending)} por realizar` : `Faltan ${fmt(Math.max(0, goal - done))}`}</span>
      </div>
    </div>
  );
}

// ── Piezas ────────────────────────────────────────────────────────────────
function Tile({ label, value, sub, alert, tone }: { label: string; value: number; sub?: string; alert?: boolean; tone?: "ok" | "bad" | "warn" }) {
  const color = alert || tone === "warn" ? "text-warning-fg" : tone === "ok" ? "text-success-fg" : tone === "bad" ? "text-danger-fg" : "";
  return (
    <div className={`card py-3 ${alert ? "!bg-warning-bg/50 !border-warning-fg/30" : ""}`}>
      <div className="text-xs text-ink-muted">{label}</div>
      <div className={`text-2xl font-semibold tabular-nums ${color}`}>{fmt(value)}</div>
      {sub && <div className="text-xs text-ink-muted">{sub}</div>}
    </div>
  );
}
function Line({ l, v, bad }: { l: string; v: string; bad?: boolean }) {
  return <div className="flex justify-between gap-2"><span className="text-ink-muted">{l}</span><b className={bad ? "text-danger-fg" : ""}>{v}</b></div>;
}
function Bars({ rows, color }: { rows: { label: string; n: number; extra?: string }[]; color: (i: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div className="space-y-1.5">
      {rows.map((r, i) => (
        <div key={r.label} className="grid items-center gap-2 text-sm" style={{ gridTemplateColumns: "minmax(110px, 40%) 1fr auto" }}>
          <span className="truncate" title={r.label}>{r.label}</span>
          <div className="h-2.5 rounded bg-black/5 overflow-hidden"><div className="h-full rounded" style={{ width: `${(100 * r.n) / max}%`, background: color(i) }} /></div>
          <span className="text-right tabular-nums">{fmt(r.n)}{r.extra && <span className="text-danger-fg"> {r.extra}</span>}</span>
        </div>
      ))}
    </div>
  );
}
function PctBar({ v }: { v: number | null }) {
  if (v === null) return <span className="text-xs text-ink-subtle">Sin dato aún</span>;
  return (
    <div className="flex items-center gap-2 min-w-[110px]">
      <div className="flex-1 h-2 rounded bg-black/5 overflow-hidden"><div className="h-full bg-brand" style={{ width: `${v}%` }} /></div>
      <span className="tabular-nums w-9 text-right">{v}%</span>
    </div>
  );
}
function Th({ children, n, onClick, active, dir }: { children: React.ReactNode; n?: boolean; onClick?: () => void; active?: boolean; dir?: number }) {
  return (
    <th onClick={onClick} className={`px-3 py-2 font-medium whitespace-nowrap ${n ? "text-right" : "text-left"} ${onClick ? "cursor-pointer select-none hover:text-ink" : ""} ${active ? "text-ink" : ""}`}>
      {children}{active ? (dir === 1 ? " ▲" : " ▼") : ""}
    </th>
  );
}
function Td({ children, n }: { children: React.ReactNode; n?: boolean }) {
  return <td className={`px-3 py-2 ${n ? "text-right tabular-nums" : ""}`}>{typeof children === "number" ? fmt(children) : children}</td>;
}
// ── Cambiar status en HubSpot ─────────────────────────────────────────────
type Editing = {
  can: boolean;
  canBill: boolean;
  fcReady: boolean;
  onFc: (id: string, value: boolean) => void;
  accts: SdrSlice["accts"];
  onSaved: (type: "company" | "contact", client: string, hs: string, st: string) => void;
};
type StatusOpts = { writable: boolean; reason: string | null; company: { label: string; options: { value: string; label: string }[] } | null; contact: { label: string; options: { value: string; label: string }[] } | null };
const optsCache = new Map<string, Promise<StatusOpts>>();
function loadOpts(id: string, sub: string | null): Promise<StatusOpts> {
  const k = `${id}|${sub ?? ""}`;
  if (!optsCache.has(k)) {
    const qs = new URLSearchParams({ client_id: id, ...(sub ? { sub } : {}) });
    optsCache.set(k, sdrFetch(`/api/sdr/dashboard/status?${qs}`).then(async (r) => {
      const j = await r.json();
      if (!r.ok) { optsCache.delete(k); throw new Error(j.error || `Error ${r.status}`); }
      return j as StatusOpts;
    }));
  }
  return optsCache.get(k)!;
}
// Reuniones (planilla) con su comentario y la marca «Reunión comisionable»
// hideNotes: sin la columna Comentario (Meta y reuniones por cliente, pedido de BullsEye dic-2026)
function MeetingsTable({ ms, ed, showCompany, hideNotes }: { ms: SdrMeeting[]; ed: Editing; showCompany?: boolean; hideNotes?: boolean }) {
  if (!ms.length) return <p className="text-sm text-ink-muted">Sin reuniones.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm bg-white border rounded-lg">
        <thead className="text-xs text-ink-muted"><tr><Th>Fecha</Th><Th>Agendada el</Th>{showCompany && <Th>Empresa</Th>}<Th>Contacto</Th><Th>Estado</Th><Th>Origen</Th><Th>Oportunidad</Th>{!hideNotes && <Th>Comentario</Th>}{ed.canBill && <Th>Comisionable</Th>}</tr></thead>
        <tbody>
          {ms.map((m, i) => (
            <tr key={m.id ?? i} className="border-t align-top">
              <td className="px-3 py-2 whitespace-nowrap">{fmtDay(m.f)}{m.hora ? ` · ${m.hora}` : ""}</td>
              <td className="px-3 py-2 whitespace-nowrap">{fmtDay(m.ag)}</td>
              {showCompany && <td className="px-3 py-2">{m.con || "—"}</td>}
              <td className="px-3 py-2">{m.ctn || "—"}{m.cargo && <div className="text-xs text-ink-muted">{m.cargo}</div>}</td>
              <td className="px-3 py-2"><Pill st={m.st === "Realizada" ? "Reunión realizada" : m.st} /></td>
              <td className="px-3 py-2">{m.org || "—"}</td>
              <td className="px-3 py-2">{m.opp || "—"}</td>
              {!hideNotes && <td className="px-3 py-2 max-w-[340px] whitespace-pre-line">{m.nt || <span className="text-ink-subtle">Sin comentario</span>}</td>}
              {ed.canBill && <td className="px-3 py-2"><FacturarBox m={m} ed={ed} /></td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function FacturarBox({ m, ed }: { m: SdrMeeting; ed: Editing }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!m.id) return <span className="text-ink-subtle">—</span>;
  if (!ed.fcReady) return <span className="text-xs text-ink-subtle" title="No se pudieron leer las marcas">No disponible</span>;
  const toggle = async (value: boolean) => {
    setBusy(true); setErr(null);
    try {
      const res = await sdrFetch("/api/sdr/dashboard/facturar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: m.id, value }) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || `Error ${res.status}`);
      ed.onFc(m.id!, value);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <span className="inline-flex flex-col gap-0.5">
      <label className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <input type="checkbox" checked={!!m.fc} disabled={busy} onChange={(e) => toggle(e.target.checked)} />
        {busy ? <IconLoader2 size={12} className="animate-spin" /> : m.fc ? "Sí" : "No"}
      </label>
      {err && <span className="text-xs text-danger-fg max-w-[200px]">{err}</span>}
    </span>
  );
}

// ── Vista Comisionables: reuniones del mes marcadas «Reunión comisionable», por cliente ──
type BillRow = { id: string; cliente: string; fecha: string; hora: string; empresa: string; contacto: string; cargo: string; sdr: string; realizado: string; oportunidad: string; origen: string; facturar: boolean; by: string | null; at: string | null };
// Quién valida las reuniones comisionables (lista editable por quienes ya están)
function ComisionableEditors() {
  const [data, setData] = useState<{ fixed: string[]; editable: string[] } | null>(null);
  const [add, setAdd] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    sdrFetch("/api/sdr/dashboard/comisionables-editores").then(async (r) => {
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      setData(j);
    }).catch((e) => setErr((e as Error).message));
  }, []);
  const save = async (emails: string[]) => {
    setBusy(true); setErr(null);
    try {
      const r = await sdrFetch("/api/sdr/dashboard/comisionables-editores", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ emails }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      setData(j); setAdd("");
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const addOne = () => {
    const e = add.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) { setErr("Escribe un correo válido."); return; }
    if (data && ![...data.fixed, ...data.editable].includes(e)) save([...data.editable, e]); else setAdd("");
  };
  return (
    <section className="card space-y-3">
      <div>
        <h2 className="text-base font-semibold">Quién valida las reuniones comisionables</h2>
        <p className="text-xs text-ink-muted">Estas personas ven la pestaña Comisionables y pueden marcar reuniones. Las líderes de célula e Ingri están siempre. Suma aquí a los KAM nuevos.</p>
      </div>
      {!data && !err && <span className="text-sm text-ink-muted inline-flex items-center gap-1"><IconLoader2 size={14} className="animate-spin" /> Cargando…</span>}
      {data && (
        <div className="flex flex-wrap gap-2">
          {data.fixed.map((e) => <span key={e} className="inline-flex items-center px-2.5 py-1 rounded-full text-xs bg-brand/10 text-brand" title="Siempre incluida">{e}</span>)}
          {data.editable.map((e) => (
            <span key={e} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs bg-black/5">
              {e}
              <button type="button" aria-label={`Quitar ${e}`} disabled={busy} onClick={() => save(data.editable.filter((x) => x !== e))} className="text-ink-muted hover:text-danger-fg">×</button>
            </span>
          ))}
        </div>
      )}
      {data && (
        <div className="flex items-center gap-2 flex-wrap">
          <input className="input min-w-[260px]" type="email" placeholder="correo@bullseye-abm.com" aria-label="Correo a agregar" value={add} onChange={(e) => setAdd(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addOne(); }} disabled={busy} />
          <button type="button" onClick={addOne} disabled={busy || !add.trim()} className="px-3 py-2 rounded-lg text-sm border hover:bg-black/5 disabled:opacity-50">{busy ? "Guardando…" : "Agregar"}</button>
        </div>
      )}
      {err && <p className="text-sm text-danger-fg">{err}</p>}
    </section>
  );
}

function BillingView({ today }: { today: string }) {
  const months = useMemo(() => {
    const out: string[] = [];
    const d = new Date(`${today.slice(0, 7)}-01T12:00:00Z`);
    for (let i = 0; i < 6; i++) { out.push(d.toISOString().slice(0, 7)); d.setUTCMonth(d.getUTCMonth() - 1); }
    return out;
  }, [today]);
  const [month, setMonth] = useState(months[0]);
  const [rows, setRows] = useState<BillRow[] | null>(null);
  const [ready, setReady] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [cl, setCl] = useState("");
  const [onlyMarked, setOnlyMarked] = useState(true);
  useEffect(() => {
    setRows(null); setErr(null);
    sdrFetch(`/api/sdr/dashboard/facturacion?month=${month}`).then(async (r) => {
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      setRows(j.rows); setReady(j.ready);
    }).catch((e) => setErr((e as Error).message));
  }, [month]);
  const label = (m: string) => `${MONTHS_L[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
  const all = rows ?? [];
  const byClient = new Map<string, { total: number; realizadas: number; marcadas: number }>();
  for (const r of all) {
    const x = byClient.get(r.cliente) ?? { total: 0, realizadas: 0, marcadas: 0 };
    x.total++; if (norm(r.realizado) === "si") x.realizadas++; if (r.facturar) x.marcadas++;
    byClient.set(r.cliente, x);
  }
  const clients = [...byClient.entries()].sort((a, b) => b[1].marcadas - a[1].marcadas || a[0].localeCompare(b[0]));
  const list = all.filter((r) => (!cl || r.cliente === cl) && (!onlyMarked || r.facturar));
  const atCL = (iso: string | null) => (iso ? new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso)) : "—");
  return (
    <div className="space-y-4">
      <div className="flex items-end gap-2 flex-wrap">
        <label className="flex flex-col gap-1 text-xs text-ink-muted">Mes (fecha de la reunión)
          <select className="input" value={month} onChange={(e) => setMonth(e.target.value)}>{months.map((m) => <option key={m} value={m}>{label(m)}</option>)}</select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-ink-muted">Cliente
          <select className="input min-w-[180px]" value={cl} onChange={(e) => setCl(e.target.value)}><option value="">Todos</option>{clients.map(([c]) => <option key={c} value={c}>{c}</option>)}</select>
        </label>
        <label className="flex items-center gap-1.5 text-sm text-ink-muted pb-2"><input type="checkbox" checked={onlyMarked} onChange={(e) => setOnlyMarked(e.target.checked)} /> Solo las marcadas comisionables</label>
      </div>
      {err && <div className="text-sm p-3 rounded-lg bg-danger-bg text-danger-fg">{err}</div>}
      {!rows && !err && <div className="flex items-center gap-2 text-ink-muted text-sm py-8 justify-center"><IconLoader2 size={16} className="animate-spin" /> Cargando reuniones…</div>}
      {rows && (
        <>
          <section className="card p-0 overflow-hidden">
            <h2 className="text-base font-semibold px-4 pt-4 pb-2">Por cliente · {label(month)}</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-ink-muted bg-[#FAF9FD]"><tr><Th>Cliente</Th><Th n>Reuniones del mes</Th><Th n>Realizadas</Th><Th n>Comisionables</Th></tr></thead>
                <tbody>
                  {clients.map(([c, x]) => (
                    <tr key={c} className="border-t hover:bg-black/[0.02] cursor-pointer" onClick={() => setCl(cl === c ? "" : c)}>
                      <td className="px-3 py-2 font-medium">{c}</td><Td n>{x.total}</Td><Td n>{x.realizadas}</Td>
                      <td className="px-3 py-2 text-right tabular-nums font-semibold text-brand">{fmt(x.marcadas)}</td>
                    </tr>
                  ))}
                  {!clients.length && <tr><td colSpan={4} className="px-3 py-4 text-ink-muted">Sin reuniones en el mes.</td></tr>}
                  {clients.length > 1 && (
                    <tr className="border-t bg-[#FAF9FD] font-semibold"><td className="px-3 py-2">Total</td><Td n>{all.length}</Td><Td n>{all.filter((r) => norm(r.realizado) === "si").length}</Td><Td n>{all.filter((r) => r.facturar).length}</Td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
          <section className="card p-0 overflow-hidden">
            <h2 className="text-base font-semibold px-4 pt-4 pb-2">Trazabilidad{cl ? ` · ${cl}` : ""} ({fmt(list.length)})</h2>
            <div className="overflow-auto max-h-[600px]">
              <table className="w-full text-sm">
                <thead className="text-xs text-ink-muted bg-[#FAF9FD] sticky top-0"><tr><Th>Fecha</Th><Th>Cliente</Th><Th>Empresa</Th><Th>Contacto</Th><Th>SDR</Th><Th>Realizado</Th><Th>Oportunidad</Th><Th>Comisionable</Th><Th>Marcada por</Th><Th>El</Th></tr></thead>
                <tbody>
                  {list.map((r) => (
                    <tr key={r.id} className="border-t align-top">
                      <td className="px-3 py-2 whitespace-nowrap">{fmtDay(r.fecha)}{r.hora ? ` · ${r.hora}` : ""}</td>
                      <td className="px-3 py-2">{r.cliente}</td>
                      <td className="px-3 py-2 font-medium">{r.empresa || "—"}</td>
                      <td className="px-3 py-2">{r.contacto || "—"}{r.cargo && <div className="text-xs text-ink-muted">{r.cargo}</div>}</td>
                      <td className="px-3 py-2">{r.sdr || "—"}</td>
                      <td className="px-3 py-2">{r.realizado || "—"}</td>
                      <td className="px-3 py-2">{r.oportunidad || "—"}</td>
                      <td className="px-3 py-2">{r.facturar ? <span className="inline-block px-2 py-0.5 rounded-full text-xs bg-success-bg text-success-fg">Sí</span> : "No"}</td>
                      <td className="px-3 py-2">{r.by || "—"}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{r.facturar || r.by ? atCL(r.at) : "—"}</td>
                    </tr>
                  ))}
                  {!list.length && <tr><td colSpan={10} className="px-3 py-4 text-ink-muted">{onlyMarked ? "Ninguna reunión marcada comisionable con estos filtros." : "Sin reuniones con estos filtros."}</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
          <p className="text-xs text-ink-muted">«Reunión comisionable» es una marca interna para validar las reuniones que comisionan los SDR: no cambia nada en la planilla. La ven y la marcan solo las personas de la lista de abajo. La marca «Por facturar» al cliente está en Pulso ABM → Detalle de reuniones. Se marca en los desplegables de reuniones del Dashboard SDR. «Marcada por» y «El» = quién cambió la marca por última vez y cuándo. Reuniones de la planilla por fecha de la reunión.</p>
          <ComisionableEditors />
        </>
      )}
    </div>
  );
}

function StatusCell({ type, rec, ed }: { type: "company" | "contact"; rec: { c: string; hs: string; st: string }; ed: Editing }) {
  const acct = ed.accts[rec.c];
  const [open, setOpen] = useState(false);
  const [opts, setOpts] = useState<{ value: string; label: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  if (!ed.can || !acct || !rec.hs) return <Pill st={rec.st} />;
  if (!acct.edit) return <span title="Este cliente trabaja en su propio HubSpot (solo lectura): el status se cambia allá."><Pill st={rec.st} /></span>;
  const start = async () => {
    setOpen(true); setMsg(null);
    try {
      const o = await loadOpts(acct.id, acct.sub);
      const p = type === "company" ? o.company : o.contact;
      if (!o.writable || !p) { setMsg(o.reason || "No se encontró la propiedad de status en HubSpot."); setOpts([]); return; }
      setOpts(p.options);
    } catch (e) { setMsg((e as Error).message); setOpts([]); }
  };
  const save = async (value: string) => {
    if (!value) return;
    setBusy(true); setMsg(null);
    try {
      const res = await sdrFetch("/api/sdr/dashboard/status", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client_id: acct.id, sub: acct.sub, type, hs: rec.hs, value, prev: rec.st }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || `Error ${res.status}`);
      ed.onSaved(type, rec.c, rec.hs, j.st);
      setOpen(false);
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  };
  if (!open) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <Pill st={rec.st} />
        <button type="button" onClick={start} className="text-xs text-brand hover:underline whitespace-nowrap" title="Cambiar el status en HubSpot">Cambiar</button>
      </span>
    );
  }
  const curNorm = norm(rec.st);
  const current = opts?.find((o) => norm(o.label) === curNorm)?.value ?? "";
  return (
    <span className="inline-flex flex-col gap-1 min-w-[190px]">
      {opts === null ? <span className="text-xs text-ink-muted inline-flex items-center gap-1"><IconLoader2 size={12} className="animate-spin" /> Cargando opciones…</span>
        : opts.length > 0 && (
          <span className="inline-flex items-center gap-1">
            <select className="input py-1 text-xs" aria-label="Nuevo status" defaultValue={current} disabled={busy} onChange={(e) => save(e.target.value)}>
              {!current && <option value="">Elige el nuevo status…</option>}
              {opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            {busy ? <IconLoader2 size={14} className="animate-spin text-ink-muted" /> : <button type="button" onClick={() => setOpen(false)} className="text-xs text-ink-muted hover:underline">Cancelar</button>}
          </span>
        )}
      {msg && <span className="text-xs text-danger-fg max-w-[260px]">{msg}{opts && !opts.length && <> · <button type="button" className="underline" onClick={() => setOpen(false)}>Cerrar</button></>}</span>}
    </span>
  );
}

function Pill({ st }: { st: string }) {
  return <span className={`inline-block px-2 py-0.5 rounded-full text-xs whitespace-nowrap ${pillClass(st)}`}>{st}</span>;
}
function SearchBox({ q, setQ, placeholder }: { q: string; setQ: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative">
      <IconSearch size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-subtle" />
      <input className="input pl-8 min-w-[240px]" type="search" aria-label="Buscar" placeholder={placeholder} value={q} onChange={(e) => setQ(e.target.value)} />
    </div>
  );
}
function StatusSelect({ rows, status, setStatus }: { rows: { st: string }[]; status: string; setStatus: (v: string) => void }) {
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(r.st, (m.get(r.st) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [rows]);
  return (
    <select className="input" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
      <option value="">Todos los status</option>
      {counts.map(([s, n]) => <option key={s} value={s}>{s} ({fmt(n)})</option>)}
    </select>
  );
}

function CompaniesTable({ rows, flagOf, showClient, onlyFix, setOnlyFix, ed, meetings }: {
  ed: Editing;
  meetings: SdrMeeting[];
  rows: SdrCompany[]; flagOf: Map<string, string>; showClient: boolean; onlyFix: boolean; setOnlyFix: (v: boolean) => void;
}) {
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [sort, toggle] = useSort({ k: "flag", dir: -1 });
  const [openCo, setOpenCo] = useState<string | null>(null);
  const [ficha, setFicha] = useState<SdrCompany | null>(null);
  const mtgOf = useMemo(() => {
    const m = new Map<string, SdrMeeting[]>();
    for (const x of meetings) if (x.co) m.set(x.co, [...(m.get(x.co) ?? []), x]);
    for (const l of m.values()) l.sort((a, b) => b.f.localeCompare(a.f));
    return m;
  }, [meetings]);
  const list = useMemo(() => {
    const nq = norm(q.trim());
    const f = rows.filter((r) => (!status || r.st === status) && (!nq || norm(`${r.n} ${r.pais} ${r.ind ?? ""}`).includes(nq)) && (!onlyFix || flagOf.has(r.id)));
    return sortRows(f, sort, (r, k) => {
      switch (k) {
        case "flag": return flagOf.get(r.id) ?? "";
        case "nct": return r.nct;
        case "nmg": return r.nmg;
        case "msch": return r.msch;
        default: return (r as unknown as Record<string, string>)[k] ?? "";
      }
    });
  }, [rows, status, q, onlyFix, sort, flagOf]);
  const th = (k: string, l: string, n?: boolean) => <Th n={n} onClick={() => toggle(k)} active={sort.k === k} dir={sort.dir}>{l}</Th>;
  return (
    <>
      <div className="flex items-center gap-2 flex-wrap">
        <StatusSelect rows={rows} status={status} setStatus={setStatus} />
        <SearchBox q={q} setQ={setQ} placeholder="Empresa, país o industria" />
        <label className="flex items-center gap-1.5 text-sm text-ink-muted">
          <input type="checkbox" checked={onlyFix} onChange={(e) => setOnlyFix(e.target.checked)} /> Solo con algo por corregir
        </label>
        <span className="text-xs text-ink-muted ml-auto">{fmt(list.length)} empresas{list.length > MAX_ROWS ? ` (se muestran ${MAX_ROWS})` : ""}</span>
      </div>
      <div className="overflow-auto max-h-[560px] border rounded-lg">
        <table className="w-full text-sm">
          <thead className="text-xs text-ink-muted bg-white sticky top-0 shadow-[0_1px_0_rgba(0,0,0,0.06)]">
            <tr>
              {th("n", "Empresa")}{showClient && th("c", "Cliente")}{th("st", "Status de la asignación")}{th("asg", "Asignada el")}
              {th("nct", "Contactos", true)}{th("nmg", "Gestionados", true)}{th("next", "Próx. seguimiento")}{th("msch", "Reuniones", true)}{th("flag", "Por corregir")}
            </tr>
          </thead>
          <tbody>
            {list.slice(0, MAX_ROWS).map((r) => {
              const flag = flagOf.get(r.id);
              const ms = mtgOf.get(r.id) ?? [];
              const isOpen = openCo === r.id;
              return (
                <Fragment key={r.id}>
                <tr className={`border-t ${flag ? "bg-warning-bg/30" : ""}`}>
                  <td className="px-3 py-2 font-medium"><HsName name={r.n} hs={r.hs} client={r.c} type="company" ed={ed} />
                    <button type="button" onClick={() => setFicha(r)} title="Ver historial y registrar notas, actividades y seguimientos"
                      className="ml-2 align-middle text-[11px] font-medium px-1.5 py-0.5 rounded border border-brand/30 text-brand hover:bg-brand/5">Ficha</button>{r.lv && <span title="Leída en vivo de HubSpot: aún no está en el informe de Pulso ABM" className="ml-1.5 text-[10px] font-medium px-1.5 py-0.5 rounded bg-info-bg text-info-fg align-middle">nueva</span>}<div className="text-xs font-normal text-ink-muted">{[r.pais, r.ind].filter(Boolean).join(" · ")}</div></td>
                  {showClient && <td className="px-3 py-2">{r.c}</td>}
                  <td className="px-3 py-2"><StatusCell type="company" rec={r} ed={ed} /></td>
                  <td className="px-3 py-2 whitespace-nowrap">{fmtDay(r.asg)}</td>
                  <Td n>{r.nct}</Td><Td n>{r.nmg}</Td>
                  <td className="px-3 py-2 whitespace-nowrap">{fmtDay(r.next)}</td>
                  <td className="px-3 py-2 text-right">
                    {ms.length
                      ? <button type="button" onClick={() => setOpenCo(isOpen ? null : r.id)} aria-expanded={isOpen} className="inline-flex items-center gap-1 text-brand hover:underline tabular-nums whitespace-nowrap">
                          {isOpen ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}{fmt(ms.length)} {ms.length === 1 ? "reunión" : "reuniones"}
                        </button>
                      : <span className="tabular-nums">{fmt(r.msch)}</span>}
                  </td>
                  <td className="px-3 py-2 text-warning-fg font-medium">{flag && <span className="inline-flex items-center gap-1"><IconAlertTriangle size={14} />{flag}</span>}</td>
                </tr>
                {isOpen && (
                  <tr className="bg-[#FAF9FD]">
                    <td colSpan={showClient ? 9 : 8} className="px-4 py-3">
                      <div className="text-xs font-medium text-ink-muted mb-2">Reuniones de {r.n} (planilla de reuniones, últimos 5 meses)</div>
                      <MeetingsTable ms={ms} ed={ed} />
                    </td>
                  </tr>
                )}
                </Fragment>
              );
            })}
            {!list.length && <tr><td colSpan={9} className="px-3 py-4 text-ink-muted">Sin empresas con estos filtros.</td></tr>}
          </tbody>
        </table>
      </div>
      {ficha && (
        <FichaDrawer rec={ficha} acct={ed.accts[ficha.c]} canWrite={ed.can} onClose={() => setFicha(null)}
          renderStatus={(type, r, done) => <StatusCell type={type} rec={r} ed={{ ...ed, onSaved: (t, c, hs, st) => { ed.onSaved(t, c, hs, st); done(st); } }} />} />
      )}
    </>
  );
}

// ── Calce ICP del cargo (columna de la tabla de contactos) ───────────────
// Misma IA y caché que la ficha (POST /api/sdr/dashboard/icp-fit). Caché en memoria
// por cliente + cargo para no volver a pedirlo al cambiar de lista o pestaña.
type IcpFit = { fit: number; why: string } | null;
const icpFitCache = new Map<string, IcpFit>(); // `${clientId}|${cargo}` → calce (null = sin calce / sin ICP)
function useIcpFits(rows: SdrContact[], accts: SdrSlice["accts"]) {
  const [ver, setVer] = useState(0);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const items: Record<string, string[]> = {};
    for (const r of rows) {
      const id = accts[r.c]?.id; const t = r.cargo?.trim();
      if (!id || !t || icpFitCache.has(`${id}|${t}`)) continue;
      (items[id] ??= []).includes(t) || items[id].push(t);
    }
    if (!Object.keys(items).length) return;
    let alive = true;
    setLoading(true);
    sdrFetch("/api/sdr/dashboard/icp-fit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items }) })
      .then((r) => r.json())
      .then((j: { fits?: Record<string, Record<string, { fit: number; why: string }>> }) => {
        for (const [id, ts] of Object.entries(items)) for (const t of ts) icpFitCache.set(`${id}|${t}`, j.fits?.[id]?.[t] ?? null);
      })
      .catch(() => { /* sin calce: la columna queda con «—» */ })
      .finally(() => { if (alive) { setLoading(false); setVer((v) => v + 1); } });
    return () => { alive = false; };
  }, [rows, accts]);
  const get = useCallback((r: SdrContact): IcpFit | undefined => {
    const id = accts[r.c]?.id; const t = r.cargo?.trim();
    if (!id || !t) return null;
    return icpFitCache.get(`${id}|${t}`);
  }, [accts, ver]);
  return { get, loading };
}
function FitBadge({ f, loading }: { f: IcpFit | undefined; loading: boolean }) {
  if (f === undefined) return loading ? <IconLoader2 size={14} className="animate-spin text-ink-subtle" /> : <span className="text-ink-subtle">—</span>;
  if (!f) return <span className="text-ink-subtle" title="Sin cargo o el cliente no tiene ICP cargado">—</span>;
  const cls = f.fit >= 60 ? "bg-success-bg text-success-fg" : f.fit >= 40 ? "bg-warning-bg text-warning-fg" : "bg-black/5 text-ink-muted";
  const lbl = f.fit >= 60 ? "Calza" : f.fit >= 40 ? "Parcial" : "No calza";
  return <span title={`${lbl}: ${f.why}`} className={`inline-block text-xs font-medium px-1.5 py-0.5 rounded whitespace-nowrap ${cls}`}>{f.fit}% · {lbl}</span>;
}

// ── Reuniones previas del contacto (16-dic-2026, pedido de BullsEye / Robin) ──
// Las reuniones ya no quedan en HubSpot: se leen de la planilla de reuniones
// (POST /api/sdr/dashboard/reuniones-previas), con cualquier cliente, por nombre.
type PrevMeeting = { clientId: string | null; client: string; emp: string; d: string | null; ag: string | null; st: string; opp: boolean; sdr: string | null };
const prevCache = new Map<string, PrevMeeting[]>(); // nombre → reuniones ([] = ninguna)
function usePrevMeetings(names: string[]) {
  const [ver, setVer] = useState(0);
  const [loading, setLoading] = useState(false);
  const key = names.join("|");
  useEffect(() => {
    const todo = Array.from(new Set(names.filter((n) => n && !prevCache.has(n))));
    if (!todo.length) return;
    let alive = true;
    setLoading(true);
    sdrFetch("/api/sdr/dashboard/reuniones-previas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ names: todo }) })
      .then((r) => r.json())
      .then((j: { prev?: Record<string, PrevMeeting[]> }) => { if (j.prev) for (const n of todo) prevCache.set(n, j.prev[n] ?? []); })
      .catch(() => { /* sin dato: no se marca */ })
      .finally(() => { if (alive) { setLoading(false); setVer((v) => v + 1); } });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const get = useCallback((n: string) => prevCache.get(n), [ver]);
  return { get, loading };
}
function PrevBadge({ list, clientId, loading, compact }: { list: PrevMeeting[] | undefined; clientId?: string; loading?: boolean; compact?: boolean }) {
  if (list === undefined) return compact ? null : loading ? <IconLoader2 size={14} className="animate-spin text-ink-subtle" /> : <span className="text-ink-subtle">—</span>;
  if (!list.length) return compact ? null : <span className="text-ink-subtle">No</span>;
  const last = list[0];
  const other = list.some((m) => m.clientId !== clientId);
  const title = ["Reuniones en la planilla (por nombre; revisa la empresa por si es un homónimo):",
    ...list.map((m) => `• ${m.client} · ${m.emp} · ${m.d ? fmtDay(m.d) : "sin fecha"} · ${m.st}${m.opp ? " · con oportunidad" : ""}${m.sdr ? ` · ${m.sdr}` : ""}`)].join("\n");
  return (
    <span title={title} className={`inline-block text-[11px] font-medium px-1.5 py-0.5 rounded whitespace-nowrap ${other ? "bg-warning-bg text-warning-fg" : "bg-brand/10 text-brand"}`}>
      📅 {last.clientId === clientId ? "Este cliente" : last.client} · {last.d ? fmtDay(last.d) : "sin fecha"} · {last.st}{list.length > 1 ? ` (+${list.length - 1})` : ""}
    </span>
  );
}

function ContactsTable({ rows, showClient, ed }: { rows: SdrContact[]; showClient: boolean; ed: Editing }) {
  const [status, setStatus] = useState("");
  const [ficha, setFicha] = useState<SdrContact | null>(null);
  const [q, setQ] = useState("");
  const [sort, toggle] = useSort({ k: "con", dir: 1 });
  const fits = useIcpFits(rows, ed.accts);
  const prev = usePrevMeetings(useMemo(() => rows.map((r) => r.n), [rows]));
  const list = useMemo(() => {
    const nq = norm(q.trim());
    const f = rows.filter((r) => (!status || r.st === status) && (!nq || norm(`${r.n} ${r.cargo} ${r.con}`).includes(nq)));
    const getFit = fits.get;
    const getPrev = prev.get;
    return sortRows(f, sort, (r, k) => k === "fit" ? (getFit(r)?.fit ?? -1) : k === "prev" ? (getPrev(r.n)?.[0]?.d ?? "") : (r as unknown as Record<string, string>)[k] ?? "");
  }, [rows, status, q, sort, fits.get, prev.get]);
  const th = (k: string, l: string) => <Th onClick={() => toggle(k)} active={sort.k === k} dir={sort.dir}>{l}</Th>;
  const yn = (v: 0 | 1 | undefined) => (v === undefined ? <span className="text-ink-subtle">—</span> : v ? "Sí" : <span className="text-danger-fg">No</span>);
  return (
    <>
      <div className="flex items-center gap-2 flex-wrap">
        <StatusSelect rows={rows} status={status} setStatus={setStatus} />
        <SearchBox q={q} setQ={setQ} placeholder="Nombre, cargo o empresa" />
        <span className="text-xs text-ink-muted ml-auto">{fmt(list.length)} contactos{list.length > MAX_ROWS ? ` (se muestran ${MAX_ROWS})` : ""}</span>
      </div>
      <div className="overflow-auto max-h-[560px] border rounded-lg">
        <table className="w-full text-sm">
          <thead className="text-xs text-ink-muted bg-white sticky top-0 shadow-[0_1px_0_rgba(0,0,0,0.06)]">
            <tr>{th("n", "Contacto")}{th("cargo", "Cargo")}{th("fit", "Calce ICP")}{th("con", "Empresa")}{showClient && th("c", "Cliente")}{th("st", "Status")}{th("prev", "Reunión previa")}{th("next", "Próx. actividad")}<Th>Teléfono</Th><Th>Correo</Th><Th>LinkedIn</Th></tr>
          </thead>
          <tbody>
            {list.slice(0, MAX_ROWS).map((r) => (
              <tr key={r.id} className="border-t">
                <td className="px-3 py-2 font-medium"><HsName name={r.n} hs={r.hs} client={r.c} type="contact" ed={ed} />
                  <button type="button" onClick={() => setFicha(r)} title="Ver el historial del contacto y registrar notas, actividades y seguimientos"
                    className="ml-2 align-middle text-[11px] font-medium px-1.5 py-0.5 rounded border border-brand/30 text-brand hover:bg-brand/5">Ficha</button></td>
                <td className="px-3 py-2">{r.cargo || "—"}</td>
                <td className="px-3 py-2"><FitBadge f={fits.get(r)} loading={fits.loading} /></td>
                <td className="px-3 py-2">{r.con ? <HsName name={r.con} hs={r.co.split(":").pop()} client={r.c} type="company" ed={ed} /> : "—"}</td>
                {showClient && <td className="px-3 py-2">{r.c}</td>}
                <td className="px-3 py-2"><StatusCell type="contact" rec={r} ed={ed} /></td>
                <td className="px-3 py-2"><PrevBadge list={prev.get(r.n)} clientId={ed.accts[r.c]?.id} loading={prev.loading} /></td>
                <td className="px-3 py-2 whitespace-nowrap">{fmtDay(r.next)}</td>
                <td className="px-3 py-2">{yn(r.ph)}</td><td className="px-3 py-2">{yn(r.ml)}</td><td className="px-3 py-2">{yn(r.lk)}</td>
              </tr>
            ))}
            {!list.length && <tr><td colSpan={11} className="px-3 py-4 text-ink-muted">Sin contactos con estos filtros.</td></tr>}
          </tbody>
        </table>
      </div>
      {ficha && (
        <FichaDrawer rec={{ c: ficha.c, hs: ficha.co.split(":").pop() ?? "", n: ficha.con }} focus={{ hs: ficha.hs, n: ficha.n }}
          acct={ed.accts[ficha.c]} canWrite={ed.can} onClose={() => setFicha(null)}
          renderStatus={(type, r, done) => <StatusCell type={type} rec={r} ed={{ ...ed, onSaved: (t, c, hs, st) => { ed.onSaved(t, c, hs, st); done(st); } }} />} />
      )}
    </>
  );
}

// ── Mi día ────────────────────────────────────────────────────────────────
// (27-nov-2026) Lo que toca hoy: reuniones de hoy, seguimientos (tareas de
// HubSpot en vivo: vencidos, hoy, próximos 7 días) y a quién llamar (seguimientos
// vencidos del contacto + contactos por gestionar con teléfono de las cuentas
// más antiguas), con «Agregar a mi cola de Allo». lib/dashboardSdr/miDia.ts.
const MAX_CALLS = 25;
function DayView({ A, slice, today, ed, myself, onCartera }: { A: NonNullable<ReturnType<typeof analyze>>; slice: SdrSlice; today: string; ed: Editing; myself: boolean; onCartera: () => void }) {
  const [tasks, setTasks] = useState<DayTasks | null>(null);
  const [tLoading, setTLoading] = useState(true);
  const [tErr, setTErr] = useState<string | null>(null);
  const [ficha, setFicha] = useState<{ c: string; hs: string; n: string; focus?: { hs: string; n: string } } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [unsel, setUnsel] = useState<Set<string>>(new Set());

  const loadTasks = useCallback(async () => {
    setTLoading(true); setTErr(null);
    try {
      const r = await sdrFetch(`/api/sdr/dashboard/dia?sdr=${encodeURIComponent(slice.key)}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      setTasks(j);
    } catch (e) { setTErr((e as Error).message); } finally { setTLoading(false); }
  }, [slice.key]);
  useEffect(() => { loadTasks(); }, [loadTasks]);

  const post = async (payload: Record<string, unknown>) => {
    const r = await sdrFetch("/api/sdr/dashboard/dia", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sdr: slice.key, ...payload }) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
    return j;
  };
  const done = async (t: DayTask) => {
    if (!t.c) return;
    setBusy(t.id); setMsg(null);
    try { await post({ action: "complete", client: t.c, task: t.id }); setTasks((d) => (d ? { ...d, tasks: d.tasks.filter((x) => x.id !== t.id) } : d)); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); } finally { setBusy(null); }
  };

  // Reuniones de hoy y por actualizar
  const mtgToday = A.meetings.filter((m) => m.f === today).sort((a, b) => (a.hora ?? "").localeCompare(b.hora ?? ""));
  const mtgFix = A.fixBy.reu;

  // Seguimientos (HubSpot en vivo) por tramo, en día de Chile
  const dayOf = (iso: string | null) => (iso ? new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Santiago" }).format(new Date(/^\d+$/.test(iso) ? Number(iso) : iso)) : "");
  const hourOf = (iso: string | null) => (iso ? new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit" }).format(new Date(/^\d+$/.test(iso) ? Number(iso) : iso)) : "");
  const visible = (tasks?.tasks ?? []).filter((t) => !A.clients.length || !t.c || A.clients.includes(t.c));
  const late = visible.filter((t) => dayOf(t.due) < today);
  const now = visible.filter((t) => dayOf(t.due) === today);
  const soon = visible.filter((t) => dayOf(t.due) > today);

  // A quién llamar hoy
  const coById = new Map(A.companies.map((c) => [c.id, c]));
  const callList = useMemo(() => {
    const out: { k: SdrContact; why: string; rank: number }[] = [];
    const seen = new Set<string>();
    for (const k of A.contacts) {
      if (k.ph !== 1 || !k.next || k.next > today) continue;
      // Vencido: solo si el contacto sigue abierto (está en «Por corregir»); hoy: si sigue por gestionar o en gestión
      if (k.next < today ? !A.fixes.some((x) => x.kind === "seg" && x.ctHs === k.hs) : !["por_gestionar", "en_gestion"].includes(A.group.get(k.co) ?? "")) continue;
      out.push({ k, why: `Seguimiento ${k.next < today ? `vencido el ${fmtDay(k.next)}` : "para hoy"}`, rank: Number(k.next.replace(/-/g, "")) });
      seen.add(k.id);
    }
    const pend = A.contacts.filter((k) => !seen.has(k.id) && k.ph === 1 && k.st && ["por_gestionar", "en_gestion"].includes(A.group.get(k.co) ?? "") && isPendingContactUi(k))
      .map((k) => ({ k, co: coById.get(k.co) }))
      .sort((a, b) => (a.co?.asg ?? "9").localeCompare(b.co?.asg ?? "9"));
    for (const { k, co } of pend) out.push({ k, why: `Por gestionar · cuenta asignada el ${fmtDay(co?.asg)}`, rank: 1e9 });
    return out.slice(0, MAX_CALLS);
  }, [A, today]);
  const chosen = callList.filter((x) => !unsel.has(x.k.id));
  const prevDay = usePrevMeetings(useMemo(() => callList.map((x) => x.k.n), [callList]));
  const dialAll = async () => {
    const by = new Map<string, { client: string; hs: string; contacts: string[] }>();
    for (const { k } of chosen) {
      const hs = k.co.split(":").pop() ?? "";
      const key = `${k.c}|${hs}`;
      const g = by.get(key) ?? { client: k.c, hs, contacts: [] };
      g.contacts.push(k.hs); by.set(key, g);
    }
    setBusy("dial"); setMsg(null);
    try {
      const j = await post({ action: "dial", items: [...by.values()] });
      const sk = (j.skipped ?? []) as { n: string; why: string }[];
      const t = j.added ? `${j.added} agregado${j.added === 1 ? "" : "s"} a tu cola de marcación de Allo${j.queue ? ` («${j.queue}»)` : ""}: ábrela en el Power Dialer.` : "No se agregó ningún número.";
      setMsg({ ok: !!j.added, t: sk.length ? `${t} Omitidos: ${sk.slice(0, 8).map((x) => `${x.n} (${x.why})`).join(", ")}${sk.length > 8 ? "…" : ""}.` : t });
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); } finally { setBusy(null); }
  };

  const g = A.goal;
  const kpi = (label: string, value: React.ReactNode, sub?: React.ReactNode, tone = "") => (
    <div className="card"><div className="text-xs text-ink-muted">{label}</div><div className={`text-2xl font-semibold mt-1 ${tone}`}>{value}</div>{sub && <div className="text-xs text-ink-muted mt-1">{sub}</div>}</div>
  );
  const TaskRow = ({ t }: { t: DayTask }) => (
    <li className="flex items-start gap-3 py-2">
      <IconChecklist size={16} className="mt-0.5 text-warning-fg shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{t.title}</div>
        <div className="text-xs text-ink-muted">{fmtDay(dayOf(t.due))} {hourOf(t.due)}{t.con ? ` · ${t.con}` : ""}{t.ctn ? ` · ${t.ctn}` : ""}{t.c ? ` · ${t.c}` : ""}</div>
        {t.body && <p className="text-xs mt-0.5 text-ink">{t.body}</p>}
      </div>
      {t.c && t.coHs && <button type="button" onClick={() => setFicha({ c: t.c!, hs: t.coHs!, n: t.con ?? "Empresa", ...(t.ctHs ? { focus: { hs: t.ctHs, n: t.ctn ?? "Contacto" } } : {}) })} className="text-xs px-2 py-1 rounded border bg-white hover:bg-black/5">Ficha</button>}
      {ed.can && t.c && <button type="button" disabled={busy === t.id} onClick={() => done(t)} className="text-xs px-2 py-1 rounded border bg-white hover:bg-black/5 flex items-center gap-1 disabled:opacity-50">{busy === t.id ? <IconLoader2 size={12} className="animate-spin" /> : <IconCheck size={12} />} Hecho</button>}
    </li>
  );

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {kpi("Meta del mes", g.total ? `${g.done} / ${g.total}` : "Sin meta", g.total ? `${pct(g.done, g.total)} · ${g.pace === "ok" ? "al día" : g.pace === "risk" ? "en riesgo" : "atrasado"} (${g.elapsed} de ${g.days} días hábiles)` : undefined,
          g.pace === "late" ? "text-danger-fg" : g.pace === "risk" ? "text-warning-fg" : "")}
        {kpi("Reuniones hoy", mtgToday.length, mtgFix.length ? `${mtgFix.length} por actualizar en la planilla` : "Ninguna por actualizar")}
        {kpi("Seguimientos vencidos", tLoading ? "…" : late.length, "Tareas de HubSpot sin completar", late.length ? "text-danger-fg" : "")}
        {kpi("Seguimientos para hoy", tLoading ? "…" : now.length, soon.length ? `${soon.length} en los próximos 7 días` : undefined)}
      </div>

      {/* Reuniones */}
      <section className="card space-y-2">
        <h2 className="text-base font-semibold flex items-center gap-2"><IconCalendarEvent size={18} className="text-success-fg" /> Reuniones de hoy</h2>
        {!mtgToday.length && <p className="text-sm text-ink-muted">No tienes reuniones hoy.</p>}
        <ul className="divide-y">
          {mtgToday.map((m, i) => (
            <li key={m.id ?? i} className="py-2 text-sm flex flex-wrap gap-x-3">
              <b className="tabular-nums">{m.hora || "—"}</b><span>{m.con}</span><span className="text-ink-muted">{m.ctn}{m.cargo ? ` · ${m.cargo}` : ""} · {m.c}</span>
              <span className={`text-xs px-1.5 py-0.5 rounded ${pillClass(m.st)}`}>{m.st}</span>
            </li>
          ))}
        </ul>
        {!!mtgFix.length && (
          <p className="text-sm text-warning-fg">{mtgFix.length} reunión{mtgFix.length === 1 ? "" : "es"} pasada{mtgFix.length === 1 ? "" : "s"} sigue{mtgFix.length === 1 ? "" : "n"} en Pendiente: márcalas en el <a href="/sdr/formulario-reunion" className="underline">formulario de reuniones</a>.
            {" "}{mtgFix.slice(0, 5).map((f) => `${f.who} (${f.what.replace("Reunión del ", "").replace(" sigue en Pendiente", "")})`).join(", ")}{mtgFix.length > 5 ? "…" : ""}</p>
        )}
      </section>

      {/* Compromisos que quedaron en las llamadas (Allo) y su correo de la mañana */}
      <Compromisos sdr={slice.key} name={slice.name} />

      {/* Seguimientos */}
      <section className="card space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="text-base font-semibold flex items-center gap-2"><IconChecklist size={18} className="text-warning-fg" /> Seguimientos (HubSpot en vivo)</h2>
          <button type="button" onClick={loadTasks} disabled={tLoading} className="text-xs px-2.5 py-1.5 rounded-lg border hover:bg-black/5 flex items-center gap-1 disabled:opacity-50">{tLoading ? <IconLoader2 size={12} className="animate-spin" /> : <IconRefresh size={12} />} Releer HubSpot</button>
        </div>
        {tErr && <p className="text-sm text-danger-fg">{tErr}</p>}
        {tasks?.noOwner.length ? <p className="text-xs text-warning-fg">No encontramos tu usuario en: {tasks.noOwner.join("; ")}. Ahí no se pueden leer tus seguimientos: tu usuario de HubSpot de ese cliente debe tener tu correo de BullsEye (o tu nombre como en la Maestra). Si no tienes usuario, el cliente debe crearlo.</p> : null}
        {tasks?.byCompany?.length ? <p className="text-xs text-muted">En {tasks.byCompany.join("; ")} no tienes usuario propio en HubSpot (usuario compartido): se muestran solo los seguimientos pendientes asociados a tus empresas y contactos.</p> : null}
        {tasks?.noOwnerInfo?.filter((i) => !tasks.byCompany?.some((b) => b.startsWith(i.label))).length ? <div className="space-y-1 text-xs text-muted">
          {tasks.noOwnerInfo.filter((i) => !tasks.byCompany?.some((b) => b.startsWith(i.label))).map((i) => <p key={i.label}><b>{i.label}:</b> buscamos «{i.name}»{i.email ? ` con el correo ${i.email}` : " (sin correo en la Maestra)"} entre {i.total} usuarios activos. {i.similar.length ? <>Parecidos: {i.similar.map((x) => `${x.name}${x.email ? ` (${x.email})` : ""}`).join(" · ")}.</> : "Ninguno parecido: no tiene usuario activo en ese HubSpot."}</p>)}
        </div> : null}
        {tasks?.errors.length ? <p className="text-xs text-danger-fg">No se pudo leer: {tasks.errors.join("; ")}</p> : null}
        {tLoading && !tasks && <p className="text-sm text-ink-muted flex items-center gap-2"><IconLoader2 size={14} className="animate-spin" /> Leyendo tus tareas en HubSpot…</p>}
        {tasks && !visible.length && <p className="text-sm text-ink-muted">Sin seguimientos pendientes entre hace 60 días y los próximos 7. Agéndalos desde la ficha de cada empresa.</p>}
        {[["Vencidos", late, "text-danger-fg"], ["Hoy", now, ""], ["Próximos 7 días", soon, "text-ink-muted"]].map(([label, list, tone]) => (list as DayTask[]).length ? (
          <div key={label as string}>
            <div className={`text-xs font-semibold uppercase tracking-wide mt-2 ${tone}`}>{label as string} ({(list as DayTask[]).length})</div>
            <ul className="divide-y">{(list as DayTask[]).map((t) => <TaskRow key={t.id} t={t} />)}</ul>
          </div>
        ) : null)}
      </section>

      {/* A quién llamar */}
      <section className="card space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="text-base font-semibold flex items-center gap-2"><IconPhone size={18} className="text-brand" /> Para llamar hoy ({callList.length})</h2>
          {ed.can && myself && !!chosen.length && (
            <button type="button" disabled={busy === "dial"} onClick={dialAll} className="text-sm px-3 py-1.5 rounded-lg bg-brand text-white disabled:opacity-50 flex items-center gap-1.5">
              {busy === "dial" ? <IconLoader2 size={14} className="animate-spin" /> : <IconPhone size={14} />} Agregar {chosen.length} a mi cola de Allo
            </button>
          )}
        </div>
        <p className="text-xs text-ink-muted">Primero los seguimientos vencidos del contacto; después contactos por gestionar con teléfono de tus cuentas asignadas hace más tiempo. Máximo {MAX_CALLS}. El teléfono va directo a Allo, no se muestra. «Llamar ahora» abre la llamada en tu Allo (actívalo una vez: <a href={ALLO_LINKS_HELP} target="_blank" rel="noopener noreferrer" className="text-brand hover:underline">«Use Allo for phone links»</a>, Chrome o Edge).{!myself ? " Solo el propio SDR puede cargarlos a su cola." : ""}</p>
        {msg && <p className={`text-sm ${msg.ok ? "text-success-fg" : "text-danger-fg"}`}>{msg.t}</p>}
        {!callList.length && <p className="text-sm text-ink-muted">No hay contactos con teléfono por gestionar en tus cuentas{Object.values(slice.ctData).some(Boolean) ? "" : " (el informe de Pulso aún no trae el dato de teléfono)"}.</p>}
        <ul className="divide-y">
          {callList.map(({ k, why }) => (
            <li key={k.id} className="py-2 flex items-center gap-3 text-sm">
              {ed.can && myself && <input type="checkbox" checked={!unsel.has(k.id)} aria-label={`Llamar a ${k.n}`} onChange={() => setUnsel((s) => { const n = new Set(s); if (n.has(k.id)) n.delete(k.id); else n.add(k.id); return n; })} />}
              <div className="min-w-0 flex-1">
                <div className="font-medium">{k.n} <span className="font-normal text-ink-muted">· {k.cargo || "sin cargo"}</span> <PrevBadge list={prevDay.get(k.n)} clientId={ed.accts[k.c]?.id} compact /></div>
                <div className="text-xs text-ink-muted">{k.con} · {k.c} · {why}</div>
              </div>
              {ed.can && myself && ed.accts[k.c] && (
                <button type="button" title="Abre la llamada en tu Allo" onClick={async () => {
                  const a = ed.accts[k.c];
                  const r = await callNow({ clientId: a.id, sub: a.sub, companyHs: k.co.split(":").pop() ?? "", contactHs: k.hs });
                  setMsg(r.ok ? { ok: true, t: `Llamando a ${k.n} en Allo. Al terminar, abre su ficha para cambiar el status y agendar el seguimiento.` } : { ok: false, t: r.error });
                }} className="text-xs px-2 py-1 rounded border border-brand text-brand bg-white hover:bg-brand/5 flex items-center gap-1"><IconPhone size={12} /> Llamar ahora</button>
              )}
              <button type="button" onClick={() => setFicha({ c: k.c, hs: k.co.split(":").pop() ?? "", n: k.con, focus: { hs: k.hs, n: k.n } })} className="text-xs px-2 py-1 rounded border bg-white hover:bg-black/5">Ficha</button>
            </li>
          ))}
        </ul>
      </section>

      {/* Por corregir */}
      {!!A.fixes.length && (
        <section className="card flex items-center justify-between gap-3 flex-wrap">
          <div className="text-sm"><b>Por corregir:</b> {FIX_KINDS.map((f) => `${A.fixBy[f.id].length} ${f.label.toLowerCase()}`).filter((x) => !x.startsWith("0 ")).join(" · ")}</div>
          <button type="button" onClick={onCartera} className="text-sm text-brand hover:underline">Ver en Mi cartera →</button>
        </section>
      )}

      {ficha && (
        <FichaDrawer rec={{ c: ficha.c, hs: ficha.hs, n: ficha.n }} focus={ficha.focus} acct={ed.accts[ficha.c]} canWrite={ed.can} onClose={() => { setFicha(null); loadTasks(); }}
          renderStatus={(type, r, cb) => <StatusCell type={type} rec={r} ed={{ ...ed, onSaved: (t, c, hs, st) => { ed.onSaved(t, c, hs, st); cb(st); } }} />} />
      )}
    </div>
  );
}
