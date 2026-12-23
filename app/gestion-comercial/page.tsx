"use client";

// Comercial → Gestión Comercial (23-dic-2026, pedido de Ingri): la cartera de
// negocios de Consuelo. Embudo, seguimientos por fecha, vista general y lo que
// llega de su correo o de Cote, que se modera antes de entrar a la cartera.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { IconCloudUpload, IconLoader2, IconMail, IconPlus, IconRefresh, IconUpload } from "@tabler/icons-react";
import { addDays, dayLong, dayMonthShort, DN, dow, isBusinessDay } from "@/lib/celulasSdr/calendar";
import Proyeccion from "./Proyeccion";
import Reuniones, { type DatosReuniones } from "./Reuniones";
import Ficha, { Nota, NombreNegocio, oferta } from "./Ficha";
import { ultimaNota } from "@/lib/gestionComercial/reuniones";
import { CIERRES, embudo, ETAPAS, habil, MONEDAS, SERVICIOS, VENDEDORES, type Cambio, type Datos, type Hito, type Propuesta, type Seguimiento } from "@/lib/gestionComercial/rules";

const API = "/api/gestion-comercial";
type Panel = {
  hoy: string; prob: Record<string, number>; cambio: Cambio | null; segs: Seguimiento[]; propuestas: Propuesta[]; puede: { moderar: boolean; conectar: boolean };
  respaldo: { id: string | null; ok: string | null; error: string | null; cuenta: string } | null;
  correo: { conectado: boolean; desde: string | null; ultima: string | null; error: string | null; faltan: number };
};
type Vista = "embudo" | "reuniones" | "proyeccion" | "fecha" | "general" | "revisar";
type Modo = "editar" | "comentar" | "listo" | "mover" | "aprobar" | "proponer";
type Dialogo = { modo: Modo; seg: Seguimiento | null; prop: Propuesta | null };
type Form = Omit<Datos, "monto" | "variable" | "prob"> & { monto: string; variable: string; prob: string; nota: string };

const VISTAS: [Vista, string][] = [["embudo", "Embudo"], ["reuniones", "Reuniones"], ["proyeccion", "Proyección"], ["fecha", "Por fecha"], ["general", "Vista general"], ["revisar", "Por revisar"]];
const GMAIL: Record<string, string> = {
  ok: "Tu Gmail quedó conectado. La primera lectura revisa los últimos 30 días.",
  sesion: "Solo Consuelo puede conectar su Gmail, entrando al portal con su propia sesión.",
  cuenta: "Elegiste otra cuenta de Google. Conecta tu casilla de BullsEye.",
  permiso: "Falta el permiso para leer el correo. Vuelve a conectar y deja marcada esa casilla.",
  cancelado: "No se conectó el Gmail: la autorización se canceló.",
  error: "Google no completó la conexión. Vuelve a intentarlo; si se repite, avísale a Ingri.",
};
const plata = (n: number, m: string) => `${m} ${n.toLocaleString("es-CL")}`;
const montos = (m: Record<string, number>) => Object.entries(m).map(([k, v]) => plata(v, k)).join(" · ");
const momento = (iso: string) => new Date(iso).toLocaleString("es-CL", { timeZone: "America/Santiago", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const orden = (a: Seguimiento, b: Seguimiento) => (a.fecha + (a.hora || "99")).localeCompare(b.fecha + (b.hora || "99"));
const minus = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const aNumero = (s: string) => (s.trim() ? Number(s.trim().replace(",", ".")) : null);
const aForm = (d: Datos): Form => ({ empresa: d.empresa, contacto: d.contacto, email: d.email, etapa: d.etapa, accion: d.accion, contexto: d.contexto, fecha: d.fecha, hora: d.hora, moneda: d.moneda, sugerida: d.sugerida, monto: d.monto?.toString() ?? "", variable: d.variable?.toString() ?? "", cierreEst: d.cierreEst ?? "", prob: d.prob?.toString() ?? "", servicios: d.servicios ?? [], vendedor: d.vendedor ?? "", nota: "" });
const QUIEN: Record<string, string> = { ccontador: "Consuelo", ihincapie: "Ingri", jkarmy: "Cote" };
const quien = (by?: string) => { const u = (by ?? "").split("@")[0]; return QUIEN[u] ?? u; };
const Comentarios = ({ de }: { de: Hito[] }) => {
  const l = de.filter((h) => h.c).reverse();
  return l.length ? <ul className="space-y-1.5">{l.map((h, i) => <li key={i} className="text-sm rounded-lg bg-canvas px-3 py-2 whitespace-pre-line break-words"><span className="text-xs text-ink-muted">{quien(h.by)}, {dayMonthShort(h.f)}</span><br />{h.n}</li>)}</ul> : null;
};
function calendario(s: Seguimiento) {
  const f = s.fecha.replace(/-/g, ""), [h, m] = (s.hora || "09:30").split(":").map(Number), fin = Math.min(h * 60 + m + 15, 1439);
  const z = (t: number) => `${f}T${String(Math.floor(t / 60)).padStart(2, "0")}${String(t % 60).padStart(2, "0")}00`;
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: "TEMPLATE", text: `Seguimiento ${s.empresa}: ${s.accion}`, dates: `${z(h * 60 + m)}/${z(fin)}`, ctz: "America/Santiago", details: s.contexto })}`;
}

export default function GestionComercialPage() {
  const [data, setData] = useState<Panel | null>(null);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState<{ t: string; deshacer?: string } | null>(null);
  const [vista, setVista] = useState<Vista>("embudo");
  const [etapa, setEtapa] = useState("");
  const [vendedor, setVendedor] = useState(""); // "" = todos, "-" = sin definir
  const [buscar, setBuscar] = useState("");
  const [cerrados, setCerrados] = useState(false);
  const [dia, setDia] = useState("");
  const [busy, setBusy] = useState(false);
  const [dlg, setDlg] = useState<Dialogo | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [falla, setFalla] = useState("");
  const [faltas, setFaltas] = useState<string[]>([]);
  const [link, setLink] = useState<string | null>(null);
  const [reu, setReu] = useState<{ data: DatosReuniones | null; error: string }>({ data: null, error: "" });
  const [ficha, setFicha] = useState("");
  const ref = useRef<HTMLDialogElement>(null), archivo = useRef<HTMLInputElement>(null);

  const cargar = useCallback(async () => {
    const r = await fetch(API), j = await r.json().catch(() => ({}));
    if (!r.ok) { setError(j.error || "No se pudo cargar la cartera."); return false; }
    setError(""); setData(j); return true;
  }, []);
  // Aparte: Peitho puede tardar y la cartera no lo espera
  const cargarReu = useCallback(async () => {
    setReu((x) => ({ ...x, error: "" })); // al actualizar, lo anterior sigue a la vista
    const r = await fetch(`${API}/reuniones`).catch(() => null), j = await r?.json().catch(() => null);
    setReu(r?.ok && j ? { data: j, error: "" } : { data: null, error: j?.error ?? "No se pudieron cargar las reuniones." });
    return !!(r?.ok && j);
  }, []);
  useEffect(() => {
    void cargar(); void cargarReu();
    const q = new URLSearchParams(window.location.search), g = q.get("gmail"), v = q.get("vista") as Vista;
    if (g && GMAIL[g]) setAviso({ t: GMAIL[g] });
    if (VISTAS.some(([k]) => k === v)) setVista(v);
    if (g) window.history.replaceState({}, "", "/gestion-comercial");
  }, [cargar, cargarReu]);
  useEffect(() => { if (dlg && !ref.current?.open) ref.current?.showModal(); if (!dlg && ref.current?.open) ref.current.close(); }, [dlg]);

  async function actualizar() {
    setBusy(true); setAviso(null);
    try { const [ok, reuOk] = await Promise.all([cargar(), cargarReu()]); setAviso({ t: !ok ? "No se pudo actualizar la cartera. Inténtalo de nuevo." : reuOk ? "Datos actualizados." : "Cartera actualizada, pero no se pudieron traer las reuniones." }); }
    catch { setAviso({ t: "No se pudo actualizar. Revisa tu conexión e inténtalo de nuevo." }); }
    finally { setBusy(false); }
  }
  const ir = (v: Vista) => { setVista(v); window.history.replaceState({}, "", `/gestion-comercial?vista=${v}`); };

  async function hacer(body: Record<string, unknown>, ok: string | ((j: any) => string), deshacer?: string): Promise<boolean> {
    setBusy(true); setFalla(""); setAviso(null);
    try {
      const r = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "No se guardó. Inténtalo de nuevo.");
      setDlg(null); setAviso({ t: typeof ok === "string" ? ok : ok(j), deshacer: deshacer ?? j.id });
      return true;
    } catch (e) {
      if (dlg) setFalla((e as Error).message); else setAviso({ t: (e as Error).message });
      return false;
    } finally { await cargar().catch(() => {}); setBusy(false); }
  }

  function abrir(modo: Modo, seg: Seguimiento | null, prop: Propuesta | null = null) {
    const hoy = data!.hoy;
    const base: Datos = prop?.datos ?? seg ?? { empresa: "", contacto: "", email: "", etapa: "En seguimiento", accion: "", contexto: "", fecha: habil(addDays(hoy, 1)), hora: "", monto: null, variable: null, moneda: "UF", sugerida: false, cierreEst: "", prob: null, servicios: [], vendedor: "" };
    setForm({ ...aForm(base), ...(modo === "listo" ? { fecha: habil(addDays(hoy, 7)), hora: "" } : {}) });
    setFalla(""); setDlg({ modo, seg, prop });
  }
  function enviar() {
    if (!dlg || !form) return;
    const { nota, ...f } = form, { seg, prop, modo } = dlg, datos = { ...f, monto: aNumero(f.monto), variable: aNumero(f.variable), prob: aNumero(f.prob) };
    if (Number.isNaN(datos.monto) || Number.isNaN(datos.variable)) { setFalla("El monto debe ser un número, sin puntos de miles."); return; }
    const cuando = f.fecha ? dayMonthShort(f.fecha) : "", llave = { id: seg?.id, v: seg?.v };
    if (Number.isNaN(datos.prob)) { setFalla("La probabilidad debe ser un número de 0 a 100."); return; }
    if (modo === "comentar") void hacer({ action: "comentar", ...llave, nota }, "Comentario guardado.", seg!.id);
    else if (modo === "listo") void hacer({ action: "listo", ...llave, nota, datos }, `Listo. Próximo: ${cuando}.`, seg!.id);
    else if (modo === "mover") void hacer({ action: "mover", ...llave, datos }, `Movido al ${cuando}.`, seg!.id);
    else if (modo === "aprobar") void hacer({ action: "aprobar", id: prop!.id, datos }, `${f.empresa}: quedó en la cartera.`);
    else if (modo === "proponer") void hacer({ action: "proponer", id: seg?.id, nota, datos }, "Propuesta enviada. Consuelo o Ingri la revisan.");
    else void hacer({ action: "guardar", ...llave, nota, datos }, "Guardado.");
  }

  const vistos = useMemo(() => (data?.segs ?? []).filter((s) => !vendedor || (s.vendedor || "-") === vendedor), [data, vendedor]);
  const tramos = useMemo(() => (data ? embudo(vistos, data.hoy) : []), [data, vistos]);
  if (error && !data) return <div className="p-6"><div className="card text-sm bg-danger-bg text-danger-fg">{error}</div></div>;
  if (!data) return <div className="p-6 text-sm text-ink-muted"><IconLoader2 size={16} className="animate-spin inline" /> Cargando la cartera…</div>;

  const { hoy, segs, propuestas, puede, correo } = data, mod = puede.moderar;
  // Sin respuesta de Peitho no se afirma que un negocio no tiene nota
  const reuniones = reu.data && !reu.data.avisoPeitho ? reu.data.reuniones : null;
  const nombre = (s: Seguimiento) => <NombreNegocio s={s} reuniones={reuniones} abrir={() => setFicha(s.id)} />;
  const nota = (s: Seguimiento) => { const r = ultimaNota(s, reuniones ?? []); return r && <Nota n={r.exito!} />; };
  const enFicha = segs.find((s) => s.id === ficha);
  const desde = (modo: Modo, s: Seguimiento) => { setFicha(""); abrir(modo, s); };
  const conFiltro = !["reuniones", "revisar"].includes(vista); // esas dos vistas muestran todo
  const activos = (conFiltro ? vistos : segs).filter((s) => s.estado === "activo");
  const q = minus(buscar.trim());
  const filtrados = vistos.filter((s) => (s.estado === "cerrado") === cerrados && (!etapa || s.etapa === etapa) && (!q || minus(`${s.empresa} ${s.contacto}`).includes(q))).sort(orden);
  const atrasados = activos.filter((s) => s.fecha < hoy).length, paraHoy = activos.filter((s) => s.fecha === hoy).length;
  const max = Math.max(1, ...tramos.map((t) => t.negocios)), anio = hoy.slice(0, 4);
  const cerradosDe = (c: string) => vistos.filter((s) => s.estado === "cerrado" && s.cierre === c && s.cerradoEl.startsWith(anio)).length;
  const dias: string[] = [];
  for (let d = hoy; dias.length < 10; d = addDays(d, 1)) if (isBusinessDay(d)) dias.push(d);

  const tarjeta = (s: Seguimiento) => {
    const n = Math.round((Date.parse(hoy) - Date.parse(s.fecha)) / 864e5), activo = s.estado === "activo", tarde = activo && n > 0;
    return (
      <article key={s.id} className="card grid gap-3 md:grid-cols-[92px_minmax(0,1fr)_auto]">
        <div className={`text-sm font-semibold ${tarde ? "text-danger-fg" : ""}`}>{dayMonthShort(s.fecha)}<div className="text-xs font-normal">{tarde ? `${n} ${n === 1 ? "día" : "días"} tarde` : `${DN[dow(s.fecha)]} ${s.hora}`}</div></div>
        <div className="min-w-0 space-y-1">
          <h3 className="font-semibold">{nombre(s)} <span className="text-xs font-normal text-ink-muted">{activo ? s.etapa : s.cierre}</span> {nota(s)}</h3>
          <p className="text-sm">{s.accion}</p>
          {s.novedad && <p className="text-sm text-success-fg">Novedad: {s.novedad}</p>}
          {s.contexto && <p className="text-sm text-ink-muted whitespace-pre-line">{s.contexto}</p>}
          {(oferta(s) || s.servicios?.length > 0) && <p className="text-xs font-medium">{[s.servicios?.join(", "), oferta(s)].filter(Boolean).join(" · ")}</p>}
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
            {(s.contacto || s.email) && <span className="text-ink-muted break-all">{[s.contacto, s.email].filter(Boolean).join(" · ")}</span>}
            <span className="text-ink-muted">Vendedor: {s.vendedor || "sin definir"}</span>
            {s.enlace && <a className="text-brand underline" href={s.enlace} target="_blank" rel="noopener noreferrer">Abrir correo o evento</a>}
            {activo && !s.agendado && <a className="text-brand underline" href={calendario(s)} target="_blank" rel="noopener noreferrer">Poner en mi calendario</a>}
            {activo && s.sugerida && <span className="text-warning-fg">Fecha sugerida</span>}
          </div>
          <Comentarios de={s.historial} />
          {s.historial.some((h) => !h.c) && (
            <details className="text-xs text-ink-muted"><summary className="cursor-pointer py-1">Historial ({s.historial.filter((h) => !h.c).length})</summary>
              <ul className="space-y-1">{s.historial.filter((h) => !h.c).reverse().map((h, i) => <li key={i}>{dayMonthShort(h.f)}: {h.n}</li>)}</ul>
            </details>
          )}
        </div>
        <div className="flex md:flex-col gap-2">
          {!mod ? activo && <button className="btn-secondary text-xs" onClick={() => abrir("proponer", s)}>Proponer cambio</button>
            : activo ? <><button className="btn-primary text-xs" disabled={busy} onClick={() => abrir("listo", s)}>Listo</button><button className="btn-secondary text-xs" disabled={busy} onClick={() => abrir("mover", s)}>Mover</button><button className="btn-secondary text-xs" disabled={busy} onClick={() => abrir("editar", s)}>Editar</button><button className="btn-secondary text-xs" disabled={busy} onClick={() => abrir("comentar", s)}>Comentar</button></>
            : <button className="btn-secondary text-xs" disabled={busy} onClick={() => void hacer({ action: "reabrir", id: s.id, v: s.v }, "Reabierto.", s.id)}>Reabrir</button>}
        </div>
      </article>
    );
  };
  const tabla = (lista: Seguimiento[]) => (
    <div className="card overflow-x-auto p-0">
      <table className="w-full text-sm min-w-[920px]">
        <thead><tr className="text-left text-xs text-ink-muted border-b">{["Empresa", "Próximo paso", "Contacto", "Vendedor", "Oferta", "Éxito según Peitho", "Fecha"].map((t) => <th key={t} className="px-4 py-2 font-medium">{t}</th>)}</tr></thead>
        <tbody>{lista.map((s) => (
          <tr key={s.id} className="border-b last:border-0 align-top">
            <td className="px-4 py-2 font-medium">{nombre(s)}</td>
            <td className="px-4 py-2">{s.accion}</td><td className="px-4 py-2">{s.contacto || "Sin contacto"}</td><td className="px-4 py-2">{s.vendedor || <span className="text-xs text-ink-muted">Sin definir</span>}</td><td className="px-4 py-2 text-xs">{oferta(s) || "Sin monto"}{s.servicios?.length > 0 && <span className="block text-ink-muted">{s.servicios.join(", ")}</span>}</td><td className="px-4 py-2">{nota(s) ?? <span className="text-xs text-ink-muted">{reuniones ? "Sin nota" : "Sin dato"}</span>}</td>
            <td className={`px-4 py-2 whitespace-nowrap ${s.estado === "activo" && s.fecha < hoy ? "text-danger-fg font-medium" : ""}`}>{s.estado === "cerrado" ? s.cierre : s.fecha === hoy ? "Hoy" : dayMonthShort(s.fecha)}{s.estado === "activo" && s.hora ? `, ${s.hora}` : ""}{s.estado === "activo" && s.fecha < hoy ? " (atrasado)" : ""}</td>
          </tr>))}
        </tbody>
      </table>
    </div>
  );
  const titulo = (t: string, n: number, rojo = false) => <h2 className={`font-semibold mt-6 mb-2 ${rojo ? "text-danger-fg" : ""}`}>{t} <span className="font-normal text-ink-muted">{n}</span></h2>;
  const filtro = (
    <div className="flex flex-wrap gap-2 mt-4">
      <input className="input flex-1 min-w-[200px]" type="search" value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar empresa o contacto" aria-label="Buscar" />
      <select className="input w-auto" value={etapa} onChange={(e) => setEtapa(e.target.value)} aria-label="Etapa"><option value="">Todas las etapas</option>{ETAPAS.map((e) => <option key={e}>{e}</option>)}</select>
      <select className="input w-auto" value={cerrados ? "c" : "a"} onChange={(e) => setCerrados(e.target.value === "c")} aria-label="Estado"><option value="a">Activos</option><option value="c">Cerrados</option></select>
    </div>
  );
  const nada = <p className="text-sm text-ink-muted mt-6">{segs.length ? "No hay seguimientos con este filtro." : mod ? "La cartera está vacía. Carga el archivo de seguimientos o agrega el primero." : "La cartera aún está vacía."}</p>;

  const finSemana = addDays(hoy, (7 - dow(hoy)) % 7), prox = addDays(finSemana, 7);
  const grupos: [string, (s: Seguimiento) => boolean][] = cerrados ? [["Cerrados", () => true]]
    : [["Atrasados", (s) => s.fecha < hoy], ["Hoy", (s) => s.fecha === hoy], ["Esta semana", (s) => s.fecha > hoy && s.fecha <= finSemana], ["Próxima semana", (s) => s.fecha > finSemana && s.fecha <= prox], ["Más adelante", (s) => s.fecha > prox]];
  const porFecha = filtrados.filter((s) => cerrados || !dia || s.fecha === dia);
  const subir = async (f: File | undefined) => {
    if (!f) return;
    await hacer({ action: "importar", contenido: await f.text() }, (j) => `${j.cargados} seguimientos cargados.${j.yaEstaban ? ` ${j.yaEstaban} ya estaban y no se tocaron.` : ""}${j.invalidos ? ` ${j.invalidos} no se pudieron leer.` : ""}`);
    if (archivo.current) archivo.current.value = "";
  };
  const inicial = async () => {
    if (!confirm("¿Cargar la pestaña «Inicial» de la planilla? Agrega los negocios que faltan y actualiza los que nadie ha editado en el portal. En los ya editados, solo completa lo vacío.")) return;
    setFaltas([]);
    await hacer({ action: "inicial" }, (j) => { setFaltas(j.errores); return `Planilla cargada: ${j.nuevos} nuevos, ${j.actualizados} actualizados y ${j.sinCambios} sin cambios.${j.errores.length ? ` ${j.errores.length} filas por corregir.` : ""}`; });
  };
  const campo = (k: keyof Form, t: string, p: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block text-xs text-ink-muted">{t}<input className="input mt-1 text-ink" value={String(form![k])} onChange={(e) => setForm({ ...form!, [k]: e.target.value })} {...p} /></label>
  );
  const area = (k: "contexto" | "nota", t: string, ph = "") => <label className="block text-xs text-ink-muted">{t}<textarea className="input mt-1 text-ink" rows={3} placeholder={ph} value={form![k]} onChange={(e) => setForm({ ...form!, [k]: e.target.value })} /></label>;
  const completo = dlg && ["editar", "aprobar", "proponer"].includes(dlg.modo);
  const actual = dlg?.modo === "aprobar" && dlg.prop?.segId ? segs.find((s) => s.id === dlg.prop!.segId) ?? null : null;

  return (
    <div className="max-w-6xl">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Gestión Comercial</h1>
          <p className="text-sm text-ink-muted">{conFiltro && vendedor ? (vendedor === "-" ? "Negocios sin vendedor definido" : `Cartera de ${vendedor}`) : "Cartera completa"}. Hoy, {dayLong(hoy)}: {paraHoy} para hoy, {atrasados} {atrasados === 1 ? "atrasado" : "atrasados"}, {activos.length} activos.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-secondary" disabled={busy} onClick={() => void actualizar()}><IconRefresh size={16} className={busy ? "animate-spin" : ""} /> Actualizar</button>
          {mod && <><input ref={archivo} type="file" accept=".html,.json" className="hidden" onChange={(e) => void subir(e.target.files?.[0])} /><button className="btn-secondary" disabled={busy} onClick={() => archivo.current?.click()}><IconUpload size={16} /> Cargar archivo</button></>}
          <button className="btn-primary" disabled={busy} onClick={() => abrir(mod ? "editar" : "proponer", null)}><IconPlus size={16} /> {mod ? "Agregar negocio" : "Proponer negocio"}</button>
        </div>
      </header>

      {mod && (
        <div className="card mt-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <IconMail size={18} className="shrink-0" />
          <p className="flex-1 min-w-[200px]">
            {!correo.conectado ? (puede.conectar ? "Conecta tu Gmail para que tus correos de venta lleguen aquí como propuestas. El portal solo los lee, con IA; no envía ni borra nada, y guarda solo un resumen de los comerciales, que ve también Ingri." : "Falta que Consuelo conecte su Gmail desde su sesión.")
              : <>Gmail de Consuelo conectado. {correo.ultima ? `Última lectura: ${momento(correo.ultima)}.` : "Aún no se ha leído."}{correo.faltan > 0 && ` Quedan ${correo.faltan} conversaciones para la próxima lectura.`}{correo.error && <span className="text-danger-fg"> {correo.error}</span>}</>}
          </p>
          {puede.conectar && (!correo.conectado || correo.error) && <a className="btn-primary text-xs" href="/api/gestion-comercial/gmail">{correo.conectado ? "Volver a conectar" : "Conectar mi Gmail"}</a>}
          {correo.conectado && <button className="btn-secondary text-xs" disabled={busy} onClick={() => void hacer({ action: "leer" }, (j) => `Se revisaron ${j.revisados} conversaciones: ${j.propuestos} por revisar.`)}><IconRefresh size={14} className={busy ? "animate-spin" : ""} /> Leer ahora</button>}
          {puede.conectar && correo.conectado && <button className="text-xs underline text-ink-muted" disabled={busy} onClick={() => { if (confirm("¿Desconectar tu Gmail? La cartera se mantiene, pero no llegarán más propuestas de tu correo.")) void hacer({ action: "desconectar" }, "Gmail desconectado."); }}>Desconectar</button>}
        </div>
      )}

      {mod && data.respaldo && (
        <div className="card mt-2 py-3 text-sm">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <IconCloudUpload size={18} className="shrink-0" />
            <p className="flex-1 min-w-[200px]">
              {!data.respaldo.id ? "Falta indicar la planilla de Drive donde se respalda la cartera." : <>Respaldo en Drive: cada cambio se copia a la planilla. {data.respaldo.ok && `Última copia: ${momento(data.respaldo.ok)}.`}{data.respaldo.error && <span className="text-danger-fg"> {data.respaldo.error}</span>}</>}
            </p>
            {data.respaldo.id && <a className="text-xs underline text-brand" href={`https://docs.google.com/spreadsheets/d/${data.respaldo.id}/edit`} target="_blank" rel="noopener noreferrer">Abrir planilla</a>}
            {data.respaldo.error && <button className="btn-secondary text-xs" disabled={busy} onClick={() => void hacer({ action: "respaldar" }, "Respaldo al día.")}>Reintentar</button>}
            {data.respaldo.id && <button className="btn-secondary text-xs" disabled={busy} onClick={() => void inicial()}>Cargar pestaña «Inicial»</button>}
            <button className={data.respaldo.id ? "text-xs underline text-ink-muted" : "btn-primary text-xs"} onClick={() => setLink(link === null ? "" : null)}>{link !== null ? "Cancelar" : data.respaldo.id ? "Cambiar planilla" : "Conectar planilla"}</button>
          </div>
          {faltas.length > 0 && <ul role="alert" className="mt-2 text-xs text-danger-fg space-y-1">{faltas.map((x) => <li key={x}>{x}</li>)}</ul>}
          {link !== null && (
            <form className="mt-3 space-y-2" onSubmit={(e) => { e.preventDefault(); void hacer({ action: "respaldo", link }, (j) => `Planilla conectada: ${j.negocios} negocios respaldados.`).then((ok) => { if (ok) setLink(null); }); }}>
              <p className="text-xs text-ink-muted">1. Comparte la planilla como Editor con <b className="break-all select-all">{data.respaldo.cuenta || "la cuenta de servicio del portal"}</b>. 2. Pega aquí su link. El portal escribe solo en dos pestañas, «Portal - Negocios» y «Portal - Historial»; las demás no se tocan.</p>
              <div className="flex flex-wrap gap-2"><input className="input flex-1 min-w-[200px]" type="url" required value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" aria-label="Link de la planilla" /><button className="btn-primary text-xs" disabled={busy}>Conectar</button></div>
            </form>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-1 mt-5 border-b" role="group" aria-label="Vista">
        {VISTAS.map(([k, t]) => <button key={k} aria-pressed={vista === k} onClick={() => ir(k)} className={`px-3 py-2 text-sm -mb-px border-b-2 ${vista === k ? "border-brand text-brand font-medium" : "border-transparent text-ink-muted"}`}>{t}{k === "revisar" && propuestas.length > 0 && <span className="ml-1.5 px-1.5 rounded-full text-xs bg-warning-bg text-warning-fg">{propuestas.length}</span>}</button>)}
      </div>

      {conFiltro && (
        <label className="mt-4 flex flex-wrap items-center gap-2 text-sm">Vendedor
          <select aria-label="Vendedor" className="input w-auto" value={vendedor} onChange={(e) => setVendedor(e.target.value)}><option value="">Todos</option>{VENDEDORES.map((v) => <option key={v}>{v}</option>)}<option value="-">Sin definir</option></select>
        </label>
      )}

      {vista === "embudo" && (
        <>
          <div className="card mt-4 space-y-1">
            {tramos.map((t) => (
              <button key={t.etapa} aria-pressed={etapa === t.etapa} onClick={() => setEtapa(etapa === t.etapa ? "" : t.etapa)} className={`w-full text-left grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[150px_minmax(0,1fr)_260px] items-center gap-x-4 gap-y-1 rounded-lg px-3 py-2 ${etapa === t.etapa ? "bg-brand-tint" : "hover:bg-canvas"} ${t.etapa === "Reactivar" ? "mt-3" : ""}`}>
                <span className="text-sm font-medium">{t.etapa}</span>
                <span className="order-3 md:order-none col-span-2 md:col-span-1 flex items-center gap-2"><span className="h-5 rounded" style={{ width: `${(t.negocios / max) * 88}%`, background: t.etapa === "Reactivar" ? "#9794AC" : "#3D2878" }} /><b className="text-sm">{t.negocios}</b></span>
                <span className="text-xs text-right md:text-left">{montos(t.montos) ? `${montos(t.montos)} al mes` : "Sin monto"}{t.sinMonto > 0 && montos(t.montos) && <span className="text-ink-muted"> · {t.sinMonto} sin monto</span>}{t.atrasados > 0 && <span className="text-danger-fg"> · {t.atrasados} {t.atrasados === 1 ? "atrasado" : "atrasados"}</span>}</span>
              </button>
            ))}
            <p className="text-xs text-ink-muted px-3 pt-3">En {anio}: {cerradosDe("Ganado")} ganados y {cerradosDe("Perdido")} perdidos. Cada empresa cuenta una vez. Los montos son lo ofrecido al mes, sin lo variable por reunión; UF y USD no se suman entre sí.</p>
          </div>
          {(etapa ? [etapa] : tramos.map((t) => t.etapa)).map((e) => { const g = activos.filter((s) => s.etapa === e).sort(orden); return g.length ? <section key={e}>{titulo(e, g.length)}{tabla(g)}</section> : null; })}
          {!activos.length && nada}
        </>
      )}

      {vista === "reuniones" && <Reuniones data={reu.data} error={reu.error} cargar={() => void cargarReu()} segs={segs} abrir={setFicha} />}

      {vista === "proyeccion" && <Proyeccion segs={vistos} hoy={hoy} cambio={data.cambio} prob={data.prob} mod={mod} busy={busy} nombre={(id) => { const s = segs.find((x) => x.id === id); return s && nombre(s); }} nota={(id) => { const s = segs.find((x) => x.id === id); return s && nota(s); }} guardarProb={(prob) => void hacer({ action: "probabilidades", prob }, "Probabilidades guardadas.")} />}

      {vista === "fecha" && (
        <>
          <div className="grid grid-cols-5 lg:grid-cols-10 gap-2 mt-4" role="group" aria-label="Próximos 10 días hábiles">
            {dias.map((d) => { const n = activos.filter((s) => s.fecha === d).length; return <button key={d} aria-pressed={dia === d} onClick={() => setDia(dia === d ? "" : d)} className={`rounded-lg border py-2 text-center text-xs ${dia === d ? "bg-sidebar text-white" : "bg-white"}`}>{d === hoy ? "Hoy" : DN[dow(d)]}<b className={`block text-lg ${n ? "" : "opacity-40"}`}>{n}</b>{dayMonthShort(d)}</button>; })}
          </div>
          {filtro}
          {grupos.map(([t, f]) => { const g = porFecha.filter(f); return g.length ? <section key={t}>{titulo(t, g.length, t === "Atrasados")}<div className="space-y-2">{g.map(tarjeta)}</div></section> : null; })}
          {!porFecha.length && nada}
        </>
      )}

      {vista === "general" && <>{filtro}{ETAPAS.map((e) => { const g = filtrados.filter((s) => s.etapa === e); return g.length ? <section key={e}>{titulo(e, g.length)}{tabla(g)}</section> : null; })}{!filtrados.length && nada}</>}

      {vista === "revisar" && (
        <div className="space-y-2 mt-4">
          <p className="text-sm text-ink-muted">{mod ? "Lo que llegó del correo de Consuelo o de Cote. Nada entra a la cartera hasta que lo apruebes." : "Lo que propusiste y aún no se revisa."}</p>
          {propuestas.map((p) => {
            const s = p.segId ? segs.find((x) => x.id === p.segId) : null;
            return (
              <article key={p.id} className="card grid gap-3 md:grid-cols-[minmax(0,1fr)_auto]">
                <div className="min-w-0 space-y-1 text-sm">
                  <h3 className="font-semibold text-base">{p.datos.empresa} <span className="badge bg-info-bg text-info-fg">{p.origen === "cote" ? "De Cote" : "Del correo"}</span> <span className="badge bg-brand-tint text-brand">{s ? "Cambia un seguimiento" : "Nuevo"}</span></h3>
                  {p.resumen && <p>{p.resumen}</p>}
                  <p><span className="text-ink-muted">Próximo paso:</span> {p.datos.accion}, {dayMonthShort(p.datos.fecha)} {p.datos.hora}{p.datos.sugerida && <span className="text-warning-fg"> (fecha sugerida)</span>}</p>
                  {s && <p className="text-ink-muted">Hoy dice: {s.accion}, {dayMonthShort(s.fecha)}{s.etapa !== p.datos.etapa && `. Etapa: ${s.etapa} → ${p.datos.etapa}`}</p>}
                  <p className="text-xs text-ink-muted">{p.asunto && <>«{p.asunto}» · {p.de} · </>}{momento(p.at)} {p.enlace && <a className="text-brand underline ml-1" href={p.enlace} target="_blank" rel="noopener noreferrer">Abrir correo</a>}</p>
                </div>
                {mod && <div className="flex md:flex-col gap-2"><button className="btn-primary text-xs" disabled={busy} onClick={() => abrir("aprobar", null, p)}>Revisar y aprobar</button><button className="btn-secondary text-xs" disabled={busy} onClick={() => void hacer({ action: "descartar", id: p.id }, "Propuesta descartada.")}>Descartar</button></div>}
              </article>
            );
          })}
          {!propuestas.length && <p className="text-sm text-ink-muted">No hay nada por revisar.</p>}
        </div>
      )}

      {enFicha && (
        <Ficha key={enFicha.id} s={enFicha} prob={data.prob} reuniones={reuniones} avisoReuniones={reu.error || reu.data?.avisoPeitho || (reu.data ? "" : "Cargando reuniones…")} comentarios={<Comentarios de={enFicha.historial} />} cerrar={() => setFicha("")}
          acciones={enFicha.estado === "cerrado" ? null : mod ? <><button className="btn-primary text-xs" onClick={() => desde("editar", enFicha)}>Editar</button><button className="btn-secondary text-xs" onClick={() => desde("comentar", enFicha)}>Comentar</button><button className="btn-secondary text-xs" onClick={() => desde("listo", enFicha)}>Listo</button></> : <button className="btn-secondary text-xs" onClick={() => desde("proponer", enFicha)}>Proponer cambio</button>} />
      )}

      <dialog ref={ref} onClose={() => setDlg(null)} aria-labelledby="gc-titulo" className="rounded-card p-5 w-[min(600px,calc(100vw-24px))] max-h-[92vh] overflow-auto backdrop:bg-black/40">
        {dlg && form && (
          <form className="space-y-3" noValidate onSubmit={(e) => { e.preventDefault(); enviar(); }}>
            <h2 id="gc-titulo" className="text-lg font-semibold">{{ editar: dlg.seg ? "Editar: " : "Nuevo negocio", comentar: "Comentar: ", listo: "Listo: ", mover: "Mover: ", aprobar: "Aprobar: ", proponer: dlg.seg ? "Proponer cambio: " : "Proponer negocio" }[dlg.modo]}{dlg.seg?.empresa ?? dlg.prop?.datos.empresa ?? ""}</h2>
            {actual && <p className="text-xs rounded-lg bg-canvas p-3"><b>Hoy en la cartera:</b> {actual.accion}, {dayMonthShort(actual.fecha)}. {actual.contexto}</p>}
            {completo && (
              <>
                <div className="grid sm:grid-cols-2 gap-3">
                  {campo("empresa", "Empresa")}{campo("contacto", "Contacto")}{campo("email", "Correo", { type: "email" })}
                  <label className="block text-xs text-ink-muted">Etapa<select className="input mt-1 text-ink" value={form.etapa} onChange={(e) => setForm({ ...form, etapa: e.target.value })}>{ETAPAS.map((e) => <option key={e}>{e}</option>)}</select></label>
                  <label className="block text-xs text-ink-muted">Vendedor<select className="input mt-1 text-ink" value={form.vendedor} onChange={(e) => setForm({ ...form, vendedor: e.target.value })}><option value="">Sin definir</option>{VENDEDORES.map((v) => <option key={v}>{v}</option>)}</select></label>
                </div>
                <fieldset>
                  <legend className="text-xs text-ink-muted">Tipo de servicio (puedes elegir más de uno)</legend>
                  <div className="flex flex-wrap gap-2 mt-1">{SERVICIOS.map((x) => { const on = form.servicios.includes(x); return <label key={x} className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm cursor-pointer ${on ? "border-brand bg-brand-tint" : ""}`}><input type="checkbox" checked={on} onChange={() => setForm({ ...form, servicios: on ? form.servicios.filter((y) => y !== x) : [...form.servicios, x] })} />{x}</label>; })}</div>
                </fieldset>
                {campo("accion", "Qué hacer")}{area("contexto", "Contexto")}
                <div className="grid grid-cols-3 gap-3">
                  {campo("monto", "Oferta al mes", { inputMode: "decimal" })}{campo("variable", "Por reunión", { inputMode: "decimal" })}
                  <label className="block text-xs text-ink-muted">Moneda<select className="input mt-1 text-ink" value={form.moneda} onChange={(e) => setForm({ ...form, moneda: e.target.value })}>{MONEDAS.map((e) => <option key={e}>{e}</option>)}</select></label>
                </div>
                <div className="grid grid-cols-2 gap-3">{campo("cierreEst", "Cierre estimado", { type: "date" })}{campo("prob", "Probabilidad de cierre (%)", { inputMode: "decimal", placeholder: data.prob[form.etapa] === undefined ? "" : `${data.prob[form.etapa]} (la de la etapa)` })}</div>
              </>
            )}
            {(dlg.modo === "editar" || dlg.modo === "comentar") && <>{dlg.seg && <Comentarios de={dlg.seg.historial} />}{area("nota", dlg.modo === "editar" ? "Agregar un comentario (opcional)" : "Comentario")}</>}
            {dlg.modo === "listo" && <>{area("nota", "¿Qué pasó?", "Ej.: respondió, pide ajustar el fee")}{campo("accion", "Próximo paso")}</>}
            {dlg.modo === "proponer" && area("nota", "Comentario para Consuelo (opcional)")}
            {dlg.modo !== "comentar" && <><div className="grid grid-cols-2 gap-3">{campo("fecha", "Próximo seguimiento", { type: "date" })}{campo("hora", "Hora (opcional)", { type: "time" })}</div>
            <div className="flex flex-wrap gap-2">{([["Mañana", 1], ["En 3 días", 3], ["En 1 semana", 7], ["En 2 semanas", 14], ["En 1 mes", 30]] as [string, number][]).map(([t, n]) => <button key={t} type="button" className="chip" onClick={() => setForm({ ...form, fecha: habil(addDays(hoy, n)) })}>{t}</button>)}</div></>}
            <p role="alert" className="text-sm text-danger-fg">{falla}</p>
            <div className="flex flex-wrap gap-2"><button className="btn-primary" disabled={busy}>{dlg.modo === "aprobar" ? "Aprobar" : dlg.modo === "proponer" ? "Enviar propuesta" : "Guardar"}</button><button type="button" className="btn-secondary" onClick={() => setDlg(null)}>Cancelar</button></div>
            {dlg.modo === "listo" && <div className="flex flex-wrap gap-2 pt-2 border-t">{CIERRES.map((c) => <button key={c} type="button" className="btn-secondary text-xs" disabled={busy} onClick={() => void hacer({ action: "cerrar", id: dlg.seg!.id, v: dlg.seg!.v, cierre: c, nota: form.nota }, `${dlg.seg!.empresa}: ${c.toLowerCase()}.`, dlg.seg!.id)}>{{ Ganado: "Cerrar: ganado", Perdido: "Cerrar: perdido", Completado: "Sin más seguimiento" }[c]}</button>)}</div>}
          </form>
        )}
      </dialog>

      {aviso && (
        <div role="status" className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 rounded-xl bg-sidebar text-white text-sm px-4 py-3 w-max max-w-[calc(100vw-24px)]">
          <span>{aviso.t}</span>
          {aviso.deshacer && <button className="underline text-accent" disabled={busy} onClick={() => { const s = segs.find((x) => x.id === aviso.deshacer); if (s) void hacer({ action: "deshacer", id: s.id, v: s.v }, "Cambio deshecho."); }}>Deshacer</button>}
          <button aria-label="Cerrar aviso" onClick={() => setAviso(null)}>✕</button>
        </div>
      )}
    </div>
  );
}
