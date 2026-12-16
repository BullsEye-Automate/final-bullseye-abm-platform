// Zona horaria del negocio: Chile continental (America/Santiago).
// Chile SÍ tiene horario de verano: UTC-3 aprox. de septiembre a abril y
// UTC-4 el resto del año (las fechas exactas las fija cada año el Gobierno;
// las trae la base de zonas horarias del runtime). Hasta dic-2026 se usaba
// un offset fijo de -4 h y, en verano, todo quedaba corrido una hora antes
// (ej. el mapa «Mejores horarios para conectar» mostraba llamadas de las
// 9:xx en la columna de las 8h, y las hechas entre 20:00 y 21:00 caían en
// el día siguiente). Todo cálculo de día u hora de Chile —rangos «Hoy»,
// «Este mes», bucketing de llamadas de Allo, actividades de HubSpot— debe
// pasar por estas funciones, nunca por un offset fijo. Sirven en el servidor
// y en el navegador (Intl).
export const CHILE_TIME_ZONE = "America/Santiago";

let fmt: Intl.DateTimeFormat | null = null;
function chileFormatter(): Intl.DateTimeFormat {
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: CHILE_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
  }
  return fmt;
}

// Offset de Chile respecto de UTC en ese instante, en horas (-3 en verano,
// -4 en invierno).
export function chileOffsetHours(d: Date = new Date()): number {
  const ms = d.getTime();
  if (!isFinite(ms)) return -4;
  const p: Record<string, number> = {};
  for (const part of chileFormatter().formatToParts(d)) {
    if (part.type !== "literal") p[part.type] = Number(part.value);
  }
  const wallUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second);
  const wholeSecondMs = Math.floor(ms / 1000) * 1000;
  return Math.round((wallUtc - wholeSecondMs) / 60000) / 60;
}

// Traslada un instante para que sus getters UTC (getUTCFullYear,
// getUTCMonth, getUTCDate, getUTCDay, getUTCHours, etc.) devuelvan la
// fecha/hora en horario de Chile — es un truco para reusar los getters UTC
// de Date como si fueran locales a Chile, no representa un instante real.
export function toChileParts(d: Date): Date {
  return new Date(d.getTime() + chileOffsetHours(d) * 3600000);
}

// Día calendario de Chile ("YYYY-MM-DD") de un instante (Date, ISO o ms).
export function chileDayKey(at: Date | string | number): string {
  const d = at instanceof Date ? at : new Date(at);
  return toChileParts(d).toISOString().slice(0, 10);
}

// Instante UTC (ms) en que empieza el día de Chile "YYYY-MM-DD" (00:00 hora
// de Chile). En los días de cambio de horario la medianoche puede no existir
// (Chile adelanta a las 24:00): se toma el primer instante del día.
export function chileDayStartMs(day: string): number {
  const base = Date.parse(`${day}T00:00:00.000Z`);
  // Probar con los dos offsets posibles y quedarse con el que da ese día a
  // las 00:xx en Chile.
  const candidates = [-4, -3].map((off) => base - off * 3600000);
  for (const ms of candidates.sort((a, b) => a - b)) {
    const parts = toChileParts(new Date(ms));
    if (parts.toISOString().slice(0, 10) === day) return ms;
  }
  return base + 4 * 3600000;
}

// @deprecated Chile cambia de horario: usar chileOffsetHours(d) /
// toChileParts / chileDayKey. Se conserva solo por compatibilidad con
// imports antiguos (valor de invierno).
export const CHILE_UTC_OFFSET_HOURS = -4;
