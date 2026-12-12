import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { supabaseServer } from "@/lib/supabase/server";
import { generateTempPassword } from "@/lib/portalAdmin";
import { ACTI_ADMIN_ROLE } from "@/lib/acti/routes";

// ACTI · Administradores del gremio (rol app_metadata.role = "acti_admin").
// Cuentas nuevas de Supabase Auth creadas por el equipo (ACTI_ADMIN_CREATORS);
// nunca se reutiliza una cuenta existente (interna o de cliente).

const BAN_FOREVER = "876000h";
const missing = (m: string | undefined) => !!m && /acti_admins|does not exist|relation/i.test(m);
export const ADMINS_MIGRATION = "Falta correr la migración supabase/20261212_acti_fase5_migration.sql";

export type ActiAdmin = {
  id: string;
  email: string;
  full_name: string | null;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  last_sign_in_at?: string | null;
};

// Sesión del administrador ACTI: rol en app_metadata + fila activa en acti_admins
export async function getActiAdmin(): Promise<{ authUserId: string; email: string; name: string | null } | null> {
  const { data } = await supabaseServer().auth.getUser();
  const u = data.user;
  if (!u || u.app_metadata?.role !== ACTI_ADMIN_ROLE) return null;
  const { data: row, error } = await supabaseAdmin()
    .from("acti_admins")
    .select("email, full_name, is_active")
    .eq("auth_user_id", u.id)
    .maybeSingle();
  if (error || !row || !row.is_active) return null;
  return { authUserId: u.id, email: row.email as string, name: (row.full_name as string | null) ?? null };
}

export async function requireActiAdmin() {
  const a = await getActiAdmin();
  if (!a) return { admin: null, response: NextResponse.json({ error: "Sin acceso" }, { status: 403 }) } as const;
  return { admin: a, response: null } as const;
}

export async function listActiAdmins(): Promise<{ admins: ActiAdmin[]; ready: boolean }> {
  const db = supabaseAdmin();
  const { data, error } = await db
    .from("acti_admins")
    .select("id, auth_user_id, email, full_name, is_active, created_by, created_at")
    .order("created_at", { ascending: false });
  if (error) return { admins: [], ready: !missing(error.message) };
  const rows = (data ?? []) as (ActiAdmin & { auth_user_id: string })[];
  const admins: ActiAdmin[] = [];
  for (const r of rows) {
    const { data: au } = await db.auth.admin.getUserById(r.auth_user_id).catch(() => ({ data: null as never }));
    const { auth_user_id: _skip, ...rest } = r;
    void _skip;
    admins.push({ ...rest, last_sign_in_at: (au as { user?: { last_sign_in_at?: string | null } } | null)?.user?.last_sign_in_at ?? null });
  }
  return { admins, ready: true };
}

export class ActiAdminError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

// Crea la cuenta con contraseña temporal (se devuelve UNA vez)
export async function createActiAdmin(emailRaw: unknown, nameRaw: unknown, by: string) {
  const email = typeof emailRaw === "string" ? emailRaw.trim().toLowerCase() : "";
  const fullName = typeof nameRaw === "string" ? nameRaw.trim().slice(0, 120) || null : null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ActiAdminError("Indica un correo válido");
  const db = supabaseAdmin();
  const password = generateTempPassword();
  const { data: created, error } = await db.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { role: ACTI_ADMIN_ROLE },
    user_metadata: { full_name: fullName },
  });
  if (error || !created.user) {
    const exists = /already|registered|exists/i.test(error?.message ?? "");
    throw new ActiAdminError(exists ? "Ese correo ya tiene una cuenta. Usa otro correo." : error?.message ?? "No se pudo crear", exists ? 409 : 500);
  }
  const { error: rowErr } = await db
    .from("acti_admins")
    .insert({ auth_user_id: created.user.id, email, full_name: fullName, created_by: by });
  if (rowErr) {
    await db.auth.admin.deleteUser(created.user.id);
    throw new ActiAdminError(missing(rowErr.message) ? ADMINS_MIGRATION : rowErr.message, 500);
  }
  return { email, password };
}

export async function setActiAdminActive(id: string, active: boolean) {
  const db = supabaseAdmin();
  const { data: row } = await db.from("acti_admins").select("auth_user_id").eq("id", id).maybeSingle();
  if (!row) throw new ActiAdminError("Administrador no encontrado", 404);
  const { error } = await db.auth.admin.updateUserById(row.auth_user_id as string, { ban_duration: active ? "none" : BAN_FOREVER });
  if (error) throw new ActiAdminError(error.message, 500);
  await db.from("acti_admins").update({ is_active: active }).eq("id", id);
}

export async function activeAdminEmails(): Promise<string[]> {
  const { data } = await supabaseAdmin().from("acti_admins").select("email").eq("is_active", true);
  return ((data ?? []) as { email: string }[]).map((r) => r.email);
}

// Eventos: los gestiona el equipo (lo ve todo el equipo; editan EVENT_EDITORS)
// y los administradores ACTI (ven y editan). Devuelve quién es y si puede editar.
export async function requireEventActor(): Promise<
  { email: string; canEdit: boolean; response: null } | { email: null; canEdit: false; response: NextResponse }
> {
  const { canEditEvents } = await import("@/lib/acti/permissions");
  const { data } = await supabaseServer().auth.getUser();
  const u = data.user;
  if (u && !u.app_metadata?.role) {
    const email = (u.email ?? "").toLowerCase();
    return { email, canEdit: canEditEvents(email), response: null };
  }
  const admin = await getActiAdmin();
  if (admin) return { email: admin.email, canEdit: true, response: null };
  return { email: null, canEdit: false, response: NextResponse.json({ error: "Sin acceso" }, { status: 403 }) };
}
