import { NextResponse } from "next/server";
import { getAccessToken } from "@/lib/peithoAuth";
import {
  CLIENT_COOKIE_MAX_AGE,
  SELECTED_CLIENT_COOKIE,
  SIN_CLIENTE,
  getSelectedClientId,
  isDemoLocked,
} from "@/lib/clientSelection";

export const dynamic = "force-dynamic";

function backendUrl(): string {
  return process.env.PEITHO_BACKEND_URL ?? "http://localhost:3001";
}

async function backendGet(path: string) {
  const token = await getAccessToken();
  return fetch(`${backendUrl()}${path}`, {
    cache: "no-store",
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
}

async function isAdmin(): Promise<boolean> {
  const res = await backendGet("/me");
  if (!res.ok) return false;
  const me = await res.json();
  return me?.role === "admin";
}

// Selector de cliente del menú lateral (16-12-2026, ver lib/clientSelection.ts).
// Solo para admin de BullsEye — un usuario "client" ya tiene su cliente fijo
// del lado del backend y no ve este selector.
export async function GET() {
  if (!(await isAdmin())) return NextResponse.json({ enabled: false });
  const res = await backendGet("/clients");
  if (!res.ok) return NextResponse.json({ enabled: false });
  const all: { id: string; name: string }[] = await res.json();
  const locked = isDemoLocked();
  const selectedId = getSelectedClientId() ?? "";
  const clients = (locked ? all.filter((c) => c.id === selectedId) : all).map((c) => ({ id: c.id, name: c.name }));
  return NextResponse.json({ enabled: true, locked, selectedId, clients });
}

export async function POST(req: Request) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Solo admin" }, { status: 403 });
  if (isDemoLocked()) {
    return NextResponse.json({ error: "Modo demo activo — apágalo con el botón Demo junto al logo" }, { status: 409 });
  }
  const body = await req.json().catch(() => ({}));
  const clientId = typeof body?.clientId === "string" ? body.clientId : "";

  if (clientId && clientId !== SIN_CLIENTE) {
    const res = await backendGet("/clients");
    const all: { id: string }[] = res.ok ? await res.json() : [];
    if (!all.some((c) => c.id === clientId)) {
      return NextResponse.json({ error: "Cliente no encontrado" }, { status: 400 });
    }
  }

  const response = NextResponse.json({ ok: true, selectedId: clientId });
  if (clientId) {
    response.cookies.set(SELECTED_CLIENT_COOKIE, clientId, {
      path: "/",
      maxAge: CLIENT_COOKIE_MAX_AGE,
      sameSite: "lax",
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
    });
  } else {
    response.cookies.delete(SELECTED_CLIENT_COOKIE);
  }
  return response;
}
