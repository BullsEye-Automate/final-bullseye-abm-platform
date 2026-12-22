import { supabaseAdmin } from "@/lib/supabase";

// Envío desde el Gmail de una persona que ya lo conectó en el portal
// (app/api/auth/gmail, tabla user_gmail_tokens). A diferencia de
// /api/auth/gmail/send: varios destinatarios, copia, sin pixel de apertura y
// sin registro en HubSpot (el correo va al cliente de BullsEye, no al prospecto).

type Fila = { user_id: string; email: string; access_token: string; refresh_token: string; token_expiry: string };

// Rechazo claro del proveedor: el correo no salió y se puede reintentar.
export class NoSalio extends Error {}

async function leer(email: string): Promise<Fila | null> {
  const { data, error } = await supabaseAdmin().from("user_gmail_tokens").select("user_id, email, access_token, refresh_token, token_expiry").ilike("email", email).limit(1);
  if (error) throw new NoSalio(`No se pudo leer la conexión de Gmail: ${error.message}`);
  const f = data?.[0] as Fila | undefined;
  return f && f.email.toLowerCase() === email.toLowerCase() ? f : null; // «_» es comodín en ilike
}
export const gmailConectado = async (email: string) => !!(await leer(email).catch(() => null));

async function token(f: Fila): Promise<string> {
  if (Date.now() < new Date(f.token_expiry).getTime() - 120_000) return f.access_token;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", cache: "no-store", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID ?? "", client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "", refresh_token: f.refresh_token, grant_type: "refresh_token" }),
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.access_token) throw new NoSalio("La conexión de Gmail venció: hay que volver a conectarla en el portal");
  await supabaseAdmin().from("user_gmail_tokens").update({ access_token: d.access_token, token_expiry: new Date(Date.now() + (d.expires_in ?? 3600) * 1000).toISOString(), updated_at: new Date().toISOString() }).eq("user_id", f.user_id);
  return d.access_token;
}

// RFC 2047: tramos cortos, cortados por carácter (una palabra codificada admite 75)
export function cabecera(t: string): string {
  const limpio = t.replace(/[\r\n]+/g, " ");
  if (/^[\x20-\x7E]*$/.test(limpio)) return limpio;
  const partes: string[] = [];
  let tramo = "";
  for (const c of limpio) {
    if (Buffer.byteLength(tramo + c) > 42) { partes.push(tramo); tramo = ""; }
    tramo += c;
  }
  if (tramo) partes.push(tramo);
  return partes.map((p) => `=?UTF-8?B?${Buffer.from(p).toString("base64")}?=`).join("\r\n ");
}
const direccion = (e: string) => {
  if (!/^[^\s@<>,;"]+@[^\s@<>,;"]+$/.test(e)) throw new NoSalio(`Dirección no válida: ${e}`);
  return e;
};

export function crudo(m: { de: string; nombre: string; para: string[]; copia: string[]; asunto: string; html: string }): string {
  const cuerpo = Buffer.from(m.html).toString("base64").replace(/.{76}/g, "$&\r\n");
  return Buffer.from([
    `From: ${cabecera(m.nombre)} <${direccion(m.de)}>`,
    `To: ${m.para.map(direccion).join(", ")}`,
    ...(m.copia.length ? [`Cc: ${m.copia.map(direccion).join(", ")}`] : []),
    `Subject: ${cabecera(m.asunto)}`,
    "MIME-Version: 1.0", "Content-Type: text/html; charset=UTF-8", "Content-Transfer-Encoding: base64", "", cuerpo,
  ].join("\r\n")).toString("base64url");
}

export async function enviarConGmail(m: { de: string; nombre: string; para: string[]; copia: string[]; asunto: string; html: string }): Promise<{ id: string }> {
  const f = await leer(m.de);
  if (!f) throw new NoSalio(`El Gmail de ${m.de} no está conectado en el portal`);
  const raw = crudo({ ...m, de: f.email }), acceso = await token(f);
  const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST", cache: "no-store", headers: { Authorization: `Bearer ${acceso}`, "Content-Type": "application/json" }, body: JSON.stringify({ raw }),
  });
  const d = await res.json().catch(() => ({}));
  if (res.ok) return { id: d.id ?? "" };
  const msg = `Gmail ${res.status}: ${d?.error?.message ?? "error desconocido"}`;
  throw res.status < 500 ? new NoSalio(msg) : new Error(msg);
}
