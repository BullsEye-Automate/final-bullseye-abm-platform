import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";
import { supabaseAdmin } from "@/lib/supabase";
import type { CarteraSdr } from "./carteraSdr";
import type { Cambio, Propuesta, Seguimiento } from "./rules";

// Guardado en allo_response_cache, sin migración (como Coaching y Envío a
// clientes): una fila por seguimiento y por propuesta, 5 años. Cada cambio
// exige la versión leída, para que dos personas no se pisen.
const RAIZ = "gestion_comercial:";
export const SEG = `${RAIZ}seg:`, PROP = `${RAIZ}prop:`;
const vence = (dias = 1826) => new Date(Date.now() + dias * 86_400_000).toISOString();
const db = () => supabaseAdmin().from("allo_response_cache");

// `prev` = cómo estaba antes del último cambio (para «Deshacer»); no viaja al navegador
export type Guardado = Seguimiento & { prev?: Seguimiento | null };

async function listar<T>(prefijo: string, estado?: string): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; ; i += 1000) {
    let q = db().select("response").like("cache_key", `${prefijo}%`);
    if (estado) q = q.eq("response->>estado", estado);
    const { data, error } = await q.order("cache_key").range(i, i + 999);
    if (error) throw new Error(`No se pudo leer Gestión Comercial: ${error.message}`);
    out.push(...(data ?? []).map((r) => r.response as T));
    if ((data ?? []).length < 1000) return out;
  }
}
export const listarSegs = () => listar<Guardado>(SEG);
export const listarPendientes = () => listar<Propuesta>(PROP, "pendiente");

export async function leer<T>(key: string): Promise<T | null> {
  const { data, error } = await db().select("response").eq("cache_key", key).maybeSingle();
  if (error) throw new Error(`No se pudo leer: ${error.message}`);
  return (data?.response as T | undefined) ?? null;
}
// false = ya existía
export async function insertar(key: string, response: unknown): Promise<boolean> {
  const { error } = await db().insert({ cache_key: key, response, expires_at: vence() });
  if (!error) return true;
  if (error.code === "23505") return false;
  throw new Error(`No se pudo guardar: ${error.message}`);
}
// false = otra persona lo cambió antes
export async function reemplazar<T extends { v: number }>(key: string, v: number, response: T): Promise<boolean> {
  const { data, error } = await db().update({ response, expires_at: vence() }).eq("cache_key", key).eq("response->>v", String(v)).select("cache_key");
  if (error) throw new Error(`No se pudo guardar: ${error.message}`);
  return (data ?? []).length === 1;
}
export async function borrar(key: string, v: number): Promise<boolean> {
  const { data, error } = await db().delete().eq("cache_key", key).eq("response->>v", String(v)).select("cache_key");
  if (error) throw new Error(`No se pudo borrar: ${error.message}`);
  return (data ?? []).length === 1;
}

// ---------- estado del correo ----------
export type Lectura = {
  desde: number;                    // los correos anteriores ya se revisaron (ms)
  hilos: Record<string, string>;    // hilo → último mensaje revisado
  fallos: Record<string, number>;   // hilo → intentos fallidos
  ultima: string | null; error: string | null; revisados: number; propuestos: number; faltan: number;
  rev?: number;                     // versión de la lectura (REV en sync.ts)
};
const guardar = async (key: string, response: unknown, dias?: number) => {
  const { error } = await db().upsert({ cache_key: key, response, expires_at: vence(dias) }, { onConflict: "cache_key" });
  if (error) throw new Error(`No se pudo guardar: ${error.message}`);
};
export const leerProb = () => leer<Record<string, number>>(`${RAIZ}prob`);
export const guardarProb = (p: Record<string, number>) => guardar(`${RAIZ}prob`, p);
export const leerCambio = () => leer<Cambio>(`${RAIZ}cambio`);
export const guardarCambio = (c: Cambio) => guardar(`${RAIZ}cambio`, c);
export const leerCartera = () => leer<CarteraSdr>(`${RAIZ}cartera_sdr:v2`);
export const guardarCartera = (c: CarteraSdr) => guardar(`${RAIZ}cartera_sdr:v2`, c);
export type Respaldo = { id: string; by: string; at: string; ok: string | null; negocios: number; error: string | null };
export const leerRespaldo = () => leer<Respaldo>(`${RAIZ}respaldo`);
export const guardarRespaldo = (r: Respaldo) => guardar(`${RAIZ}respaldo`, r);
// La pestaña «Inicial» se trae una sola vez. false = ya se trajo o se está trayendo
const CARGA = `${RAIZ}carga_inicial`;
export const marcarCarga = async (by: string) => !(await leer(CARGA)) && insertar(CARGA, { by, at: new Date().toISOString() });
export const desmarcarCarga = async () => { await db().delete().eq("cache_key", CARGA); };
export const leerLectura = () => leer<Lectura>(`${RAIZ}lectura`);
export const guardarLectura = (l: Lectura) => guardar(`${RAIZ}lectura`, l);

// Una sola lectura del correo a la vez (cron y botón)
const CANDADO = `${RAIZ}candado`;
export async function tomarCandado(): Promise<boolean> {
  await db().delete().eq("cache_key", CANDADO).lt("expires_at", new Date().toISOString());
  const { error } = await db().insert({ cache_key: CANDADO, response: {}, expires_at: new Date(Date.now() + 6 * 60_000).toISOString() });
  if (error && error.code !== "23505") throw new Error(error.message);
  return !error;
}
export const soltarCandado = async () => { await db().delete().eq("cache_key", CANDADO); };

// ---------- conexión de Gmail (cifrada: da acceso de lectura a toda la casilla) ----------
export type Conexion = { email: string; refresh: string; at: string };
const TOKEN = `${RAIZ}gmail`;
const llave = () => createHash("sha256").update(`gestion-comercial:${process.env.SUPABASE_SERVICE_ROLE_KEY ?? ""}`).digest();
export async function guardarConexion(c: Conexion): Promise<void> {
  const iv = randomBytes(12), x = createCipheriv("aes-256-gcm", llave(), iv);
  const dato = Buffer.concat([x.update(c.refresh, "utf8"), x.final()]);
  await guardar(TOKEN, { email: c.email, at: c.at, refresh: [iv, x.getAuthTag(), dato].map((b) => b.toString("base64")).join(".") });
}
export async function leerConexion(): Promise<Conexion | null> {
  const c = await leer<Conexion>(TOKEN);
  if (!c) return null;
  try {
    const [iv, tag, dato] = c.refresh.split(".").map((s) => Buffer.from(s, "base64"));
    const d = createDecipheriv("aes-256-gcm", llave(), iv);
    d.setAuthTag(tag);
    return { ...c, refresh: Buffer.concat([d.update(dato), d.final()]).toString("utf8") };
  } catch { return null; }
}
export const quitarConexion = async () => {
  const { error } = await db().delete().eq("cache_key", TOKEN);
  if (error) throw new Error(`No se pudo desconectar: ${error.message}`);
};
