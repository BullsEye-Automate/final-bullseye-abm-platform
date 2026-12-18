// Contratos (BETA): «En riesgo de fuga» = la alerta de fuga del Tablero de
// Operaciones (los dos meses cerrados anteriores bajo el 80% de la meta de
// reuniones), pedido de Ingri 18-dic-2026. Puro: cruza el contrato con los
// clientes del tablero por nombre canónico (lib/operaciones/normalize.ts),
// primero con el nombre de la Maestra y si no con el del contrato.
import { canonClient, normKey } from "@/lib/operaciones/normalize";

export type FugaCliente = { cliente: string; fuga: boolean; cumplAnterior: number | null; estado: string; pctProy: number | null };

export function fugaDe(data: { cliente?: unknown; clienteMaestra?: unknown }, clientes: FugaCliente[]): FugaCliente | null {
  const byKey = new Map(clientes.map((c) => [normKey(c.cliente), c]));
  for (const n of [data.clienteMaestra, data.cliente]) {
    if (typeof n !== "string" || !n.trim()) continue;
    const hit = byKey.get(normKey(canonClient(n)));
    if (hit) return hit;
  }
  return null;
}
