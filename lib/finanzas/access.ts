// Sistema → «Reuniones a facturar» (dic-2026, pedido de BullsEye): vista de
// solo lectura para Colomba (finanzas), Cote Karmy (CEO) e Ingri con las reuniones
// marcadas «Reunión comisionable» (Dashboard SDR) y «Por facturar» al
// cliente (Pulso ABM). Solo estas personas la ven en el menú y en la API.
// FINANZAS_REUNIONES_EMAILS (separados por coma) reemplaza la lista.
const DEFAULT_EMAILS = ["cruizclavijo@bullseye-abm.com", "jkarmy@bullseye-abm.com", "ihincapie@bullseye-abm.com"];

export function finanzasEmails(): string[] {
  const env = (process.env.FINANZAS_REUNIONES_EMAILS ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  return env.length ? env : DEFAULT_EMAILS;
}
export function canSeeFinanzas(email: string | null | undefined): boolean {
  return !!email && finanzasEmails().includes(email.trim().toLowerCase());
}
