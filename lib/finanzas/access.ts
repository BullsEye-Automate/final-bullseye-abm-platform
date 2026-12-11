// Sistema → «Reuniones a facturar» (dic-2026, pedido de BullsEye): vista con
// las reuniones del mes y sus marcas «Reunión comisionable» (SDR, misma marca
// del Dashboard SDR) y «Por facturar» (cliente, misma marca de Pulso ABM).
// Pedido de Ingri: la ven y marcan ambas desde aquí Colomba (finanzas), Cote
// Karmy (CEO), Ingri, Robin y las líderes de célula. Solo estas personas la
// ven en el menú y en la API.
// FINANZAS_REUNIONES_EMAILS (separados por coma) reemplaza la lista.
const DEFAULT_EMAILS = [
  "cruizclavijo@bullseye-abm.com", // Colomba Ruiz (finanzas)
  "jkarmy@bullseye-abm.com",       // Cote Karmy (CEO)
  "ihincapie@bullseye-abm.com",    // Ingri
  "rarredondo@bullseye-abm.com",   // Robin
  "nnazar@bullseye-abm.com",       // Nicolle Nazar (líder de célula)
  "vabarzua@bullseye-abm.com",     // Vanessa Abarzúa (líder de célula)
];

export function finanzasEmails(): string[] {
  const env = (process.env.FINANZAS_REUNIONES_EMAILS ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  return env.length ? env : DEFAULT_EMAILS;
}
export function canSeeFinanzas(email: string | null | undefined): boolean {
  return !!email && finanzasEmails().includes(email.trim().toLowerCase());
}
// Quien ve la vista puede marcar las dos marcas desde ella
export const canMarkFinanzas = canSeeFinanzas;
