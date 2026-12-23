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
vi.mock("@/lib/claude", () => ({ HAIKU_MODEL: "h", callClaude: async () => (llamadas++, { content: [{ type: "text", text: ia() }] }) }));
vi.mock("@/lib/gestionComercial/gmail", () => ({
  acceso: async () => "t", hilosDesde: async () => hilos,
  leerHilo: async (_t: string, id: string) => [{ id: "m", de: id === "cote" ? "jkarmy@bullseye-abm.com" : "ana@uno.cl", deNombre: "Ana", para: ["ccontador@bullseye-abm.com"], asunto: "Propuesta", fecha: 1, lista: false, cuerpo: "Avancemos" }],
}));
const s = await import("@/lib/gestionComercial/server"), st = await import("@/lib/gestionComercial/store"), { leerCorreo } = await import("@/lib/gestionComercial/sync");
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
  it("sin Gmail conectado no hace nada", async () => { expect((await leerCorreo()).ok).toBe(false); expect(llamadas).toBe(0); });
});
