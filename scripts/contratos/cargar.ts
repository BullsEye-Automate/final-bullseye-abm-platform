// Contratos (BETA): carga inicial desde contratos_clientes_beta.json.
//
// Uso (desde la raíz del repo):
//   npx tsx scripts/contratos/cargar.ts <archivo.json>              → solo revisa el archivo (no escribe)
//   npx tsx scripts/contratos/cargar.ts <archivo.json> --aplicar    → escribe y luego verifica la base
//   npx tsx scripts/contratos/cargar.ts <archivo.json> --verificar  → solo verifica la base
// Para --aplicar / --verificar: SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY del
// ambiente (prueba primero). Requiere la migración supabase/20261218_contratos_migration.sql.
//
// Reglas (pedido de BullsEye):
// - Solo los contratos del archivo; nada de ejemplo ni de prueba. Si el
//   archivo no tiene exactamente 38 contratos (12 Activo, 7 Por renovar,
//   19 Terminado) o trae ids repetidos o valores fuera de las listas, NO se
//   escribe nada.
// - id del documento = campo "id" del archivo. Si el documento existe se
//   actualiza (se puede volver a correr sin duplicar).
// - null queda vacío; no se rellena nada. Los campos calculados (término,
//   días, semáforo…) que vengan en el archivo se ignoran: no se guardan.
// - No toca ninguna otra colección.
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { FIELDS, validateContrato } from "../../lib/contratos/schema";

const ESPERADO = { total: 38, porEstado: { "Activo": 12, "Por renovar": 7, "Terminado": 19 } as Record<string, number> };
const CALCULADOS = new Set(["fechaTermino", "diasParaVencer", "fechaLimiteAviso", "semaforo", "alertaRespaldo", "valorTotal", "diasParaLimite"]);
const KNOWN = new Set([...FIELDS.map((f) => f.key), "id", "clienteId"]);
const ID_RE = /^[A-Za-z0-9_\-.~:@+]{1,200}$/;
const COLLECTION = "contratos";
const BY = "carga-inicial";

type Doc = { id: string; data: Record<string, unknown> };

function revisarArchivo(path: string): Doc[] {
  const raw = JSON.parse(readFileSync(path, "utf8"));
  const list: unknown[] = Array.isArray(raw) ? raw : Array.isArray(raw?.contratos) ? raw.contratos : [];
  const errores: string[] = [];
  const avisos = new Set<string>();
  const ids = new Set<string>();
  const docs: Doc[] = [];
  list.forEach((r, i) => {
    if (!r || typeof r !== "object") { errores.push(`fila ${i + 1}: no es un objeto`); return; }
    const o = r as Record<string, unknown>;
    const id = typeof o.id === "string" ? o.id.trim() : typeof o.id === "number" ? String(o.id) : "";
    const tag = `fila ${i + 1} (${o.cliente ?? "sin cliente"})`;
    if (!id || !ID_RE.test(id)) { errores.push(`${tag}: id vacío o no válido`); return; }
    if (ids.has(id)) errores.push(`${tag}: id repetido «${id}»`);
    ids.add(id);
    for (const k of Object.keys(o)) {
      if (CALCULADOS.has(k)) avisos.add(`campo calculado «${k}» ignorado (se calcula en el código)`);
      else if (!KNOWN.has(k)) avisos.add(`campo desconocido «${k}» ignorado`);
    }
    // Todos los campos de entrada; los que no vienen quedan null
    const input: Record<string, unknown> = {};
    for (const f of FIELDS) input[f.key] = o[f.key] ?? null;
    const { data, errors } = validateContrato(input);
    for (const [k, e] of Object.entries(errors)) errores.push(`${tag}: ${k} = ${JSON.stringify(o[k])} → ${e}`);
    const clienteId = typeof o.clienteId === "string" && o.clienteId.trim() ? o.clienteId.trim() : null;
    docs.push({ id, data: { ...data, clienteId } });
  });

  const porEstado: Record<string, number> = {};
  for (const d of docs) { const e = String(d.data.estado ?? "Sin estado"); porEstado[e] = (porEstado[e] ?? 0) + 1; }
  console.log(`Archivo: ${docs.length} contratos · por estado: ${JSON.stringify(porEstado)} · con clienteId: ${docs.filter((d) => d.data.clienteId).length}`);
  if (docs.length !== ESPERADO.total) errores.push(`se esperaban ${ESPERADO.total} contratos y el archivo trae ${docs.length}`);
  const estados = new Set([...Object.keys(ESPERADO.porEstado), ...Object.keys(porEstado)]);
  for (const e of estados) {
    if ((porEstado[e] ?? 0) !== (ESPERADO.porEstado[e] ?? 0)) errores.push(`estado «${e}»: se esperaban ${ESPERADO.porEstado[e] ?? 0} y vienen ${porEstado[e] ?? 0}`);
  }
  for (const a of avisos) console.log(`Aviso: ${a}`);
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
  if (fuera.length) console.error(`Contratos en la base que NO están en el archivo (no se borran; revisar): ${fuera.map((r) => `${r.doc_id} (${r.data.cliente})`).join(", ")}`);
  const ok = !faltan.length && !fuera.length && rows.length === ESPERADO.total
    && Object.entries(ESPERADO.porEstado).every(([e, n]) => porEstado[e] === n);
  console.log(ok ? "Verificación OK: exactamente los contratos del archivo." : "Verificación con diferencias.");
  if (!ok) process.exit(1);
}

async function main() {
  const [path, ...flags] = process.argv.slice(2);
  if (!path) { console.error("Uso: npx tsx scripts/contratos/cargar.ts <archivo.json> [--aplicar | --verificar]"); process.exit(1); }
  const docs = revisarArchivo(path);
  if (flags.includes("--aplicar")) { const sb = db(); await aplicar(sb, docs); await verificar(sb, docs); }
  else if (flags.includes("--verificar")) await verificar(db(), docs);
  else console.log("Revisión sin escribir. Agrega --aplicar para cargar.");
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
