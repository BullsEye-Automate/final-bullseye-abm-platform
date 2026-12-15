// Días de la semana correctos en los textos de la IA (3-dic-2026: una reunión
// del viernes 04/12/2026 salió como «jueves»: el modelo calcula mal los días).
// La fecha de la reunión ya va con su día calculado aquí y, por si la IA
// escribe igual un día junto a una fecha, fixWeekdays lo corrige.

const DAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function dayOf(y: number, m: number, d: number): number | null {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.getUTCDay();
}

// "04/12/2026" o "2026-12-04" → "viernes" ("" si no es una fecha)
export function weekdayEs(fecha: string): string {
  const s = String(fecha || "").trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  let y: number, mo: number, d: number;
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; } else {
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
    if (!m) return "";
    d = +m[1]; mo = +m[2]; y = +m[3];
  }
  const w = dayOf(y, mo, d);
  return w == null ? "" : DAYS[w];
}

const DAY_RE = "(lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)";
// «jueves 04/12/2026», «jueves, 4/12», «jueves 4 de diciembre (de 2026)»
const RE = new RegExp(
  `\\b${DAY_RE}(\\s*,?\\s*)(\\d{1,2})(?:\\/(\\d{1,2})(?:\\/(\\d{2,4}))?|\\s+de\\s+([a-záéíóú]+)(?:\\s+(?:de|del)\\s+(\\d{4}))?)`,
  "gi"
);

// Corrige el día de la semana escrito junto a una fecha. Sin año se usa
// defaultYear (el de la reunión). Respeta mayúscula inicial.
export function fixWeekdays(text: string, defaultYear: number): string {
  if (!text) return text;
  return text.replace(RE, (all, day: string, sep: string, dd: string, mm?: string, yy?: string, monthName?: string, yy2?: string) => {
    let mo: number;
    if (mm) mo = +mm;
    else {
      mo = MONTHS.indexOf(fold(monthName ?? "")) + 1;
      if (mo <= 0) return all;
    }
    let y = +(yy || yy2 || defaultYear);
    if (y < 100) y += 2000;
    const w = dayOf(y, mo, +dd);
    if (w == null) return all;
    let right = DAYS[w];
    if (day[0] === day[0].toUpperCase()) right = right[0].toUpperCase() + right.slice(1);
    return all.replace(day, right);
  });
}
