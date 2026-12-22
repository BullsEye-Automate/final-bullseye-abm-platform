// Contratos (BETA): alertas por correo, lado servidor. Lee las reglas de la
// pestaña «Alertas», los correos de «Personas» y los responsables de
// «Parámetros» de la planilla del portal, evalúa los contratos de hoy (hora de
// Chile), arma un correo por persona y deja registro de cada aviso enviado en
// allo_response_cache para no repetirlo (contratos_alerta:<modo>:<clave>).
//
// Modo (celda B1 de «Alertas»): «Prueba» = todo va al correo de pruebas (B2)
// con los destinatarios reales en el cuerpo; «Activo» = a cada responsable.
import { supabaseAdmin } from "@/lib/supabase";
import { sendMail } from "@/lib/mailer";
import {
  agruparPorPersona, evaluar, PARAMETROS_DEFECTO, REGLAS_DEFECTO, validarRegla,
  type CorreoPersona, type Disparo, type Modo, type Parametros, type Persona, type Regla,
} from "./alertas";
import { calcular, hoyChile } from "./compute";
import { fugaDe } from "./fuga";
import { fmtFecha } from "./schema";
import { asegurarSincronizado, sheetId, sheetsClient, sheetUrl } from "./sheet";
import { listContratos } from "./store";

export const TAB_ALERTAS = "Alertas";
export const TAB_PERSONAS = "Personas";
const ADMIN = "ihincapie@bullseye-abm.com";
const COLS = ["Activa", "Alerta", "Evento", "Fecha a vigilar", "Días antes", "Frecuencia", "Avisar a", "Copia a", "Solo estados", "Mensaje"];
const KEYS: (keyof Regla)[] = ["activa", "nombre", "evento", "campo", "dias", "frecuencia", "para", "copia", "estados", "mensaje"];

export type ConfigAlertas = {
  modo: Modo; correoPrueba: string; reglas: Regla[]; errores: { fila: number; nombre: string; mensajes: string[] }[];
  personas: Persona[]; parametros: Parametros; headerRow: number | null; hojaOk: boolean; aviso?: string;
};

const fold = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const q = (t: string) => `'${t}'`;

export async function leerConfig(): Promise<ConfigAlertas> {
  const id = sheetId();
  const base: ConfigAlertas = { modo: "Prueba", correoPrueba: ADMIN, reglas: REGLAS_DEFECTO, errores: [], personas: [], parametros: PARAMETROS_DEFECTO, headerRow: null, hojaOk: false };
  if (!id) return { ...base, aviso: "La planilla está desconectada (CONTRATOS_SHEET_ID=off): se usan las reglas por defecto." };
  const res = await sheetsClient().spreadsheets.values.batchGet({
    spreadsheetId: id, ranges: [`${q(TAB_ALERTAS)}!A1:J300`, `${q(TAB_PERSONAS)}!A1:B200`, `${q("Parámetros")}!A1:B12`],
    valueRenderOption: "UNFORMATTED_VALUE",
  }).catch((e: Error) => { throw new Error(`No se pudo leer la planilla: ${e.message}`); });
  const [al, pe, pa] = (res.data.valueRanges ?? []).map((v) => (v.values ?? []) as unknown[][]);
  const out: ConfigAlertas = { ...base, reglas: [] };

  // Parámetros (mismas filas de la planilla de Cote; se ubican por texto)
  const par = { ...PARAMETROS_DEFECTO };
  for (const r of pa ?? []) {
    const l = fold(r[0]), v = String(r[1] ?? "").trim();
    if (!v) continue;
    if (l.startsWith("responsable de control")) par.control = v;
    else if (l.startsWith("responsable de renovaciones")) par.renovacionDefecto = v;
    else if (l.startsWith("duracion minima") && Number(v)) par.duracionMinCS = Number(v);
  }
  out.parametros = par;

  // Personas: Nombre | Correo
  out.personas = (pe ?? []).slice(1).map((r) => ({ nombre: String(r[0] ?? "").trim(), correo: String(r[1] ?? "").trim().toLowerCase() }))
    .filter((p) => p.nombre && /@/.test(p.correo));

  // Alertas: modo, correo de pruebas y tabla de reglas
  const rows = al ?? [];
  if (!rows.length) return { ...out, reglas: REGLAS_DEFECTO, aviso: "La planilla no tiene la pestaña «Alertas»: se usan las reglas por defecto en modo Prueba." };
  out.hojaOk = true;
  for (const r of rows.slice(0, 4)) {
    if (fold(r[0]).startsWith("modo")) out.modo = fold(r[1]) === "activo" ? "Activo" : "Prueba";
    if (fold(r[0]).startsWith("correo para pruebas") && /@/.test(String(r[1] ?? ""))) out.correoPrueba = String(r[1]).trim().toLowerCase();
  }
  const h = rows.findIndex((r) => fold(r[1]) === "alerta" && fold(r[2]) === "evento");
  if (h < 0) return { ...out, aviso: "No se encontró el encabezado de la tabla de alertas en la pestaña «Alertas»." };
  out.headerRow = h + 1;
  rows.slice(h + 1).forEach((r, i) => {
    if (!r.some((c) => String(c ?? "").trim())) return;
    const input: Record<string, unknown> = {};
    KEYS.forEach((k, j) => { input[k] = r[j]; });
    const fila = h + 2 + i;
    const { regla, errores } = validarRegla(input);
    if (regla) out.reglas.push({ ...regla, fila });
    else out.errores.push({ fila, nombre: String(r[1] ?? ""), mensajes: errores });
  });
  return out;
}

// ─── Escritura de reglas desde el portal (la planilla manda) ──────────────────
const rowValues = (r: Regla) => [r.activa ? "Sí" : "No", r.nombre, r.evento, r.campo ?? "", r.evento === "Fecha" ? r.dias : "", r.frecuencia, r.para, r.copia, r.estados, r.mensaje];

export async function guardarRegla(fila: number | null, input: Record<string, unknown>): Promise<{ ok: true; fila: number } | { ok: false; error: string }> {
  const id = sheetId();
  if (!id) return { ok: false, error: "La planilla está desconectada." };
  const { regla, errores } = validarRegla(input);
  if (!regla) return { ok: false, error: errores.join(" · ") };
  const cfg = await leerConfig();
  if (!cfg.hojaOk || !cfg.headerRow) return { ok: false, error: cfg.aviso ?? "La pestaña «Alertas» no está lista." };
  let target = fila;
  if (target != null) {
    if (target <= cfg.headerRow) return { ok: false, error: "Fila no válida." };
  } else {
    const usadas = [...cfg.reglas.map((r) => r.fila ?? 0), ...cfg.errores.map((e) => e.fila), cfg.headerRow];
    target = Math.max(...usadas) + 1;
  }
  await sheetsClient().spreadsheets.values.update({
    spreadsheetId: id, range: `${q(TAB_ALERTAS)}!A${target}:J${target}`, valueInputOption: "RAW",
    requestBody: { values: [rowValues(regla)] },
  });
  return { ok: true, fila: target };
}

export async function borrarRegla(fila: number): Promise<void> {
  const id = sheetId();
  if (!id) throw new Error("La planilla está desconectada.");
  const cfg = await leerConfig();
  if (!cfg.headerRow || fila <= cfg.headerRow) throw new Error("Fila no válida.");
  await sheetsClient().spreadsheets.values.clear({ spreadsheetId: id, range: `${q(TAB_ALERTAS)}!A${fila}:J${fila}` });
}

export async function guardarModo(modo: Modo, correoPrueba?: string): Promise<void> {
  const id = sheetId();
  if (!id) throw new Error("La planilla está desconectada.");
  const data: { range: string; values: string[][] }[] = [{ range: `${q(TAB_ALERTAS)}!B1`, values: [[modo]] }];
  if (correoPrueba) data.push({ range: `${q(TAB_ALERTAS)}!B2`, values: [[correoPrueba]] });
  await sheetsClient().spreadsheets.values.batchUpdate({ spreadsheetId: id, requestBody: { valueInputOption: "RAW", data } });
}

export async function guardarPersonas(personas: Persona[]): Promise<void> {
  const id = sheetId();
  if (!id) throw new Error("La planilla está desconectada.");
  const limpias = personas.map((p) => ({ nombre: p.nombre.trim(), correo: p.correo.trim().toLowerCase() })).filter((p) => p.nombre && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.correo));
  const api = sheetsClient().spreadsheets.values;
  await api.clear({ spreadsheetId: id, range: `${q(TAB_PERSONAS)}!A2:B200` });
  if (limpias.length) await api.update({ spreadsheetId: id, range: `${q(TAB_PERSONAS)}!A2:B${limpias.length + 1}`, valueInputOption: "RAW", requestBody: { values: limpias.map((p) => [p.nombre, p.correo]) } });
}

// ─── Evaluación ───────────────────────────────────────────────────────────────
type FugaFn = () => Promise<{ cliente: string; fuga: boolean; cumplAnterior: number | null; estado: string; pctProy: number | null }[]>;
async function fugaDefault() {
  const { buildOperaciones, todayChile } = await import("@/lib/operaciones/server");
  const p = await buildOperaciones(todayChile().slice(0, 7));
  return p.clients.map((c) => ({ cliente: c.cliente, fuga: c.fuga, cumplAnterior: c.cumplAnterior, estado: c.estado, pctProy: c.pctProy }));
}

const sentKey = (modo: Modo, clave: string) => `contratos_alerta:${modo === "Activo" ? "activo" : "prueba"}:${clave}`;

export type Resultado = {
  hoy: string; modo: Modo; correoPrueba: string; disparos: (Disparo & { yaEnviada: boolean })[];
  correos: CorreoPersona[]; avisos: string[]; config: ConfigAlertas;
};

export async function construirAlertas(opts: { fuga?: FugaFn; sync?: boolean } = {}): Promise<Resultado> {
  const avisos: string[] = [];
  if (opts.sync !== false) {
    const e = await asegurarSincronizado("alertas").catch(() => null);
    if (e && !e.ok) avisos.push(`No se pudo leer la pestaña Contratos: ${e.error ?? ""}`);
  }
  const config = await leerConfig();
  if (config.aviso) avisos.push(config.aviso);
  for (const e of config.errores) avisos.push(`Alertas, fila ${e.fila}${e.nombre ? ` (${e.nombre})` : ""}: ${e.mensajes.join(" · ")}`);
  const hoy = hoyChile();
  let fuga: Awaited<ReturnType<FugaFn>> = [];
  if (config.reglas.some((r) => r.activa && r.evento === "Riesgo de fuga")) {
    try { fuga = await (opts.fuga ?? fugaDefault)(); } catch (e) { avisos.push(`No se pudo leer el riesgo de fuga del Tablero de Operaciones: ${(e as Error).message}`); }
  }
  const contratos = (await listContratos()).map((c) => {
    const f = fuga.length ? fugaDe(c.data, fuga) : null;
    return { id: c.id, data: c.data, calc: calcular(c.data, hoy), fuga: !!f?.fuga };
  });
  const disparos = evaluar(config.reglas, contratos, hoy, config.parametros, config.personas);
  for (const n of new Set(disparos.flatMap((d) => d.sinCorreo))) avisos.push(`Sin correo para «${n}»: agrégalo en la pestaña «Personas». Mientras, sus avisos van a ${ADMIN}.`);

  // Ya enviados
  const enviados = new Set<string>();
  const keys = disparos.map((d) => sentKey(config.modo, d.clave));
  for (let i = 0; i < keys.length; i += 200) {
    const { data } = await supabaseAdmin().from("allo_response_cache").select("cache_key").in("cache_key", keys.slice(i, i + 200));
    for (const r of data ?? []) enviados.add(r.cache_key as string);
  }
  const conEstado = disparos.map((d) => ({ ...d, yaEnviada: enviados.has(sentKey(config.modo, d.clave)) }));
  const pendientes = conEstado.filter((d) => !d.yaEnviada);
  return { hoy, modo: config.modo, correoPrueba: config.correoPrueba, disparos: conEstado, correos: agruparPorPersona(pendientes, ADMIN), avisos, config };
}

// ─── Correo ───────────────────────────────────────────────────────────────────
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const appUrl = () => process.env.NEXT_PUBLIC_APP_URL || "https://portal.bullseye-abm.com";

function tabla(items: Disparo[]): string {
  const rows = items.map((d) => `<tr>
<td style="padding:8px 10px;border-bottom:1px solid #E3E0F2;vertical-align:top"><a href="${appUrl()}/contratos/${encodeURIComponent(d.contratoId)}" style="color:#140F3D;font-weight:600;text-decoration:none">${esc(d.cliente)}</a></td>
<td style="padding:8px 10px;border-bottom:1px solid #E3E0F2;vertical-align:top"><b>${esc(d.regla.nombre)}</b><br><span style="color:#5E5A86">${esc(d.detalle)}</span>${d.regla.mensaje ? `<br>${esc(d.regla.mensaje)}` : ""}</td></tr>`).join("");
  return `<table style="width:100%;border-collapse:collapse;font-size:14px;margin:0 0 18px"><tr><th style="text-align:left;padding:6px 10px;color:#5E5A86;font-size:12px;border-bottom:1px solid #E3E0F2">Cliente</th><th style="text-align:left;padding:6px 10px;color:#5E5A86;font-size:12px;border-bottom:1px solid #E3E0F2">Qué hay que hacer</th></tr>${rows}</table>`;
}

export function correoHtml(p: CorreoPersona, hoy: string, prueba: boolean): { subject: string; html: string } {
  const n = p.toca.length;
  const subject = n
    ? `Contratos: ${n} aviso${n === 1 ? "" : "s"} para ti${n === 1 ? ` · ${p.toca[0].cliente}` : ""}`
    : `Contratos: ${p.copia.length} aviso${p.copia.length === 1 ? "" : "s"} en copia`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;color:#140F3D;max-width:680px;font-size:14px;line-height:1.5">
${prueba ? `<p style="margin:0 0 12px;padding:8px 12px;background:#FDF1DC;border-radius:8px;color:#94600A;font-size:13px">Modo prueba: este correo es para <b>${esc(p.correo)}</b>. Cuando el modo de la pestaña «Alertas» esté en «Activo», le llegará a esa persona.</p>` : ""}
<p style="margin:0 0 4px;font-size:12px;color:#7B3BA3;letter-spacing:.1em;text-transform:uppercase">BullsEye · Contratos</p>
<h2 style="margin:0 0 14px;font-size:20px">Avisos de contratos del ${esc(fmtFecha(hoy))}</h2>
${n ? `<p style="margin:0 0 6px;font-weight:700">Te toca</p>${tabla(p.toca)}` : ""}
${p.copia.length ? `<p style="margin:0 0 6px;font-weight:700">Para tu información (en copia)</p>${tabla(p.copia)}` : ""}
<p style="margin:0 0 18px"><a href="${appUrl()}/contratos" style="display:inline-block;background:#251762;color:#fff;padding:9px 14px;border-radius:8px;text-decoration:none;font-size:13px">Ver contratos en el portal</a></p>
<p style="margin:0;font-size:12px;color:#5E5A86">Correo automático del portal BullsEye, de lunes a viernes a las 8:30 de Chile. Las alertas se configuran en la pestaña «Alertas» de la planilla <a href="${sheetUrl(sheetId() ?? "")}" style="color:#0E9F96">Contratos BullsEye (portal)</a> o en Contratos → Alertas por correo.</p>
</div>`;
  return { subject, html };
}

const fromAddr = () => process.env.CONTRATOS_ALERTS_FROM || process.env.CELULAS_ALERTS_FROM || "alertas@notificaciones.bullseye-abm.com";

// Envía los avisos pendientes de hoy. `soloA` = prueba a pedido: todo a esa
// persona, incluidos los ya enviados, sin registrar nada.
export async function enviarAlertas(opts: { soloA?: string; fuga?: FugaFn } = {}) {
  const r = await construirAlertas({ fuga: opts.fuga });
  const enviados: { para: string; destinatarioReal: string; avisos: number; id?: string; error?: string }[] = [];
  const correos = opts.soloA ? agruparPorPersona(r.disparos, ADMIN) : r.correos;
  const prueba = !!opts.soloA || r.modo !== "Activo";
  for (const p of correos) {
    const to = opts.soloA ?? (r.modo === "Activo" ? p.correo : r.correoPrueba);
    const { subject, html } = correoHtml(p, r.hoy, prueba);
    try {
      const { id } = await sendMail({ from: fromAddr(), fromName: "BullsEye · Contratos", to: [to], replyTo: [ADMIN], subject: prueba ? `[Prueba] ${subject}` : subject, html });
      enviados.push({ para: to, destinatarioReal: p.correo, avisos: p.toca.length + p.copia.length, id });
      if (!opts.soloA) {
        const items = [...p.toca, ...p.copia];
        const exp = new Date(Date.now() + 400 * 86_400_000).toISOString();
        const rows = items.map((d) => ({ cache_key: sentKey(r.modo, d.clave), response: { at: new Date().toISOString(), para: p.correo }, expires_at: exp }));
        if (rows.length) await supabaseAdmin().from("allo_response_cache").upsert(rows, { onConflict: "cache_key" });
      }
    } catch (e) {
      enviados.push({ para: to, destinatarioReal: p.correo, avisos: p.toca.length + p.copia.length, error: (e as Error).message });
    }
  }
  return { hoy: r.hoy, modo: r.modo, enviados, avisos: r.avisos };
}

// Registro del envío diario (para el reintento de las 9:xx)
const dayKey = (d: string) => `contratos_alertas_dia:${d}`;
export async function marcarDia(day: string, info: unknown) {
  await supabaseAdmin().from("allo_response_cache").upsert(
    { cache_key: dayKey(day), response: { at: new Date().toISOString(), info }, expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString() },
    { onConflict: "cache_key" });
}
export async function leerDia(day: string): Promise<{ at: string; info: unknown } | null> {
  const { data } = await supabaseAdmin().from("allo_response_cache").select("response").eq("cache_key", dayKey(day)).maybeSingle();
  return (data?.response as { at: string; info: unknown }) ?? null;
}
