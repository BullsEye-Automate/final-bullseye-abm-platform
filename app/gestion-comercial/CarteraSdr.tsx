"use client";

// Vista «Cartera SDR» (23-dic-2026, pedido de Ingri): lo que cada SDR ya viene
// trabajando para la cuenta BullsEye, según HubSpot, y su conversión.
import { Fragment, useCallback, useEffect, useState } from "react";
import { IconChevronDown, IconChevronRight, IconLoader2, IconRefresh } from "@tabler/icons-react";
import { gestionados, GRUPOS_C, GRUPOS_E, SIN_SDR, sumar, tasas, trabajadas, type CarteraSdr as Datos, type FilaSdr } from "@/lib/gestionComercial/carteraSdr";

const pct = (x: number | null) => (x === null ? "Sin dato" : `${Math.round(x * 100)}%`);
type Tipo = "E" | "C";
type Ver = { sdr: string; tipo: Tipo; g: string };

// Empresas o contactos de un SDR; el nombre abre su ficha en HubSpot
function Detalle({ f, ver, setVer, portal }: { f: FilaSdr; ver: Ver; setVer: (v: Ver) => void; portal: number }) {
  const [q, setQ] = useState(""), [n, setN] = useState(50);
  useEffect(() => setN(50), [ver, q]);
  const deE = ver.tipo === "E", todos = deE ? f.listaE : f.listaC, grupos: [string, string][] = deE ? GRUPOS_E : GRUPOS_C;
  const plano = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const xs = todos.filter((x) => (!ver.g || x.g === ver.g) && plano(`${x.n} ${x.emp ?? ""} ${x.cargo ?? ""} ${x.estado}`).includes(plano(q.trim())));
  const chip = (on: boolean, t: string, ir: () => void) => <button key={t} aria-pressed={on} onClick={ir} className={`rounded-full border px-3 py-1 text-xs ${on ? "bg-sidebar text-white" : "bg-white text-ink"}`}>{t}</button>;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {chip(deE, `Empresas (${f.empresas})`, () => setVer({ ...ver, tipo: "E", g: "" }))}
        {chip(!deE, `Contactos (${f.contactos})`, () => setVer({ ...ver, tipo: "C", g: "" }))}
      </div>
      <div className="flex flex-wrap gap-2 items-center">
        <select aria-label="Estado" className="input w-auto text-xs py-1" value={ver.g} onChange={(e) => setVer({ ...ver, g: e.target.value })}>
          <option value="">Todos los estados</option>
          {grupos.map(([k, t]) => <option key={k} value={k}>{t} ({todos.filter((x) => x.g === k).length})</option>)}
        </select>
        <input aria-label="Buscar" className="input w-56 text-xs py-1" placeholder={deE ? "Buscar empresa" : "Buscar contacto, empresa o cargo"} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {xs.length ? (
        <ul className="divide-y rounded-lg border bg-white">
          {xs.slice(0, n).map((x) => (
            <li key={x.id} className="px-3 py-2 flex flex-wrap items-baseline justify-between gap-x-4">
              <span className="min-w-0"><a className="font-medium text-brand hover:underline" target="_blank" rel="noreferrer" title="Abrir en HubSpot" href={`https://app.hubspot.com/contacts/${portal}/record/${deE ? "0-2" : "0-1"}/${x.id}`}>{x.n}</a>{(x.cargo || x.emp) && <span className="block text-xs text-ink-muted">{[x.cargo, x.emp].filter(Boolean).join(" · ")}</span>}</span>
              <span className="text-xs text-ink-muted">{x.estado}</span>
            </li>
          ))}
        </ul>
      ) : <p className="text-xs text-ink-muted">No hay {deE ? "empresas" : "contactos"} con ese filtro.</p>}
      {xs.length > n && <button className="btn-secondary text-xs" onClick={() => setN(n + 100)}>Ver más ({xs.length - n})</button>}
    </div>
  );
}

export default function CarteraSdr() {
  const [data, setData] = useState<Datos | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [solo, setSolo] = useState(true);
  const [ver, setVer] = useState<Ver | null>(null);

  const cargar = useCallback(async (fresh = false) => {
    setBusy(true); setError("");
    const r = await fetch(`/api/gestion-comercial/cartera-sdr${fresh ? "?fresh=1" : ""}`).catch(() => null), j = await r?.json().catch(() => null);
    if (r?.ok && j) setData(j); else setError(j?.error ?? "No se pudo cargar la cartera de los SDR."); // lo anterior sigue a la vista
    setBusy(false);
  }, []);
  useEffect(() => { void cargar(); }, [cargar]);

  const falla = error && <div role="alert" className="card mt-4 text-sm flex flex-wrap items-center gap-3"><span className="text-danger-fg">{error}</span><button className="btn-secondary text-xs" disabled={busy} onClick={() => void cargar(true)}>Reintentar</button></div>;
  if (!data) return falla || <p className="mt-6 text-sm text-ink-muted"><IconLoader2 size={16} className="animate-spin inline" /> Leyendo la cartera de los SDR en HubSpot…</p>;

  // Si la Maestra no se pudo leer, nadie figura como activo: se muestran todos
  const sabe = data.filas.some((f) => f.activo), filtra = solo && sabe;
  const filas = filtra ? data.filas.filter((f) => f.activo) : data.filas, t = filtra ? sumar(filas) : data.total, x = tasas(t);
  const kpi = (n: string, v: string | number, d: string) => <div className="card py-4"><p className="text-xs text-ink-muted">{n}</p><p className="text-2xl font-semibold">{v}</p><p className="text-xs text-ink-muted">{d}</p></div>;
  const celdas = (f: FilaSdr) => {
    const y = tasas(f);
    const num = (tipo: Tipo, g: string, v: number, que: string) => {
      const on = ver?.sdr === f.sdr && ver.tipo === tipo && ver.g === g;
      return f.sdr === "Total" || !v ? v : <button className="underline decoration-dotted underline-offset-4 hover:text-brand" aria-label={`Ver ${que} de ${f.sdr}: ${v}`} aria-expanded={on} onClick={() => setVer(on ? null : { sdr: f.sdr, tipo, g })}>{v}</button>;
    };
    return (
      <>
        <td className="px-2 py-2 text-right border-l font-medium">{num("C", "seguimiento", f.c.seguimiento, "contactos en seguimiento")}</td>
        <td className="px-2 py-2 text-right">{num("C", "porLlamar", f.c.porLlamar, "contactos por llamar")}</td>
        <td className="px-2 py-2 text-right">{num("C", "reunion", f.c.reunion, "contactos con reunión")}</td>
        <td className="px-2 py-2 text-right border-l font-medium">{num("E", "", f.empresas, "empresas")}</td>
        {GRUPOS_E.map(([k, n]) => <td key={k} className="px-2 py-2 text-right">{num("E", k, f.e[k], `empresas, ${n.toLowerCase()}`)}</td>)}
        <td className="px-2 py-2 text-right border-l whitespace-nowrap"><b className="font-medium">{pct(y.empresas)}</b><span className="block text-xs text-ink-muted">{f.e.reunion} de {trabajadas(f)}</span></td>
        <td className="px-2 py-2 text-right whitespace-nowrap"><b className="font-medium">{pct(y.contactos)}</b><span className="block text-xs text-ink-muted">{f.c.reunion} de {gestionados(f)}</span></td>
      </>
    );
  };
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
        {([[true, "Solo activos"], [false, "Todos los SDR"]] as const).map(([k, n]) => <button key={n} aria-pressed={filtra === k} disabled={k && !sabe} onClick={() => setSolo(k)} className={`rounded-full border px-3 py-1 ${filtra === k ? "bg-sidebar text-white" : "bg-white text-ink"}`}>{n}</button>)}
        <span>{sabe ? "Haz clic en un SDR o en un número para ver sus empresas y contactos." : "No se pudo leer en la Maestra quién está activo."}</span>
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
                    <td className="px-2 py-2"><button className="flex items-center gap-1 text-left font-medium" aria-expanded={ver?.sdr === f.sdr} onClick={() => setVer(ver?.sdr === f.sdr ? null : { sdr: f.sdr, tipo: "E", g: "" })}>{ver?.sdr === f.sdr ? <IconChevronDown size={14} className="shrink-0" /> : <IconChevronRight size={14} className="shrink-0" />}{f.sdr}</button>{f.sdr !== SIN_SDR && f.activo !== true && <span className="block pl-5 text-xs text-ink-muted">{f.activo === false ? "Ya no activo" : "No está en la Maestra"}</span>}</td>
                    {celdas(f)}
                  </tr>
                  {ver?.sdr === f.sdr && <tr className="border-b bg-canvas"><td colSpan={13} className="p-0"><div className="sticky left-0 w-[calc(100vw-6rem)] max-w-3xl px-4 py-3"><Detalle f={f} ver={ver} setVer={setVer} portal={data.portal} /></div></td></tr>}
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
