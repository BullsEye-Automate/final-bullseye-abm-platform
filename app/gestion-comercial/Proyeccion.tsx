"use client";

// Vista «Proyección» (23-dic-2026, pedido de Cote e Ingri): cuántos negocios trae
// Consuelo y cuánto suman, por mes de cierre, con filtro de fechas.
import { useMemo, useState, type ReactNode } from "react";
import { dayMonthShort, MN, monthEnd, monthStart, shiftMonth } from "@/lib/celulasSdr/calendar";
import { enRango, negocios, porMes, PROB, type Cambio, type Divisa, type Mes, type Seguimiento } from "@/lib/gestionComercial/rules";

const COLOR = { ganado: "#14958A", abierto: "#5B3FB0" };
const mesCorto = (m: string) => `${MN[Number(m.slice(5)) - 1]} ${m.slice(2, 4)}`;
const signo = (d: Divisa) => (d === "USD" ? "US$" : "$");
const dinero = (n: number, d: Divisa) => `${signo(d)}${Math.round(n).toLocaleString("es-CL")}`;
const corto = (n: number, d: Divisa) => (n >= 1e6 ? `${signo(d)}${(n / 1e6).toLocaleString("es-CL", { maximumFractionDigits: 1 })}M` : n >= 1e4 ? `${signo(d)}${Math.round(n / 1e3).toLocaleString("es-CL")}K` : dinero(n, d));

function Columnas({ titulo, nota, meses, abierto, ganado, abiertoNombre, fmt, tope }: {
  titulo: string; nota: string; meses: Mes[]; abierto: (m: Mes) => number; ganado: (m: Mes) => number; abiertoNombre: string; fmt: (n: number) => string; tope: (n: number) => string;
}) {
  const [sobre, setSobre] = useState<string | null>(null);
  const max = Math.max(1, ...meses.map((m) => abierto(m) + ganado(m))), m = meses.find((x) => x.mes === sobre);
  return (
    <figure className="card min-w-0">
      <figcaption><h2 className="font-semibold">{titulo}</h2><p className="text-xs text-ink-muted">{nota}</p></figcaption>
      <div className="flex flex-wrap gap-4 text-xs mt-3">
        <span className="flex items-center gap-1.5"><i className="w-2.5 h-2.5 rounded-sm" style={{ background: COLOR.abierto }} />{abiertoNombre}</span>
        <span className="flex items-center gap-1.5"><i className="w-2.5 h-2.5 rounded-sm" style={{ background: COLOR.ganado }} />Ganados</span>
      </div>
      <p className="text-xs h-5 mt-2" aria-live="polite">{m && <><b>{mesCorto(m.mes)}:</b> {abiertoNombre.toLowerCase()} {fmt(abierto(m))}, ganados {fmt(ganado(m))}</>}</p>
      <div className="overflow-x-auto">
        <div className="flex items-end border-b h-48" style={{ minWidth: meses.length * 52 }} onMouseLeave={() => setSobre(null)}>
          {meses.map((x) => {
            const a = abierto(x), g = ganado(x), px = (n: number) => Math.max(3, (n / max) * 160);
            return (
              <button key={x.mes} type="button" className={`flex-1 h-full flex flex-col items-center justify-end gap-0.5 rounded-t ${sobre === x.mes ? "bg-canvas" : ""}`} onMouseEnter={() => setSobre(x.mes)} onFocus={() => setSobre(x.mes)} onClick={() => setSobre(x.mes)} aria-label={`${mesCorto(x.mes)}: ${abiertoNombre} ${fmt(a)}, ganados ${fmt(g)}`}>
                {a + g > 0 && <span className="text-xs font-medium">{tope(a + g)}</span>}
                {a > 0 && <span className="w-6 rounded-t" style={{ height: px(a), background: COLOR.abierto }} />}
                {g > 0 && <span className={`w-6 ${a > 0 ? "" : "rounded-t"}`} style={{ height: px(g), background: COLOR.ganado }} />}
              </button>
            );
          })}
        </div>
        <div className="flex text-xs text-ink-muted pt-1" style={{ minWidth: meses.length * 52 }}>{meses.map((x) => <span key={x.mes} className="flex-1 text-center">{mesCorto(x.mes)}</span>)}</div>
      </div>
    </figure>
  );
}

export default function Proyeccion({ segs, hoy, cambio, prob, mod, busy, nombre, nota, guardarProb }: {
  segs: Seguimiento[]; hoy: string; cambio: Cambio | null; prob: Record<string, number>; mod: boolean; busy: boolean;
  nombre: (id: string) => ReactNode; nota: (id: string) => ReactNode; guardarProb: (p: Record<string, number>) => void;
}) {
  const [divisa, setDivisa] = useState<Divisa>("USD");
  const [desde, setDesde] = useState(""), [hasta, setHasta] = useState("");
  const [base, setBase] = useState<"ofertado" | "proyectado">("ofertado");
  const [borrador, setBorrador] = useState<Record<string, string> | null>(null);

  const todos = useMemo(() => negocios(segs, { divisa, cambio, prob }), [segs, divisa, cambio, prob]);
  const lista = todos.filter((n) => enRango(n, desde, hasta)), meses = porMes(lista);
  const abiertos = lista.filter((n) => !n.ganado), ganados = lista.filter((n) => n.ganado);
  const suma = (l: typeof lista, c: "valor" | "proyectado") => l.reduce((t, n) => t + (n[c] ?? 0), 0);
  const sinMonto = abiertos.filter((n) => n.valor === null).length, sinFecha = todos.filter((n) => !n.cierre).length;
  const mes = hoy.slice(0, 7), anio = Number(hoy.slice(0, 4));
  const rangos: [string, string, string][] = [
    ["Todo", "", ""], ["Este mes", monthStart(mes), monthEnd(mes)], ["Próximo mes", monthStart(shiftMonth(mes, 1)), monthEnd(shiftMonth(mes, 1))],
    ["Próximos 3 meses", hoy, monthEnd(shiftMonth(mes, 3))], [String(anio), `${anio}-01-01`, `${anio}-12-31`], [String(anio + 1), `${anio + 1}-01-01`, `${anio + 1}-12-31`],
  ];
  const kpi = (t: string, v: string, n = "") => <div className="card py-4"><p className="text-xs text-ink-muted">{t}</p><p className="text-2xl font-semibold">{v}</p><p className="text-xs text-ink-muted">{n}</p></div>;

  return (
    <div className="space-y-4 mt-4">
      <div className="card py-3 space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-ink-muted">Fecha de cierre</span>
          {rangos.map(([t, a, b]) => { const on = desde === a && hasta === b; return <button key={t} aria-pressed={on} className={`chip ${on ? "!bg-brand !text-white" : ""}`} onClick={() => { setDesde(a); setHasta(b); }}>{t}</button>; })}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs text-ink-muted">Desde<input type="date" className="input mt-1 text-ink" value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
          <label className="text-xs text-ink-muted">Hasta<input type="date" className="input mt-1 text-ink" value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
          <label className="text-xs text-ink-muted">Moneda<select className="input mt-1 text-ink" value={divisa} onChange={(e) => setDivisa(e.target.value as Divisa)}><option value="USD">US$ (dólares)</option><option value="CLP">$ (pesos)</option></select></label>
          <label className="text-xs text-ink-muted">Gráfico de montos<select className="input mt-1 text-ink" value={base} onChange={(e) => setBase(e.target.value as typeof base)}><option value="ofertado">Total ofertado</option><option value="proyectado">Proyección según probabilidad</option></select></label>
        </div>
        <p className="text-xs text-ink-muted">{cambio ? `Convertido con la UF a $${Math.round(cambio.uf).toLocaleString("es-CL")} y el dólar a $${Math.round(cambio.dolar).toLocaleString("es-CL")} (${dayMonthShort(cambio.dia)}, mindicador.cl).` : "No se pudo traer el valor de la UF y del dólar: por ahora solo suman los negocios que ya están en la moneda elegida."}</p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {kpi("Negocios por cerrar", String(abiertos.length), sinMonto ? `${sinMonto} sin monto, no suman` : "Todos con monto")}
        {kpi("Total ofertado al mes", dinero(suma(abiertos, "valor"), divisa), "Si se cierran todos")}
        {kpi("Proyección al mes", dinero(suma(abiertos, "proyectado"), divisa), "Según la probabilidad de cada uno")}
        {kpi("Ganados", String(ganados.length), suma(ganados, "valor") ? `${dinero(suma(ganados, "valor"), divisa)} al mes` : "")}
      </div>

      {meses.length ? (
        <div className="grid lg:grid-cols-2 gap-3">
          <Columnas titulo="Número de negocios" nota="Por mes de cierre. Cada empresa cuenta una vez." meses={meses} abierto={(m) => m.porCerrar} ganado={(m) => m.ganados} abiertoNombre="Por cerrar" fmt={String} tope={String} />
          <Columnas titulo={`Monto de los negocios en ${divisa === "USD" ? "US$" : "$"}`} nota="Oferta mensual por mes de cierre, sin lo variable por reunión." meses={meses} abierto={(m) => m[base]} ganado={(m) => m.ganado} abiertoNombre={base === "ofertado" ? "Por cerrar" : "Proyección"} fmt={(n) => dinero(n, divisa)} tope={(n) => corto(n, divisa)} />
        </div>
      ) : <p className="text-sm text-ink-muted">{todos.length ? "No hay negocios con fecha de cierre en este rango." : "Aún no hay negocios en la cartera."}</p>}
      {sinFecha > 0 && <p className="text-sm text-warning-fg">{sinFecha} {sinFecha === 1 ? "negocio no tiene" : "negocios no tienen"} fecha de cierre: no {sinFecha === 1 ? "aparece" : "aparecen"} en los gráficos{desde || hasta ? " ni en este rango" : ""}. {mod && "Ábrelos en la tabla y complétala."}{(desde || hasta) && <button className="underline ml-1" onClick={() => { setDesde(""); setHasta(""); }}>Ver todos</button>}</p>}

      {lista.length > 0 && (
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm min-w-[860px]">
            <thead><tr className="text-left text-xs text-ink-muted border-b">{["Empresa", "Etapa", "Cierre", "Éxito según Peitho", "Oferta al mes", "Probabilidad", "Proyección"].map((t, i) => <th key={t} className={`px-4 py-2 font-medium ${i > 3 ? "text-right" : ""}`}>{t}</th>)}</tr></thead>
            <tbody>{lista.map((n) => (
              <tr key={(n.ganado ? "g" : "") + n.id} className="border-b last:border-0">
                <td className="px-4 py-2 font-medium">{nombre(n.id)}</td>
                <td className="px-4 py-2">{n.ganado ? "Ganado" : n.etapa}</td>
                <td className={`px-4 py-2 whitespace-nowrap ${!n.ganado && n.cierre && n.cierre < hoy ? "text-danger-fg" : ""}`}>{n.cierre ? `${dayMonthShort(n.cierre)} ${n.cierre.slice(0, 4)}` : <span className="text-warning-fg">Sin fecha</span>}{n.porEtapa && <span className="text-xs text-ink-muted"> (por la etapa)</span>}</td>
                <td className="px-4 py-2">{nota(n.id) || <span className="text-xs text-ink-muted">Sin nota</span>}</td>
                <td className="px-4 py-2 text-right tabular-nums">{n.valor === null ? (n.monto ? `${n.moneda} ${n.monto.toLocaleString("es-CL")}` : "Sin monto") : dinero(n.valor, divisa)}</td>
                <td className="px-4 py-2 text-right tabular-nums">{n.ganado ? "" : `${n.prob}%`}</td>
                <td className="px-4 py-2 text-right tabular-nums">{n.ganado || n.proyectado === null ? "" : dinero(n.proyectado, divisa)}</td>
              </tr>))}
            </tbody>
          </table>
        </div>
      )}

      <details className="card py-3 text-sm" onToggle={(e) => { if (!(e.target as HTMLDetailsElement).open) setBorrador(null); }}>
        <summary className="cursor-pointer font-medium">Probabilidad de cierre por etapa</summary>
        <p className="text-xs text-ink-muted mt-2">Se usa en los negocios que no tienen la suya. Los valores iniciales son un punto de partida, no salen de cierres anteriores: ajústenlos con su experiencia.</p>
        <div className="flex flex-wrap items-end gap-3 mt-3">
          {Object.keys(PROB).map((e) => <label key={e} className="text-xs text-ink-muted">{e} (%)<input type="number" min={0} max={100} className="input mt-1 text-ink w-32" disabled={!mod} value={borrador?.[e] ?? String(prob[e])} onChange={(x) => setBorrador({ ...(borrador ?? {}), [e]: x.target.value })} /></label>)}
          {mod && <button className="btn-primary text-xs" disabled={busy || !borrador} onClick={() => { guardarProb({ ...prob, ...Object.fromEntries(Object.entries(borrador!).filter(([, v]) => v.trim() !== "" && Number(v) >= 0 && Number(v) <= 100).map(([k, v]) => [k, Number(v)])) }); setBorrador(null); }}>Guardar</button>}
        </div>
      </details>
    </div>
  );
}
