// Contratos (BETA): convierte filas de un Excel / JSON al formato de la
// colección. Puro (lo usan el script de carga y las pruebas).
// Reconoce los encabezados por el nombre del campo (ej. "fechaInicio"), por
// su etiqueta del formulario (ej. "Inicio del servicio") o por los nombres de
// la planilla de Cote y la propuesta HTML (ej. "Fecha inicio", "Aviso no
// renovación (días)"), sin importar mayúsculas, tildes ni signos.
// Normaliza valores: fechas de Excel o dd-mm-aaaa → AAAA-MM-DD, "Si" → "Sí",
// 6.0 → 6. No rellena nada: celda vacía = null.
import { FIELDS, FIELD_BY_KEY } from "./schema";

export const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

const ALIASES: Record<string, string[]> = {
  id: ["id", "idcontrato", "idcontratos", "iddelcontrato"],
  clienteId: ["clienteid", "idcliente", "idclientemaestra"],
  clienteMaestra: ["clienteenlamaestra", "clientemaestra"],
  cliente: ["cliente"],
  tipoServicio: ["tipodeservicio", "tiposervicio", "servicio"],
  servicios: ["servicioscontratados", "servicios"],
  fechaInicio: ["fechainicio", "inicioservicio", "iniciodelservicio", "fechadeinicio"],
  duracionMeses: ["duracionmeses", "duracion"],
  renovacionAutomatica: ["renovacionautomatica"],
  diasAviso: ["diasdeaviso", "diasaviso", "avisonorenovaciondias", "avisodenorenovaciondias"],
  inicioImplementacion: ["inicioimplementacion", "iniciodelaimplementacion"],
  condicionesPago: ["condicionesdepago"],
  clausulas: ["clausulas", "condicionesclausulasespeciales", "clausulasespeciales"],
  upsellingEstado: ["estadoupselling", "estadodelupselling"],
  upsellingDetalle: ["oportunidaddeupselling", "oportunidad", "upsellingdetalle"],
  upsellingValorMensual: ["valorupsellingmensual", "valormensualdelupselling"],
  contactoCliente: ["contactocliente", "contactodelcliente"],
  linkContrato: ["linkcontrato", "linkalcontrato", "linkadocumentosyevidencias"],
  tipoContrato: ["tipodecontrato", "tipo"],
  numeroRenovacion: ["nrenovacion", "norenovacion", "numerorenovacion", "numeroderenovacion", "nderenovacion"],
  referenciaPropuesta: ["referenciapropuesta", "referenciadelapropuesta", "referencia"],
  cerroVendedor: ["cerrovendedor", "cerro"],
  kam: ["kamdelacuenta", "kam"],
};
// Columnas calculadas o informativas que pueden venir en el Excel / la
// planilla: se ignoran (no se guardan).
export const CALCULADAS = new Set(["fechatermino", "diasparavencer", "estadorenovacion", "semaforo", "alertaderespaldo",
  "valortotalcontrato", "valortotal", "fechalimiteaviso", "fechalimitedeaviso", "fecha1aalerta", "diasparalimite", "responsablerenovacion"]);

// encabezado normalizado → clave del campo
export function headerMap(): Map<string, string> {
  const m = new Map<string, string>();
  for (const f of FIELDS) { m.set(fold(f.key), f.key); m.set(fold(f.label), f.key); }
  for (const [k, list] of Object.entries(ALIASES)) for (const a of list) m.set(a, k);
  return m;
}

function isoFromDate(d: Date): string {
  // Fechas de Excel leídas con cellDates: usar los componentes locales (sin desfase)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function normValue(key: string, v: unknown): unknown {
  if (v == null) return null;
  if (typeof v === "string" && !v.trim()) return null;
  const f = FIELD_BY_KEY[key];
  if (!f) return typeof v === "string" ? v.trim() : v;
  if (f.kind === "date") {
    if (v instanceof Date) return isNaN(v.getTime()) ? String(v) : isoFromDate(v);
    const s = String(v).trim();
    const m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
    if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    return s.slice(0, 10).length === 10 && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : s;
  }
  if (f.kind === "int" || f.kind === "number") {
    if (typeof v === "number") return v;
    const s = String(v).trim().replace(/\s/g, "");
    // Formato chileno: 1.234,5 → 1234.5 ; 2.500 → 2500 ; 28.5 → 28.5
    const n = Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, "") : s);
    return Number.isFinite(n) ? n : s;
  }
  if (f.kind === "select") {
    const s = String(v).trim();
    const hit = f.options!.find((o) => fold(o) === fold(s));
    return hit ?? s;
  }
  return String(v).trim();
}

export type FilaImportada = { fila: number; id: string; clienteId: string | null; clienteMaestra: string | null; input: Record<string, unknown> };

// Convierte filas {encabezado: valor} → entradas para validateContrato.
// Devuelve además los encabezados que no se reconocieron y los calculados ignorados.
export function filasAContratos(rows: Record<string, unknown>[]): {
  filas: FilaImportada[]; desconocidos: string[]; ignorados: string[];
} {
  const hm = headerMap();
  const desconocidos = new Set<string>(), ignorados = new Set<string>();
  const filas: FilaImportada[] = [];
  rows.forEach((r, i) => {
    const input: Record<string, unknown> = {};
    for (const f of FIELDS) input[f.key] = null;
    let id = "", clienteId: string | null = null, clienteMaestra: string | null = null;
    let vacia = true;
    for (const [h, v] of Object.entries(r)) {
      const k = hm.get(fold(h));
      if (v != null && String(v).trim() !== "") vacia = false;
      if (!k) { (CALCULADAS.has(fold(h)) ? ignorados : desconocidos).add(h); continue; }
      if (k === "id") id = v == null ? "" : String(v).trim();
      else if (k === "clienteId") clienteId = v == null || String(v).trim() === "" ? null : String(v).trim();
      else if (k === "clienteMaestra") clienteMaestra = v == null || String(v).trim() === "" ? null : String(v).trim();
      else input[k] = normValue(k, v);
    }
    if (vacia) return; // filas vacías del Excel
    filas.push({ fila: i + 2, id, clienteId, clienteMaestra, input }); // +2: encabezado en la fila 1
  });
  return { filas, desconocidos: [...desconocidos], ignorados: [...ignorados] };
}
