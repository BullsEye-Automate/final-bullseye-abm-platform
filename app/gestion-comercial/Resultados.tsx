"use client";

// Vista «Resultados» (24-dic-2026, pedido de Cote): score de llamadas, reuniones
// agendadas, propuestas enviadas y cierres, separados por reuniones de Pame y Mati.
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { IconLoader2 } from "@tabler/icons-react";
import { dayMonthShort, MN, shiftMonth } from "@/lib/celulasSdr/calendar";
import { SIN_REUNION, type FilaResultado, type Llamadas } from "@/lib/gestionComercial/resultados";
import { INICIO_SDR, SDR_VENTAS } from "@/lib/gestionComercial/rules";

type Tipo = "reuniones" | "propuestas" | "cierres";
type Score = { filas: Llamadas[]; total: Llamadas };
const TIPOS: [Tipo, string][] = [["reuniones", "Reuniones agendadas"], ["propuestas", "Propuestas enviadas"], ["cierres", "Cierres ganados"]];
const mes = (m: string) => `${MN[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;

export default function Resultados({ hoy, version, abrir }: { hoy: string; version: string; abrir: (id: string) => void }) {
  const actual = hoy.slice(0, 7);
  const [per, setPer] = useState(actual); // «3» = últimos 3 meses
  const [filas, setFilas] = useState<FilaResultado[] | null>(null), [error, setError] = useState("");
  const [score, setScore] = useState<Score | null>(null), [errorScore, setErrorScore] = useState("");
  const [ver, setVer] = useState<{ quien: string; tipo: Tipo } | null>(null);
  const pedido = useRef({ filas: 0, score: 0 }); // la respuesta de un período anterior no pisa la actual
  const rango = per === "3" ? `desde=${shiftMonth(actual, -2)}&hasta=${actual}` : `desde=${per}&hasta=${per}`;

  const pedir = useCallback(async (extra: string) => {
    const r = await fetch(`/api/gestion-comercial/resultados?${rango}${extra}`).catch(() => null), j = await r?.json().catch(() => null);
    return r?.ok && j ? { j, e: "" } : { j: null, e: (j?.error as string) ?? "No se pudieron cargar los datos." };
  }, [rango]);
  const cargar = useCallback(async () => {
    const n = ++pedido.current.filas; setError("");
    const { j, e } = await pedir("");
    if (n === pedido.current.filas) { if (j) setFilas(j.filas); setError(e); }
  }, [pedir]);
  const cargarScore = useCallback(async () => {
    const n = ++pedido.current.score; setScore(null); setErrorScore("");
    const { j, e } = await pedir("&llamadas=1");
    if (n === pedido.current.score) { setScore(j); setErrorScore(e); }
  }, [pedir]);
  useEffect(() => { setFilas(null); setVer(null); void cargarScore(); }, [cargarScore]);
  // `version` cambia cuando alguien edita la cartera
  useEffect(() => { void cargar(); }, [cargar, version]);

  // Antes de que partan, un cero parecería un mal resultado
  const sinPartir = (quien: string) => SDR_VENTAS.includes(quien) && (hoy < INICIO_SDR || (per !== "3" && per < INICIO_SDR.slice(0, 7)));
  const celdaScore = (quien: string) => {
    if (sinPartir(quien)) return <span className="text-ink-muted">Parte el 4 de enero</span>;
    if (quien === SIN_REUNION) return <span className="text-ink-muted">No aplica</span>;
    if (errorScore) return <span className="text-ink-muted">Sin dato</span>;
    if (!score) return <span className="text-xs text-ink-muted"><IconLoader2 size={14} className="animate-spin inline" /> Leyendo Allo…</span>;
    const l = quien === "Total" ? score.total : score.filas.find((x) => x.quien === quien)!;
    return (
      <>
        {l.score !== null ? <><b className="font-medium">{l.score}</b> de 100</> : <span className="text-ink-muted">Sin llamadas con score</span>}
        <span className="block text-xs text-ink-muted">{l.llamadas} {l.llamadas === 1 ? "llamada" : "llamadas"}, {l.evaluadas} con score</span>
      </>
    );
  };
  // «Sin reunión registrada» solo aparece si hay algo que mostrar
  const visibles = (filas ?? []).filter((f) => f.quien !== SIN_REUNION || f.propuestas.length + f.cierres.length > 0);
  const abierta = ver && visibles.find((f) => f.quien === ver.quien);
  const th = "px-4 py-2 font-medium";

  return (
    <div className="mt-4 space-y-4">
      <label className="flex flex-wrap items-center gap-2 text-sm">Período
        <select className="input w-auto" value={per} onChange={(e) => setPer(e.target.value)}>{Array.from({ length: 6 }, (_, i) => shiftMonth(actual, -i)).map((m) => <option key={m} value={m}>{mes(m)}</option>)}<option value="3">Últimos 3 meses</option></select>
      </label>
      {error && <div role="alert" className="card text-sm flex flex-wrap items-center gap-3"><span className="text-danger-fg">{error}</span><button className="btn-secondary text-xs" onClick={() => void cargar()}>Reintentar</button></div>}
      {errorScore && <div role="alert" className="card text-sm flex flex-wrap items-center gap-3"><span className="text-danger-fg">No se pudo leer el score de llamadas en Allo.</span><button className="btn-secondary text-xs" onClick={() => void cargarScore()}>Reintentar</button></div>}
      {!filas ? !error && <p className="text-sm text-ink-muted"><IconLoader2 size={16} className="animate-spin inline" /> Cargando resultados…</p> : (
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm min-w-[760px]">
            <thead className="text-xs text-ink-muted"><tr className="border-b text-left"><th scope="col" className={th}>Reunión agendada por</th><th scope="col" className={th}>Score de llamadas</th>{TIPOS.map(([k, t]) => <th key={k} scope="col" className={`${th} text-right`}>{t}</th>)}</tr></thead>
            <tbody>
              {visibles.map((f) => (
                <Fragment key={f.quien}>
                  <tr className="border-b align-top">
                    <th scope="row" className="px-4 py-3 text-left font-medium">{f.quien}</th>
                    <td className="px-4 py-3">{celdaScore(f.quien)}</td>
                    {TIPOS.map(([k, t]) => { const n = f[k].length, on = ver?.quien === f.quien && ver.tipo === k; return <td key={k} className="px-4 py-3 text-right text-base">{n ? <button className="underline decoration-dotted underline-offset-4 hover:text-brand" aria-expanded={on} aria-label={`Ver ${t.toLowerCase()}, ${f.quien}: ${n}`} onClick={() => setVer(on ? null : { quien: f.quien, tipo: k })}>{n}</button> : sinPartir(f.quien) ? <span className="text-ink-muted" title="Aún no parte">–</span> : 0}</td>; })}
                  </tr>
                  {ver && abierta === f && f[ver.tipo].length > 0 && (
                    <tr className="border-b bg-canvas"><td colSpan={5} className="p-0"><div className="sticky left-0 w-[calc(100vw-6rem)] max-w-3xl px-4 py-3">
                      <p className="text-xs text-ink-muted mb-2">{TIPOS.find(([k]) => k === ver.tipo)![1]}, {f.quien}</p>
                      <ul className="divide-y rounded-lg border bg-white">{f[ver.tipo].map((x) => <li key={x.id} className="px-3 py-2 flex flex-wrap items-baseline justify-between gap-x-4"><span>{x.seg ? <button className="font-medium text-brand hover:underline text-left" onClick={() => abrir(x.seg!)}>{x.empresa}</button> : <b className="font-medium">{x.empresa}</b>}{x.detalle && <span className="block text-xs text-ink-muted">{x.detalle}</span>}</span><span className="text-xs text-ink-muted">{dayMonthShort(x.fecha)}</span></li>)}</ul>
                    </div></td></tr>
                  )}
                </Fragment>
              ))}
              <tr className="align-top font-medium"><th scope="row" className="px-4 py-3 text-left">Total</th><td className="px-4 py-3 font-normal">{celdaScore("Total")}</td>{TIPOS.map(([k]) => <td key={k} className="px-4 py-3 text-right text-base">{visibles.reduce((t, f) => t + f[k].length, 0)}</td>)}</tr>
            </tbody>
          </table>
        </div>
      )}
      <div className="text-xs text-ink-muted space-y-1">
        <p>Haz clic en un número para ver de qué empresas se trata. Las reuniones cuentan por la fecha en que se agendaron; las propuestas, por la fecha en «Propuesta enviada el» del negocio; los cierres, por la fecha en que se marcó «Ganado».</p>
        <p>Cada propuesta y cierre va a quien agendó la reunión de esa empresa en la planilla de reuniones. Si no corresponde, se corrige al editar el negocio, en «Reunión agendada por».</p>
        <p>El score es el que pone Allo a las conversaciones, en las llamadas hechas desde la línea de BullsEye. Las llamadas de Pame y Mati cuentan desde el 4 de enero de 2027.</p>
      </div>
    </div>
  );
}
