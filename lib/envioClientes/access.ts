import { TEST_RECIPIENT } from "@/lib/celulasSdr/server/alertsMail";

// Envío de reuniones a clientes: solo Ingri aprueba, envía y cambia el modo;
// Robin (KAM) lo ve. ENVIO_CLIENTES_APRUEBAN (correos separados por coma)
// suma a quien Ingri deje a cargo de aprobar.
const VEN = ["rarredondo@bullseye-abm.com"];
const norm = (e: string | null | undefined) => (e ?? "").trim().toLowerCase();
const extra = () => (process.env.ENVIO_CLIENTES_APRUEBAN ?? "").split(",").map(norm).filter(Boolean);

export const esDuena = (email: string | null | undefined) => norm(email) === TEST_RECIPIENT;
export const puedeAprobar = (email: string | null | undefined) => esDuena(email) || (!!norm(email) && extra().includes(norm(email)));
export const puedeVer = (email: string | null | undefined) => puedeAprobar(email) || VEN.includes(norm(email));
