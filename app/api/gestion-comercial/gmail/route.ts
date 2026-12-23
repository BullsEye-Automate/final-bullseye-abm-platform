import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { currentUserEmail } from "@/lib/academiaSdr/server/client";
import { esDuena } from "@/lib/gestionComercial/access";
import { COOKIE, PAGINA, urlConsentimiento } from "@/lib/gestionComercial/gmail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Consuelo conecta su Gmail (solo lectura) desde su propia sesión. Vuelve por
// /api/auth/gmail/callback, que comprueba la cookie, la sesión y la casilla.
export async function GET() {
  if (!esDuena(await currentUserEmail())) return NextResponse.redirect(PAGINA("?gmail=sesion"));
  if (!process.env.GOOGLE_CLIENT_ID) return NextResponse.redirect(PAGINA("?gmail=error"));
  const state = `gc.${randomBytes(24).toString("hex")}`;
  const res = NextResponse.redirect(urlConsentimiento(state));
  res.cookies.set(COOKIE, state, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 600, path: "/api/auth/gmail" });
  return res;
}
