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
