// ACTI · horarios de la ronda de negocios (funciones puras, con pruebas).

export type Slot = { id: string; starts_at: string; ends_at: string; label: string | null };

// Bloques consecutivos de `minutes` entre `startIso` y `endIso` (ISO con zona).
// El último bloque que no cabe completo se descarta. Tope de 96 bloques.
export function buildSlots(startIso: string, endIso: string, minutes: number): { starts_at: string; ends_at: string }[] {
  const start = new Date(startIso).getTime();
  const end = new Date(endIso).getTime();
  const step = Math.round(minutes) * 60_000;
  if (!Number.isFinite(start) || !Number.isFinite(end) || step < 5 * 60_000 || end <= start) return [];
  const out: { starts_at: string; ends_at: string }[] = [];
  for (let t = start; t + step <= end && out.length < 96; t += step) {
    out.push({ starts_at: new Date(t).toISOString(), ends_at: new Date(t + step).toISOString() });
  }
  return out;
}

// Horarios en que ambos asistentes están libres y que aún no pasan
export function freeSlots(slots: Slot[], busyA: Set<string>, busyB: Set<string>, nowIso: string): Slot[] {
  return slots
    .filter((s) => s.starts_at > nowIso && !busyA.has(s.id) && !busyB.has(s.id))
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
}

// Hora local de Chile "HH:MM" para mostrar un horario
export function chileTime(iso: string): string {
  return new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
}
