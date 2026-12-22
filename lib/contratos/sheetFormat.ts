// Contratos (BETA): conversión entre la planilla de Google y los datos del
// portal. Puro (lo usan lib/contratos/sheet.ts y las pruebas).
// La planilla se lee sin formato (UNFORMATTED_VALUE + fechas como número de
// serie): así no dependen de la configuración regional ni de cómo se vean.
import { headerMap, fold } from "./importar";
import { FIELD_BY_KEY, FIELDS } from "./schema";

// Encabezados que escribe el portal además de los campos
export const H_ID = "ID contrato";
export const H_CLIENTE_ID = "ID Cliente";
export const H_MAESTRA = "Cliente en la Maestra";

// Número de serie de Sheets (días desde 30-12-1899) ↔ AAAA-MM-DD
export function serialToIso(n: number): string {
  const d = new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86_400_000);
  return d.toISOString().slice(0, 10);
}

// Encabezado de la planilla → clave del campo ("id", "clienteId", campo o null)
export function columnKeys(headers: string[]): (string | null)[] {
  const hm = headerMap();
  return headers.map((h) => (h ? hm.get(fold(h)) ?? null : null));
}

// Fila de la planilla (valores sin formato) → objeto {encabezado: valor},
// con las fechas convertidas a AAAA-MM-DD. Lo que no es fecha queda igual
// (filasAContratos / validateContrato normalizan el resto).
export function rowToRecord(headers: string[], keys: (string | null)[], row: unknown[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  headers.forEach((h, i) => {
    if (!h) return;
    let v = row[i] ?? null;
    const k = keys[i];
    if (k && FIELD_BY_KEY[k]?.kind === "date" && typeof v === "number") v = serialToIso(v);
    if (typeof v === "string") v = v.trim();
    out[h] = v === "" ? null : v;
  });
  return out;
}

// Valor del portal → celda de la planilla (se escribe con USER_ENTERED, como
// si una persona lo tipeara: las fechas AAAA-MM-DD quedan como fecha). El
// texto que Sheets tomaría como fórmula o número se antepone con ' para que
// quede tal cual.
export function cellFor(key: string, v: unknown): string | number {
  if (v == null || v === "") return "";
  const f = FIELD_BY_KEY[key];
  if (f && (f.kind === "int" || f.kind === "number") && typeof v === "number") return v;
  const s = String(v);
  if (f?.kind === "date") return s;
  if (/^[=+\-@]/.test(s) || /^\d+([.,]\d+)?$/.test(s) || /^\d{1,4}[-/]\d{1,2}[-/]\d{1,4}$/.test(s)) return `'${s}`;
  return s;
}

// Compara un valor de la planilla (ya normalizado) con el del portal
export function sameValue(a: unknown, b: unknown): boolean {
  const n = (x: unknown) => (x == null || x === "" ? null : typeof x === "number" ? x : String(x).trim());
  const x = n(a), y = n(b);
  if (x == null || y == null) return x == null && y == null;
  if (typeof x === "number" || typeof y === "number") return Number(x) === Number(y);
  return x === y;
}

export const SYNC_KEYS = [...FIELDS.map((f) => f.key), "clienteId", "clienteMaestra"];
