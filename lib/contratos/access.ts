import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { readDoc } from "@/lib/centroProspeccion/store";

// Contratos (BETA): quién ve, quién edita y el interruptor del módulo.
// Ver: cualquier persona del equipo con sesión (los usuarios del portal de
// clientes, socios ACTI y administradores ACTI tienen app_metadata.role y
// quedan fuera; además el middleware ya los confina a sus rutas).
// Editar: administración / gestión. El código no tiene roles: se usa una
// lista de correos como en el resto de los módulos. CONTRATOS_EDITORES
// (separados por coma) reemplaza la lista.
const DEFAULT_EDITORS = [
  "ihincapie@bullseye-abm.com",    // Ingri
  "cruizclavijo@bullseye-abm.com", // Colomba Ruiz (control de contratos)
  "ccontador@bullseye-abm.com",    // Consuelo Contador
  "jkarmy@bullseye-abm.com",       // José Antonio (Cote) Karmy
];

export function contratosEditors(): string[] {
  const env = (process.env.CONTRATOS_EDITORES ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  return env.length ? env : DEFAULT_EDITORS;
}
export function canEditContratos(email: string | null | undefined): boolean {
  return !!email && contratosEditors().includes(email.trim().toLowerCase());
}

// Interruptor: el módulo está encendido salvo que CONTRATOS_BETA=off o que
// el documento config/modulos del Centro tenga contratosBeta = false.
// Solo se lee ese documento; la app no lo crea ni lo modifica.
let flagCache: { at: number; on: boolean } | null = null;
export async function contratosEnabled(): Promise<boolean> {
  if ((process.env.CONTRATOS_BETA ?? "").trim().toLowerCase() === "off") return false;
  if (flagCache && Date.now() - flagCache.at < 60_000) return flagCache.on;
  let on = true;
  try {
    const doc = await readDoc("config", "modulos");
    if (doc && (doc.data as Record<string, unknown>).contratosBeta === false) on = false;
  } catch { /* sin lectura: queda encendido según la variable */ }
  flagCache = { at: Date.now(), on };
  return on;
}

// Equipo interno con sesión y módulo encendido. Con el módulo apagado o sin
// permiso responde 404 (el módulo no "existe" para esa persona).
export async function requireContratosUser(): Promise<
  { email: string; canEdit: boolean; response: null } | { email: null; canEdit: false; response: NextResponse }
> {
  const notFound = NextResponse.json({ error: "No encontrado" }, { status: 404 });
  try {
    const { data } = await supabaseServer().auth.getUser();
    const u = data.user;
    if (!u?.email || u.app_metadata?.role) return { email: null, canEdit: false, response: notFound };
    if (!(await contratosEnabled())) return { email: null, canEdit: false, response: notFound };
    const email = u.email.toLowerCase();
    return { email, canEdit: canEditContratos(email), response: null };
  } catch {
    return { email: null, canEdit: false, response: notFound };
  }
}
