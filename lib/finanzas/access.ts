// Sistema → «Reuniones a facturar» (dic-2026, pedido de BullsEye): vista de
// solo lectura para Colomba (finanzas) y Cote Karmy con las reuniones
// marcadas «Reunión comisionable» (Dashboard SDR) y «Por facturar» al
// cliente (Pulso ABM). Solo estas personas la ven en el menú y en la API.
// FINANZAS_REUNIONES_EMAILS (separados por coma) reemplaza la lista.
// ⚠️ Correo de Colomba deducido por el formato (inicial + apellido): confirmar.
const DEFAULT_EMAILS = ["cruiz@bullseye-abm.com", "jkarmy@bullseye-abm.com"];

export function finanzasEmails(): string[] {
  const env = (process.env.FINANZAS_REUNIONES_EMAILS ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  return env.length ? env : DEFAULT_EMAILS;
}
export function canSeeFinanzas(email: string | null | undefined): boolean {
  return !!email && finanzasEmails().includes(email.trim().toLowerCase());
}
