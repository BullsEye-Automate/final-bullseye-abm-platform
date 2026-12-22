"use client";

import { useCallback, useEffect, useState } from "react";
import { IconGauge, IconLoader2, IconRefresh } from "@tabler/icons-react";
import { Bar, CartesianGrid, Cell, ComposedChart, LabelList, Legend, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from "recharts";
import { periodLabel, periodShort, periodWords, recomendaciones, shiftPeriod, summarySentence } from "@/lib/operaciones/compute";
import type { OperacionesPayload } from "@/lib/operaciones/server";
import { BAR, C1, C2, C3, INK, ESTADO_CLS, ESTADO_DOT, Kpi, MONTHS, MSHORT, NIVEL, PeriodPicker, RecList, Section, SortTh, TONE, TONE_TXT, Td, Th, type Tone, useSort, dayLabel, dmy, hhmm, monthLabel, monthShort, n0, n1, nf0, nf1, pc, pctTone } from "./ui";

// Análisis → Operaciones (dic-2026, pedido de Ingri): tablero de gestión de
// toda la operación en una vista. Datos: planilla de reuniones y «Asignación»,
// Allo y el plan del Centro de prospección (lib/operaciones/). Se recalcula al
// abrir (caché de 10 min en el servidor) y se refresca solo cada 15 min.
// Período: mes, trimestre o año (?periodo=2026-12 | 2026-T4 | 2026).
type D = OperacionesPayload;

export default function OperacionesPage() {
  const [month, setMonth] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [data, setData] = useState<D | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (m: string | null, fresh = false) => {
    setLoading(true); setError(null);
    try {
      const qs = new URLSearchParams();
      if (m) qs.set("periodo", m);
      if (fresh) qs.set("fresh", "1");
      const r = await fetch(`/api/operaciones?${qs}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? `Error ${r.status}`);
      setData(j);
      if (!m) setMonth(j.month);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  // Período inicial del link (?periodo=)
  useEffect(() => { setMonth(new URLSearchParams(window.location.search).get("periodo")); setReady(true); }, []);
  useEffect(() => { if (ready) load(month); }, [ready, month, load]);
  // Refresco automático cada 15 minutos
  useEffect(() => {
    if (!ready) return;
    const t = setInterval(() => load(month), 15 * 60_000);
    return () => clearInterval(t);
  }, [ready, month, load]);
  // Deja el link compartible
  useEffect(() => {
    if (ready && data?.month) window.history.replaceState(null, "", `${window.location.pathname}?periodo=${data.month}`);
  }, [ready, data?.month]);

  const curMonth = data?.today.slice(0, 7) ?? null;

  if (error && !data) return <div className="p-6"><div className="rounded-lg bg-danger-bg text-danger-fg px-4 py-3">{error}</div></div>;
  if (!data) return <div className="p-6 flex items-center gap-2 text-ink-muted"><IconLoader2 className="animate-spin" size={18} /> Calculando el tablero…</div>;

  const k = data.kpis;
  const P = data.period;
  const W = periodWords(P.kind);
  const prevP = shiftPeriod(P, -1);
  // Comparación con el período anterior: se muestra su valor y la diferencia.
  // En el período en curso solo cuenta el anterior hasta la misma fecha (reuniones con fecha ≤ esa fecha).
  const prevName = P.kind === "mes" ? MONTHS[Number(prevP.key.slice(5, 7)) - 1].replace(/^./, (c) => c.toUpperCase())
    : P.kind === "trimestre" ? `T${prevP.key.slice(-1)} ${prevP.key.slice(0, 4)}` : `Año ${prevP.key}`;
  const prevTxt = !data.isCurrent ? `${prevName} completo`
    : P.kind === "mes" ? `${prevName} al día ${Number(data.today.slice(8, 10))}` : `${prevName} hasta el ${dmy(k.prevCutoff ?? data.today)}`;
  const arrow = (d: number) => (d > 0 ? "▲" : d < 0 ? "▼" : "=");
  const deltaN = (cur: number, prev: number) => {
    const d = cur - prev;
    const dif = d === 0 ? "igual" : `${arrow(d)} ${n0(Math.abs(d))} ${d > 0 ? "más" : "menos"}`;
    return { text: `${prevTxt}: ${n0(prev)} (${dif})`, tone: (d >= 0 ? "good" : "bad") as Tone };
  };
  const deltaPp = (cur: number | null, prev: number | null, higherIsGood = true) => {
    if (cur === null || prev === null) return undefined;
    const d = Math.round(cur * 100) - Math.round(prev * 100);
    const good = higherIsGood ? d >= 0 : d <= 0;
    const dif = d === 0 ? "igual" : `${arrow(d)} ${Math.abs(d)} puntos`;
    return { text: `${prevTxt}: ${Math.round(prev * 100)}% (${dif})`, tone: (good ? "good" : "bad") as Tone };
  };
  // Ritmo esperado de realizadas por SDR: 20 al mes (prorrateado según lo transcurrido del período en curso)
  const sdrTarget = 20 * data.progress;

  return (
    <div className="p-4 md:p-6 max-w-[1500px] mx-auto flex flex-col gap-4">
      {/* encabezado */}
      <div className="flex flex-wrap items-center gap-3 justify-between">
        <div className="flex items-center gap-2">
          <IconGauge size={26} className="text-brand" />
          <div>
            <h1 className="text-xl font-semibold text-ink">Tablero de Operaciones</h1>
            <div className="text-xs text-ink-muted">Reuniones, SDR, llamadas y prospección · hora de Chile</div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PeriodPicker value={month ?? data.month} cur={curMonth!} onChange={setMonth} />
          <span className="text-xs text-ink-muted">Actualizado a las {hhmm(data.generatedAt)}</span>
          <button onClick={() => load(month, true)} disabled={loading} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border text-sm bg-white hover:bg-black/5 disabled:opacity-50">
            {loading ? <IconLoader2 size={15} className="animate-spin" /> : <IconRefresh size={15} />} Refrescar
          </button>
        </div>
      </div>
      {error && <div className="rounded-lg bg-danger-bg text-danger-fg px-3 py-2 text-sm">{error}</div>}

      {/* 1. frase */}
      <div className="rounded-card bg-sidebar text-white px-5 py-4 text-[15px] leading-relaxed">
        {(data.sources.reuniones || data.sources.asignacion)
          ? "No se pudo leer la planilla de reuniones o de metas: los números de reuniones no están disponibles."
          : summarySentence(data, dayLabel)}
      </div>

      {/* 2. tarjetas */}
      {data.sources.reuniones ? (
        <Section title="Reuniones" error={data.sources.reuniones}>{null}</Section>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Kpi title="Reuniones realizadas" value={n0(k.realizadas)} tone={k.cumplimiento === null ? "neutral" : k.cumplimiento >= data.progress ? "good" : "bad"}
            sub={<>{pc(k.cumplimiento)} de la meta ({n0(k.metaCliente)}) · {n0(k.agendadas)} agendadas en {W.el}</>} delta={deltaN(k.realizadas, k.realizadasPrev)} />
          <Kpi title="Proyección al cierre" value={n0(k.proyeccion)} tone={k.pctProyeccion === null ? "neutral" : k.pctProyeccion >= 1 ? "good" : k.pctProyeccion >= 0.8 ? "warn" : "bad"}
            sub={<>{pc(k.pctProyeccion)} de la meta · faltan {n0(k.faltanProy)} · asistencia usada {pc(data.teamRate)}</>} />
          <Kpi title="Asistencia" value={pc(k.asistencia)} tone={k.asistencia === null ? "neutral" : k.asistencia >= 0.8 ? "good" : k.asistencia >= 0.7 ? "warn" : "bad"}
            sub={<>{n0(k.noshow)} no show · {n0(k.reagendar)} por reagendar</>} delta={deltaPp(k.asistencia, k.asistenciaPrev)} />
          <Kpi title={P.kind === "mes" ? "Realizadas por SDR con meta" : "Realizadas por SDR al mes"} value={n1(k.realizadasPorSdr)} tone={k.realizadasPorSdr === null ? "neutral" : k.realizadasPorSdr >= sdrTarget ? "good" : k.realizadasPorSdr >= sdrTarget * 0.8 ? "warn" : "bad"}
            sub={<>{n0(k.sdrConMeta)} SDR con meta · objetivo 20 al mes{data.isCurrent && data.progress < 1 ? ` (${n1(sdrTarget)} a la fecha)` : ""}</>} />
          <Kpi title="Llamadas por realizada" value={n0(k.llamadasPorRealizada)} tone="neutral"
            sub={`Marcaciones salientes de Allo ÷ reuniones realizadas ${W.del}`} />
          <Kpi title={`Por realizar en ${W.el}`} value={n0(Math.max(0, k.pendientes - k.pasadasSinEstado))} tone="neutral"
            sub={`Reuniones agendadas desde hoy hasta el cierre ${W.del}`} />
          <Kpi title="Clientes en riesgo" value={`${n0(k.enRiesgo)} de ${n0(k.clientesConMeta)}`} tone={k.enRiesgo ? "bad" : k.enAtencion ? "warn" : "good"}
            sub={<>{n0(k.enAtencion)} en atención · {n0(k.fugas)} con alerta de fuga · cartera de {n0(k.cartera)} cuentas (Nisum y KI como una)</>} />
          <Kpi title="Reuniones pasadas sin estado" value={n0(k.pasadasSinEstado)} tone={k.pasadasSinEstado === 0 ? "good" : k.pasadasSinEstado <= 5 ? "warn" : "bad"}
            sub={`Pendientes ${W.del} con fecha ya pasada: hay que actualizar la planilla`} />
        </div>
      )}

      {/* 2b. recomendaciones y alertas */}
      {!data.sources.reuniones && !data.sources.asignacion && <RecList recs={recomendaciones(data)} />}

      {/* 3. evolución */}
      {!data.sources.reuniones && <Evolution data={data} onPick={setMonth} />}

      {/* 4. clientes */}
      <Section title={`Clientes · ${periodLabel(P)}`} error={data.sources.reuniones}>
        <ClientsTable data={data} />
      </Section>

      {/* 5. SDR */}
      <Section title="SDR" error={data.sources.reuniones}>
        <SdrTable data={data} />
      </Section>

      {/* 6. prospección */}
      <Section title="Prospección (Centro de prospección)" error={data.sources.prospeccion}>
        <Prospeccion data={data} />
      </Section>

      {/* 7. llamadas y canales */}
      <Section title="Llamadas (Allo) y canales" error={data.sources.allo}>
        <Calls data={data} />
      </Section>

      {/* 8. definiciones */}
      <Definitions data={data} />
    </div>
  );
}

// ---------- 3. evolución ----------
// Un solo panel (pedido de Ingri: los dos gráficos se parecían): barras de
// realizadas vs meta y, debajo, la tabla mes a mes con cumplimiento y asistencia.
function Evolution({ data, onPick }: { data: D; onPick: (m: string) => void }) {
  const inP = new Set(data.period.months);
  const rows = data.evolution.map((p) => ({
    ...p, label: monthShort(p.month), top: Math.max(p.realizadas, p.meta), pctLabel: p.cumplimiento === null ? "" : pc(p.cumplimiento),
  }));
  // En celular se omiten los % sobre las barras (se superponen); quedan en el tooltip y en la tabla
  const narrow = typeof window !== "undefined" && window.innerWidth < 640;
  const pick = (e: any) => { const m = e?.activePayload?.[0]?.payload?.month ?? e?.payload?.month; if (m) onPick(m); };
  const cell = (x: number | null, good: number, warn: number) =>
    x === null ? "text-ink-muted" : x >= good ? "bg-success-bg text-success-fg" : x >= warn ? "bg-warning-bg text-warning-fg" : "bg-danger-bg text-danger-fg";
  return (
    <Section title="Evolución 2026: realizadas vs meta cliente" right={<span className="text-xs text-ink-muted">Clic en un mes para verlo · resaltado = período elegido</span>}>
      <div className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={{ top: 22, right: 8, left: -12, bottom: 0 }} onClick={pick}>
            <CartesianGrid vertical={false} stroke="#eee" />
            <XAxis dataKey="label" tick={{ fontSize: 12 }} />
            <YAxis tick={{ fontSize: 12 }} allowDecimals={false} />
            <Tooltip cursor={{ fill: "rgba(0,0,0,0.04)" }} content={({ active, payload }: any) => {
              const p = payload?.[0]?.payload;
              if (!active || !p) return null;
              return (
                <div className="bg-white border rounded-lg shadow px-3 py-2 text-xs">
                  <div className="font-semibold mb-1">{monthLabel(p.month)}</div>
                  <div>Realizadas: {n0(p.realizadas)}</div>
                  <div>Meta cliente: {n0(p.meta)}</div>
                  <div>Cumplimiento: {pc(p.cumplimiento)}</div>
                  <div>Asistencia: {pc(p.asistencia)}</div>
                </div>
              );
            }} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Bar dataKey="realizadas" name="Realizadas" fill={BAR} radius={[4, 4, 0, 0]} maxBarSize={38} onClick={(p: any) => pick(p)} style={{ cursor: "pointer" }}>
              {rows.map((r) => <Cell key={r.month} fill={BAR} fillOpacity={inP.has(r.month) ? 1 : 0.45} />)}
            </Bar>
            <Scatter dataKey="meta" name="Meta cliente" fill={INK} legendType="line"
              shape={(p: any) => (p.payload.meta ? <line x1={p.cx - 16} x2={p.cx + 16} y1={p.cy} y2={p.cy} stroke={INK} strokeWidth={2} /> : <g />)} />
            <Scatter dataKey="top" legendType="none" shape={() => <g />} isAnimationActive={false}>
              {!narrow && <LabelList dataKey="pctLabel" position="top" style={{ fontSize: 11, fill: "#6B6884" }} />}
            </Scatter>
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="overflow-x-auto mt-3">
        <table className="w-full text-sm">
          <thead className="border-b bg-canvas/60">
            <tr>
              <Th>Mes</Th>
              {rows.map((r) => <Th n key={r.month}><button onClick={() => onPick(r.month)} className={inP.has(r.month) ? "text-ink font-semibold" : "hover:text-ink"}>{r.label}</button></Th>)}
            </tr>
          </thead>
          <tbody>
            <tr className="border-b">
              <Td cls="font-medium text-ink">Realizadas</Td>
              {rows.map((r) => <Td n key={r.month} cls={inP.has(r.month) ? "font-semibold" : ""}>{n0(r.realizadas)}</Td>)}
            </tr>
            <tr className="border-b">
              <Td cls="font-medium text-ink">Meta cliente</Td>
              {rows.map((r) => <Td n key={r.month} cls="text-ink-muted">{r.meta ? n0(r.meta) : "—"}</Td>)}
            </tr>
            <tr className="border-b">
              <Td cls="font-medium text-ink" >Cumplimiento</Td>
              {rows.map((r) => <td key={r.month} className="px-1 py-1"><div className={`rounded px-1.5 py-0.5 text-right tabular-nums text-xs ${cell(r.cumplimiento, 1, 0.8)}`}>{pc(r.cumplimiento)}</div></td>)}
            </tr>
            <tr>
              <Td cls="font-medium text-ink"><span title="Realizadas ÷ (realizadas + no show + reagendar). Objetivo 80%.">Asistencia</span></Td>
              {rows.map((r) => <td key={r.month} className="px-1 py-1"><div className={`rounded px-1.5 py-0.5 text-right tabular-nums text-xs ${cell(r.asistencia, 0.8, 0.7)}`}>{pc(r.asistencia)}</div></td>)}
            </tr>
          </tbody>
        </table>
      </div>
      <div className="text-xs text-ink-muted mt-2">
        Cumplimiento = realizadas ÷ meta cliente (verde ≥ 100%, amarillo 80–99%, rojo &lt; 80%). Asistencia = de las reuniones que ya debían ocurrir,
        cuántas se hicieron (verde ≥ 80%, amarillo 70–79%, rojo &lt; 70%).
      </div>
    </Section>
  );
}

// ---------- 4. clientes ----------
// Valor con que se ordena cada columna (vacío = al final).
const ESTADO_RANK: Record<string, number> = { "En riesgo": 0, "Atención": 1, "En meta": 2, "Sin meta": 3 };
const CLIENT_SORT: Record<string, (c: D["clients"][number]) => number | string | null> = {
  cliente: (c) => c.cliente,
  estado: (c) => String(ESTADO_RANK[c.estado] ?? 9),
  meta: (c) => (c.meta ? c.meta : null), realizadas: (c) => c.realizadas, pendientes: (c) => c.pendientes, proyeccion: (c) => c.proyeccion,
  pctProy: (c) => c.pctProy, faltan: (c) => (c.meta ? c.faltan : null), asistencia: (c) => c.asistencia,
  llamadas: (c) => c.llamadas || null, conectadas: (c) => (c.llamadas ? c.conectadas : null), pctConexion: (c) => (c.llamadas ? c.pctConexion : null),
  llamadasPorRealizada: (c) => (c.llamadas && c.realizadas ? c.llamadasPorRealizada : null),
  cumplAnterior: (c) => c.cumplAnterior, fuga: (c) => (c.fuga ? "0" : null),
};

function ClientsTable({ data }: { data: D }) {
  const prevShort = periodShort(shiftPeriod(data.period, -1));
  const W = periodWords(data.period.kind);
  const s = useSort(data.clients, CLIENT_SORT);
  return (
    <div className="overflow-x-auto -mx-4 md:mx-0">
      <table className="w-full text-sm">
        <thead className="border-b bg-canvas/60">
          <tr>
            <SortTh s={s} k="cliente">Cliente</SortTh>
            <SortTh s={s} k="estado" title="Orden: En riesgo, Atención, En meta, Sin meta">Estado</SortTh>
            <SortTh s={s} k="meta" n>Meta</SortTh><SortTh s={s} k="realizadas" n>Realizadas</SortTh><SortTh s={s} k="pendientes" n>Pendientes</SortTh>
            <SortTh s={s} k="proyeccion" n>Proyección</SortTh><SortTh s={s} k="pctProy" n>% proy.</SortTh>
            <SortTh s={s} k="faltan" n>Faltan</SortTh><SortTh s={s} k="asistencia" n>Asistencia</SortTh><SortTh s={s} k="llamadas" n>Llamadas</SortTh>
            <SortTh s={s} k="conectadas" n>Conectadas</SortTh><SortTh s={s} k="pctConexion" n>% conexión</SortTh>
            <SortTh s={s} k="llamadasPorRealizada" n title="Marcaciones salientes ÷ reuniones realizadas">Llam./realizada</SortTh>
            <SortTh s={s} k="cumplAnterior" n>Cumpl. {prevShort}</SortTh>
            <SortTh s={s} k="fuga" title={`Los 2 ${W.plural} cerrados anteriores bajo el 80%`}>Alerta 2 {W.plural}</SortTh>
          </tr>
        </thead>
        <tbody>
          {s.sorted.map((c) => (
            <tr key={c.cliente} className="border-b last:border-0 hover:bg-black/[0.02]">
              <Td cls="font-medium text-ink">{c.cliente}</Td>
              <Td><span className={`px-2 py-0.5 rounded-full text-xs ${ESTADO_CLS[c.estado]}`}>{ESTADO_DOT[c.estado]} {c.estado}</span></Td>
              <Td n>{c.meta ? n0(c.meta) : "—"}</Td><Td n cls="font-semibold">{n0(c.realizadas)}</Td><Td n>{n0(c.pendientes)}</Td>
              <Td n>{n0(c.proyeccion)}</Td><Td n cls={pctTone(c.pctProy)}>{pc(c.pctProy)}</Td><Td n>{c.meta ? n0(c.faltan) : "—"}</Td>
              <Td n>{pc(c.asistencia)}</Td>
              <Td n>{c.llamadas === null
                ? <span className="text-ink-muted" title="Este cliente no tiene una línea de Allo asignada en el tablero">sin línea</span>
                : c.llamadas === 0
                  ? <span className="text-ink-muted" title="Su línea de Allo no registra llamadas en el período: las reuniones vienen de otros canales (LinkedIn, correo, inbound) o se llamó desde otra línea">sin llamadas*</span>
                  : n0(c.llamadas)}</Td>
              <Td n>{c.llamadas ? n0(c.conectadas) : "—"}</Td><Td n>{c.llamadas ? pc(c.pctConexion) : "—"}</Td>
              <Td n cls={c.llamadas && !c.realizadas ? "text-danger-fg" : ""}>{c.llamadas && !c.realizadas ? "sin realizadas" : c.llamadas ? n0(c.llamadasPorRealizada) : "—"}</Td>
              <Td n cls={pctTone(c.cumplAnterior)}>{pc(c.cumplAnterior)}</Td>
              <Td>{c.fuga ? <span className="px-2 py-0.5 rounded-full text-xs bg-danger-bg text-danger-fg">⚠ Fuga</span> : ""}</Td>
            </tr>
          ))}
        </tbody>
      </table>
      {data.clients.some((c) => c.llamadas === 0 || c.llamadas === null) && (
        <p className="text-xs text-ink-muted mt-2 px-4 md:px-0">
          * <b>sin llamadas</b>: la línea de Allo del cliente no marcó en el período; sus reuniones salen de otros canales (LinkedIn, correo, inbound) o
          se llamó desde otra línea (por ejemplo la de EEUU, que es compartida y no se asigna a ningún cliente). <b>sin línea</b>: el cliente no
          tiene línea de Allo asignada en el tablero. El cliente aparece igual porque tiene meta o reuniones en el período.
        </p>
      )}
    </div>
  );
}

// ---------- 5. SDR ----------
const SDR_SORT: Record<string, (s: D["sdrs"][number]) => number | string | null> = {
  nombre: (s) => s.nombre, meta: (s) => (s.meta ? s.meta : null), realizadas: (s) => s.realizadas, pendientes: (s) => s.pendientes,
  proyeccion: (s) => s.proyeccion, pctMeta: (s) => s.pctMeta, asistencia: (s) => s.asistencia, llamadas: (s) => s.llamadas,
  llamadas1min: (s) => s.llamadas1min, llamadasPorRealizada: (s) => s.llamadasPorRealizada, clientes: (s) => s.clientes.join(", ") || null,
};

function SdrTable({ data }: { data: D }) {
  const max = Math.max(1, ...data.sdrs.map((s) => Math.max(s.meta, s.proyeccion)));
  const so = useSort(data.sdrs, SDR_SORT);
  return (
    <div className="overflow-x-auto -mx-4 md:mx-0">
      <table className="w-full text-sm">
        <thead className="border-b bg-canvas/60">
          <tr>
            <SortTh s={so} k="nombre">SDR</SortTh><SortTh s={so} k="meta" n>Meta</SortTh><SortTh s={so} k="realizadas" n>Realizadas</SortTh>
            <SortTh s={so} k="pendientes" n>Pendientes</SortTh><SortTh s={so} k="proyeccion" num>Proyección vs meta</SortTh>
            <SortTh s={so} k="pctMeta" n>% meta</SortTh><SortTh s={so} k="asistencia" n>Asistencia</SortTh>
            <SortTh s={so} k="llamadas" n>Llamadas</SortTh><SortTh s={so} k="llamadas1min" n>Llamadas &gt; 1 min</SortTh>
            <SortTh s={so} k="llamadasPorRealizada" n>Llam./realizada</SortTh><SortTh s={so} k="clientes">Clientes asignados</SortTh>
          </tr>
        </thead>
        <tbody>
          {so.sorted.map((s) => (
            <tr key={s.key} className={`border-b last:border-0 hover:bg-black/[0.02] ${s.meta ? "" : "text-ink-muted"}`}>
              <Td cls="font-medium text-ink"><a href={`/operaciones/sdr?sdr=${encodeURIComponent(s.key)}&mes=${data.month}`} className="hover:underline text-brand" title="Ver sus números">{s.nombre}</a></Td>
              <Td n>{s.meta ? n0(s.meta) : "—"}</Td><Td n cls="font-semibold">{n0(s.realizadas)}</Td><Td n>{n0(s.pendientes)}</Td>
              <Td>
                <div className="flex items-center gap-2 min-w-[160px]" title={`Realizadas ${s.realizadas} · proyección ${s.proyeccion} · meta ${s.meta}`}>
                  <div className="relative h-2.5 w-32 bg-black/5 rounded-full">
                    <div className="absolute inset-y-0 left-0 rounded-full bg-brand-soft/50" style={{ width: `${(s.proyeccion / max) * 100}%` }} />
                    <div className="absolute inset-y-0 left-0 rounded-full bg-brand" style={{ width: `${(s.realizadas / max) * 100}%` }} />
                    {s.meta > 0 && <div className="absolute -top-1 -bottom-1 w-0.5 bg-ink" style={{ left: `${(s.meta / max) * 100}%` }} />}
                  </div>
                  <span className="tabular-nums text-xs">{n0(s.proyeccion)}</span>
                </div>
              </Td>
              <Td n cls={pctTone(s.pctMeta)}>{pc(s.pctMeta)}</Td><Td n>{pc(s.asistencia)}</Td>
              <Td n>{n0(s.llamadas)}</Td><Td n>{n0(s.llamadas1min)}</Td><Td n>{n0(s.llamadasPorRealizada)}</Td>
              <Td cls="text-xs whitespace-normal min-w-[180px]">{s.clientes.join(", ") || "—"}</Td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="text-xs text-ink-muted mt-2 px-4 md:px-0">Barra: oscuro = realizadas, claro = proyección, línea = meta. Llamadas de Allo del período por persona.</div>
    </div>
  );
}

// ---------- 6. prospección ----------
function Prospeccion({ data }: { data: D }) {
  const p = data.prospeccion;
  if (!p) return <div className="text-sm text-ink-muted">Sin datos de prospección.</div>;
  const weeks = p.byWeek.map((w) => ({ ...w, label: dmy(w.semana) }));
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi title="Empresas prospectadas (semanas cerradas)" value={`${n0(p.cerradas.empresas)} de ${n0(p.cerradas.meta)}`}
          tone={p.cerradas.pct === null ? "neutral" : p.cerradas.pct >= 0.9 ? "good" : p.cerradas.pct >= 0.7 ? "warn" : "bad"} sub={`${pc(p.cerradas.pct)} de la meta`} />
        <Kpi title="Semana en curso" value={p.enCurso ? `${n0(p.enCurso.empresas)} de ${n0(p.enCurso.meta)}` : "—"} tone="neutral"
          sub={p.enCurso ? `Semana del ${dmy(p.enCurso.semana)} · avance parcial, no suma al %` : "No hay planes abiertos en el período"} />
        <Kpi title="Contactos" value={n0(p.cerradas.contactos)} tone="neutral" sub={`${n1(p.cerradas.contactosPorEmpresa)} contactos por empresa`} />
        <Kpi title="Planes sin gestión" value={n0(p.cerradas.sinGestion)} tone={p.cerradas.sinGestion ? "warn" : "good"}
          sub={`${n0(p.cerradas.sinAprobacion)} por falta de aprobación del cliente`} />
      </div>
      {weeks.length > 0 && (
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={weeks} margin={{ top: 10, right: 8, left: -12, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="#eee" />
              <XAxis dataKey="label" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} allowDecimals={false} />
              <Tooltip formatter={(v: any, n: any) => [n0(Number(v)), n]} labelFormatter={(_: any, x: any) => { const w = x?.[0]?.payload; return w ? `Semana del ${dmy(w.semana)}${w.cerrada ? "" : " (en curso)"}` : ""; }} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="empresas" name="Empresas prospectadas" fill={BAR} radius={[4, 4, 0, 0]} maxBarSize={48}>
                {weeks.map((w) => <Cell key={w.semana} fill={BAR} fillOpacity={w.cerrada ? 1 : 0.45} />)}
              </Bar>
              <Scatter dataKey="meta" name="Meta" fill={INK} legendType="line"
                shape={(x: any) => <line x1={x.cx - 22} x2={x.cx + 22} y1={x.cy} y2={x.cy} stroke={INK} strokeWidth={2} />} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <div className="overflow-x-auto">
          <div className="text-sm font-medium mb-1">Por prospectora (semanas cerradas)</div>
          <table className="w-full text-sm">
            <thead className="border-b bg-canvas/60"><tr><Th>Prospectora</Th><Th n>Meta</Th><Th n>Prospectadas</Th><Th n>%</Th><Th n>Contactos</Th><Th n>Cont./empresa</Th><Th n>Sin gestión</Th></tr></thead>
            <tbody>
              {p.byProspectora.map((r) => (
                <tr key={r.nombre} className="border-b last:border-0">
                  <Td cls="font-medium">{r.nombre}</Td><Td n>{n0(r.meta)}</Td><Td n>{n0(r.empresas)}</Td><Td n cls={pctTone(r.pct, 0.9, 0.7)}>{pc(r.pct)}</Td>
                  <Td n>{n0(r.contactos)}</Td><Td n>{n1(r.contactosPorEmpresa)}</Td><Td n>{n0(r.sinGestion)}</Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="overflow-x-auto">
          <div className="text-sm font-medium mb-1">Por cliente (semanas cerradas)</div>
          <table className="w-full text-sm">
            <thead className="border-b bg-canvas/60"><tr><Th>Cliente</Th><Th n>Meta</Th><Th n>Prospectadas</Th><Th n>%</Th><Th n>Contactos</Th><Th n>Sem. sin gestión</Th><Th>Motivo</Th><Th n>Realizadas del período</Th></tr></thead>
            <tbody>
              {p.byClient.map((r) => (
                <tr key={r.cliente} className="border-b last:border-0">
                  <Td cls="font-medium">{r.cliente}</Td><Td n>{n0(r.meta)}</Td><Td n>{n0(r.empresas)}</Td><Td n cls={pctTone(r.pct, 0.9, 0.7)}>{pc(r.pct)}</Td>
                  <Td n>{n0(r.contactos)}</Td><Td n>{n0(r.sinGestion)}</Td>
                  <Td cls="text-xs whitespace-normal min-w-[160px]">{r.motivos.join(" · ") || "—"}</Td><Td n>{n0(r.realizadasMes)}</Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ---------- 7. llamadas y canales ----------
function Calls({ data }: { data: D }) {
  const c = data.calls;
  const t = c?.total;
  const weekly = (c?.weekly ?? []).map((w) => ({ ...w, label: dmy(w.week), pct: w.rate === null ? null : Math.round(w.rate * 1000) / 10 }));
  return (
    <div className="flex flex-col gap-4">
      {c?.errors?.length ? <div className="text-xs rounded-lg bg-warning-bg text-warning-fg px-3 py-2">Algunas consultas a Allo fallaron: {c.errors.join(" · ")}</div> : null}
      {t && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Kpi title="Marcaciones salientes" value={n0(t.dials)} tone="neutral" sub={`${n1(data.kpis.llamadasPorRealizada)} llamadas por reunión realizada`} />
          <Kpi title="Conectadas" value={n0(t.connected)} tone="neutral" sub={`${pc(t.dials ? t.connected / t.dials : null)} de conexión`} />
          <Kpi title="Conversaciones" value={n0(t.conversations)} tone="neutral" sub={`${pc(t.dials ? t.conversations / t.dials : null)} de las marcaciones`} />
          <Kpi title="Duración promedio de conversación" value={t.avgConvSec === null ? "—" : `${n0(t.avgConvSec)} s`} tone="neutral" sub="Según Allo" />
        </div>
      )}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <div>
          <div className="text-sm font-medium mb-1">Marcaciones por semana (desde septiembre)</div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={weekly} margin={{ top: 10, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#eee" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 12 }} allowDecimals={false} />
                <Tooltip content={({ active, payload }: any) => {
                  const w = payload?.[0]?.payload;
                  if (!active || !w) return null;
                  return (
                    <div className="bg-white border rounded-lg shadow px-3 py-2 text-xs">
                      <div className="font-semibold mb-1">Semana del {dmy(w.week)}</div>
                      <div>Marcaciones: {n0(w.dials)}</div>
                      <div>Conectadas: {n0(w.connected)}</div>
                      <div>Tasa de conexión: {w.pct === null ? "—" : `${nf1.format(w.pct)}%`}</div>
                    </div>
                  );
                }} />
                <Bar dataKey="dials" name="Marcaciones" fill={C1} radius={[4, 4, 0, 0]} maxBarSize={30}>
                  <LabelList dataKey="pct" position="top" formatter={(v: any) => (v === null || v === undefined ? "" : `${nf1.format(Number(v))}%`)} style={{ fontSize: 10, fill: "#6B6884" }} />
                </Bar>
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <div className="text-xs text-ink-muted">Sobre cada barra, la tasa de conexión de la semana.</div>
        </div>
        <div className="overflow-x-auto">
          <div className="text-sm font-medium mb-1">Reuniones del período por canal (columna Origen)</div>
          <table className="w-full text-sm">
            <thead className="border-b bg-canvas/60"><tr><Th>Canal</Th><Th n>Agendadas</Th><Th n>Realizadas</Th><Th n>Asistencia</Th></tr></thead>
            <tbody>
              {data.canales.map((r) => (
                <tr key={r.canal} className="border-b last:border-0">
                  <Td cls="font-medium">{r.canal}</Td><Td n>{n0(r.agendadas)}</Td><Td n>{n0(r.realizadas)}</Td><Td n>{pc(r.asistencia)}</Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ---------- 8. definiciones ----------
function Definitions({ data }: { data: D }) {
  const dg = data.diagnostics;
  const items: [string, string][] = [
    ["Período", "Mes, trimestre o año (selector de arriba). La meta es la suma de los meses del período; las reuniones, las con fecha de reunión dentro del período."],
    ["Mes de una reunión", "El de su fecha de reunión (no la de agendamiento)."],
    ["Estado", "Realizado «Si» = realizada · «No» = no show · «Reagendar» = por reagendar · vacío o «Pendiente» = pendiente."],
    ["Agendadas", "Todas las reuniones con fecha en el mes, en cualquier estado."],
    ["Asistencia", "Realizadas ÷ (realizadas + no show + reagendar). Las pendientes no cuentan."],
    ["Meta cliente / Meta SDR", "Suma de «Meta cliente» de la pestaña Asignación en el mes / suma de lo asignado a esa persona."],
    ["Cumplimiento", "Realizadas ÷ meta cliente."],
    ["Proyección al cierre", `Realizadas + pendientes del mes × asistencia del equipo en los 3 meses cerrados anteriores (80% si no hay datos), redondeada. En este período se usa ${pc(data.teamRate)}.`],
    ["Estado del cliente", "Sin meta · En meta (proyección ≥ 100%) · Atención (80–99%) · En riesgo (< 80%)."],
    ["Alerta de fuga", "Los 2 períodos cerrados anteriores (meses, trimestres o años, según el filtro) con cumplimiento bajo el 80%."],
    ["Reuniones pasadas sin estado", "Pendientes del mes cuya fecha ya pasó."],
    ["Realizadas por SDR", "Realizadas ÷ SDR con meta en el mes (en trimestre o año: ÷ la suma de SDR con meta de cada mes, o sea por SDR al mes). Objetivo 20 al mes (en el período en curso, proporcional a los días transcurridos)."],
    ["Comparación", "Período en curso: con el período anterior hasta la misma fecha. Períodos cerrados: completo."],
    ["Canal", "Origen contiene «llamado» = Llamada · «whatsapp» = WhatsApp · «correo»/«mail» = Correo · «linkedin»/«lkd» = LinkedIn · «SDR» solo = SDR (sin canal) · otro = Inbound / otros."],
    ["Llamadas", "Allo, marcaciones salientes del mes hasta hoy. Por cliente: una consulta con todas sus líneas (la línea EEUU es compartida y no se asigna). Por SDR: llamadas y llamadas > 1 min del resumen por persona."],
    ["Llamadas por realizada", "Marcaciones salientes ÷ reuniones realizadas."],
    ["Prospección", "Plan semanal del Centro. Mes = el de la semana (lunes). Entregada = empresas y contactos; si no, el avance. El % y las tablas cuentan solo semanas cerradas (entregadas, sin gestión o ya terminadas); la semana en curso va aparte. «Sin gestión por falta de aprobación» = sin gestión con motivo que dice «aprob»."],
    ["Cartera", "Nisum Chile, Perú, Colombia y KI cuentan como una sola cuenta al contar la cartera, aunque se muestren por separado."],
    ["Fuentes", "Planilla de reuniones (API Reuniones - IA y Asignación), Allo y Centro de prospección. HubSpot no se usa para reuniones. Personas excluidas de la tabla SDR: Adolfo Madriz y José Pablo Alvarez (como en Células SDR)."],
  ];
  return (
    <details className="bg-white rounded-card border border-black/5 p-4 md:p-5">
      <summary className="cursor-pointer font-semibold text-ink">Cómo se calcula cada número</summary>
      <dl className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-2 text-sm">
        {items.map(([t, d]) => (
          <div key={t}><dt className="font-medium text-ink">{t}</dt><dd className="text-ink-muted">{d}</dd></div>
        ))}
      </dl>
      <div className="mt-4 text-xs text-ink-muted border-t pt-3 flex flex-col gap-1">
        <div>Filas de la planilla descartadas (sin cliente o con fecha inválida, año fuera de 2025–2027): <b>{n0(dg.discarded)}</b>.</div>
        <div>Clientes que no calzan con la tabla de alias: {dg.unmatchedClients.length ? dg.unmatchedClients.join(", ") : "ninguno"}.</div>
        <div>SDR con reuniones en los últimos 3 meses sin columna en «Asignación»: {dg.unmatchedPeople.length ? dg.unmatchedPeople.join(", ") : "ninguno"}.</div>
        <div>Líneas de Allo por cliente: {dg.linesCustom ? "tabla configurable (sdr_cells_config · operaciones_lineas)" : "tabla por defecto del código"}.</div>
      </div>
    </details>
  );
}
