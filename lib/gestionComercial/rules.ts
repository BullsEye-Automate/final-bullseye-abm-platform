import { addDays, isBusinessDay } from "@/lib/celulasSdr/calendar";

// Reglas puras de Gestión Comercial (las usan la pantalla, el servidor y las pruebas).

// Etapas de la cartera que ya usaba Consuelo. Las del embudo van en orden de avance.
export const EMBUDO = ["Reunión nueva", "En seguimiento", "Partiría en marzo", "Cerrar en enero"] as const;
export const FUERA = ["Reactivar", "Cliente", "Interno"] as const;
export const ETAPAS: string[] = [...EMBUDO, ...FUERA];
export const CIERRES = ["Ganado", "Perdido", "Completado"];
export const MONEDAS = ["UF", "USD", "CLP"];
// Tipo de servicio a contratar: un negocio puede llevar más de uno
export const SERVICIOS = ["Consultoría", "Generación de demanda", "Peitho"];
// De quién es la oportunidad: uno por negocio; vacío = «Sin definir»
export const VENDEDORES = ["Consuelo Contador", "José Karmy"];
// SDR de la cuenta BullsEye con resultados propios (24-dic-2026, pedido de Cote)
export const SDR_VENTAS = ["Pamela Alveal", "Matías Abello"];
export const INICIO_SDR = "2027-01-04"; // parten llamando para BullsEye (Ingri, 24-dic-2026)
// Quién agendó la reunión, solo si se corrige a mano; vacío = según la planilla
export const AGENDARON = [...SDR_VENTAS, "Otras personas"];

export type Datos = {
  empresa: string; contacto: string; email: string; etapa: string; accion: string; contexto: string;
  fecha: string; hora: string; monto: number | null; variable: number | null; moneda: string; sugerida: boolean;
  cierreEst: string; prob: number | null; // cierre estimado y probabilidad propios; vacíos = los de la etapa
  servicios: string[]; vendedor: string;
  propuesta: string; agendo: string; // día en que se envió la propuesta, y quién agendó la reunión (AGENDARON)
};
export type Hito = { f: string; n: string; by?: string; prop?: string; c?: true }; // c = comentario
export type Origen = "archivo" | "planilla" | "manual" | "correo" | "cote";
export type Seguimiento = Datos & {
  id: string; v: number; estado: "activo" | "cerrado"; cierre: string; cerradoEl: string;
  agendado: boolean; enlace: string; novedad: string; origen: Origen; historial: Hito[]; at: string; by: string;
  creado?: string; // día en que entró a la cartera (desde el 23-dic-2026)
};
export type Propuesta = {
  id: string; v: number; estado: "pendiente" | "aprobada" | "descartada"; origen: "correo" | "cote";
  segId: string | null; datos: Datos; resumen: string; enlace: string; asunto: string; de: string; hilo: string;
  at: string; por: string; resuelta?: { at: string; by: string };
};

const FECHA = /^\d{4}-\d{2}-\d{2}$/, HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
export const esFecha = (s: unknown): s is string => typeof s === "string" && FECHA.test(s) && !Number.isNaN(Date.parse(`${s}T12:00:00Z`)) && new Date(`${s}T12:00:00Z`).toISOString().slice(0, 10) === s;
const texto = (x: unknown, max: number) => (typeof x === "string" ? x.trim().slice(0, max) : "");
const numero = (x: unknown) => { if (x === null || x === undefined || x === "") return null; const n = Number(x); return Number.isFinite(n) && n >= 0 ? n : NaN; };

const llano = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const partes = (x: unknown): string[] => (Array.isArray(x) ? x : typeof x === "string" ? x.split(/[,;/+\n]/) : []).map((s) => llano(String(s))).filter(Boolean);
// Siempre en el orden de la lista y sin repetir
const leerServicios = (x: unknown) => { const p = partes(x); return SERVICIOS.filter((s) => p.includes(llano(s))); };
// Vale el nombre completo o solo el primero, con o sin tildes
const leerVendedor = (x: unknown) => { const n = llano(texto(x, 80)); return VENDEDORES.find((v) => llano(v) === n || llano(v).split(" ")[0] === n) ?? ""; };

export function habil(dia: string): string {
  let d = dia;
  while (!isBusinessDay(d)) d = addDays(d, 1);
  return d;
}

export function validar(x: Record<string, unknown>): { datos: Datos; error: string | null } {
  const monto = numero(x.monto), variable = numero(x.variable), prob = numero(x.prob);
  const datos: Datos = {
    empresa: texto(x.empresa, 160), contacto: texto(x.contacto, 160), email: texto(x.email, 200).toLowerCase(),
    etapa: texto(x.etapa, 60), accion: texto(x.accion, 400), contexto: texto(x.contexto, 3000),
    fecha: texto(x.fecha, 10), hora: texto(x.hora, 5), monto, variable,
    moneda: MONEDAS.includes(x.moneda as string) ? (x.moneda as string) : "UF", sugerida: x.sugerida === true,
    cierreEst: texto(x.cierreEst, 10), prob, servicios: leerServicios(x.servicios), vendedor: leerVendedor(x.vendedor),
    propuesta: texto(x.propuesta, 10), agendo: AGENDARON.includes(x.agendo as string) ? (x.agendo as string) : "",
  };
  const error = !datos.empresa || !datos.accion ? "Completa la empresa y qué hacer."
    : !ETAPAS.includes(datos.etapa) ? "Elige una etapa."
    : !esFecha(datos.fecha) ? "Elige una fecha."
    : datos.hora && !HORA.test(datos.hora) ? "La hora no es válida."
    : Number.isNaN(monto) || Number.isNaN(variable) ? "El monto no es válido."
    : datos.cierreEst && !esFecha(datos.cierreEst) ? "La fecha de cierre no es válida."
    : datos.propuesta && !esFecha(datos.propuesta) ? "La fecha de la propuesta no es válida."
    : prob !== null && !(prob <= 100) ? "La probabilidad va de 0 a 100." : null;
  return { datos, error };
}

// Los negocios anteriores a este campo traen la fecha escrita en el contexto:
// «Propuesta enviada el 16 oct», «Tiene propuesta y contrato desde el 15 dic».
// Sin año, es la última vez que pasó esa fecha antes de guardarse.
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
export function propuestaDelContexto(contexto: string, hasta: string): string {
  const m = llano(contexto).match(/propuesta(?: enviada| y contrato)? (?:el|desde el) (\d{1,2}) (?:de )?(ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)/);
  if (!m || !esFecha(hasta)) return "";
  const dm = `${String(MESES.indexOf(m[2]) + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`, a = Number(hasta.slice(0, 4)), d = `${a}-${dm}` <= hasta ? `${a}-${dm}` : `${a - 1}-${dm}`;
  return esFecha(d) ? d : "";
}

// ---------- carga desde el archivo «Seguimientos comerciales» ----------
const plata = (s: string) => Number(s.replace(/\./g, "").replace(",", "."));
// Solo montos mensuales escritos como «Oferta: 55 UF + 3 UF» o «… USD 2.000 al mes + USD 130»
export function leerOferta(contexto: string): Pick<Datos, "monto" | "variable" | "moneda"> {
  const m = contexto.match(/(?:Oferta|Propuesta[^:.]*):\s*(?:USD\s*(\d[\d.]*)\s*al mes|(\d+(?:,\d+)?)\s*UF)/i);
  if (!m) return { monto: null, variable: null, moneda: "UF" };
  const usd = !!m[1], resto = contexto.slice(m.index! + m[0].length);
  const v = resto.match(usd ? /\+\s*USD\s*(\d[\d.]*\d|\d)/i : /\+\s*(\d+(?:,\d+)?)\s*UF/i);
  return { monto: plata(m[1] ?? m[2]), variable: v ? plata(v[1]) : null, moneda: usd ? "USD" : "UF" };
}

export function leerArchivo(contenido: string): Record<string, unknown>[] {
  const json = contenido.match(/<script[^>]*id=["']datos["'][^>]*>([\s\S]*?)<\/script>/i)?.[1] ?? contenido;
  let x: unknown;
  try { x = JSON.parse(json); } catch { throw new Error("El archivo no tiene seguimientos que se puedan leer."); }
  if (!Array.isArray(x) || !x.length) throw new Error("El archivo no tiene seguimientos que se puedan leer.");
  return x as Record<string, unknown>[];
}

export function desdeArchivo(x: Record<string, unknown>, by: string, at: string): Seguimiento | null {
  const id = texto(x.id, 80).replace(/[^A-Za-z0-9_-]/g, "");
  const oferta = "monto" in x ? {} : leerOferta(texto(x.contexto, 3000));
  const { datos, error } = validar({ ...x, ...oferta });
  if (!id || error) return null;
  const cerrado = x.estado === "cerrado", hist = Array.isArray(x.historial) ? (x.historial as Record<string, unknown>[]) : [];
  const historial = hist.filter((h) => h && esFecha(h.f)).map((h) => ({ f: h.f as string, n: texto(h.n, 600) }));
  return {
    ...datos, id, v: 1, estado: cerrado ? "cerrado" : "activo", cierre: cerrado ? (CIERRES.includes(x.cierre as string) ? (x.cierre as string) : "Completado") : "",
    cerradoEl: cerrado ? historial[historial.length - 1]?.f ?? "" : "", agendado: x.agendado === true, enlace: enlaceSeguro(x.enlace), novedad: texto(x.novedad, 600),
    origen: "archivo", historial, at, by,
  };
}
export const enlaceSeguro = (u: unknown) => (typeof u === "string" && /^https:\/\//.test(u) ? u.slice(0, 600) : "");

// ---------- pestaña «Inicial» de la planilla de Drive ----------
export type FilaInicial = { fila: number; empresa: string; datos: Partial<Datos>; comentario: string };
const COL: Record<string, string> = {
  empresa: "empresa", contacto: "contacto", correo: "email", etapa: "etapa", proximopaso: "accion", fechadelproximoseguimiento: "fecha", contexto: "contexto",
  ofertaalmes: "monto", valorporreunion: "variable", monedaufousd: "moneda", moneda: "moneda", cierreestimado: "cierreEst", probabilidad: "prob", comentarios: "comentario",
  servicio: "servicios", servicios: "servicios", tipodeservicio: "servicios", serviciosacontratar: "servicios", tipodeservicioacontratar: "servicios", vendedor: "vendedor", vendedora: "vendedor",
};
// La celda puede venir como fecha o número de Sheets, o como texto («31-01-2027», «2.100»)
function dia(x: unknown): string {
  if (typeof x === "number") return x > 0 ? new Date(Date.UTC(1899, 11, 30) + Math.round(x) * 864e5).toISOString().slice(0, 10) : "";
  const s = String(x ?? "").trim(), m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : s;
}
const cifra = (x: unknown) => (typeof x === "number" ? x : plata(String(x).replace(/[^\d.,-]/g, "") || "x"));
export function leerInicial(filas: unknown[][]): { filas: FilaInicial[]; errores: string[] } {
  const cols = (filas[0] ?? []).map((h) => COL[clave(String(h ?? ""))] ?? ""), errores: string[] = [], out: FilaInicial[] = [];
  if (!cols.includes("empresa")) throw new Error("La pestaña «Inicial» no tiene la columna «Empresa» en la primera fila.");
  filas.slice(1).forEach((r, i) => {
    const o: Record<string, unknown> = {};
    cols.forEach((c, j) => {
      const x = r[j];
      if (!c || x === null || x === undefined || String(x).trim() === "") return;
      o[c] = c === "fecha" || c === "cierreEst" ? dia(x) : c === "monto" || c === "variable" ? cifra(x) : c === "prob" ? (typeof x === "number" && x > 0 && x < 1 ? Math.round(x * 100) : cifra(x)) : String(x).trim();
    });
    if (!Object.keys(o).length) return;
    const { comentario, ...datos } = o, empresa = String(o.empresa ?? "");
    if (typeof datos.moneda === "string") datos.moneda = datos.moneda.toUpperCase();
    const raro = partes(o.servicios).filter((p) => !SERVICIOS.some((s) => llano(s) === p));
    if (o.servicios) datos.servicios = leerServicios(o.servicios);
    const vendedor = leerVendedor(o.vendedor);
    if (vendedor) datos.vendedor = vendedor;
    // Se revisa lo que trae la fila; lo vacío puede estar ya en el portal
    const error = !empresa ? "falta la empresa." : datos.moneda && !MONEDAS.includes(datos.moneda as string) ? "la moneda debe ser UF o USD."
      : raro.length ? `servicio no reconocido (${raro.join(", ")}). Usa: ${SERVICIOS.join(", ")}.`
      : o.vendedor && !vendedor ? `vendedor no reconocido (${o.vendedor}). Usa: ${VENDEDORES.join(", ")}.`
      : validar({ accion: "x", etapa: "Reactivar", fecha: "2026-01-01", ...datos }).error;
    if (error) errores.push(`Fila ${i + 2}${empresa ? ` (${empresa})` : ""}: ${error}`);
    else out.push({ fila: i + 2, empresa, datos: datos as Partial<Datos>, comentario: String(comentario ?? "").slice(0, 2000) });
  });
  return { filas: out, errores };
}
// Una empresa puede tener varios seguimientos: manda el del mismo próximo paso o fecha
export function calzarInicial(segs: Seguimiento[], f: FilaInicial): { seg: Seguimiento; seguro: boolean } | null {
  const suyos = segs.filter((s) => clave(s.empresa) === clave(f.empresa)).sort((a, b) => Number(a.estado === "cerrado") - Number(b.estado === "cerrado"));
  if (!suyos.length) return null;
  const exacto = suyos.find((s) => clave(s.accion) === clave(f.datos.accion ?? "")) ?? suyos.find((s) => s.fecha === f.datos.fecha);
  return { seg: exacto ?? suyos[0], seguro: !!exacto || suyos.length === 1 };
}
// La planilla manda solo mientras nadie haya tocado el negocio en el portal
// desde que se cargó el archivo; después, apenas completa lo que está vacío.
export function mezclarInicial(s: Seguimiento, f: FilaInicial, seguro: boolean): Datos {
  const manda = seguro && s.v === 1 && s.origen === "archivo", { moneda, ...resto } = f.datos;
  const d: Datos = { empresa: s.empresa, contacto: s.contacto, email: s.email, etapa: s.etapa, accion: s.accion, contexto: s.contexto, fecha: s.fecha, hora: s.hora, monto: s.monto, variable: s.variable, moneda: s.moneda, sugerida: s.sugerida, cierreEst: s.cierreEst ?? "", prob: s.prob ?? null, servicios: s.servicios ?? [], vendedor: s.vendedor ?? "", propuesta: s.propuesta ?? "", agendo: s.agendo ?? "" };
  const sinOferta = !d.monto && !d.variable;
  // Un valor por reunión en otra moneda no se mezcla con la oferta que ya está
  if (!manda && !sinOferta && moneda && moneda !== d.moneda) { delete resto.monto; delete resto.variable; }
  for (const [k, x] of Object.entries(resto)) {
    const antes = d[k as keyof Datos];
    if (k !== "empresa" && (manda || antes === null || antes === "" || (Array.isArray(antes) && !antes.length))) (d as Record<string, unknown>)[k] = x;
  }
  if (moneda && (manda || sinOferta) && (resto.monto || resto.variable)) d.moneda = moneda;
  if (d.fecha !== s.fecha) { d.hora = ""; d.sugerida = false; }
  return validar(d).datos;
}

// ---------- ficha ----------
// Cuándo entró a la cartera. Lo del archivo inicial no trae esa fecha: se usa su primer registro.
export function creacion(s: Seguimiento): { dia: string; exacta: boolean } {
  if (s.creado) return { dia: s.creado, exacta: true };
  const t = s.id.match(/^s([0-9a-z]{8})[0-9a-f]{6}$/);
  if (t) return { dia: new Date(parseInt(t[1], 36)).toLocaleDateString("sv-SE", { timeZone: "America/Santiago" }), exacta: true };
  return { dia: s.historial.map((h) => h.f).sort()[0] ?? "", exacta: false };
}
export const ORIGEN: Record<Origen, string> = { archivo: "Archivo inicial", planilla: "Planilla inicial de Drive", manual: "Agregado en el portal", correo: "Correo de Consuelo", cote: "Propuesto por el equipo" };
// Nombre corto de quien hizo algo, desde su correo
const QUIEN: Record<string, string> = { ccontador: "Consuelo", ihincapie: "Ingri", jkarmy: "Cote", jguajardo: "Jaime", cruizclavijo: "Colomba" };
export const quien = (by?: string) => { const u = (by ?? "").split("@")[0]; return QUIEN[u] ?? u; };
// «cote» = propuesta del equipo: desde el portal lleva su correo; desde el correo de Consuelo siempre es de Cote
export const proponente = (p: Pick<Propuesta, "origen" | "por">) => (p.origen === "correo" ? "" : p.por.includes("@") ? quien(p.por) : "Cote");

// ---------- embudo ----------
export type Tramo = { etapa: string; negocios: number; atrasados: number; montos: Record<string, number>; sinMonto: number };
const clave = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
// Un negocio = una empresa: dos seguimientos de la misma cuentan una vez, en su etapa más avanzada
export function embudo(segs: Seguimiento[], hoy: string): Tramo[] {
  const porEmpresa = new Map<string, Seguimiento[]>();
  for (const s of segs) if (s.estado === "activo") porEmpresa.set(clave(s.empresa), [...(porEmpresa.get(clave(s.empresa)) ?? []), s]);
  const orden = ["Reactivar", ...EMBUDO] as string[];
  const tramos = new Map<string, Tramo>(orden.map((etapa) => [etapa, { etapa, negocios: 0, atrasados: 0, montos: {}, sinMonto: 0 }]));
  for (const lista of porEmpresa.values()) {
    const suyos = lista.filter((s) => orden.includes(s.etapa)).sort((a, b) => orden.indexOf(b.etapa) - orden.indexOf(a.etapa));
    if (!suyos.length) continue;
    const t = tramos.get(suyos[0].etapa)!, conMonto = suyos.find((s) => s.monto);
    t.negocios++;
    if (suyos.some((s) => s.fecha < hoy)) t.atrasados++;
    if (conMonto) t.montos[conMonto.moneda] = (t.montos[conMonto.moneda] ?? 0) + conMonto.monto!; else t.sinMonto++;
  }
  return [...EMBUDO, "Reactivar"].map((e) => tramos.get(e)!);
}

// ---------- cierres y proyección ----------
// Punto de partida mientras no haya historia de cierres; se cambian en la pantalla
export const PROB: Record<string, number> = { "Reunión nueva": 10, "En seguimiento": 30, "Partiría en marzo": 50, "Cerrar en enero": 70, Reactivar: 10 };
export const limpiarProb = (x: unknown): Record<string, number> => {
  const o = (x ?? {}) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(PROB).map(([e, d]) => { const n = numero(o[e]); return [e, n !== null && n <= 100 ? n : d]; }));
};
// Estas dos etapas ya dicen el mes; sirven de fecha mientras el negocio no tenga la suya
const CIERRE_ETAPA: Record<string, string> = { "Partiría en marzo": "2027-03-31", "Cerrar en enero": "2027-01-31" };

export type Cambio = { dia: string; uf: number; dolar: number }; // pesos por UF y por dólar
export type Divisa = "USD" | "CLP";
export function convertir(monto: number, de: string, a: Divisa, c: Cambio | null): number | null {
  if (de === a) return monto;
  if (!c) return null;
  const clp = de === "UF" ? monto * c.uf : de === "USD" ? monto * c.dolar : monto;
  return a === "CLP" ? clp : clp / c.dolar;
}

export type Negocio = {
  id: string; empresa: string; etapa: string; ganado: boolean; cierre: string; porEtapa: boolean; prob: number;
  monto: number | null; moneda: string; valor: number | null; proyectado: number | null;
};
// Un negocio = una empresa, en su etapa más avanzada. Lo ganado va en el mes en
// que se cerró; si la empresa ya se ganó, sus otros seguimientos solo cuentan
// como negocio nuevo cuando tienen su propia fecha de cierre.
export function negocios(segs: Seguimiento[], o: { divisa: Divisa; cambio: Cambio | null; prob: Record<string, number> }): Negocio[] {
  const orden = ["Reactivar", ...EMBUDO] as string[], ganados = new Map<string, Seguimiento[]>(), activos = new Map<string, Seguimiento[]>();
  const sumar = (m: Map<string, Seguimiento[]>, k: string, s: Seguimiento) => m.set(k, [...(m.get(k) ?? []), s]);
  const ya = new Set(segs.filter((s) => s.estado === "cerrado" && s.cierre === "Ganado").map((s) => clave(s.empresa)));
  for (const s of segs) {
    const k = clave(s.empresa);
    if (s.estado === "cerrado") { if (s.cierre === "Ganado") sumar(ganados, `${k}|${s.cerradoEl.slice(0, 7)}`, s); }
    else if (orden.includes(s.etapa) && (!ya.has(k) || s.cierreEst)) sumar(activos, k, s);
  }
  const armar = (lista: Seguimiento[], ganado: boolean): Negocio => {
    const l = [...lista].sort((a, b) => orden.indexOf(b.etapa) - orden.indexOf(a.etapa)), s = l[0], m = l.find((x) => x.monto) ?? s;
    const propia = l.find((x) => x.cierreEst)?.cierreEst ?? "", prob = ganado ? 100 : l.find((x) => x.prob != null)?.prob ?? o.prob[s.etapa] ?? 0;
    const valor = m.monto ? convertir(m.monto, m.moneda, o.divisa, o.cambio) : null;
    return {
      id: s.id, empresa: s.empresa, etapa: s.etapa, ganado, cierre: ganado ? s.cerradoEl : propia || CIERRE_ETAPA[s.etapa] || "", porEtapa: !ganado && !propia && !!CIERRE_ETAPA[s.etapa],
      prob, monto: m.monto || null, moneda: m.moneda, valor, proyectado: valor === null ? null : (valor * prob) / 100,
    };
  };
  return [...[...ganados.values()].map((l) => armar(l, true)), ...[...activos.values()].map((l) => armar(l, false))].sort((a, b) => (a.cierre || "9").localeCompare(b.cierre || "9") || a.empresa.localeCompare(b.empresa));
}
export const enRango = (n: Negocio, desde: string, hasta: string) => (!desde && !hasta) || (!!n.cierre && (!desde || n.cierre >= desde) && (!hasta || n.cierre <= hasta));

export type Mes = { mes: string; porCerrar: number; ganados: number; ofertado: number; proyectado: number; ganado: number; sinMonto: number };
export function porMes(lista: Negocio[]): Mes[] {
  const con = lista.filter((n) => n.cierre), meses = con.map((n) => n.cierre.slice(0, 7)).sort(), out: Mes[] = [];
  if (!meses.length) return out;
  for (let [a, m] = meses[0].split("-").map(Number), k = meses[0]; k <= meses[meses.length - 1]; m === 12 ? (a++, (m = 1)) : m++, k = `${a}-${String(m).padStart(2, "0")}`) {
    const l = con.filter((n) => n.cierre.startsWith(k)), ab = l.filter((n) => !n.ganado), ga = l.filter((n) => n.ganado), suma = (x: Negocio[], c: "valor" | "proyectado") => x.reduce((t, n) => t + (n[c] ?? 0), 0);
    out.push({ mes: k, porCerrar: ab.length, ganados: ga.length, ofertado: suma(ab, "valor"), proyectado: suma(ab, "proyectado"), ganado: suma(ga, "valor"), sinMonto: l.filter((n) => n.valor === null).length });
  }
  return out;
}

// ---------- respaldo en Google Sheets ----------
export const TABS = ["Portal - Negocios", "Portal - Historial"] as const;
export const idPlanilla = (link: string) => link.trim().match(/^https:\/\/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{20,})/)?.[1] ?? null;
export function tablas(segs: Seguimiento[]): (string | number)[][][] {
  const l = [...segs].sort((a, b) => a.empresa.localeCompare(b.empresa) || a.id.localeCompare(b.id));
  return [
    [["ID", "Empresa", "Contacto", "Correo", "Etapa", "Estado", "Resultado", "Cerrado el", "Próximo paso", "Próximo seguimiento", "Hora", "Contexto", "Oferta al mes", "Por reunión", "Moneda", "Cierre estimado", "Probabilidad %", "Tipo de servicio", "Vendedor", "Propuesta enviada", "Reunión agendada por (si se corrigió)", "Novedad", "Origen", "Enlace", "Último cambio", "Cambió"],
      ...l.map((s) => [s.id, s.empresa, s.contacto, s.email, s.etapa, s.estado === "activo" ? "Activo" : "Cerrado", s.cierre, s.cerradoEl, s.accion, s.fecha, s.hora, s.contexto, s.monto ?? "", s.variable ?? "", s.moneda, s.cierreEst ?? "", s.prob ?? "", (s.servicios ?? []).join(", "), s.vendedor ?? "", s.propuesta ?? "", s.agendo ?? "", s.novedad, s.origen, s.enlace, s.at, s.by])],
    [["ID", "Empresa", "Fecha", "Tipo", "Detalle", "Quién"],
      ...l.flatMap((s) => s.historial.map((h) => [s.id, s.empresa, h.f, h.c ? "Comentario" : "Cambio", h.n, h.by ?? ""]))],
  ];
}

// ---------- correos ----------
export type Correo = { id: string; de: string; deNombre: string; para: string[]; asunto: string; fecha: number; lista: boolean; cuerpo: string };
export const interno = (e: string) => /@(?:[a-z0-9-]+\.)*bullseye-abm\.com$/i.test(e);
const ROBOT = /^(?:no[-._]?reply|noreply|do[-._]?not[-._]?reply|mailer-daemon|postmaster|notifications?|notificaciones|newsletter|calendar-notification)\b/i;
export const direcciones = (h: string) => [...new Set((h.match(/[^\s<>",;:()]+@[^\s<>",;:()]+/g) ?? []).map((x) => x.toLowerCase()))];
export const externos = (hilo: Correo[]) => [...new Set(hilo.flatMap((m) => [m.de, ...m.para]))].filter((e) => e && !interno(e) && !ROBOT.test(e));

// Decide sin IA qué hilos ni siquiera se leen: boletines, avisos automáticos y
// conversaciones internas donde no escribe Cote.
export function interesa(hilo: Correo[], cote: string): boolean {
  const ult = hilo[hilo.length - 1];
  if (!ult) return false;
  if (!interno(ult.de) && (ult.lista || ROBOT.test(ult.de))) return false;
  return externos(hilo).length > 0 || hilo.some((m) => m.de === cote);
}

const GRATIS = /@(gmail|hotmail|outlook|yahoo|icloud|live|me)\./i;
export function calzan(segs: Seguimiento[], ext: string[]): Seguimiento[] {
  const activos = segs.filter((s) => s.estado === "activo" && s.email && !interno(s.email));
  const exactos = activos.filter((s) => ext.includes(s.email));
  if (exactos.length) return exactos;
  const dominios = new Set(ext.filter((e) => !GRATIS.test(e)).map((e) => e.split("@")[1]));
  return activos.filter((s) => dominios.has(s.email.split("@")[1]));
}

export function sinCitas(t: string): string {
  const lineas = t.replace(/\r/g, "").split("\n"), out: string[] = [];
  for (let i = 0; i < lineas.length; i++) {
    const l = lineas[i], dos = `${l} ${lineas[i + 1] ?? ""}`;
    if (/^\s*(El|On)\s.{5,200}(escribi[óo]|wrote):/i.test(dos) || /^-{3,}\s*(Mensaje original|Original Message)/i.test(l.trim())) break;
    if (!/^\s*>/.test(l)) out.push(l);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

// Lo que devuelve la IA nunca se guarda tal cual: se valida y se completa
export function armarPropuesta(ia: Record<string, unknown>, ctx: { segs: Seguimiento[]; hoy: string; ext: string[] }): { segId: string | null; datos: Datos; resumen: string } | null {
  if (ia.relevante !== true) return null;
  const seg = ctx.segs.find((s) => s.id === ia.seguimiento_id && s.estado === "activo") ?? null;
  const conFecha = esFecha(ia.fecha) && ia.fecha >= ctx.hoy;
  const email = texto(ia.email, 200).toLowerCase();
  const { datos, error } = validar({
    empresa: seg?.empresa || ia.empresa, contacto: seg?.contacto || ia.contacto,
    email: seg?.email || (ctx.ext.includes(email) ? email : ctx.ext.length === 1 ? ctx.ext[0] : ""),
    etapa: ETAPAS.includes(ia.etapa as string) ? ia.etapa : seg?.etapa ?? "En seguimiento",
    accion: ia.accion || seg?.accion, contexto: ia.contexto || seg?.contexto,
    fecha: conFecha ? ia.fecha : habil(addDays(ctx.hoy, 3)),
    hora: conFecha && HORA.test(String(ia.hora ?? "")) ? ia.hora : "",
    monto: seg?.monto ?? null, variable: seg?.variable ?? null, moneda: seg?.moneda ?? "UF",
    cierreEst: seg?.cierreEst ?? "", prob: seg?.prob ?? null, servicios: seg?.servicios ?? [], vendedor: seg?.vendedor ?? "", agendo: seg?.agendo ?? "",
    // Solo si el correo muestra que ya se envió; la fecha del negocio no se pisa
    propuesta: seg?.propuesta || (esFecha(ia.propuesta_enviada) && ia.propuesta_enviada <= ctx.hoy ? ia.propuesta_enviada : ""),
    sugerida: !(conFecha && ia.fecha_explicita === true),
  });
  return error ? null : { segId: seg?.id ?? null, datos, resumen: texto(ia.resumen, 500) };
}
