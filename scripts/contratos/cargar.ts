// Contratos (BETA): carga desde un Excel de contratos (o un JSON / CSV).
// Uso de respaldo: lo normal es que el portal lea la planilla de Google
// «Contratos BullsEye (portal)» sola (lib/contratos/sheet.ts).
//
// Uso (desde la raíz del repo):
//   npx tsx scripts/contratos/cargar.ts <archivo.xlsx|.csv|.json>              → solo revisa (no escribe)
//   npx tsx scripts/contratos/cargar.ts <archivo> --aplicar                    → escribe y verifica la base
//   npx tsx scripts/contratos/cargar.ts <archivo> --verificar                  → solo verifica la base
// Opciones: --hoja="Contratos" (Excel; por defecto la hoja «Contratos» o la primera)
//           --esperado="47;Activo=12;Por renovar=8;En negociación=8;Terminado=19" (por defecto, la carga inicial)
//           --esperado=libre (cargas posteriores: no exige conteos)
// Para --aplicar / --verificar: SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY del
// ambiente (prueba primero). Requiere la migración supabase/20261218_contratos_migration.sql.
//
// Reglas (pedido de BullsEye):
// - Solo los contratos del archivo; nada de ejemplo ni de prueba. Si los
//   conteos no calzan con --esperado, hay ids repetidos o vacíos o valores
//   fuera de las listas, NO se escribe nada.
// - Columna «ID» obligatoria = id del documento. Si existe se actualiza (se
//   puede volver a correr sin duplicar). «ID Cliente» (opcional) = ID Cliente de la Maestra.
// - Encabezados en español (los del formulario o los de la planilla de Cote;
//   ver lib/contratos/importar.ts). Celda vacía = vacío; no se rellena nada.
//   Las columnas calculadas (término, días, semáforo…) se ignoran.
// - No toca ninguna otra colección.
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import * as XLSX from "xlsx";
import { filasAContratos } from "../../lib/contratos/importar";
import { validateContrato } from "../../lib/contratos/schema";

const ID_RE = /^[A-Za-z0-9_\-.~:@+]{1,200}$/;
const COLLECTION = "contratos";
const BY = "carga-inicial";

type Doc = { id: string; data: Record<string, unknown> };
type Esperado = { total: number; porEstado: Record<string, number> } | null;
let ESPERADO: Esperado = { total: 47, porEstado: { "Activo": 12, "Por renovar": 8, "En negociación": 8, "Terminado": 19 } };

function parseEsperado(v: string): Esperado {
  if (v === "libre") return null;
  const [total, ...rest] = v.split(";");
  const porEstado: Record<string, number> = {};
  for (const r of rest) { const [k, n] = r.split("="); porEstado[k.trim()] = Number(n); }
  return { total: Number(total), porEstado };
}

function leerFilas(path: string, hoja?: string): Record<string, unknown>[] {
  if (/\.json$/i.test(path)) {
    const raw = JSON.parse(readFileSync(path, "utf8"));
    return Array.isArray(raw) ? raw : Array.isArray(raw?.contratos) ? raw.contratos : [];
  }
  const wb = XLSX.read(readFileSync(path), { cellDates: true });
  const name = hoja ?? (wb.SheetNames.find((n) => n.trim().toLowerCase() === "contratos") ?? wb.SheetNames[0]);
  const ws = wb.Sheets[name];
  if (!ws) { console.error(`No existe la hoja «${name}». Hojas: ${wb.SheetNames.join(", ")}`); process.exit(1); }
  console.log(`Hoja: ${name}`);
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: null, raw: true });
}

function revisarArchivo(path: string, hoja?: string): Doc[] {
  const { filas, desconocidos, ignorados } = filasAContratos(leerFilas(path, hoja));
  const errores: string[] = [];
  const ids = new Set<string>();
  const docs: Doc[] = [];
  for (const f of filas) {
    const tag = `fila ${f.fila} (${f.input.cliente ?? "sin cliente"})`;
    if (!f.id || !ID_RE.test(f.id)) { errores.push(`${tag}: ID vacío o no válido`); continue; }
    if (ids.has(f.id)) errores.push(`${tag}: ID repetido «${f.id}»`);
    ids.add(f.id);
    const { data, errors } = validateContrato(f.input);
    for (const [k, e] of Object.entries(errors)) errores.push(`${tag}: ${k} = ${JSON.stringify(f.input[k])} → ${e}`);
    docs.push({ id: f.id, data: { ...data, clienteId: f.clienteId, clienteMaestra: f.clienteMaestra } });
  }

  const porEstado: Record<string, number> = {};
  for (const d of docs) { const e = String(d.data.estado ?? "Sin estado"); porEstado[e] = (porEstado[e] ?? 0) + 1; }
  console.log(`Archivo: ${docs.length} contratos · por estado: ${JSON.stringify(porEstado)} · con ID cliente: ${docs.filter((d) => d.data.clienteId).length}`);
  for (const h of ignorados) console.log(`Aviso: columna calculada «${h}» ignorada (se calcula en el código)`);
  for (const h of desconocidos) console.log(`Aviso: columna «${h}» no reconocida, ignorada`);
  if (ESPERADO) {
    if (docs.length !== ESPERADO.total) errores.push(`se esperaban ${ESPERADO.total} contratos y el archivo trae ${docs.length}`);
    for (const e of new Set([...Object.keys(ESPERADO.porEstado), ...Object.keys(porEstado)])) {
      if ((porEstado[e] ?? 0) !== (ESPERADO.porEstado[e] ?? 0)) errores.push(`estado «${e}»: se esperaban ${ESPERADO.porEstado[e] ?? 0} y vienen ${porEstado[e] ?? 0}`);
    }
  }
  if (errores.length) {
    console.error(`\nNo se carga nada. ${errores.length} problema(s):`);
    for (const e of errores) console.error(` - ${e}`);
    process.exit(1);
  }
  console.log("Archivo OK.");
  return docs;
}

function db() {
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) { console.error("Faltan SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY"); process.exit(1); }
  return createClient(url, key, { auth: { persistSession: false } });
}

async function leerColeccion(sb: ReturnType<typeof db>) {
  const out: { doc_id: string; data: Record<string, unknown>; version: number }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("centro_docs").select("doc_id, data, version").eq("collection", COLLECTION).range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []) as typeof out);
    if (!data || data.length < 1000) break;
  }
  return out;
}

async function aplicar(sb: ReturnType<typeof db>, docs: Doc[]) {
  const actuales = new Map((await leerColeccion(sb)).map((r) => [r.doc_id, r]));
  const at = new Date().toISOString();
  let creados = 0, actualizados = 0, iguales = 0;
  for (const d of docs) {
    const cur = actuales.get(d.id);
    const prev = cur?.data ?? {};
    const cambios = Object.keys(d.data).filter((k) => JSON.stringify(prev[k] ?? null) !== JSON.stringify(d.data[k] ?? null))
      .map((k) => ({ campo: k, antes: prev[k] ?? null, despues: d.data[k] ?? null }));
    if (cur && !cambios.length) { iguales++; continue; }
    const hist = Array.isArray(prev._historial) ? prev._historial : [];
    const payload = { ...d.data, ...(cur ? {} : { _creado: { at, by: BY } }), _historial: [{ at, by: BY, accion: "carga", cambios }, ...hist].slice(0, 300) };
    const { data, error } = await sb.rpc("centro_docs_write", {
      p_collection: COLLECTION, p_doc_id: d.id, p_data: payload, p_mode: cur ? "update" : "merge",
      p_if_version: cur ? cur.version : null, p_by: BY, p_source: "migration",
    });
    if (error) throw new Error(`${d.id}: ${error.message}`);
    if ((data as { status: string }).status !== "ok") throw new Error(`${d.id}: ${JSON.stringify(data)} (alguien lo cambió durante la carga; vuelve a correr)`);
    if (cur) actualizados++; else creados++;
  }
  console.log(`Escritos: ${creados} nuevos, ${actualizados} actualizados, ${iguales} sin cambios.`);
}

async function verificar(sb: ReturnType<typeof db>, docs: Doc[]) {
  const rows = await leerColeccion(sb);
  const ids = new Set(docs.map((d) => d.id));
  const fuera = rows.filter((r) => !ids.has(r.doc_id));
  const faltan = docs.filter((d) => !rows.some((r) => r.doc_id === d.id));
  const porEstado: Record<string, number> = {};
  for (const r of rows) { const e = String(r.data.estado ?? "Sin estado"); porEstado[e] = (porEstado[e] ?? 0) + 1; }
  console.log(`Base: ${rows.length} contratos · por estado: ${JSON.stringify(porEstado)}`);
  if (faltan.length) console.error(`Faltan en la base: ${faltan.map((d) => d.id).join(", ")}`);
  if (fuera.length) console.error(`Contratos en la base que NO están en el archivo (no se borran): ${fuera.map((r) => `${r.doc_id} (${r.data.cliente})`).join(", ")}`);
  // Con --esperado=libre (cargas posteriores) puede haber contratos creados en
  // el formulario que no están en el archivo: se informan, no fallan.
  const ok = !faltan.length && (!ESPERADO || (!fuera.length && rows.length === ESPERADO.total
    && Object.entries(ESPERADO.porEstado).every(([e, n]) => porEstado[e] === n)));
  console.log(ok ? "Verificación OK: exactamente los contratos del archivo." : "Verificación con diferencias.");
  if (!ok) process.exit(1);
}

async function main() {
  const [path, ...flags] = process.argv.slice(2);
  if (!path) { console.error("Uso: npx tsx scripts/contratos/cargar.ts <archivo.xlsx|.csv|.json> [--aplicar | --verificar] [--hoja=…] [--esperado=…]"); process.exit(1); }
  const opt = (name: string) => flags.find((f) => f.startsWith(`--${name}=`))?.slice(name.length + 3);
  const esp = opt("esperado");
  if (esp) ESPERADO = parseEsperado(esp);
  const docs = revisarArchivo(path, opt("hoja"));
  if (flags.includes("--aplicar")) { const sb = db(); await aplicar(sb, docs); await verificar(sb, docs); }
  else if (flags.includes("--verificar")) await verificar(db(), docs);
  else console.log("Revisión sin escribir. Agrega --aplicar para cargar.");
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
