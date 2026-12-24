import { randomBytes } from "crypto";
import { chileToday } from "@/lib/celulasSdr/calendar";
import { CIERRES, calzarInicial, desdeArchivo, habil, leerArchivo, leerInicial, mezclarInicial, limpiarProb, proponente, propuestaDelContexto, validar, type Datos, type Hito, type Propuesta, type Seguimiento } from "./rules";
import { valorCambio } from "./cambio";
import { borrar, guardarProb, insertar, leerProb, leer, listarPendientes, listarSegs, PROP, reemplazar, SEG, type Guardado } from "./store";

// Acciones de Gestión Comercial. El permiso se revisa en la API.
export class Aviso extends Error { constructor(m: string, public status = 400) { super(m); } }
const CONFLICTO = "Otra persona cambió este seguimiento recién. Ya se actualizó: revisa y vuelve a intentarlo.";
const nuevoId = () => `s${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;
// Lo guardado antes del 23-dic-2026 no traía cierre estimado ni probabilidad
export const limpio = ({ prev: _prev, ...s }: Guardado): Seguimiento => ({ ...s, cierreEst: s.cierreEst ?? "", prob: s.prob ?? null, servicios: s.servicios ?? [], vendedor: s.vendedor ?? "", propuesta: s.propuesta ?? propuestaDelContexto(s.contexto ?? "", (s.at || chileToday()).slice(0, 10)), agendo: s.agendo ?? "" });

export async function panel() {
  const hoy = chileToday();
  const [segs, propuestas, prob, cambio] = await Promise.all([listarSegs(), listarPendientes(), leerProb(), valorCambio(hoy)]);
  return { hoy, prob: limpiarProb(prob), cambio, segs: segs.map(limpio), propuestas: propuestas.sort((a, b) => b.at.localeCompare(a.at)) };
}

async function abrir(id: string, v: number): Promise<Guardado> {
  const s = await leer<Guardado>(SEG + id);
  if (!s) throw new Aviso("Este seguimiento ya no existe.", 404);
  if (s.v !== v) throw new Aviso(CONFLICTO, 409);
  return s;
}
async function cambiar(s: Guardado, cambio: Partial<Seguimiento>, by: string, nota?: string, prop?: string, comentario = ""): Promise<void> {
  const antes = limpio(s), hito: Hito[] = nota ? [{ f: chileToday(), n: nota.slice(0, 600), by, ...(prop ? { prop } : {}) }] : [];
  if (comentario.trim()) hito.push({ f: chileToday(), n: comentario.trim().slice(0, 2000), by, c: true });
  const nuevo: Guardado = { ...antes, ...cambio, v: s.v + 1, at: new Date().toISOString(), by, historial: [...antes.historial, ...hito], prev: antes };
  if (!(await reemplazar(SEG + s.id, s.v, nuevo))) throw new Aviso(CONFLICTO, 409);
}
const exigir = (x: unknown): Datos => {
  const { datos, error } = validar((x ?? {}) as Record<string, unknown>);
  if (error) throw new Aviso(error);
  return datos;
};
// Si se mueve la fecha, lo que estaba agendado en el calendario ya no vale
const agenda = (s: Seguimiento, d: Pick<Datos, "fecha" | "hora">) => s.agendado && s.fecha === d.fecha && s.hora === d.hora;
const nuevo = (id: string, d: Datos, by: string, extra: Partial<Seguimiento>): Guardado => ({
  ...d, id, v: 1, estado: "activo", cierre: "", cerradoEl: "", agendado: false, enlace: "", novedad: "", origen: "manual", creado: chileToday(), historial: [], at: new Date().toISOString(), by, ...extra, prev: null,
});

export async function guardar(id: string | null, v: number, x: unknown, comentario: string, by: string): Promise<{ id: string }> {
  const d = { ...exigir(x), sugerida: false };
  if (!id) { const n = nuevoId(); await insertar(SEG + n, nuevo(n, d, by, comentario.trim() ? { historial: [{ f: chileToday(), n: comentario.trim().slice(0, 2000), by, c: true }] } : {})); return { id: n }; }
  const s = await abrir(id, v);
  await cambiar(s, { ...d, agendado: agenda(s, d) }, by, cambios(limpio(s), d), undefined, comentario);
  return { id };
}
// Deja en el historial lo que mueve la proyección
function cambios(a: Datos, d: Datos): string | undefined {
  const m = (x: Datos) => (x.monto ? `${x.moneda} ${x.monto}` : "sin monto"), p = (x: Datos) => (x.prob === null ? "la de la etapa" : `${x.prob}%`);
  const v = (x: Datos) => x.servicios.join(", ") || "sin definir";
  return [a.etapa !== d.etapa && `Etapa: ${a.etapa} → ${d.etapa}`, m(a) !== m(d) && `Oferta al mes: ${m(a)} → ${m(d)}`, a.cierreEst !== d.cierreEst && `Cierre estimado: ${a.cierreEst || "sin fecha"} → ${d.cierreEst || "sin fecha"}`, p(a) !== p(d) && `Probabilidad: ${p(a)} → ${p(d)}`, v(a) !== v(d) && `Servicios: ${v(a)} → ${v(d)}`, a.vendedor !== d.vendedor && `Vendedor: ${a.vendedor || "sin definir"} → ${d.vendedor || "sin definir"}`,
    a.propuesta !== d.propuesta && `Propuesta enviada: ${a.propuesta || "sin fecha"} → ${d.propuesta || "sin fecha"}`, a.agendo !== d.agendo && `Reunión agendada por: ${a.agendo || "según la planilla"} → ${d.agendo || "según la planilla"}`].filter(Boolean).join(". ") || undefined;
}
export async function comentar(id: string, v: number, comentario: string, by: string): Promise<void> {
  if (!comentario.trim()) throw new Aviso("Escribe el comentario.");
  await cambiar(await abrir(id, v), {}, by, undefined, undefined, comentario);
}
export const probabilidades = (x: unknown) => guardarProb(limpiarProb(x));
export async function listo(id: string, v: number, nota: string, x: Record<string, unknown>, by: string): Promise<void> {
  const s = await abrir(id, v), d = exigir({ ...s, accion: x.accion || s.accion, fecha: x.fecha, hora: x.hora });
  await cambiar(s, { accion: d.accion, fecha: d.fecha, hora: d.hora, sugerida: false, agendado: agenda(s, d), novedad: "" }, by, nota.trim() || `Seguimiento hecho: ${s.accion}`);
}
export async function mover(id: string, v: number, x: Record<string, unknown>, by: string): Promise<void> {
  const s = await abrir(id, v), d = exigir({ ...s, fecha: x.fecha, hora: x.hora });
  await cambiar(s, { fecha: d.fecha, hora: d.hora, sugerida: false, agendado: agenda(s, d) }, by);
}
export async function cerrar(id: string, v: number, cierre: string, nota: string, by: string): Promise<void> {
  if (!CIERRES.includes(cierre)) throw new Aviso("Cierre no válido.");
  await cambiar(await abrir(id, v), { estado: "cerrado", cierre, cerradoEl: chileToday(), novedad: "" }, by, nota.trim() ? `${cierre}: ${nota.trim()}` : cierre);
}
export async function reabrir(id: string, v: number, by: string): Promise<void> {
  await cambiar(await abrir(id, v), { estado: "activo", cierre: "", cerradoEl: "", fecha: habil(chileToday()), hora: "" }, by, "Reabierto");
}
export async function deshacer(id: string, v: number, by: string): Promise<void> {
  const s = await abrir(id, v);
  if (s.prev === undefined) throw new Aviso("No hay un cambio que deshacer.");
  const ok = s.prev === null ? await borrar(SEG + id, v) : await reemplazar(SEG + id, v, { ...s.prev, v: v + 1, at: new Date().toISOString(), by });
  if (!ok) throw new Aviso(CONFLICTO, 409);
}

// Lo que ya está en el portal no se toca: se puede cargar el archivo más de una vez
export async function importar(contenido: string, by: string): Promise<{ cargados: number; yaEstaban: number; invalidos: number }> {
  let filas: Record<string, unknown>[];
  try { filas = leerArchivo(contenido); } catch (e) { throw new Aviso((e as Error).message); }
  if (filas.length > 1000) throw new Aviso("El archivo tiene más de 1.000 seguimientos.");
  const r = { cargados: 0, yaEstaban: 0, invalidos: 0 }, at = new Date().toISOString();
  for (const f of filas) {
    const s = f && typeof f === "object" ? desdeArchivo(f, by, at) : null;
    if (!s) r.invalidos++; else if (await insertar(SEG + s.id, s)) r.cargados++; else r.yaEstaban++;
  }
  return r;
}

// Pestaña «Inicial» de la planilla de Drive. Se puede cargar más de una vez.
export async function cargarInicial(celdas: unknown[][], by: string) {
  let l: ReturnType<typeof leerInicial>;
  try { l = leerInicial(celdas); } catch (e) { throw new Aviso((e as Error).message); }
  const r = { nuevos: 0, actualizados: 0, sinCambios: 0, errores: l.errores };
  const segs = await listarSegs();
  for (const f of l.filas) {
    const c = calzarInicial(segs, f);
    if (!c) {
      const { datos, error } = validar({ ...f.datos });
      if (error) { r.errores.push(`Fila ${f.fila} (${f.empresa}): ${error}`); continue; }
      const id = nuevoId(), s = nuevo(id, datos, by, { origen: "planilla", historial: f.comentario ? [{ f: chileToday(), n: f.comentario, by, c: true }] : [] });
      await insertar(SEG + id, s); segs.push(s); r.nuevos++;
      continue;
    }
    if (c.seg.estado === "cerrado") { r.sinCambios++; continue; }
    const s = c.seg as Guardado, a = limpio(s), d = mezclarInicial(a, f, c.seguro);
    const comentario = s.historial.some((h) => h.n === f.comentario) ? "" : f.comentario;
    if (!comentario && (Object.keys(d) as (keyof Datos)[]).every((k) => String(d[k]) === String(a[k]))) { r.sinCambios++; continue; }
    try { await cambiar(s, { ...d, agendado: agenda(a, d) }, by, ["Actualizado con la planilla inicial", cambios(a, d)].filter(Boolean).join(". "), undefined, comentario); r.actualizados++; }
    catch (e) { if (!(e instanceof Aviso)) throw e; r.errores.push(`Fila ${f.fila} (${f.empresa}): otra persona lo cambió recién; vuelve a cargar.`); }
  }
  return r;
}

// ---------- por revisar ----------
export async function proponer(segId: string | null, x: unknown, nota: string, by: string): Promise<void> {
  if (segId && !(await leer(SEG + segId))) throw new Aviso("Este seguimiento ya no existe.", 404);
  const id = `c-${nuevoId()}`;
  const p: Propuesta = { id, v: 1, estado: "pendiente", origen: "cote", segId, datos: exigir(x), resumen: nota.trim().slice(0, 500), enlace: "", asunto: "", de: by, hilo: "", at: new Date().toISOString(), por: by };
  await insertar(PROP + id, p);
}
async function pendiente(id: string): Promise<Propuesta> {
  const p = await leer<Propuesta>(PROP + id);
  if (!p || p.estado !== "pendiente") throw new Aviso("Esta propuesta ya se revisó o llegó una más nueva.", 409);
  return p;
}
async function resolver(p: Propuesta, estado: "aprobada" | "descartada", by: string): Promise<void> {
  if (!(await reemplazar(PROP + p.id, p.v, { ...p, v: p.v + 1, estado, resuelta: { at: new Date().toISOString(), by } }))) throw new Aviso("Otra persona ya la revisó.", 409);
}
export async function descartar(id: string, by: string): Promise<void> { await resolver(await pendiente(id), "descartada", by); }

// Primero se guarda en la cartera y después se marca la propuesta. Si se corta
// a la mitad, aprobar otra vez no duplica (mismo id / hito con la propuesta).
export async function aprobar(id: string, x: unknown, by: string): Promise<void> {
  const p = await pendiente(id), enviado = exigir(x), d = { ...enviado, sugerida: enviado.sugerida && enviado.fecha === p.datos.fecha };
  const nota = `${proponente(p) || "Correo"}: ${p.resumen || d.accion}`;
  const s = p.segId ? await leer<Guardado>(SEG + p.segId) : null;
  if (s) {
    if (!s.historial.some((h) => h.prop === p.id))
      await cambiar(s, { ...d, estado: "activo", cierre: "", cerradoEl: "", agendado: agenda(s, d), novedad: p.resumen, ...(p.enlace ? { enlace: p.enlace } : {}) }, by, nota, p.id);
  } else {
    const n = `p-${p.id}`;
    await insertar(SEG + n, nuevo(n, d, by, { origen: p.origen, enlace: p.enlace, novedad: p.resumen, historial: [{ f: chileToday(), n: nota, by, prop: p.id }] }));
  }
  await resolver(p, "aprobada", by);
}
