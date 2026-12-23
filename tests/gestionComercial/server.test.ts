import { beforeEach, describe, expect, it, vi } from "vitest";

// Base, Gmail e IA simulados. Empresas y personas inventadas.
process.env.SUPABASE_SERVICE_ROLE_KEY = "llave-de-prueba";
const t = new Map<string, any>();
const val = (r: any, c: string) => (c.startsWith("response->>") ? String(r.response[c.slice(11)]) : r[c]);
function tabla() {
  let modo = "select", cambio: any = null; const f: ((r: any) => boolean)[] = [];
  const correr = () => { const x = [...t.values()].filter((r) => f.every((g) => g(r))); if (modo === "delete") x.forEach((r) => t.delete(r.cache_key)); if (modo === "update") x.forEach((r) => t.set(r.cache_key, structuredClone({ ...r, ...cambio }))); return structuredClone(x); };
  const q: any = {
    select: () => q, order: () => q, range: () => q, delete: () => ((modo = "delete"), q), update: (c: any) => ((modo = "update"), (cambio = c), q),
    eq: (c: string, v: string) => (f.push((r) => val(r, c) === v), q), lt: (c: string, v: string) => (f.push((r) => r[c] < v), q), like: (c: string, v: string) => (f.push((r) => r[c].startsWith(v.slice(0, -1))), q),
    maybeSingle: async () => ({ data: correr()[0] ?? null, error: null }),
    upsert: async (r: any) => (t.set(r.cache_key, structuredClone(r)), { error: null }),
    insert: async (r: any) => (t.has(r.cache_key) ? { error: { code: "23505" } } : (t.set(r.cache_key, structuredClone(r)), { error: null })),
    then: (ok: any, no: any) => Promise.resolve({ data: correr(), error: null }).then(ok, no),
  };
  return q;
}
let hilos: { hilo: string; ultimo: string }[] = [], ia: () => string = () => "{}", llamadas = 0;
vi.mock("@/lib/supabase", () => ({ supabaseAdmin: () => ({ from: tabla }) }));
vi.mock("@/lib/gestionComercial/cambio", () => ({ valorCambio: async () => null }));
const hoja: { props: any[]; pedidos: any[]; falla: string; inicial: any[][] | null } = { props: [], pedidos: [], falla: "", inicial: null };
vi.mock("@/lib/contratos/sheet", () => ({ sheetsClient: () => ({ spreadsheets: {
  get: async () => { if (hoja.falla) throw new Error(hoja.falla); return { data: { sheets: hoja.props.map((properties) => ({ properties })) } }; },
  batchUpdate: async ({ requestBody: { requests } }: any) => requests.forEach((r: any) => { hoja.pedidos.push(r); if (r.addSheet) hoja.props.push({ sheetId: hoja.props.length, title: r.addSheet.properties.title, gridProperties: { rowCount: 1000, columnCount: 26 } }); }),
  values: { get: async () => { if (!hoja.inicial) throw new Error("Google 503"); return { data: { values: hoja.inicial } }; }, batchUpdate: async (x: any) => hoja.pedidos.push({ escribir: x.requestBody }), batchClear: async (x: any) => hoja.pedidos.push({ limpiar: x.requestBody.ranges }) },
} }) }));
vi.mock("@/lib/claude", () => ({ HAIKU_MODEL: "h", callClaude: async () => (llamadas++, { content: [{ type: "text", text: ia() }] }) }));
vi.mock("@/lib/gestionComercial/gmail", () => ({
  acceso: async () => "t", hilosDesde: async () => hilos,
  leerHilo: async (_t: string, id: string) => [{ id: "m", de: id === "cote" ? "jkarmy@bullseye-abm.com" : "ana@uno.cl", deNombre: "Ana", para: ["ccontador@bullseye-abm.com"], asunto: "Propuesta", fecha: 1, lista: false, cuerpo: "Avancemos" }],
}));
const s = await import("@/lib/gestionComercial/server"), st = await import("@/lib/gestionComercial/store"), { leerCorreo, motivo } = await import("@/lib/gestionComercial/sync");
const r = await import("@/lib/gestionComercial/respaldo");
const { traerInicial } = await import("@/lib/gestionComercial/inicial");
const YO = "ccontador@bullseye-abm.com";
const datos = { empresa: "Uno", contacto: "Ana", email: "ana@uno.cl", etapa: "En seguimiento", accion: "Llamar", contexto: "", fecha: "2030-01-07", hora: "" };
const respuesta = (id: string | null) => JSON.stringify({ relevante: true, seguimiento_id: id, empresa: "Uno", contacto: "Ana", etapa: "Cerrar en enero", accion: "Enviar contrato", contexto: "Aceptó", fecha: "2030-01-08", fecha_explicita: true, resumen: "Aceptó la propuesta" });
beforeEach(() => { t.clear(); hilos = []; llamadas = 0; });

describe("cartera", () => {
  it("dos personas no se pisan y el cambio se puede deshacer", async () => {
    const { id } = await s.guardar(null, 0, datos, "", YO);
    await s.listo(id, 1, "Respondió", { accion: "Enviar contrato", fecha: "2030-01-10" }, YO);
    await expect(s.mover(id, 1, { fecha: "2030-01-11" }, YO)).rejects.toThrow(/Otra persona/);
    let [x] = (await s.panel()).segs;
    expect(x).toMatchObject({ accion: "Enviar contrato", v: 2 }); expect(x.historial[0].n).toBe("Respondió"); expect(x).not.toHaveProperty("prev");
    await s.deshacer(id, 2, YO); [x] = (await s.panel()).segs;
    expect(x).toMatchObject({ accion: "Llamar", v: 3, historial: [] });
  });
  it("cargar el archivo dos veces no duplica ni pisa", async () => {
    const f = JSON.stringify([{ ...datos, id: "uno" }, { id: "malo" }]);
    expect(await s.importar(f, YO)).toEqual({ cargados: 1, yaEstaban: 0, invalidos: 1 });
    expect(await s.importar(f, YO)).toEqual({ cargados: 0, yaEstaban: 1, invalidos: 1 });
  });
});
it("pestaña «Inicial»: actualiza lo del archivo, agrega lo nuevo y repetirla no duplica", async () => {
  await s.importar(JSON.stringify([{ ...datos, id: "uno" }]), YO);
  const hojaInicial = [["Empresa", "Próximo paso", "Etapa", "Fecha del próximo seguimiento", "Oferta al mes", "Moneda (UF o USD)", "Comentarios"],
    ["Uno", "Llamar", "En seguimiento", "07-01-2030", "2.000", "USD", "Piloto"], ["Dos", "Escribir", "Reactivar", "08-01-2030", "", "", "Sin propuesta"], ["Tres", "", "Reactivar", "08-01-2030"]];
  expect(await s.cargarInicial(hojaInicial, YO)).toEqual({ nuevos: 1, actualizados: 1, sinCambios: 0, errores: ["Fila 4 (Tres): Completa la empresa y qué hacer."] });
  const { segs } = await s.panel(), uno = segs.find((x) => x.id === "uno")!;
  expect(segs).toHaveLength(2); expect(uno).toMatchObject({ v: 2, monto: 2000, moneda: "USD" });
  expect(uno.historial.filter((h) => h.c).map((h) => h.n)).toEqual(["Piloto"]);
  expect(await s.cargarInicial(hojaInicial, YO)).toMatchObject({ nuevos: 0, actualizados: 0, sinCambios: 2 });
});
it("comentarios: quedan con autor, se suman al editar y no cambian el negocio", async () => {
  const { id } = await s.guardar(null, 0, datos, "Primer comentario", YO);
  await s.comentar(id, 1, " Pidió descuento ", YO);
  await s.guardar(id, 2, { ...datos, cierreEst: "2030-02-01", prob: 60 }, "Va bien", YO);
  const [x] = (await s.panel()).segs;
  expect(x.historial.map((h) => [h.n, !!h.c, h.by])).toEqual([["Primer comentario", true, YO], ["Pidió descuento", true, YO], ["Cierre estimado: sin fecha → 2030-02-01. Probabilidad: la de la etapa → 60%", false, YO], ["Va bien", true, YO]]);
  expect(x).toMatchObject({ accion: "Llamar", prob: 60 });
  await expect(s.comentar(id, 3, " ", YO)).rejects.toThrow();
});
it("lo guardado antes de este cambio se lee completo", async () => {
  t.set(st.SEG + "x", { cache_key: st.SEG + "x", response: { ...datos, id: "x", v: 1, estado: "activo", historial: [] } });
  expect((await s.panel()).segs[0]).toMatchObject({ cierreEst: "", prob: null });
});
describe("carga inicial", () => {
  const LINK = `https://docs.google.com/spreadsheets/d/${"b".repeat(44)}/edit`;
  const filas = [["Empresa", "Etapa", "Próximo paso", "Fecha del próximo seguimiento", "Vendedor"], ["Uno", "En seguimiento", "Llamar", "07-01-2030", "Consuelo"], ["Dos", "Reactivar", "Escribir", "08-01-2030", "Consuelo"]];
  beforeEach(() => { hoja.props = [{ sheetId: 0, title: "Inicial" }]; hoja.pedidos = []; hoja.falla = ""; hoja.inicial = filas; });
  it("se trae sola una vez, queda copiada en la planilla y no revive ni duplica", async () => {
    await traerInicial(); expect((await s.panel()).segs).toHaveLength(0); // sin planilla conectada
    await r.conectarRespaldo(LINK, YO); await Promise.all([traerInicial(), traerInicial()]);
    const p = await s.panel(); expect(p.segs.map((x) => [x.empresa, x.vendedor])).toEqual(expect.arrayContaining([["Uno", "Consuelo Contador"], ["Dos", "Consuelo Contador"]])); expect(p.segs).toHaveLength(2);
    expect(hoja.pedidos.filter((x) => x.escribir).at(-1).escribir.data[0].values).toHaveLength(3);
    const uno = p.segs[0]; await s.cerrar(uno.id, uno.v, "Perdido", "", YO); hoja.inicial = [...filas, ["Tres", "Reactivar", "Ver", "08-01-2030"]];
    await traerInicial(); expect((await s.panel()).segs).toHaveLength(2);
  });
  it("con negocios ya guardados no trae nada", async () => {
    await s.guardar(null, 0, datos, "", YO); await r.conectarRespaldo(LINK, YO); await traerInicial();
    expect((await s.panel()).segs).toHaveLength(1);
  });
  it("si Google falla, lo vuelve a intentar", async () => {
    await r.conectarRespaldo(LINK, YO); hoja.inicial = null; await traerInicial(); expect((await s.panel()).segs).toHaveLength(0);
    hoja.inicial = filas; await traerInicial(); expect((await s.panel()).segs).toHaveLength(2);
  });
});

describe("respaldo en Drive", () => {
  const LINK = `https://docs.google.com/spreadsheets/d/${"a".repeat(44)}/edit#gid=0`;
  beforeEach(() => { hoja.props = [{ sheetId: 0, title: "Info inicial", gridProperties: { rowCount: 1000, columnCount: 26 } }]; hoja.pedidos = []; hoja.falla = ""; });
  it("copia negocios y comentarios solo en sus pestañas; vacía no borra lo respaldado", async () => {
    expect(await r.respaldar()).toBeNull();
    expect(await r.conectarRespaldo("https://drive.google.com/drive/folders/abc", YO)).toHaveProperty("error");
    expect(await r.conectarRespaldo(LINK, YO)).toEqual({ negocios: 0 }); expect(hoja.pedidos.some((p) => p.escribir || p.limpiar)).toBe(false);
    await s.guardar(null, 0, { ...datos, empresa: "=1+1" }, "Va bien", YO); await r.respaldar();
    const e = hoja.pedidos.find((p) => p.escribir).escribir; expect(e.valueInputOption).toBe("RAW");
    expect(e.data.map((d: any) => d.range)).toEqual(["'Portal - Negocios'!A1", "'Portal - Historial'!A1"]);
    expect(e.data[0].values[1][1]).toBe("=1+1"); expect(e.data[1].values[1].slice(3)).toEqual(["Comentario", "Va bien", YO]);
    expect(hoja.pedidos.at(-1).limpiar).toEqual(["'Portal - Negocios'!A3:Z", "'Portal - Historial'!A3:Z"]);
  });
  it("agranda la pestaña si no caben las filas, y si falla lo deja dicho sin perder la conexión", async () => {
    await r.conectarRespaldo(LINK, YO); hoja.props.forEach((p) => { if (p.sheetId) p.gridProperties = { rowCount: 1, columnCount: 5 }; });
    await s.guardar(null, 0, datos, "", YO); await r.respaldar();
    expect(hoja.pedidos.filter((p) => p.updateSheetProperties).map((p) => p.updateSheetProperties.properties.sheetId)).toEqual([1, 2]);
    hoja.falla = "The caller does not have permission"; const x = await r.respaldar();
    expect(x!.error).toContain("Editor"); expect(x!.ok).toBeTruthy(); hoja.falla = ""; expect((await r.respaldar())!.error).toBeNull();
  });
});
describe("por revisar", () => {
  it("lo de Cote no entra hasta aprobarlo, y se aprueba una sola vez", async () => {
    await s.proponer(null, datos, "Ojo con este", "jkarmy@bullseye-abm.com");
    let p = await s.panel(); expect(p.segs).toHaveLength(0);
    const id = p.propuestas[0].id;
    await s.aprobar(id, datos, YO); await expect(s.aprobar(id, datos, YO)).rejects.toThrow();
    p = await s.panel(); expect(p.segs).toHaveLength(1); expect(p.segs[0].origen).toBe("cote"); expect(p.propuestas).toHaveLength(0);
  });
  it("el correo propone sobre el seguimiento existente, no lo cambia solo ni relee lo mismo", async () => {
    const { id } = await s.guardar(null, 0, datos, "", YO);
    await st.guardarConexion({ email: YO, refresh: "secreto", at: "" });
    expect(JSON.stringify([...t.values()])).not.toContain("secreto"); expect((await st.leerConexion())!.refresh).toBe("secreto");
    hilos = [{ hilo: "h1", ultimo: "1" }]; ia = () => respuesta(id);
    expect(await leerCorreo()).toMatchObject({ ok: true, propuestos: 1, faltan: 0 });
    await leerCorreo(); expect(llamadas).toBe(1);
    let p = await s.panel(); expect(p.segs[0].accion).toBe("Llamar"); expect(p.propuestas[0]).toMatchObject({ segId: id, origen: "correo" });
    hilos = [{ hilo: "h1", ultimo: "2" }]; await leerCorreo(); p = await s.panel(); expect(p.propuestas.map((x) => x.id)).toEqual(["m-h1-2"]);
    await s.aprobar("m-h1-2", p.propuestas[0].datos, YO); p = await s.panel();
    expect(p.segs).toHaveLength(1); expect(p.segs[0]).toMatchObject({ accion: "Enviar contrato", novedad: "Aceptó la propuesta" });
  });
  it("si la IA falla se reintenta y no se pierde el correo; un correo de Cote queda como suyo", async () => {
    await st.guardarConexion({ email: YO, refresh: "x", at: "" });
    hilos = [{ hilo: "cote", ultimo: "1" }]; ia = () => "sin json";
    expect((await leerCorreo()).ok).toBe(false); const l = (await st.leerLectura())!; expect(l.faltan).toBe(1);
    ia = () => respuesta(null); await leerCorreo();
    expect((await s.panel()).propuestas[0].origen).toBe("cote");
  });
  it("una falla de Gmail o de la IA nunca da un correo por leído, y dice el motivo", async () => {
    await st.guardarConexion({ email: YO, refresh: "x", at: "" });
    hilos = Array.from({ length: 40 }, (_, i) => ({ hilo: `h${i}`, ultimo: "1" }));
    ia = () => { throw Object.assign(new Error("limite"), { status: 429 }); };
    for (let i = 0; i < 4; i++) await leerCorreo();
    const l = (await st.leerLectura())!; expect(l).toMatchObject({ faltan: 40, hilos: {}, fallos: {} }); expect(l.error).toContain("la IA llegó a su límite de uso");
    expect(llamadas).toBeLessThan(70); // se detiene en vez de insistir con todos
    ia = () => '{"relevante": false}'; expect(await leerCorreo()).toMatchObject({ revisados: 40, faltan: 0 });
    expect(motivo(Object.assign(new Error("Gmail 429: x"), { status: 429, limite: true }))).toEqual({ texto: "Gmail limitó la velocidad de lectura", delCorreo: false });
  });
  it("relee una vez lo que la versión anterior dio por leído", async () => {
    await st.guardarConexion({ email: YO, refresh: "x", at: "" });
    await st.guardarLectura({ desde: Date.now(), hilos: { h1: "1" }, fallos: {}, ultima: null, error: null, revisados: 0, propuestos: 0, faltan: 0 });
    hilos = [{ hilo: "h1", ultimo: "1" }]; ia = () => respuesta(null);
    expect(await leerCorreo()).toMatchObject({ propuestos: 1 }); await leerCorreo(); expect(llamadas).toBe(1);
  });
  it("sin Gmail conectado no hace nada", async () => { expect((await leerCorreo()).ok).toBe(false); expect(llamadas).toBe(0); });
});
