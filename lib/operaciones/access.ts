// Tablero de Operaciones: lo ven la Gerencia de Operaciones (Ingri), las
// líderes de célula y los KAM. OPERACIONES_EMAILS (separados por coma)
// reemplaza la lista. Más adelante: vista por SDR con solo sus números.
const DEFAULT_EMAILS = [
  "ihincapie@bullseye-abm.com",  // Ingri (Gerencia de Operaciones)
  "nnazar@bullseye-abm.com",     // Nicolle Nazar (líder de célula)
  "vabarzua@bullseye-abm.com",   // Vanessa Abarzúa (líder de célula)
  "rarredondo@bullseye-abm.com", // Robin (KAM)
];
export function operacionesEmails(): string[] {
  const env = (process.env.OPERACIONES_EMAILS ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  return env.length ? env : DEFAULT_EMAILS;
}
export function canSeeOperaciones(email: string | null | undefined): boolean {
  return !!email && operacionesEmails().includes(email.trim().toLowerCase());
}
