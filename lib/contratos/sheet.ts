// Contratos (BETA): la planilla de Google «Contratos BullsEye (portal)» manda.
// Fusión de la hoja de Ingri («Control de contratos de clientes») y la de Cote
// («Seguimiento contratos BullsEye»), 18-dic-2026.
//
// - Planilla → portal: al abrir Contratos (si la última lectura tiene más de
//   2 min) o con «Sincronizar ahora», cada fila con ID se copia a la colección
//   `contratos`; lo que cambió queda en el historial del contrato como
//   «planilla». Las filas con errores no se copian y se muestran en la pantalla.
//   Los contratos que ya no están en la planilla no se borran: se avisan.
// - Portal → planilla: crear, editar o renovar desde el formulario escribe
//   primero en la planilla (solo las celdas que cambian; una fila nueva al final
//   si el contrato es nuevo) y después en el portal. Si la fila de la planilla
//   cambió desde la última lectura, no se pisa: se sincroniza y se pide revisar.
//
// La cuenta de servicio (GOOGLE_SERVICE_ACCOUNT_JSON) necesita permiso de
// Editor en la planilla. CONTRATOS_SHEET_ID reemplaza la planilla; "off" la
// desconecta (el portal funciona solo, como antes).
import { google } from "googleapis";
import { supabaseAdmin } from "@/lib/supabase";
import { filasAContratos } from "./importar";
import { validateContrato, type ContratoData } from "./schema";
import { H_CLIENTE_ID, H_ID, H_MAESTRA, SYNC_KEYS, cellFor, columnKeys, rowToRecord, sameValue } from "./sheetFormat";
import { diffCampos, listContratos, withHist, writeContrato } from "./store";

const DEFAULT_SHEET_ID = "1iIy-5oRRAcAQdggLZacaVgy9D66jotmE0jxlHpVmr80";
const TAB = "Contratos";
const ESTADO_KEY = "contratos_planilla:estado";
const FRESH_MS = 2 * 60_000;
const ID_RE = /^[A-Za-z0-9_\-.~:@+]{1,200}$/;

export function sheetId(): string | null {
  const v = (process.env.CONTRATOS_SHEET_ID ?? "").trim();
  if (v.toLowerCase() === "off") return null;
  return v || DEFAULT_SHEET_ID;
}
export const sheetUrl = (id: string) => `https://docs.google.com/spreadsheets/d/${id}/edit`;

export function sheetsClient() {
  const json = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!json) throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON no configurado");
  const auth = new google.auth.GoogleAuth({ credentials: JSON.parse(json), scopes: ["https://www.googleapis.com/auth/spreadsheets"] });
  return google.sheets({ version: "v4", auth });
}

function colLetter(i: number): string {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
const tabRef = `'${TAB}'`;

type Snapshot = { headers: string[]; keys: (string | null)[]; rows: unknown[][] };

async function readSnapshot(id: string): Promise<Snapshot> {
  const res = await sheetsClient().spreadsheets.values.get({
    spreadsheetId: id, range: tabRef, valueRenderOption: "UNFORMATTED_VALUE", dateTimeRenderOption: "SERIAL_NUMBER",
  });
  const values = (res.data.values ?? []) as unknown[][];
  const headers = (values[0] ?? []).map((h) => String(h ?? "").trim());
  const keys = columnKeys(headers);
  if (!keys.includes("id")) throw new Error(`La pestaña «${TAB}» no tiene la columna «${H_ID}».`);
  return { headers, keys, rows: values.slice(1) };
}

export type FilaError = { fila: number; id: string | null; cliente: string | null; mensajes: string[] };
type FilaOk = { fila: number; id: string; data: ContratoData };

function parseSnapshot(s: Snapshot): { ok: FilaOk[]; errores: FilaError[] } {
  const { filas } = filasAContratos(s.rows.map((r) => rowToRecord(s.headers, s.keys, r)));
  const ok: FilaOk[] = [], errores: FilaError[] = [];
  const vistos = new Map<string, number>();
  for (const f of filas) {
    const cliente = (f.input.cliente as string | null) ?? null;
    const mensajes: string[] = [];
    if (!f.id) mensajes.push(`Falta el «${H_ID}»`);
    else if (!ID_RE.test(f.id)) mensajes.push(`«${H_ID}» no válido (solo letras, números y - _ .)`);
    else if (vistos.has(f.id)) mensajes.push(`«${H_ID}» repetido (también en la fila ${vistos.get(f.id)})`);
    const { data, errors } = validateContrato(f.input);
    for (const [k, e] of Object.entries(errors)) mensajes.push(`${k}: ${e}`);
    if (f.clienteId && f.clienteId.length > 100) mensajes.push(`«${H_CLIENTE_ID}» demasiado largo`);
    if (mensajes.length) { errores.push({ fila: f.fila, id: f.id || null, cliente, mensajes }); if (f.id && !vistos.has(f.id)) vistos.set(f.id, f.fila); continue; }
    vistos.set(f.id, f.fila);
    ok.push({ fila: f.fila, id: f.id, data: { ...data, clienteId: f.clienteId, clienteMaestra: f.clienteMaestra } });
  }
  return { ok, errores };
}

export type EstadoPlanilla = {
  at: string; by: string; ok: boolean; error?: string;
  filas: number; creados: number; actualizados: number;
  errores: FilaError[]; soloEnPortal: { id: string; cliente: string | null }[];
  url: string;
};

async function guardarEstado(e: EstadoPlanilla) {
  const { error } = await supabaseAdmin().from("allo_response_cache").upsert(
    { cache_key: ESTADO_KEY, response: e, expires_at: new Date(Date.now() + 365 * 86_400_000).toISOString() },
    { onConflict: "cache_key" });
  if (error) console.error("Contratos: no se pudo guardar el estado de la planilla:", error.message);
}
export async function leerEstado(): Promise<EstadoPlanilla | null> {
  try {
    const { data } = await supabaseAdmin().from("allo_response_cache").select("response").eq("cache_key", ESTADO_KEY).maybeSingle();
    return (data?.response as EstadoPlanilla) ?? null;
  } catch {
    return null;
  }
}

// Planilla → portal. `by` = correo de quien abrió o pidió sincronizar.
export async function sincronizarDesdePlanilla(by: string): Promise<EstadoPlanilla | null> {
  const id = sheetId();
  if (!id) return null;
  const base = { at: new Date().toISOString(), by, url: sheetUrl(id) };
  try {
    const { ok, errores } = parseSnapshot(await readSnapshot(id));
    const docs = new Map((await listContratos()).map((c) => [c.id, c]));
    let creados = 0, actualizados = 0;
    const quien = `planilla (${by})`;
    for (const f of ok) {
      const doc = docs.get(f.id);
      const at = new Date().toISOString();
      if (!doc) {
        const r = await writeContrato({ id: f.id, mode: "set", by: quien, data: {
          ...f.data, _creado: { at, by: quien },
          _historial: withHist({}, { at, by: quien, accion: "planilla", cambios: diffCampos({}, f.data) }),
        } });
        if (r.status === "ok") creados++;
        continue;
      }
      // Solo los campos de la planilla; el resto del documento (renovación
      // anterior / siguiente, historial) se conserva
      const cambios = diffCampos(doc.data, f.data);
      if (!cambios.length) continue;
      const patch: Record<string, unknown> = { _historial: withHist(doc.data, { at, by: quien, accion: "planilla", cambios }) };
      for (const c of cambios) patch[c.campo] = c.despues;
      const r = await writeContrato({ id: f.id, mode: "update", ifVersion: doc.version, by: quien, data: patch });
      if (r.status === "ok") actualizados++;
    }
    // Las filas con error que tienen ID siguen en la planilla: no cuentan como «solo en el portal»
    const enPlanilla = new Set([...ok.map((f) => f.id), ...errores.map((e) => e.id).filter((x): x is string => !!x)]);
    const soloEnPortal = [...docs.values()]
      .filter((c) => !enPlanilla.has(c.id))
      .map((c) => ({ id: c.id, cliente: (c.data.cliente as string) ?? null }));
    const estado: EstadoPlanilla = { ...base, ok: true, filas: ok.length + errores.length, creados, actualizados, errores, soloEnPortal };
    await guardarEstado(estado);
    return estado;
  } catch (e) {
    const prev = await leerEstado();
    const estado: EstadoPlanilla = {
      ...base, ok: false, error: e instanceof Error ? e.message : String(e),
      filas: prev?.filas ?? 0, creados: 0, actualizados: 0, errores: prev?.errores ?? [], soloEnPortal: prev?.soloEnPortal ?? [],
    };
    await guardarEstado(estado);
    return estado;
  }
}

// Sincroniza si la última lectura tiene más de 2 minutos (una a la vez por instancia)
let inflight: Promise<EstadoPlanilla | null> | null = null;
export async function asegurarSincronizado(by: string, force = false): Promise<EstadoPlanilla | null> {
  if (!sheetId()) return null;
  if (!force) {
    const e = await leerEstado();
    if (e && Date.now() - Date.parse(e.at) < FRESH_MS) return e;
  }
  if (!inflight) inflight = sincronizarDesdePlanilla(by).finally(() => { inflight = null; });
  return inflight;
}

export type EscrituraPlanilla =
  | { ok: true; fila?: number; omitida?: boolean }
  | { ok: false; reason: "conflict"; campos: string[] }
  | { ok: false; reason: "error"; detalle: string };

// Portal → planilla. `data` = valores completos del contrato después del
// cambio; `prev` = como lo veía el portal antes (null si es nuevo). Escribe
// solo las celdas que difieren de la planilla.
export async function escribirEnPlanilla(contratoId: string, data: Record<string, unknown>, prev: Record<string, unknown> | null): Promise<EscrituraPlanilla> {
  const id = sheetId();
  if (!id) return { ok: true, omitida: true };
  try {
    const snap = await readSnapshot(id);
    const idCol = snap.keys.indexOf("id");
    const faltan = SYNC_KEYS.filter((k) => !snap.keys.includes(k));
    if (faltan.length) return { ok: false, reason: "error", detalle: `A la planilla le faltan columnas: ${faltan.join(", ")}` };

    const idx = snap.rows.findIndex((r) => String(r[idCol] ?? "").trim() === contratoId);
    if (idx >= 0 && !prev) return { ok: false, reason: "error", detalle: `El ${H_ID} «${contratoId}» ya existe en la planilla (fila ${idx + 2}).` };
    let actual: Record<string, unknown> | null = null;
    if (idx >= 0) {
      const f = filasAContratos([rowToRecord(snap.headers, snap.keys, snap.rows[idx])]).filas[0];
      actual = f ? { ...f.input, clienteId: f.clienteId, clienteMaestra: f.clienteMaestra } : {};
      // ¿Alguien cambió la fila en la planilla y el portal aún no lo leyó?
      if (prev) {
        const campos = SYNC_KEYS.filter((k) => !sameValue(actual![k], prev[k]));
        if (campos.length) return { ok: false, reason: "conflict", campos };
      }
    }
    // Fila: la del contrato o la primera después de la última con datos
    let fila: number;
    if (idx >= 0) fila = idx + 2;
    else {
      let last = snap.rows.length - 1;
      while (last >= 0 && !(snap.rows[last] ?? []).some((c) => String(c ?? "").trim() !== "")) last--;
      fila = last + 3;
    }
    const updates: { range: string; values: (string | number)[][] }[] = [];
    if (idx < 0) updates.push({ range: `${tabRef}!${colLetter(idCol)}${fila}`, values: [[contratoId]] });
    snap.keys.forEach((k, col) => {
      if (!k || !SYNC_KEYS.includes(k)) return;
      if (actual && sameValue(actual[k], data[k])) return;
      if (!actual && (data[k] == null || data[k] === "")) return;
      const v = k === "clienteId" || k === "clienteMaestra" ? (data[k] == null ? "" : String(data[k])) : cellFor(k, data[k]);
      updates.push({ range: `${tabRef}!${colLetter(col)}${fila}`, values: [[v]] });
    });
    if (updates.length) {
      await sheetsClient().spreadsheets.values.batchUpdate({
        spreadsheetId: id, requestBody: { valueInputOption: "USER_ENTERED", data: updates },
      });
    }
    return { ok: true, fila };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, reason: "error", detalle: /permission|403/i.test(msg)
      ? "La cuenta de servicio del portal no tiene permiso de edición en la planilla de contratos." : msg };
  }
}

export const H = { ID: H_ID, CLIENTE_ID: H_CLIENTE_ID, MAESTRA: H_MAESTRA };
