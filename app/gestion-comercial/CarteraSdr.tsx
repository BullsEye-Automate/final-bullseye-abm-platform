"use client";

// Vista «Cartera SDR» (23-dic-2026, pedido de Ingri): lo que cada SDR ya viene
// trabajando para la cuenta BullsEye, según HubSpot, y su conversión.
import { Fragment, useCallback, useEffect, useState } from "react";
import { IconChevronDown, IconChevronRight, IconLoader2, IconRefresh } from "@tabler/icons-react";
import { gestionados, GRUPOS_E, SIN_SDR, sumar, tasas, trabajadas, type CarteraSdr as Datos, type FilaSdr } from "@/lib/gestionComercial/carteraSdr";

const pct = (x: number | null) => (x === null ? "Sin dato" : `${Math.round(x * 100)}%`);

export default function CarteraSdr() {
  const [data, setData] = useState<Datos | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [solo, setSolo] = useState(false);
  const [abierto, setAbierto] = useState("");

  const cargar = useCallback(async (fresh = false) => {
    setBusy(true); setError("");
    const r = await fetch(`/api/gestion-comercial/cartera-sdr${fresh ? "?fresh=1" : ""}`).catch(() => null), j = await r?.json().catch(() => null);
    if (r?.ok && j) setData(j); else setError(j?.error ?? "No se pudo cargar la cartera de los SDR."); // lo anterior sigue a la vista
    setBusy(false);
  }, []);
  useEffect(() => { void cargar(); }, [cargar]);

  const falla = error && <div role="alert" className="card mt-4 text-sm flex flex-wrap items-center gap-3"><span className="text-danger-fg">{error}</span><button className="btn-secondary text-xs" disabled={busy} onClick={() => void cargar(true)}>Reintentar</button></div>;
  if (!data) return falla || <p className="mt-6 text-sm text-ink-muted"><IconLoader2 size={16} className="animate-spin inline" /> Leyendo la cartera de los SDR en HubSpot…</p>;

  const filas = solo ? data.filas.filter((f) => f.activo) : data.filas, t = solo ? sumar(filas) : data.total, x = tasas(t);
  const kpi = (n: string, v: string | number, d: string) => <div className="card py-4"><p className="text-xs text-ink-muted">{n}</p><p className="text-2xl font-semibold">{v}</p><p className="text-xs text-ink-muted">{d}</p></div>;
  const celdas = (f: FilaSdr) => {
    const y = tasas(f);
    return (
      <>
        <td className="px-2 py-2 text-right border-l font-medium">{f.c.seguimiento}</td>
        <td className="px-2 py-2 text-right">{f.c.porLlamar}</td>
        <td className="px-2 py-2 text-right">{f.c.reunion}</td>
        <td className="px-2 py-2 text-right border-l font-medium">{f.empresas}</td>
        {GRUPOS_E.map(([k]) => <td key={k} className="px-2 py-2 text-right">{f.e[k]}</td>)}
        <td className="px-2 py-2 text-right border-l whitespace-nowrap"><b className="font-medium">{pct(y.empresas)}</b><span className="block text-xs text-ink-muted">{f.e.reunion} de {trabajadas(f)}</span></td>
        <td className="px-2 py-2 text-right whitespace-nowrap"><b className="font-medium">{pct(y.contactos)}</b><span className="block text-xs text-ink-muted">{f.c.reunion} de {gestionados(f)}</span></td>
      </>
    );
  };
  const estados = (titulo: string, xs: [string, number][]) => (
    <div><p className="text-xs font-medium mb-1">{titulo}</p>{xs.length ? <ul className="text-xs text-ink-muted space-y-0.5">{xs.map(([k, n]) => <li key={k} className="flex justify-between gap-4 max-w-sm"><span>{k}</span><span>{n}</span></li>)}</ul> : <p className="text-xs text-ink-muted">Ninguno</p>}</div>
  );
  const th = "px-2 py-2 font-medium";

  return (
    <div className="mt-4 space-y-4">
      {falla}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {kpi("Contactos en seguimiento", t.c.seguimiento, "marcados «Hacer seguimiento»")}
        {kpi("Empresas en movimiento", t.e.gestion + t.e.seguimiento, `${t.e.gestion} en gestión, ${t.e.seguimiento} en seguimiento`)}
        {kpi("Empresas que llegan a reunión", pct(x.empresas), `${t.e.reunion} de ${trabajadas(t)} trabajadas`)}
        {kpi("Contactos que llegan a reunión", pct(x.contactos), `${t.c.reunion} de ${gestionados(t)} gestionados`)}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted" role="group" aria-label="Filtrar SDR">
        {([[false, "Todos los SDR"], [true, "Solo activos"]] as const).map(([k, n]) => <button key={n} aria-pressed={solo === k} onClick={() => setSolo(k)} className={`rounded-full border px-3 py-1 ${solo === k ? "bg-sidebar text-white" : "bg-white text-ink"}`}>{n}</button>)}
        <span className="ml-auto">HubSpot, {new Date(data.at).toLocaleString("es-CL", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Santiago" })}</span>
        <button className="btn-secondary text-xs" disabled={busy} onClick={() => void cargar(true)}>{busy ? <IconLoader2 size={14} className="animate-spin" /> : <IconRefresh size={14} />} Releer HubSpot</button>
      </div>
      {filas.length ? (
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm min-w-[1000px]">
            <thead className="text-xs text-ink-muted">
              <tr><th className={`${th} text-left`} rowSpan={2} scope="col">SDR</th><th className={`${th} border-l`} colSpan={3} scope="colgroup">Contactos</th><th className={`${th} border-l`} colSpan={7} scope="colgroup">Empresas</th><th className={`${th} border-l`} colSpan={2} scope="colgroup">Conversión a reunión</th></tr>
              <tr className="border-b text-right">{["En seguimiento", "Por llamar", "Con reunión", "Cartera", ...GRUPOS_E.map(([, n]) => n), "Empresas", "Contactos"].map((n, i) => <th key={i} scope="col" className={`${th} ${[0, 3, 10].includes(i) ? "border-l" : ""}`}>{n}</th>)}</tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <Fragment key={f.sdr}>
                  <tr className="border-b align-top">
                    <td className="px-2 py-2"><button className="flex items-center gap-1 text-left font-medium" aria-expanded={abierto === f.sdr} onClick={() => setAbierto(abierto === f.sdr ? "" : f.sdr)}>{abierto === f.sdr ? <IconChevronDown size={14} className="shrink-0" /> : <IconChevronRight size={14} className="shrink-0" />}{f.sdr}</button>{f.sdr !== SIN_SDR && f.activo !== true && <span className="block pl-5 text-xs text-ink-muted">{f.activo === false ? "Ya no activo" : "No está en la Maestra"}</span>}</td>
                    {celdas(f)}
                  </tr>
                  {abierto === f.sdr && <tr className="border-b bg-canvas"><td colSpan={13} className="px-8 py-3"><div className="grid sm:grid-cols-2 gap-6">{estados("Empresas por estado", f.estadosE)}{estados("Contactos por estado", f.estadosC)}</div></td></tr>}
                </Fragment>
              ))}
              <tr className="font-medium align-top"><td className="px-2 py-2">Total</td>{celdas(t)}</tr>
            </tbody>
          </table>
        </div>
      ) : <p className="text-sm text-ink-muted">No hay SDR activos con cartera de BullsEye.</p>}
      <div className="text-xs text-ink-muted space-y-1">
        <p>Conversión de empresas: con reunión sobre las ya trabajadas (todas menos las asignadas sin empezar). De contactos: con reunión sobre los ya gestionados (todos menos los por llamar). Es el estado de hoy en HubSpot: si una empresa tuvo reunión y después pasó a otro estado, ya no cuenta como «Con reunión», que incluye también las que ya son clientes.</p>
        <p>«Otras» son las que no califican, sin interés, sin comunicación, para retomar o nutrir. El contacto sin SDR toma el de su empresa.{data.deOtro.empresas + data.deOtro.contactos > 0 && ` Quedan fuera ${data.deOtro.empresas} empresas y ${data.deOtro.contactos} contactos que tienen estado de BullsEye pero hoy figuran con otro cliente.`}</p>
      </div>
    </div>
  );
}
