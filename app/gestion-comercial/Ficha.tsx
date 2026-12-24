"use client";

// Ficha de un negocio y su resumen al pasar el mouse (23-dic-2026, pedido de Ingri).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { dayMonthShort } from "@/lib/celulasSdr/calendar";
import { delNegocio, tonoNota, ultimaNota, type Reunion } from "@/lib/gestionComercial/reuniones";
import { creacion, ORIGEN, type Seguimiento } from "@/lib/gestionComercial/rules";
import Analisis from "./Analisis";

const plata = (n: number, m: string) => `${m} ${n.toLocaleString("es-CL")}`;
export const oferta = (d: Pick<Seguimiento, "monto" | "variable" | "moneda">) => [d.monto ? `${plata(d.monto, d.moneda)} al mes` : "", d.variable ? `${plata(d.variable, d.moneda)} por reunión` : ""].filter(Boolean).join(" + ");
const fecha = (d: string) => `${dayMonthShort(d)} ${d.slice(0, 4)}`;
const creado = (s: Seguimiento) => { const c = creacion(s); return c.dia ? `${fecha(c.dia)}${c.exacta ? "" : " (primer registro)"}` : "Sin dato"; };
const cierre = (s: Seguimiento) => (s.estado === "cerrado" ? `${s.cierre}${s.cerradoEl ? `, ${fecha(s.cerradoEl)}` : ""}` : s.cierreEst ? fecha(s.cierreEst) : "Sin fecha propia");
export const Nota = ({ n }: { n: number }) => <span className={`badge whitespace-nowrap ${tonoNota(n)}`}>Peitho: {n} de 5</span>;
// `reuniones` es null mientras no se sabe (cargando o Peitho no respondió)
const interes = (s: Seguimiento, l: Reunion[] | null): ReactNode => {
  const r = ultimaNota(s, l ?? []);
  return r ? <><Nota n={r.exito!} /> <span className="text-xs text-ink-muted">reunión del {dayMonthShort(r.fecha)}</span></> : l ? "Sin puntuación de Peitho" : "Sin dato por ahora";
};

export function NombreNegocio({ s, reuniones, abrir }: { s: Seguimiento; reuniones: Reunion[] | null; abrir: () => void }) {
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  const mostrar = (e: { currentTarget: HTMLElement }) => {
    if (!window.matchMedia("(hover: hover)").matches) return;
    const b = e.currentTarget.getBoundingClientRect(), left = Math.max(12, Math.min(b.left, window.innerWidth - 332));
    setPos(b.bottom + 250 > window.innerHeight ? { left, bottom: window.innerHeight - b.top + 6 } : { left, top: b.bottom + 6 });
  };
  // Al desplazar la página, el resumen quedaría lejos de su negocio
  useEffect(() => {
    if (!pos) return;
    const f = () => setPos(null);
    window.addEventListener("scroll", f, true);
    return () => window.removeEventListener("scroll", f, true);
  }, [pos]);
  return (
    <>
      <button type="button" className="text-left underline underline-offset-2" onMouseEnter={mostrar} onMouseLeave={() => setPos(null)} onFocus={(e) => { if (e.currentTarget.matches(":focus-visible")) mostrar(e); }} onBlur={() => setPos(null)} onClick={() => { setPos(null); abrir(); }}>{s.empresa}</button>
      {pos && (
        <div role="tooltip" style={pos} className="fixed z-50 w-80 rounded-xl border bg-white p-3 shadow-lg text-sm font-normal text-ink space-y-1 pointer-events-none">
          <p><b>{s.empresa}</b> <span className="text-xs text-ink-muted">{s.estado === "cerrado" ? s.cierre : s.etapa}</span></p>
          <p className="text-xs"><span className="text-ink-muted">Creado:</span> {creado(s)}</p>
          <p className="text-xs"><span className="text-ink-muted">Interés:</span> {interes(s, reuniones)}</p>
          <p className="text-xs"><span className="text-ink-muted">Vendedor:</span> {s.vendedor || "Sin definir"}</p>
          <p className="text-xs"><span className="text-ink-muted">Servicios:</span> {s.servicios?.join(", ") || "Sin definir"}</p>
          <p className="text-xs"><span className="text-ink-muted">Oferta:</span> {oferta(s) || "Sin monto"}</p>
          <p className="text-xs"><span className="text-ink-muted">Cierre estimado:</span> {cierre(s)}</p>
          <p className="text-xs"><span className="text-ink-muted">Próximo paso:</span> {s.accion}{s.estado === "activo" && `, ${dayMonthShort(s.fecha)}`}</p>
          <p className="text-xs text-ink-muted">Clic para abrir la ficha</p>
        </div>
      )}
    </>
  );
}

export default function Ficha({ s, prob, reuniones, avisoReuniones, comentarios, acciones, cerrar }: {
  s: Seguimiento; prob: Record<string, number>; reuniones: Reunion[] | null; avisoReuniones: string; comentarios: ReactNode; acciones: ReactNode; cerrar: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [ver, setVer] = useState("");
  useEffect(() => { if (!ref.current?.open) ref.current?.showModal(); }, []);
  const suyas = (reuniones ?? []).filter((r) => delNegocio(s, r)), cambios = s.historial.filter((h) => !h.c);
  const dato = (t: string, v: ReactNode) => <div className="min-w-0"><dt className="text-xs text-ink-muted">{t}</dt><dd className="text-sm break-words">{v}</dd></div>;
  return (
    <dialog ref={ref} onClose={cerrar} aria-labelledby="gc-ficha" className="rounded-card p-5 w-[min(760px,calc(100vw-24px))] max-h-[92vh] overflow-auto backdrop:bg-black/40">
      <div className="flex items-start justify-between gap-3">
        <div><h2 id="gc-ficha" className="text-lg font-semibold">{s.empresa}</h2><p className="text-sm text-ink-muted">{s.estado === "cerrado" ? `Cerrado: ${s.cierre}` : s.etapa}</p></div>
        <button className="btn-secondary text-xs" onClick={() => ref.current?.close()}>Cerrar</button>
      </div>
      <dl className="grid grid-cols-2 md:grid-cols-3 gap-4 mt-4">
        {dato("Interés", interes(s, reuniones))}
        {dato("Vendedor", s.vendedor || "Sin definir")}
        {dato("Tipo de servicio", s.servicios?.join(", ") || "Sin definir")}
        {dato("Oferta", oferta(s) || "Sin monto")}
        {dato(s.estado === "cerrado" ? "Cierre" : "Cierre estimado", cierre(s))}
        {s.estado === "activo" && dato("Probabilidad de cierre", s.prob != null ? `${s.prob}%` : prob[s.etapa] === undefined ? "Sin dato" : `${prob[s.etapa]}% (la de la etapa)`)}
        {dato("Propuesta enviada", s.propuesta ? fecha(s.propuesta) : "Sin fecha")}
        {s.agendo && dato("Reunión agendada por", s.agendo)}
        {dato("Creado", creado(s))}
        {dato("Origen", ORIGEN[s.origen] ?? s.origen)}
        {dato("Contacto", s.contacto || "Sin contacto")}
        {dato("Correo", s.email ? <a className="text-brand underline" href={`mailto:${s.email}`}>{s.email}</a> : "Sin correo")}
      </dl>
      <div className="mt-4 rounded-lg bg-canvas p-3 text-sm space-y-1">
        {s.estado === "activo" && <p><b>Próximo paso:</b> {s.accion}, {fecha(s.fecha)}{s.hora && ` a las ${s.hora}`}</p>}
        {s.contexto && <p className="whitespace-pre-line">{s.contexto}</p>}
        {s.enlace && <a className="text-brand underline text-xs" href={s.enlace} target="_blank" rel="noopener noreferrer">Abrir correo o evento</a>}
      </div>
      <div className="flex flex-wrap gap-2 mt-3">{acciones}</div>

      <h3 className="font-semibold mt-5 mb-1">Reuniones <span className="font-normal text-ink-muted">{reuniones ? suyas.length : ""}</span></h3>
      {avisoReuniones && <p className="text-xs text-warning-fg">{avisoReuniones}</p>}
      {reuniones && !suyas.length && <p className="text-sm text-ink-muted">No hay reuniones registradas en los últimos 90 días ni próximas.</p>}
      <ul className="divide-y">{suyas.map((r) => (
        <li key={r.id} className="py-2 text-sm">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><span>{fecha(r.fecha)} {r.hora}</span><span className="text-ink-muted">{r.estado}</span>{r.exito !== null ? <Nota n={r.exito} /> : <span className="text-xs text-ink-muted">{r.sinNota}</span>}
            {r.peithoId && <button className="text-xs text-brand underline" aria-expanded={ver === r.id} onClick={() => setVer(ver === r.id ? "" : r.id)}>{ver === r.id ? "Ocultar análisis" : "Ver análisis"}</button>}</div>
          {ver === r.id && <div className="mt-3"><Analisis id={r.peithoId!} /></div>}
        </li>))}
      </ul>

      <h3 className="font-semibold mt-5 mb-1">Comentarios</h3>
      {s.historial.some((h) => h.c) ? comentarios : <p className="text-sm text-ink-muted">Sin comentarios.</p>}
      {cambios.length > 0 && <details className="text-xs text-ink-muted mt-3"><summary className="cursor-pointer py-1">Historial ({cambios.length})</summary><ul className="space-y-1">{[...cambios].reverse().map((h, i) => <li key={i}>{dayMonthShort(h.f)}: {h.n}</li>)}</ul></details>}
    </dialog>
  );
}
