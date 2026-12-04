import type { SupabaseClient } from "@supabase/supabase-js";

// Clientes prioritarios (4-dic-2026, pedido de BullsEye: TD Synnex y Noventiq
// son clientes nuevos muy importantes). Para ellos:
//  - el stock del viernes se calcula para PRIORITY_STOCK_DAYS días hábiles y se
//    cubre antes que el de los demás en el reparto de la capacidad del equipo;
//  - la prospección es más exacta: calce mínimo con el ICP de PRIORITY_COMPANY_FIT
//    en empresas (recomendaciones, búsqueda de solicitudes) y PRIORITY_CONTACT_FIT
//    en contactos sugeridos (el resto de los clientes sigue con 60).
// La lista se cambia con CENTRO_CLIENTES_PRIORITARIOS (nombres separados por coma).

export const PRIORITY_STOCK_DAYS = 15;
export const PRIORITY_COMPANY_FIT = 75;
export const PRIORITY_CONTACT_FIT = 70;
const DEFAULT = ["td synnex", "noventiq"];

const compact = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

function keys(): string[] {
  const env = process.env.CENTRO_CLIENTES_PRIORITARIOS;
  return (env ? env.split(",") : DEFAULT).map((x) => compact(x)).filter((x) => x.length >= 3);
}

export function isPriorityName(name: string | null | undefined): boolean {
  const n = compact(String(name ?? ""));
  return !!n && keys().some((k) => n.startsWith(k) || n.includes(k));
}

const cache = new Map<string, { at: number; v: boolean }>();
export async function isPriorityClient(db: SupabaseClient, clientId: string): Promise<boolean> {
  const c = cache.get(clientId);
  if (c && Date.now() - c.at < 10 * 60_000) return c.v;
  const { data } = await db.from("clients").select("name").eq("id", clientId).maybeSingle();
  const v = isPriorityName((data as { name?: string } | null)?.name);
  cache.set(clientId, { at: Date.now(), v });
  return v;
}

export async function companyMinFit(db: SupabaseClient, clientId: string, base: number): Promise<number> {
  return (await isPriorityClient(db, clientId).catch(() => false)) ? Math.max(base, PRIORITY_COMPANY_FIT) : base;
}
export async function contactMinFit(db: SupabaseClient, clientId: string, base: number): Promise<number> {
  return (await isPriorityClient(db, clientId).catch(() => false)) ? Math.max(base, PRIORITY_CONTACT_FIT) : base;
}
