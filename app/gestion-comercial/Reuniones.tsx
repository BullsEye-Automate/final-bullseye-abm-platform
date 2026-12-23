"use client";

// Vista «Reuniones» (23-dic-2026, pedido de Ingri): las reuniones comerciales de
// BullsEye con la predicción de éxito de Peitho. Solo lectura.
import { useCallback, useEffect, useRef, useState } from "react";
import { IconLoader2 } from "@tabler/icons-react";
import AnalysisView from "@/components/peitho/app/AnalysisView";
import type { MeetingAnalysis } from "@/components/peitho/app/types";
import { dayMonthShort } from "@/lib/celulasSdr/calendar";
import { mismaEmpresa, type Reunion } from "@/lib/gestionComercial/reuniones";
import type { Seguimiento } from "@/lib/gestionComercial/rules";

const API = "/api/gestion-comercial/reuniones";
type Datos = { hoy: string; reuniones: Reunion[]; avisoPeitho: string };
type Filtro = "todas" | "proximas" | "pasadas" | "nota";
const FILTROS: [Filtro, string][] = [["todas", "Todas"], ["proximas", "Próximas"], ["pasadas", "Pasadas"], ["nota", "Con puntuación"]];
const tono = (n: number) => (n >= 4 ? "bg-success-bg text-success-fg" : n >= 3 ? "bg-warning-bg text-warning-fg" : "bg-danger-bg text-danger-fg");

export default function Reuniones({ segs, abrir }: { segs: Seguimiento[]; abrir: (id: string) => void }) {
  const [data, setData] = useState<Datos | null>(null);
  const [error, setError] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const [ver, setVer] = useState<Reunion | null>(null);
  const [detalle, setDetalle] = useState<{ id: string; a: MeetingAnalysis | null; error: string } | null>(null);
  const ref = useRef<HTMLDialogElement>(null);

  const cargar = useCallback(async () => {
    setError("");
    const r = await fetch(API).catch(() => null), j = await r?.json().catch(() => null);
    if (r?.ok && j) setData(j); else setError(j?.error ?? "No se pudieron cargar las reuniones.");
  }, []);
  useEffect(() => { void cargar(); }, [cargar]);
  useEffect(() => {
    if (!ver) { ref.current?.close(); return; }
    ref.current?.showModal();
    const id = ver.peithoId!;
    void (async () => {
      const r = await fetch(`${API}?id=${encodeURIComponent(id)}`).catch(() => null), j = await r?.json().catch(() => null);
      setDetalle({ id, a: j?.analisis ?? null, error: r?.ok ? "" : j?.error ?? "No se pudo cargar el análisis." });
    })();
  }, [ver]);

  if (error) return <div className="card mt-4 text-sm flex flex-wrap items-center gap-3"><span className="text-danger-fg">{error}</span><button className="btn-secondary text-xs" onClick={() => void cargar()}>Reintentar</button></div>;
  if (!data) return <p className="mt-6 text-sm text-ink-muted"><IconLoader2 size={16} className="animate-spin inline" /> Cargando reuniones y puntuaciones de Peitho…</p>;

  const { hoy, reuniones } = data;
  const proxima = (r: Reunion) => r.estado === "Por realizar" && r.exito === null;
  const lista = reuniones.filter((r) => filtro === "todas" || (filtro === "proximas" ? proxima(r) : filtro === "pasadas" ? !proxima(r) : r.exito !== null));
  // Lo próximo, de la más cercana a la más lejana; lo pasado, de la más reciente a la más antigua
  const grupos: [string, Reunion[]][] = [["Próximas", lista.filter(proxima).reverse()], ["Pasadas", lista.filter((r) => !proxima(r))]];
  const notas = reuniones.flatMap((r) => (r.exito === null ? [] : [r.exito]));
  const promedio = notas.length ? (notas.reduce((a, b) => a + b, 0) / notas.length).toLocaleString("es-CL", { maximumFractionDigits: 1 }) : "Sin dato";
  const negocio = (r: Reunion) => segs.filter((s) => mismaEmpresa(s.empresa, r.empresa)).sort((a, b) => Number(a.estado === "cerrado") - Number(b.estado === "cerrado"))[0];
  const kpi = (t: string, v: string | number, n: string) => <div className="card py-4"><p className="text-xs text-ink-muted">{t}</p><p className="text-2xl font-semibold">{v}</p><p className="text-xs text-ink-muted">{n}</p></div>;
  const actual = ver && detalle?.id === ver.peithoId ? detalle : null, a = actual?.a;

  return (
    <div className="mt-4 space-y-4">
      {data.avisoPeitho && <p role="status" className="card py-3 text-sm bg-warning-bg text-warning-fg">{data.avisoPeitho}</p>}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {kpi("Próximas", reuniones.filter(proxima).length, "por realizar")}
        {kpi("Realizadas", reuniones.filter((r) => r.estado === "Realizada").length, "últimos 90 días")}
        {kpi("Éxito promedio", notas.length ? `${promedio} de 5` : promedio, `${notas.length} con puntuación`)}
        {kpi("Con buena opción", notas.filter((n) => n >= 4).length, "puntuación 4 o 5")}
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtrar reuniones">
        {FILTROS.map(([k, t]) => <button key={k} aria-pressed={filtro === k} onClick={() => setFiltro(k)} className={`rounded-full border px-3 py-1 text-xs ${filtro === k ? "bg-sidebar text-white" : "bg-white"}`}>{t}</button>)}
      </div>
      {grupos.map(([t, g]) => g.length > 0 && (
        <section key={t}>
          <h2 className="font-semibold mb-2">{t} <span className="font-normal text-ink-muted">{g.length}</span></h2>
          <div className="card overflow-x-auto p-0">
            <table className="w-full text-sm min-w-[860px]">
              <thead><tr className="text-left text-xs text-ink-muted border-b">{["Fecha", "Empresa y contacto", "Estado", "Éxito según Peitho", "En la cartera", "Agendó"].map((h) => <th key={h} className="px-4 py-2 font-medium">{h}</th>)}</tr></thead>
              <tbody>{g.map((r) => {
                const s = negocio(r);
                return (
                  <tr key={r.id} className="border-b last:border-0 align-top">
                    <td className="px-4 py-2 whitespace-nowrap">{r.fecha === hoy ? "Hoy" : `${dayMonthShort(r.fecha)}${r.fecha.slice(0, 4) !== hoy.slice(0, 4) ? ` ${r.fecha.slice(0, 4)}` : ""}`}{r.hora && <span className="block text-xs text-ink-muted">{r.hora}</span>}</td>
                    <td className="px-4 py-2"><b className="font-medium">{r.empresa}</b><span className="block text-xs text-ink-muted">{[r.contacto, r.cargo].filter(Boolean).join(", ")}</span></td>
                    <td className="px-4 py-2">{r.estado}</td>
                    <td className="px-4 py-2">
                      {r.exito !== null ? <span className={`badge whitespace-nowrap ${tono(r.exito)}`}>{r.exito} de 5</span> : <span className="text-xs text-ink-muted">{r.sinNota}</span>}
                      {r.peithoId && <button className="block text-xs text-brand underline mt-1" onClick={() => { setDetalle(null); setVer(r); }}>Ver análisis</button>}
                    </td>
                    <td className="px-4 py-2">{s ? <button className="text-left underline underline-offset-2" onClick={() => abrir(s.id)}>{s.estado === "cerrado" ? s.cierre : s.etapa}</button> : <span className="text-xs text-ink-muted">No está</span>}</td>
                    <td className="px-4 py-2 text-xs">{r.responsable || "Sin dato"}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
        </section>
      ))}
      {!lista.length && <p className="text-sm text-ink-muted">No hay reuniones con este filtro.</p>}
      <p className="text-xs text-ink-muted">Son las reuniones de la planilla con cliente BullsEye, desde hace 90 días en adelante, sea quien sea que las agendó. La puntuación la calcula Peitho al analizar la grabación: 1 es poca opción de cierre y 5 es mucha. No cambia la probabilidad de la cartera.</p>

      <dialog ref={ref} onClose={() => setVer(null)} aria-labelledby="gc-reunion" className="rounded-card p-5 w-[min(860px,calc(100vw-24px))] max-h-[92vh] overflow-auto backdrop:bg-black/40">
        {ver && (
          <>
            <div className="flex items-start justify-between gap-3 mb-4"><h2 id="gc-reunion" className="text-lg font-semibold">{ver.empresa}, {dayMonthShort(ver.fecha)}</h2><button className="btn-secondary text-xs" onClick={() => setVer(null)}>Cerrar</button></div>
            {!actual ? <p className="text-sm text-ink-muted"><IconLoader2 size={16} className="animate-spin inline" /> Cargando análisis…</p>
              : actual.error ? <p role="alert" className="text-sm text-danger-fg">{actual.error}</p>
              : !a ? <p className="text-sm text-ink-muted">Peitho aún no tiene el análisis de esta reunión.</p>
              : a.reunion_valida?.es_reunion_con_prospecto === false ? <p className="text-sm">Peitho no la puntuó porque no parece una reunión con el prospecto. {a.reunion_valida.motivo}</p>
              : <AnalysisView analysis={a} ejecutivo={null} />}
          </>
        )}
      </dialog>
    </div>
  );
}
