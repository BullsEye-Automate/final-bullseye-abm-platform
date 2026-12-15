// Laboratorio «SDR IA» (dic-2026): módulo privado de Cote Karmy (CEO) para
// armar un agente de voz de venta consultiva desde el ICP del cliente y las
// mejores llamadas de Allo. Solo lo ven las personas de esta lista: el menú
// no lo muestra al resto, la página responde 404 y la API también (no 403,
// para no revelar que existe).
// SDR_IA_EMAILS (separados por coma) reemplaza la lista.
const DEFAULT_EMAILS = ["jkarmy@bullseye-abm.com"];

export function sdrIaEmails(): string[] {
  const env = (process.env.SDR_IA_EMAILS ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  return env.length ? env : DEFAULT_EMAILS;
}

export function canUseSdrIa(email: string | null | undefined): boolean {
  return !!email && sdrIaEmails().includes(email.trim().toLowerCase());
}
