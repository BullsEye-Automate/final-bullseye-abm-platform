import { sheetsClient } from "@/lib/contratos/sheet";
import { idPlanilla, TABS, tablas } from "./rules";
import { limpio } from "./server";
import { guardarRespaldo, leerRespaldo, listarSegs, type Respaldo } from "./store";

// Respaldo de la cartera en la planilla de Google que indiquen Ingri o Consuelo.
// El portal escribe solo sus dos pestañas (TABS) y las reescribe completas; las
// demás no se tocan. Lo que se edite a mano en esas dos se pisa.
export function cuentaServicio(): string {
  try { return String(JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? "{}").client_email ?? ""); } catch { return ""; }
}
function motivo(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (/permission|403/i.test(m)) return `El portal no puede escribir en la planilla. Compártela como Editor con ${cuentaServicio() || "la cuenta de servicio del portal"}.`;
  if (/not supported for this document/i.test(m)) return "Ese archivo es un Excel. Ábrelo en Drive, usa Archivo → Guardar como Hojas de cálculo de Google y pega el link nuevo.";
  if (/not found|404/i.test(m)) return "No se encontró la planilla. Revisa el link.";
  return m.slice(0, 300);
}

async function escribir(id: string): Promise<number> {
  const segs = (await listarSegs()).map(limpio), s = sheetsClient(), datos = tablas(segs);
  const leer = async () => ((await s.spreadsheets.get({ spreadsheetId: id, fields: "sheets.properties" })).data.sheets ?? []).map((x) => x.properties!);
  let hojas = await leer();
  const faltan = TABS.filter((t) => !hojas.some((h) => h.title === t));
  if (faltan.length) {
    await s.spreadsheets.batchUpdate({ spreadsheetId: id, requestBody: { requests: faltan.map((title) => ({ addSheet: { properties: { title, gridProperties: { frozenRowCount: 1 } } } })) } });
    hojas = await leer();
  }
  // Cartera vacía: no se borra lo que ya estaba respaldado
  if (!segs.length) return 0;
  const crecer = TABS.flatMap((t, i) => {
    const h = hojas.find((x) => x.title === t)!, filas = datos[i].length + 50, columnas = Math.max(datos[i][0].length, h.gridProperties?.columnCount ?? 0);
    return (h.gridProperties?.rowCount ?? 0) >= datos[i].length + 1 && (h.gridProperties?.columnCount ?? 0) >= columnas ? []
      : [{ updateSheetProperties: { properties: { sheetId: h.sheetId, gridProperties: { rowCount: Math.max(filas, h.gridProperties?.rowCount ?? 0), columnCount: columnas } }, fields: "gridProperties.rowCount,gridProperties.columnCount" } }];
  });
  if (crecer.length) await s.spreadsheets.batchUpdate({ spreadsheetId: id, requestBody: { requests: crecer } });
  // Primero se escribe y después se limpian las filas sobrantes: si se corta, no queda vacía
  await s.spreadsheets.values.batchUpdate({ spreadsheetId: id, requestBody: { valueInputOption: "RAW", data: TABS.map((t, i) => ({ range: `'${t}'!A1`, values: datos[i] })) } });
  await s.spreadsheets.values.batchClear({ spreadsheetId: id, requestBody: { ranges: TABS.map((t, i) => `'${t}'!A${datos[i].length + 1}:Z`) } });
  return segs.length;
}

// Pestaña «Inicial» de la planilla conectada (solo se lee)
export async function leerPestanaInicial(): Promise<{ celdas: unknown[][] } | { error: string }> {
  const r = await leerRespaldo();
  if (!r?.id) return { error: "Primero conecta la planilla de Drive." };
  try {
    const x = await sheetsClient().spreadsheets.values.get({ spreadsheetId: r.id, range: "'Inicial'!A1:Z1000", valueRenderOption: "UNFORMATTED_VALUE", dateTimeRenderOption: "SERIAL_NUMBER" });
    return { celdas: (x.data.values ?? []) as unknown[][] };
  } catch (e) { return { error: /unable to parse range/i.test((e as Error).message) ? "La planilla no tiene una pestaña llamada «Inicial»." : motivo(e) }; }
}

async function correr(id: string, by: string): Promise<Respaldo> {
  const at = new Date().toISOString(), antes = await leerRespaldo();
  let r: Respaldo;
  try { r = { id, by, at, ok: at, negocios: await escribir(id), error: null }; }
  catch (e) { r = { id, by, at, ok: antes?.id === id ? antes.ok : null, negocios: antes?.negocios ?? 0, error: motivo(e) }; }
  await guardarRespaldo(r);
  return r;
}
// Nunca frena el guardado en el portal: la falla queda a la vista y el cron reintenta
export async function respaldar(): Promise<Respaldo | null> {
  try { const r = await leerRespaldo(); return r?.id ? await correr(r.id, r.by) : null; }
  catch (e) { console.error("[gestion-comercial] respaldo:", (e as Error).message); return null; }
}
// Solo queda conectada si se pudo escribir
export async function conectarRespaldo(link: string, by: string): Promise<{ negocios: number } | { error: string }> {
  const id = idPlanilla(link);
  if (!id) return { error: "Pega el link de una planilla de Google (docs.google.com/spreadsheets/…), no el de una carpeta." };
  try { const negocios = await escribir(id), at = new Date().toISOString(); await guardarRespaldo({ id, by, at, ok: at, negocios, error: null }); return { negocios }; }
  catch (e) { return { error: motivo(e) }; }
}
