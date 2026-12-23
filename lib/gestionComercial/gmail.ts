import { DUENA } from "./access";
import { direcciones, sinCitas, type Correo } from "./rules";
import { guardarConexion, type Conexion } from "./store";

// Lectura del Gmail de Consuelo (solo lectura). Conexión aparte de la de envío
// (user_gmail_tokens): pide otro permiso y no la reemplaza. Usa la misma URL de
// retorno ya registrada en Google; el `state` empieza con «gc.».
export const ALCANCE = "https://www.googleapis.com/auth/gmail.readonly";
export const COOKIE = "gc_oauth";
const APP_URL = () => process.env.NEXT_PUBLIC_APP_URL ?? "";
const RETORNO = () => `${APP_URL()}/api/auth/gmail/callback`;
export const PAGINA = (q = "") => `${APP_URL()}/gestion-comercial${q}`;

export function urlConsentimiento(state: string): string {
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID ?? "", redirect_uri: RETORNO(), response_type: "code",
    scope: `${ALCANCE} email`, access_type: "offline", prompt: "consent", login_hint: DUENA, state,
  })}`;
}

async function pedirToken(body: Record<string, string>) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", cache: "no-store", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID ?? "", client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "", ...body }),
  });
  return { ok: res.ok, d: (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; scope?: string; error?: string } };
}

// Devuelve el motivo si no se pudo conectar
export async function conectar(code: string): Promise<"permiso" | "cuenta" | "error" | null> {
  const { ok, d } = await pedirToken({ code, redirect_uri: RETORNO(), grant_type: "authorization_code" });
  if (!ok || !d.access_token || !d.refresh_token) return "error";
  if (!(d.scope ?? "").split(" ").includes(ALCANCE)) return "permiso";
  const u = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", { cache: "no-store", headers: { Authorization: `Bearer ${d.access_token}` } });
  const email = String((await u.json().catch(() => ({}))).emailAddress ?? "").toLowerCase();
  if (!u.ok) return "error";
  if (email !== DUENA) return "cuenta";
  await guardarConexion({ email, refresh: d.refresh_token, at: new Date().toISOString() });
  return null;
}

export async function acceso(c: Conexion): Promise<string> {
  const { ok, d } = await pedirToken({ refresh_token: c.refresh, grant_type: "refresh_token" });
  if (ok && d.access_token) return d.access_token;
  throw new Error(d.error === "invalid_grant" ? "La conexión con Gmail venció: Consuelo debe volver a conectarla." : "Google no respondió al renovar la conexión con Gmail.");
}

// Gmail limita cuánto se lee por minuto: se espacian los hilos y, si igual
// frena, se espera y se vuelve a pedir.
export class ErrorGmail extends Error { constructor(public status: number, m: string, public limite: boolean) { super(`Gmail ${status}: ${m}`); } }
const ESPERAS = [2_000, 5_000, 12_000, 25_000], ENTRE_HILOS_MS = 500;
const dormir = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
let turno = 0;
async function esperarTurno() {
  const ahora = Date.now(), mio = Math.max(ahora, turno);
  turno = mio + ENTRE_HILOS_MS;
  if (mio > ahora) await dormir(mio - ahora);
}
async function pedir<T>(token: string, ruta: string): Promise<T> {
  for (let i = 0; ; i++) {
    const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${ruta}`, { cache: "no-store", headers: { Authorization: `Bearer ${token}` } });
    const d = await res.json().catch(() => ({}));
    if (res.ok) return d as T;
    const m = String(d?.error?.message ?? "error"), limite = res.status === 429 || (res.status === 403 && /rate|quota/i.test(`${m} ${JSON.stringify(d?.error?.errors ?? "")}`));
    if (i >= ESPERAS.length || !(limite || res.status >= 500)) throw new ErrorGmail(res.status, m, limite);
    await dormir(ESPERAS[i]);
  }
}

// Hilos con mensajes desde `desde`, del más antiguo al más nuevo, con su último mensaje
export async function hilosDesde(token: string, desde: number): Promise<{ hilo: string; ultimo: string }[]> {
  const q = `after:${Math.floor(desde / 1000)} -in:drafts -in:chats -category:promotions -category:social -category:forums`;
  const vistos = new Map<string, string>();
  let page = "";
  do {
    const d: { messages?: { id: string; threadId: string }[]; nextPageToken?: string } = await pedir(token, `messages?${new URLSearchParams({ q, maxResults: "500", ...(page ? { pageToken: page } : {}) })}`);
    for (const m of d.messages ?? []) if (!vistos.has(m.threadId)) vistos.set(m.threadId, m.id); // vienen del más nuevo al más antiguo
    page = d.nextPageToken ?? "";
  } while (page);
  return [...vistos].map(([hilo, ultimo]) => ({ hilo, ultimo })).reverse();
}

type Parte = { mimeType?: string; filename?: string; body?: { data?: string }; parts?: Parte[]; headers?: { name: string; value: string }[] };
type Mensaje = { id: string; internalDate: string; labelIds?: string[]; payload: Parte };
function buscar(p: Parte, tipo: string): string {
  if (p.mimeType === tipo && p.body?.data && !p.filename) return Buffer.from(p.body.data, "base64url").toString("utf8");
  for (const h of p.parts ?? []) { const t = buscar(h, tipo); if (t) return t; }
  return "";
}
const sinHtml = (h: string) => h.replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, "").replace(/<blockquote[\s\S]*<\/blockquote>/gi, "").replace(/<br\s*\/?>|<\/(p|div|tr|li)>/gi, "\n").replace(/<[^>]+>/g, "")
  .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

export function aCorreo(m: Mensaje): Correo {
  const h = (n: string) => m.payload.headers?.find((x) => x.name.toLowerCase() === n)?.value ?? "";
  const de = h("from");
  return {
    id: m.id, de: direcciones(de).pop() ?? "", deNombre: de.replace(/<.*>/, "").replace(/"/g, "").trim(), para: direcciones(`${h("to")}, ${h("cc")}`),
    asunto: h("subject"), fecha: Number(m.internalDate), lista: !!(h("list-unsubscribe") || h("list-id")),
    cuerpo: sinCitas(buscar(m.payload, "text/plain") || sinHtml(buscar(m.payload, "text/html"))).slice(0, 2500),
  };
}
export async function leerHilo(token: string, id: string): Promise<Correo[]> {
  await esperarTurno();
  const d = await pedir<{ messages?: Mensaje[] }>(token, `threads/${encodeURIComponent(id)}?format=full`);
  return (d.messages ?? []).filter((m) => !m.labelIds?.includes("DRAFT") && !m.labelIds?.includes("TRASH")).map(aCorreo).sort((a, b) => a.fecha - b.fecha);
}
