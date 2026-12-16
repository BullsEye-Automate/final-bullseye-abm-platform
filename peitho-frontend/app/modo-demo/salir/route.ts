import { NextResponse } from "next/server";
import { DEMO_LOCK_COOKIE } from "@/lib/clientSelection";

export const dynamic = "force-dynamic";

// Apaga el modo demo: vuelven a aparecer todos los clientes en los
// selectores. El cliente elegido se mantiene ("Demo") hasta que se cambie en
// el menú lateral.
export async function GET(req: Request) {
  const response = NextResponse.redirect(new URL("/panel-de-control", req.url));
  response.cookies.delete(DEMO_LOCK_COOKIE);
  return response;
}
