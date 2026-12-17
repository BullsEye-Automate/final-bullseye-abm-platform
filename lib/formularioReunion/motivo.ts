import { updateSheetCellWhere } from "@/lib/googleSheets";

// Motivo obligatorio cuando una reunión queda en «Reagendar» o «No»
// (pedido de BullsEye, 17-dic-2026). Se guarda en la planilla de reuniones,
// pestaña «API Reuniones - IA», en su propia columna (por encabezado).

export const MEETINGS_TAB = "API Reuniones - IA";
export const MOTIVO_COLUMN: Record<"Reagendar" | "No", string> = {
  Reagendar: "Motivo del reagendamiento",
  No: "Motivo de no realización",
};
export const MOTIVO_MIN = 10;
export const MOTIVO_MAX = 1000;

// Estado de la planilla → columna del motivo (o null si no pide motivo).
export function motivoColumnFor(estado: string): string | null {
  const n = norm(estado);
  if (n === "reagendar" || n === "re-agendar") return MOTIVO_COLUMN.Reagendar;
  if (n === "no") return MOTIVO_COLUMN.No;
  return null;
}

export function cleanMotivo(v: unknown): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, MOTIVO_MAX);
}

export function norm(v: unknown): string {
  return String(v ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

// Fecha "d/m/aaaa" comparable ("04/12/2026" = "4/12/2026").
function normDate(v: unknown): string {
  const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/.exec(String(v ?? "").trim());
  return m ? `${+m[1]}/${+m[2]}/${m[3]}` : "";
}

export type MotivoTarget = {
  // ID Reunión (Registro de Células SDR): manda si viene.
  id?: string;
  // Fila de la planilla que informa el Apps Script del formulario (pista).
  row?: number;
  empresa?: string;
  contacto?: string;
  responsable?: string;
  fecha?: string; // fecha de la reunión
};

// Puntaje de una fila de la planilla para el destino. La empresa y el
// responsable tienen que calzar (o el ID Reunión); la fila informada por el
// formulario, el contacto y la fecha suben el puntaje.
export function scoreRow(r: Record<string, string>, rowNumber: number, t: MotivoTarget): number {
  if (t.id) return (r["ID Reunión"] ?? "").trim() === t.id ? 100 : 0;
  if (!t.empresa || norm(r["Empresa"]) !== norm(t.empresa)) return 0;
  if (t.responsable && norm(r["Responsable de la reunión"]) !== norm(t.responsable)) return 0;
  let s = 1;
  if (t.contacto && norm(r["Contacto"]) === norm(t.contacto)) s += 2;
  if (t.fecha && normDate(r["Fecha de la reunión"]) === normDate(t.fecha)) s += 1;
  if (t.row && rowNumber === t.row) s += 10;
  return s;
}

export async function writeMotivo(estado: string, motivo: string, t: MotivoTarget) {
  const spreadsheetId = process.env.GOOGLE_SHEETS_MEETINGS_ID;
  if (!spreadsheetId) throw new Error("GOOGLE_SHEETS_MEETINGS_ID no configurado");
  const column = motivoColumnFor(estado);
  if (!column) throw new Error("Este estado no lleva motivo");
  return updateSheetCellWhere({
    spreadsheetId,
    sheetName: MEETINGS_TAB,
    targetHeader: column,
    value: motivo,
    createColumn: true,
    pick: (r, n) => scoreRow(r, n, t),
  });
}
