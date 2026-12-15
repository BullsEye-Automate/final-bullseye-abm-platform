// Tablero de Operaciones: acceso definido por Ingri (15-dic-2026).
// OPERACIONES_EMAILS (separados por coma) reemplaza la lista. Más adelante:
// vista por SDR con solo sus números.
const DEFAULT_EMAILS = [
  "ihincapie@bullseye-abm.com",    // Ingri (Gerencia de Operaciones)
  "rarredondo@bullseye-abm.com",   // Robin (KAM)
  "jkarmy@bullseye-abm.com",       // Cote Karmy
  "jguajardo@bullseye-abm.com",    // Jaime Guajardo
  "cruizclavijo@bullseye-abm.com", // Colomba (finanzas)
  "amadriz@bullseye-abm.com",      // Adolfo Madriz
];
export function operacionesEmails(): string[] {
  const env = (process.env.OPERACIONES_EMAILS ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  return env.length ? env : DEFAULT_EMAILS;
}
export function canSeeOperaciones(email: string | null | undefined): boolean {
  return !!email && operacionesEmails().includes(email.trim().toLowerCase());
}

// Vista «Mis números» (por SDR): quien ve el tablero completo elige cualquier
// SDR; un SDR (su correo calza con una persona de la Maestra) solo ve los suyos.
export type SdrAccess = { all: boolean; key: string | null; name: string | null };
export async function sdrAccess(email: string | null | undefined): Promise<SdrAccess> {
  if (!email) return { all: false, key: null, name: null };
  if (canSeeOperaciones(email)) return { all: true, key: null, name: null };
  const { identifySdr } = await import("@/lib/academiaSdr/server/progress");
  const { personKey } = await import("./normalize");
  const { sdrName } = await identifySdr(email).catch(() => ({ sdrName: null }));
  return sdrName ? { all: false, key: personKey(sdrName), name: sdrName } : { all: false, key: null, name: null };
}
