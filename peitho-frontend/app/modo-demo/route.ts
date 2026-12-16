import { NextResponse } from "next/server";
import { getAccessToken } from "@/lib/peithoAuth";
import { CLIENT_COOKIE_MAX_AGE, DEMO_LOCK_COOKIE, SELECTED_CLIENT_COOKIE } from "@/lib/clientSelection";
import { demoReturnPath } from "@/lib/demoMode";

function backendUrl(): string {
  return process.env.PEITHO_BACKEND_URL ?? "http://localhost:3001";
}

export const dynamic = "force-dynamic";

// Modo demo (16-12-2026, webinar): abrir /modo-demo deja fijado el cliente
// "Demo" en todos los módulos y esconde el resto de los clientes en los
// selectores — solo en este navegador. Se apaga en /modo-demo/salir. Lo
// prende y apaga el botón "Modo demo" junto al logo (components/DemoModeToggle).
export async function GET(req: Request) {
  const token = await getAccessToken();
  const headers = token ? { Authorization: `Bearer ${token}` } : undefined;

  const meRes = await fetch(`${backendUrl()}/me`, { cache: "no-store", headers });
  const me = meRes.ok ? await meRes.json() : null;
  if (me?.role !== "admin") {
    return new NextResponse("El modo demo es solo para administradores de Peitho.", { status: 403 });
  }

  const res = await fetch(`${backendUrl()}/clients`, { cache: "no-store", headers });
  const clients: { id: string; name: string }[] = res.ok ? await res.json() : [];
  const demo = clients.find((c) => c.name.trim().toLowerCase() === "demo");
  if (!demo) {
    return new NextResponse('No existe un cliente llamado "Demo" en Peitho.', { status: 404 });
  }

  const options = {
    path: "/",
    maxAge: CLIENT_COOKIE_MAX_AGE,
    sameSite: "lax" as const,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
  };
  const volver = demoReturnPath(new URL(req.url).searchParams.get("volver"));
  const response = NextResponse.redirect(new URL(volver, req.url));
  response.cookies.set(SELECTED_CLIENT_COOKIE, demo.id, options);
  response.cookies.set(DEMO_LOCK_COOKIE, "1", options);
  return response;
}
