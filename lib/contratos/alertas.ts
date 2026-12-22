// Contratos (BETA): alertas por correo (18-dic-2026, pedido de Ingri). Puro y
// sin Node: lo usan el servidor (cron, vista previa) y las pruebas.
//
// Las reglas viven en la pestaña «Alertas» de la planilla «Contratos BullsEye
// (portal)» (la planilla manda) y se pueden editar también desde el portal.
// Cada regla dice qué vigilar (evento), cuándo avisar, con qué frecuencia y a
// quién. Los destinatarios pueden ser roles del contrato («Responsable
// renovación», «Responsable de la cuenta», «Control», «Cerró (vendedor)»,
// «Responsable»), nombres de la pestaña «Personas» o correos.
import { addDays, diffDays, UPSELLING_ABIERTO, type Calculados } from "./compute";
import { fmtFecha, type ContratoData } from "./schema";

export const EVENTOS = ["Fecha", "Riesgo de fuga", "Upselling abierto", "Alerta de respaldo", "Etapa por confirmar", "Sin fechas"] as const;
export type Evento = (typeof EVENTOS)[number];
export const CAMPOS_FECHA = ["Fecha límite de aviso", "Fecha término", "Fecha inicio", "Propuesta enviada", "Propuesta aceptada", "Contrato firmado", "Inicio implementación"] as const;
export type CampoFecha = (typeof CAMPOS_FECHA)[number];
export const FRECUENCIAS = ["Una vez", "Cada semana", "Cada día"] as const;
export type Frecuencia = (typeof FRECUENCIAS)[number];
export const ROLES = ["Responsable renovación", "Responsable de la cuenta", "Responsable", "Control", "Cerró (vendedor)"] as const;
export const MODOS = ["Prueba", "Activo"] as const;
export type Modo = (typeof MODOS)[number];

export type Regla = {
  fila?: number;            // fila de la planilla (para editar)
  activa: boolean;
  nombre: string;
  evento: Evento;
  campo: CampoFecha | null; // solo evento «Fecha»
  dias: number;             // evento «Fecha»: días antes de la fecha (negativo = después)
  frecuencia: Frecuencia;
  para: string;             // destinatarios separados por coma
  copia: string;
  estados: string;          // estados del contrato separados por coma; vacío = todos menos Terminado
  mensaje: string;
};
export type Persona = { nombre: string; correo: string };
export type Parametros = { control: string; renovacionDefecto: string; duracionMinCS: number; vendedorDefecto: string };
export const PARAMETROS_DEFECTO: Parametros = { control: "Colomba", renovacionDefecto: "Ingri", duracionMinCS: 6, vendedorDefecto: "Consuelo" };

// Reglas con que parte la planilla (las pidió Ingri el 18-12-2026)
export const REGLAS_DEFECTO: Regla[] = [
  { activa: true, nombre: "Renovación por decidir", evento: "Fecha", campo: "Fecha límite de aviso", dias: 14, frecuencia: "Una vez", para: "Responsable renovación", copia: "Control", estados: "", mensaje: "Quedan 2 semanas para la fecha límite de aviso: preparar la revisión de resultados y la propuesta de renovación." },
  { activa: true, nombre: "Vencimiento del contrato", evento: "Fecha", campo: "Fecha término", dias: 30, frecuencia: "Una vez", para: "Responsable renovación", copia: "", estados: "", mensaje: "El contrato termina en un mes." },
  { activa: true, nombre: "Cliente en riesgo de fuga", evento: "Riesgo de fuga", campo: null, dias: 0, frecuencia: "Cada semana", para: "Responsable de la cuenta", copia: "", estados: "", mensaje: "Los dos meses cerrados anteriores quedaron bajo el 80% de la meta de reuniones (Tablero de Operaciones)." },
  { activa: true, nombre: "Upselling por trabajar", evento: "Upselling abierto", campo: null, dias: 0, frecuencia: "Cada semana", para: "Responsable de la cuenta", copia: "", estados: "", mensaje: "Hay una oportunidad de upselling abierta en este cliente." },
  { activa: true, nombre: "Falta respaldo escrito", evento: "Alerta de respaldo", campo: null, dias: 0, frecuencia: "Cada semana", para: "Control", copia: "Cerró (vendedor)", estados: "", mensaje: "Conseguir la aceptación escrita o el contrato firmado." },
];

const str = (v: unknown) => (typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim());
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
const pick = <T extends string>(list: readonly T[], v: unknown): T | null => list.find((x) => fold(x) === fold(str(v))) ?? null;

// Validación de una regla (planilla o portal). Devuelve la regla limpia o errores.
export function validarRegla(input: Record<string, unknown>): { regla: Regla | null; errores: string[] } {
  const errores: string[] = [];
  const nombre = str(input.nombre);
  if (!nombre) errores.push("Falta el nombre de la alerta");
  const evento = pick(EVENTOS, input.evento);
  if (!evento) errores.push(`Evento no válido (${EVENTOS.join(", ")})`);
  const campo = evento === "Fecha" ? pick(CAMPOS_FECHA, input.campo) : null;
  if (evento === "Fecha" && !campo) errores.push(`Elige la fecha a vigilar (${CAMPOS_FECHA.join(", ")})`);
  const dRaw = str(input.dias);
  const dias = dRaw === "" ? 0 : Number(dRaw.replace(",", "."));
  if (!Number.isFinite(dias) || !Number.isInteger(dias) || Math.abs(dias) > 365) errores.push("«Días» debe ser un número entero entre -365 y 365");
  const frecuencia = pick(FRECUENCIAS, input.frecuencia || "Una vez");
  if (!frecuencia) errores.push(`Frecuencia no válida (${FRECUENCIAS.join(", ")})`);
  const para = str(input.para);
  if (!para) errores.push("Falta a quién avisar");
  const activaRaw = fold(str(input.activa));
  const activa = typeof input.activa === "boolean" ? input.activa : activaRaw === "" || ["si", "true", "1", "activa"].includes(activaRaw);
  if (errores.length) return { regla: null, errores };
  return {
    regla: { activa, nombre, evento: evento!, campo, dias, frecuencia: frecuencia!, para, copia: str(input.copia), estados: str(input.estados), mensaje: str(input.mensaje) },
    errores,
  };
}

// Responsable de la renovación: misma regla de la planilla de Cote
// (columna «Responsable renovación»): contrato inicial más corto que la
// duración mínima → quien lo cerró (o Consuelo); si no, el KAM o Ingri.
export function responsableRenovacion(d: ContratoData, p: Parametros): string {
  const n = Number(d.numeroRenovacion ?? 0) || 0;
  const meses = typeof d.duracionMeses === "number" ? d.duracionMeses : Number(d.duracionMeses) || null;
  if (n === 0 && meses != null && meses < p.duracionMinCS) return str(d.cerroVendedor) || p.vendedorDefecto;
  return str(d.kam) || p.renovacionDefecto;
}

function rol(nombre: string, d: ContratoData, p: Parametros): string[] | null {
  switch (fold(nombre)) {
    case fold("Responsable renovación"): return [responsableRenovacion(d, p)];
    case fold("Responsable de la cuenta"): return [str(d.kam) || p.renovacionDefecto];
    case fold("Responsable"): return [str(d.responsable) || p.renovacionDefecto];
    case fold("Control"): return [str(d.control) || p.control];
    case fold("Cerró (vendedor)"): return [str(d.cerroVendedor) || p.vendedorDefecto];
    default: return null;
  }
}

// Destinatarios de un texto «Responsable renovación, Cote, alguien@x.com»
export function resolverDestinatarios(texto: string, d: ContratoData, p: Parametros, personas: Persona[]): { correos: string[]; sinCorreo: string[] } {
  const correos = new Set<string>(), sinCorreo: string[] = [];
  const porNombre = (n: string) => {
    const f = fold(n);
    const hit = personas.find((x) => fold(x.nombre) === f) ?? personas.find((x) => fold(x.nombre).split(/\s+/)[0] === f.split(/\s+/)[0] && f.split(/\s+/)[0].length > 2);
    return hit?.correo ?? null;
  };
  for (const parte of texto.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean)) {
    const nombres = rol(parte, d, p) ?? [parte];
    for (const n of nombres) {
      if (isEmail(n)) { correos.add(n.toLowerCase()); continue; }
      const c = porNombre(n);
      if (c) correos.add(c.toLowerCase()); else sinCorreo.push(n);
    }
  }
  return { correos: [...correos], sinCorreo };
}

export function fechaDe(campo: CampoFecha, d: ContratoData, c: Calculados): string | null {
  const v = campo === "Fecha límite de aviso" ? c.fechaLimiteAviso
    : campo === "Fecha término" ? c.fechaTermino
    : campo === "Fecha inicio" ? d.fechaInicio
    : campo === "Propuesta enviada" ? d.propuestaEnviada
    : campo === "Propuesta aceptada" ? d.propuestaAceptada
    : campo === "Contrato firmado" ? d.contratoFirmado
    : d.inicioImplementacion;
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}

// Lunes de la semana de `dia` (AAAA-MM-DD)
export function lunesDe(dia: string): string {
  const w = new Date(`${dia}T12:00:00Z`).getUTCDay(); // 0 = domingo
  return addDays(dia, -((w + 6) % 7));
}

export type ContratoEval = { id: string; data: ContratoData; calc: Calculados; fuga: boolean };
export type Disparo = {
  regla: Regla; contratoId: string; cliente: string;
  detalle: string;          // qué pasa (fecha, días…)
  clave: string;            // registro de envío (no repetir)
  para: string[]; copia: string[]; sinCorreo: string[];
};

const VENTANA_DIAS = 7; // una alerta de fecha que no se envió el día justo se manda dentro de esta semana

// ¿Qué reglas se cumplen hoy y para qué contratos?
export function evaluar(reglas: Regla[], contratos: ContratoEval[], hoy: string, p: Parametros, personas: Persona[]): Disparo[] {
  const out: Disparo[] = [];
  for (const r of reglas) {
    if (!r.activa) continue;
    const estados = r.estados.split(",").map((x) => fold(x)).filter(Boolean);
    for (const c of contratos) {
      const d = c.data;
      const estado = fold(str(d.estado));
      if (estados.length ? !estados.includes(estado) : estado === fold("Terminado")) continue;
      let detalle: string | null = null;
      let base = "";
      if (r.evento === "Fecha" && r.campo) {
        const f = fechaDe(r.campo, d, c.calc);
        if (!f) continue;
        const desde = addDays(f, -r.dias);
        const hasta = r.dias > 0 ? (addDays(desde, VENTANA_DIAS) > f ? addDays(desde, VENTANA_DIAS) : f) : addDays(desde, VENTANA_DIAS);
        if (hoy < desde || hoy > hasta) continue;
        const falta = diffDays(f, hoy);
        detalle = `${r.campo}: ${fmtFecha(f)} · ${falta > 0 ? `faltan ${falta} día${falta === 1 ? "" : "s"}` : falta === 0 ? "es hoy" : `hace ${-falta} día${falta === -1 ? "" : "s"}`}`;
        base = f;
      } else if (r.evento === "Riesgo de fuga") {
        if (!c.fuga) continue;
        detalle = "Riesgo de fuga en el Tablero de Operaciones";
      } else if (r.evento === "Upselling abierto") {
        if (!UPSELLING_ABIERTO.includes(str(d.upsellingEstado))) continue;
        detalle = `Upselling ${str(d.upsellingEstado).toLowerCase()}${str(d.upsellingDetalle) ? `: ${str(d.upsellingDetalle)}` : ""}`;
      } else if (r.evento === "Alerta de respaldo") {
        if (!c.calc.alertaRespaldo) continue;
        detalle = c.calc.alertaRespaldo;
        base = c.calc.alertaRespaldo;
      } else if (r.evento === "Etapa por confirmar") {
        if (fold(str(d.etapa)) !== fold("Por confirmar")) continue;
        detalle = "Etapa «Por confirmar»: completar etapa, aceptación y firma";
      } else if (r.evento === "Sin fechas") {
        if (c.calc.fechaTermino) continue;
        detalle = "Sin fecha de inicio o duración: no se pueden calcular término ni renovación";
      }
      if (!detalle) continue;
      const periodo = r.frecuencia === "Cada día" ? `d:${hoy}` : r.frecuencia === "Cada semana" ? `w:${lunesDe(hoy)}` : `u:${base || "x"}`;
      const to = resolverDestinatarios(r.para, d, p, personas);
      const cc = resolverDestinatarios(r.copia, d, p, personas);
      out.push({
        regla: r, contratoId: c.id, cliente: str(d.cliente) || c.id, detalle,
        clave: `${fold(r.nombre).replace(/\s+/g, "_")}:${c.id}:${periodo}`,
        para: to.correos, copia: cc.correos.filter((x) => !to.correos.includes(x)), sinCorreo: [...to.sinCorreo, ...cc.sinCorreo],
      });
    }
  }
  return out;
}

// Un correo por persona: lo que le toca y lo que va en copia
export type CorreoPersona = { correo: string; toca: Disparo[]; copia: Disparo[] };
export function agruparPorPersona(disparos: Disparo[], respaldo: string): CorreoPersona[] {
  const m = new Map<string, CorreoPersona>();
  const get = (c: string) => { let x = m.get(c); if (!x) { x = { correo: c, toca: [], copia: [] }; m.set(c, x); } return x; };
  for (const d of disparos) {
    const para = d.para.length ? d.para : [respaldo]; // sin correo conocido → a quien administra
    for (const c of para) get(c).toca.push(d);
    for (const c of d.copia) get(c).copia.push(d);
  }
  return [...m.values()].sort((a, b) => a.correo.localeCompare(b.correo));
}
