// Contratos (BETA): clientes de la Maestra (pestaña «Maestra IA», columnas
// Cliente | ID Cliente | Status Cliente) para elegir el cliente del contrato.
// El «ID Cliente» de la Maestra es el id del cliente en la app; hay clientes
// sin ID (quedan solo con el nombre) y cuentas que comparten ID (Nisum, CChC).
import { readMasterClients } from "@/lib/radarAbm/server/masterClients";

export type MaestraCliente = { name: string; id: string | null; status: string };

export async function maestraClientes(): Promise<MaestraCliente[]> {
  const rows = await readMasterClients();
  const seen = new Set<string>();
  const out: MaestraCliente[] = [];
  for (const r of rows) {
    const key = r.name.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name: r.name.trim(), id: r.id || null, status: r.status });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, "es"));
}

// Nombre elegido en el formulario → { clienteMaestra, clienteId }. Vacío = sin cliente de la Maestra.
export async function resolverMaestra(nombre: unknown): Promise<{ clienteMaestra: string | null; clienteId: string | null } | { error: string }> {
  const n = typeof nombre === "string" ? nombre.trim() : "";
  if (!n) return { clienteMaestra: null, clienteId: null };
  const hit = (await maestraClientes()).find((c) => c.name.toLowerCase() === n.toLowerCase());
  if (!hit) return { error: `«${n}» no está en la Maestra` };
  return { clienteMaestra: hit.name, clienteId: hit.id };
}
