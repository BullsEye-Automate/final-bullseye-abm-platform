// Gestión Comercial (dic-2026, pedido de Ingri): la cartera de negocios de
// Consuelo Contador.
//  - Moderan (crean, editan, cierran y aprueban lo que llega): Consuelo, Ingri
//    y Cote, que también vende.
//  - Jaime y Colomba ven la cartera y pueden proponer seguimientos, que
//    quedan «Por revisar»; no cambian nada directamente.
//  - Solo Consuelo conecta su Gmail, desde su propia sesión.
// GESTION_COMERCIAL_MODERAN (correos separados por coma) suma moderadores.
export const DUENA = "ccontador@bullseye-abm.com";
export const COTE = "jkarmy@bullseye-abm.com";
const VEN = ["jguajardo@bullseye-abm.com", "cruizclavijo@bullseye-abm.com"];
const MODERAN = [DUENA, COTE, "ihincapie@bullseye-abm.com"];

const norm = (e: string | null | undefined) => (e ?? "").trim().toLowerCase();
const extra = () => (process.env.GESTION_COMERCIAL_MODERAN ?? "").split(",").map(norm).filter(Boolean);

export const esDuena = (email: string | null | undefined) => norm(email) === DUENA;
export const puedeModerar = (email: string | null | undefined) => !!norm(email) && (MODERAN.includes(norm(email)) || extra().includes(norm(email)));
export const puedeVer = (email: string | null | undefined) => puedeModerar(email) || VEN.includes(norm(email));
