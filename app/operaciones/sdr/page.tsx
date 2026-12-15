"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { IconArrowLeft, IconLoader2, IconRefresh, IconUser } from "@tabler/icons-react";
import { Bar, CartesianGrid, Cell, ComposedChart, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from "recharts";
import { sdrRecomendaciones, type SdrView } from "@/lib/operaciones/compute";
import {
  BAR, ESTADO_CLS, ESTADO_DOT, INK, Kpi, MONTHS, RecList, Section, Td, Th, dmy, hhmm, monthLabel, monthOptions, monthShort, n0, n1, pc, pctTone, type Tone,
} from "../ui";

// Análisis → Operaciones → «Mis números» (vista por SDR, 15-dic-2026, pedido de
// Ingri). Un SDR ve solo sus números (su correo → Maestra); quien ve el tablero
// completo elige cualquier SDR. Mismos cálculos del tablero (lib/operaciones/).
type Resp = {
  view: SdrView | null; list: { key: string; nombre: string; meta: number }[] | null; all: boolean;
  generatedAt: string; nombre: string | null;
  sources: { reuniones: string | null; asignacion: string | null; allo: string | null; prospeccion: string | null };
};

export default function MisNumerosPage() {
  const [month, setMonth] = useState<string | null>(null);
  const [sdr, setSdr] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [data, setData] = useState<Resp | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Parámetros iniciales del link (?sdr=&mes=)
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    setSdr(sp.get("sdr")); setMonth(sp.get("mes")); setReady(true);
  }, []);

  const load = useCallback(async (m: string | null, k: string | null, fresh = false) => {
    setLoading(true); setError(null);
    try {
      const qs = new URLSearchParams();
      if (m) qs.set("month", m);
      if (k) qs.set("sdr", k);
      if (fresh) qs.set("fresh", "1");
      const r = await fetch(`/api/operaciones/sdr?${qs}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? `Error ${r.status}`);
      setData(j);
      if (!m && j.view) setMonth(j.view.month);
      if (!k && j.view) setSdr(j.view.sdr.key);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { if (ready) load(month, sdr); }, [ready, month, sdr, load]);
  useEffect(() => {
    const t = setInterval(() => load(month, sdr), 15 * 60_000);
    return () => clearInterval(t);
  }, [month, sdr, load]);
  // Deja el link compartible
  useEffect(() => {
    if (!ready || !data?.view) return;
    const qs = new URLSearchParams();
    if (data.all && sdr) qs.set("sdr", sdr);
    if (month) qs.set("mes", month);
    window.history.replaceState(null, "", `${window.location.pathname}?${qs}`);
  }, [ready, data, sdr, month]);

  const v = data?.view ?? null;
  const recs = useMemo(() => (v ? sdrRecomendaciones(v) : []), [v]);
  const curMonth = v?.today.slice(0, 7) ?? null;
  const options = useMemo(() => (curMonth ? monthOptions(curMonth) : []), [curMonth]);

  if (error && !data) return <div className="p-6"><div className="rounded-lg bg-danger-bg text-danger-fg px-4 py-3">{error}</div></div>;
  if (!data) return <div className="p-6 flex items-center gap-2 text-ink-muted"><IconLoader2 className="animate-spin" size={18} /> Calculando tus números…</div>;

  const header = (
    <div className="flex flex-wrap items-center gap-3 justify-between">
      <div className="flex items-center gap-2">
        <IconUser size={26} className="text-brand" />
        <div>
          <h1 className="text-xl font-semibold text-ink">{data.all ? "Números por SDR" : "Mis números"}{v ? ` · ${v.sdr.nombre}` : ""}</h1>
          <div className="text-xs text-ink-muted">
            {data.all && <Link href="/operaciones" className="inline-flex items-center gap-1 text-brand mr-2"><IconArrowLeft size={12} /> Tablero de Operaciones</Link>}
            Reuniones de la planilla, metas de «Asignación» y llamadas de Allo · hora de Chile
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {data.all && data.list && (
          <select value={sdr ?? ""} onChange={(e) => setSdr(e.target.value)} className="border rounded-lg px-3 py-1.5 text-sm bg-white">
            {data.list.map((s) => <option key={s.key} value={s.key}>{s.nombre}{s.meta ? ` (meta ${s.meta})` : ""}</option>)}
          </select>
        )}
        <select value={month ?? v?.month ?? ""} onChange={(e) => setMonth(e.target.value)} className="border rounded-lg px-3 py-1.5 text-sm bg-white">
          {options.map((m) => <option key={m} value={m}>{monthLabel(m)}{m === curMonth ? " (en curso)" : ""}</option>)}
        </select>
        <span className="text-xs text-ink-muted">Actualizado a las {hhmm(data.generatedAt)}</span>
        <button onClick={() => load(month, sdr, true)} disabled={loading}
          className="inline-flex items-center gap-1.5 border rounded-lg px-3 py-1.5 text-sm bg-white hover:bg-black/5 disabled:opacity-50">
          {loading ? <IconLoader2 size={15} className="animate-spin" /> : <IconRefresh size={15} />} Refrescar
        </button>
      </div>
    </div>
  );

  if (!v)
    return (
      <div className="p-4 md:p-6 max-w-[1200px] mx-auto flex flex-col gap-4">
        {header}
        <div className="rounded-lg bg-warning-bg text-warning-fg px-4 py-3 text-sm">
          {data.sources.reuniones || data.sources.asignacion
            ? `No se pudo leer la planilla: ${data.sources.reuniones || data.sources.asignacion}`
            : `No hay meta, reuniones ni llamadas de ${data.nombre ?? "este SDR"} en ${monthLabel(month ?? "")}.`}
        </div>
      </div>
    );

  const s = v.sdr, dt = v.detail;
  const day = Number(v.today.slice(8, 10));
  const dim = new Date(Number(v.month.slice(0, 4)), Number(v.month.slice(5, 7)), 0).getDate();
  const esperado = v.isCurrent ? s.meta * day / dim : s.meta;
  // Mes anterior: en el mes en curso, solo hasta el mismo día
  const pm = Number(v.month.slice(5, 7)) === 1 ? 12 : Number(v.month.slice(5, 7)) - 1;
  const prevMes = MONTHS[pm - 1].replace(/^./, (c) => c.toUpperCase());
  const vs = v.isCurrent ? `${prevMes} al día ${day}` : `${prevMes} completo`;
  const dN = s.realizadas - dt.realizadasPrev;
  const delta = { text: `${vs}: ${n0(dt.realizadasPrev)} (${dN === 0 ? "igual" : `${dN > 0 ? "▲" : "▼"} ${n0(Math.abs(dN))} ${dN > 0 ? "más" : "menos"}`})`, tone: (dN >= 0 ? "good" : "bad") as Tone };
  const pctProy = s.meta ? s.proyeccion / s.meta : null;
  const toneP = (x: number | null): Tone => (x === null ? "neutral" : x >= 1 ? "good" : x >= 0.8 ? "warn" : "bad");

  return (
    <div className="p-4 md:p-6 max-w-[1200px] mx-auto flex flex-col gap-4">
      {header}
      {error && <div className="rounded-lg bg-danger-bg text-danger-fg px-3 py-2 text-sm">{error}</div>}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi title="Reuniones realizadas" value={s.meta ? `${n0(s.realizadas)} de ${n0(s.meta)}` : n0(s.realizadas)}
          tone={!s.meta ? "neutral" : s.realizadas >= esperado ? "good" : s.realizadas >= esperado * 0.8 ? "warn" : "bad"}
          sub={s.meta ? <>{pc(s.pctMeta)} de tu meta{v.isCurrent ? ` · esperado a la fecha ${n1(esperado)}` : ""}</> : "Sin meta en «Asignación» este mes"} delta={delta} />
        <Kpi title="Proyección al cierre" value={n0(s.proyeccion)} tone={toneP(pctProy)}
          sub={<>{s.meta ? `${pc(pctProy)} de la meta · ` : ""}{n0(s.pendientes)} por realizar × asistencia del equipo {pc(v.teamRate)}</>} />
        <Kpi title="Asistencia" value={pc(s.asistencia)} tone={s.asistencia === null ? "neutral" : s.asistencia >= 0.8 ? "good" : s.asistencia >= 0.7 ? "warn" : "bad"}
          sub={<>{n0(dt.noshow)} no show · {n0(dt.reagendar)} por reagendar · equipo {pc(v.equipo.asistencia)}</>} />
        <Kpi title="Agendadas este mes" value={n0(dt.agendadasEnElMes)} tone="neutral"
          sub={<>Por fecha de agendamiento · {n0(dt.proximas.length)} por realizar en el mes</>} />
        <Kpi title="% con resultado registrado" value={pc(dt.pctResultado)} tone={dt.pctResultado === null ? "neutral" : dt.pctResultado >= 0.9 ? "good" : dt.pctResultado >= 0.6 ? "warn" : "bad"}
          sub={<>Objetivo 90% · {n0(s.oportunidades)} oportunidades</>} />
        <Kpi title="Llamadas (Allo)" value={n0(s.llamadas)} tone="neutral"
          sub={s.llamadas === null ? (data.sources.allo ? "Allo no respondió" : "Sin llamadas en Allo con tu nombre") : <>{n0(s.llamadas1min)} de más de 1 minuto</>} />
        <Kpi title="Llamadas por realizada" value={n0(s.llamadasPorRealizada)}
          tone={s.llamadasPorRealizada === null || v.equipo.llamadasPorRealizada === null ? "neutral" : s.llamadasPorRealizada <= v.equipo.llamadasPorRealizada ? "good" : s.llamadasPorRealizada <= v.equipo.llamadasPorRealizada * 1.5 ? "warn" : "bad"}
          sub={<>Equipo: {n0(v.equipo.llamadasPorRealizada)}</>} />
        <Kpi title="Reuniones pasadas sin estado" value={n0(dt.porActualizar.length)} tone={dt.porActualizar.length ? "bad" : "good"}
          sub="Hay que marcarlas en la planilla" />
      </div>

      <RecList recs={recs} empty="Sin alertas: vas según lo esperado." />

      <Section title={`Por cliente · ${monthLabel(v.month)}`}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-black/10"><tr>
              <Th>Cliente</Th><Th>Estado</Th><Th n>Meta</Th><Th n>Realizadas</Th><Th n>Por realizar</Th><Th n>Proyección</Th>
              <Th n>% proyectado</Th><Th n>No show</Th><Th n>Reagendar</Th><Th n>Asistencia</Th><Th n>Oportunidades</Th><Th n>% con resultado</Th>
            </tr></thead>
            <tbody>
              {dt.porCliente.map((c) => (
                <tr key={c.cliente} className="border-b border-black/5">
                  <Td cls="font-medium text-ink">{c.cliente}</Td>
                  <Td><span className={`text-xs rounded px-1.5 py-0.5 ${ESTADO_CLS[c.estado]}`}>{ESTADO_DOT[c.estado]} {c.estado}</span></Td>
                  <Td n>{n0(c.meta)}</Td><Td n>{n0(c.realizadas)}</Td><Td n>{n0(c.pendientes)}</Td><Td n>{n0(c.proyeccion)}</Td>
                  <Td n cls={pctTone(c.pctProy)}>{pc(c.pctProy)}</Td><Td n>{n0(c.noshow)}</Td><Td n>{n0(c.reagendar)}</Td>
                  <Td n cls={pctTone(c.asistencia, 0.8, 0.7)}>{pc(c.asistencia)}</Td><Td n>{n0(c.oportunidades)}</Td>
                  <Td n cls={pctTone(c.pctResultado, 0.9, 0.6)}>{pc(c.pctResultado)}</Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <MeetingList title="Reuniones que ya pasaron y siguen sin estado" items={dt.porActualizar} empty="Ninguna: todo actualizado." tone="bad" />
        <MeetingList title={`Por realizar en ${monthLabel(v.month).split(" ")[0]}`} items={dt.proximas} empty="No hay reuniones agendadas por realizar." />
      </div>

      {dt.evolucion.length > 0 && (
        <Section title="Tu evolución 2026: realizadas vs meta" right={<span className="text-xs text-ink-muted">Clic en un mes para verlo</span>}>
          <div className="h-[240px]">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={dt.evolucion.map((e) => ({ ...e, label: monthShort(e.month) }))} margin={{ top: 10, right: 8, left: -18, bottom: 0 }}
                onClick={(e: any) => { const m = e?.activePayload?.[0]?.payload?.month; if (m) setMonth(m); }}>
                <CartesianGrid vertical={false} stroke="#0000000f" />
                <XAxis dataKey="label" tick={{ fontSize: 12 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 12 }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip formatter={(x: any, name: any) => [n0(Number(x)), name === "meta" ? "Meta" : "Realizadas"]}
                  labelFormatter={(_l: any, p: any) => (p?.[0] ? monthLabel(p[0].payload.month) : "")} />
                <Bar dataKey="realizadas" name="realizadas" fill={BAR} radius={[4, 4, 0, 0]} cursor="pointer">
                  {dt.evolucion.map((e) => <Cell key={e.month} fill={BAR} fillOpacity={e.month === v.month ? 1 : 0.5} />)}
                </Bar>
                <Scatter dataKey="meta" name="meta" fill={INK} shape={(p: any) => (p.payload.meta ? <line x1={p.cx - 14} x2={p.cx + 14} y1={p.cy} y2={p.cy} stroke={INK} strokeWidth={2} /> : <g />)} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <div className="text-xs text-ink-muted mt-1">Barra = realizadas · línea = tu meta del mes en «Asignación».</div>
        </Section>
      )}

      <details className="bg-white rounded-card border border-black/5 p-4 text-sm">
        <summary className="font-semibold text-ink cursor-pointer">Cómo se calcula cada número</summary>
        <ul className="mt-2 list-disc pl-5 text-ink-muted space-y-1">
          <li>Las reuniones cuentan en el mes de su <b>fecha de reunión</b> y son las que tienen tu nombre en «Responsable de la reunión».</li>
          <li>Meta = suma de tu columna en la pestaña «Asignación» de ese mes.</li>
          <li>Proyección = realizadas + por realizar × asistencia del equipo en los 3 meses cerrados anteriores ({pc(v.teamRate)}).</li>
          <li>Asistencia = realizadas ÷ (realizadas + no show + reagendar).</li>
          <li>Resultado = columna Propuesta/Oportunidad de las realizadas; objetivo 90% con resultado.</li>
          <li>Llamadas = total de llamadas de tu usuario de Allo en el mes (incluye entrantes).</li>
        </ul>
      </details>
    </div>
  );
}

function MeetingList({ title, items, empty, tone }: { title: string; items: { fecha: string; cliente: string; empresa: string }[]; empty: string; tone?: "bad" }) {
  return (
    <Section title={`${title} (${items.length})`}>
      {items.length === 0 ? <div className="text-sm text-ink-muted">{empty}</div> : (
        <ul className="divide-y divide-black/5 text-sm max-h-[320px] overflow-y-auto">
          {items.map((m, i) => (
            <li key={i} className="py-1.5 flex gap-3">
              <span className={`tabular-nums w-12 shrink-0 ${tone === "bad" ? "text-danger-fg" : "text-ink-muted"}`}>{dmy(m.fecha)}</span>
              <span className="text-ink truncate">{m.empresa || "—"}</span>
              <span className="text-ink-muted ml-auto shrink-0">{m.cliente}</span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
