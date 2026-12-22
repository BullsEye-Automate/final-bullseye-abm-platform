// Fechas en español para el Reporte SDR 360 (sin Intl, para que el PNG y el
// correo salgan iguales en cualquier servidor).
const WEEKDAYS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

const valid = (ymd: string) => /^\d{4}-\d{2}-\d{2}$/.test(ymd);

// "Miércoles 16 de diciembre"
export function dayLabel(ymd: string): string {
  if (!valid(ymd)) return ymd;
  const [, m, d] = ymd.split("-").map(Number);
  return `${WEEKDAYS[new Date(`${ymd}T12:00:00Z`).getUTCDay()]} ${d} de ${MONTHS[m - 1]}`;
}

// "diciembre" (de "2026-12")
export function monthName(ym: string): string {
  const m = Number(ym.slice(5, 7));
  return MONTHS[m - 1] ?? ym;
}

// "16-dic"
export function shortDay(ymd: string): string {
  if (!valid(ymd)) return ymd;
  const [, m, d] = ymd.split("-").map(Number);
  return `${d}-${MONTHS[m - 1].slice(0, 3)}`;
}
