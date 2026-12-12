import { NextRequest, NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/acti/server";
import { canCreateActiAdmins } from "@/lib/acti/permissions";
import { ActiAdminError, ADMINS_MIGRATION, createActiAdmin, listActiAdmins, setActiAdminActive } from "@/lib/acti/admins";

export const dynamic = "force-dynamic";

// Administradores ACTI (accesos del gremio). Los ve el equipo; crean y
// desactivan las personas de ACTI_ADMIN_CREATORS.
export async function GET() {
  const auth = await requireInternalUser();
  if (auth.response) return auth.response;
  const { admins, ready } = await listActiAdmins();
  return NextResponse.json({ admins, ready, migration: ready ? null : ADMINS_MIGRATION, canCreate: canCreateActiAdmins(auth.email) });
}

// POST { email, full_name } crea la cuenta; la contraseña temporal se devuelve UNA vez
export async function POST(req: NextRequest) {
  const auth = await requireInternalUser();
  if (auth.response) return auth.response;
  if (!canCreateActiAdmins(auth.email)) return NextResponse.json({ error: "No tienes permiso para crear administradores ACTI" }, { status: 403 });
  const b = await req.json().catch(() => ({}));
  try {
    return NextResponse.json({ ok: true, ...(await createActiAdmin(b.email, b.full_name, auth.email)) });
  } catch (e) {
    if (e instanceof ActiAdminError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

// PATCH { id, active } activa o desactiva el acceso
export async function PATCH(req: NextRequest) {
  const auth = await requireInternalUser();
  if (auth.response) return auth.response;
  if (!canCreateActiAdmins(auth.email)) return NextResponse.json({ error: "No tienes permiso" }, { status: 403 });
  const b = await req.json().catch(() => ({}));
  try {
    await setActiAdminActive(String(b.id ?? ""), b.active === true);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof ActiAdminError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
