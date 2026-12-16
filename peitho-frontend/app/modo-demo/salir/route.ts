import { NextResponse } from "next/server";
import { DEMO_LOCK_COOKIE, SELECTED_CLIENT_COOKIE } from "@/lib/clientSelection";
import { demoReturnPath } from "@/lib/demoMode";

export const dynamic = "force-dynamic";

// Apaga el modo demo: vuelven a aparecer todos los clientes en los
// selectores y la selección vuelve a "Todos los clientes", como antes de
// prenderlo.
export async function GET(req: Request) {
  const volver = demoReturnPath(new URL(req.url).searchParams.get("volver"));
  const response = NextResponse.redirect(new URL(volver, req.url));
  response.cookies.delete(DEMO_LOCK_COOKIE);
  response.cookies.delete(SELECTED_CLIENT_COOKIE);
  return response;
}
