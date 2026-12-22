import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// La corrida completa con la base, la planilla y el correo simulados: nada sale
// de aquí. Personas y empresas inventadas.
process.env.GOOGLE_SHEETS_MEETINGS_ID = "planilla-de-prueba";
type Fila = Record<string, string>;
const db: Record<string, Map<string, any>> = { allo_response_cache: new Map(), sdr_cells_config: new Map(), clients: new Map() };
let hoja: Fila[] = [], enviados: { to: string[]; cc?: string[]; subject: string; html: string }[] = [], falla: Error | null = null;
let generados = 0, conInforme = true, parcial = "";

function tabla(nombre: string) {
  const t = db[nombre], pk = nombre === "allo_response_cache" ? "cache_key" : "id";
  let modo = "select", filtros: ((r: any) => boolean)[] = [];
  const filas = () => [...t.values()].filter((r) => filtros.every((f) => f(r)));
  const q: any = {
    select: () => q, eq: (c: string, v: unknown) => (filtros.push((r) => r[c] === v), q), in: (c: string, v: unknown[]) => (filtros.push((r) => v.includes(r[c])), q),
    lt: (c: string, v: string) => (filtros.push((r) => r[c] < v), q), delete: () => ((modo = "delete"), q),
    maybeSingle: async () => ({ data: filas()[0] ?? null, error: null }),
    upsert: async (r: any) => (t.set(r[pk], structuredClone(r)), { error: null }),
    insert: async (r: any) => (t.has(r[pk]) ? { error: { code: "23505", message: "duplicada" } } : (t.set(r[pk], structuredClone(r)), { error: null })),
    then: (ok: any) => { const f = filas(); if (modo === "delete") f.forEach((r) => t.delete(r[pk])); return Promise.resolve({ data: structuredClone(f), error: null }).then(ok); },
  };
  return q;
}
const informe = (empresa: string) => ({ empresa, contacto: "", cargo: "", pais: "Chile", fecha: "", hora: "", lo_que_conto: ["Busca renovar."], sobre_empresa: { texto: "Empresa.", fuentes: [] }, contexto_titulo: "C", contexto: [], sobre_contacto: { texto: "", fuentes: [] }, por_que_encaja: "Calza." });
vi.mock("@/lib/supabase", () => ({ supabaseAdmin: () => ({ from: tabla }) }));
vi.mock("@/lib/googleSheets", () => ({ getSheetRows: async () => structuredClone(hoja), getSheetFormulasByKey: async () => new Map(hoja.map((f) => [f["ID Reunión"], f.Teléfono])) }));
vi.mock("@/lib/mailer", () => ({ sendMail: async (m: any) => { if (falla && !(m.to.length === 1 && m.to[0] === "ihincapie@bullseye-abm.com")) throw falla; enviados.push(m); return { id: "x" }; } }));
vi.mock("@/lib/celulasSdr/server/alertsMail", () => ({ TEST_RECIPIENT: "ihincapie@bullseye-abm.com" }));
vi.mock("@/lib/formularioReunion/reportStore", () => ({ findMeetingReport: async (_k: string[], contacto: string, empresa: string) => (conInforme ? { match: "contacto", report: { contacto, empresa, informe: informe(empresa) } } : null), findPartialReport: async (_k: string[], contacto: string) => (parcial === contacto ? { informe: { ...informe("X"), sobre_empresa: { texto: "", fuentes: [] } } } : null) }));
vi.mock("@/lib/formularioReunion/summary", () => ({ generateMeetingSummary: async (i: { empresa: string }) => (generados++, informe(i.empresa)) }));
const s = await import("@/lib/envioClientes/server");

const INGRI = "ihincapie@bullseye-abm.com";
const fila = (id: string, o: Fila = {}): Fila => ({
  Cliente: "TD Synnex", Empresa: `Empresa ${id}`, Contacto: `Persona ${id}`, Cargo: "Gerente", País: "Chile", "Fecha de la reunión": "13/01/2027", Hora: "10:00", Teléfono: "+56911112222",
  Correo: "p@uno.cl", "URL Linkedin": "", Realizado: "Pendiente", "Responsable de la reunión": "Marta", "ID Reunión": id, "Fecha de agendamiento": "28/12/2026", "Comentario de la reunión": "", ...o,
});
const INTERNOS = [INGRI, "rarredondo@bullseye-abm.com"];
const reloj = (hhmm: string, dia = "2026-12-28") => vi.setSystemTime(new Date(`${dia}T${hhmm}:00-03:00`));
const aClientes = () => enviados.filter((e) => [...e.to, ...(e.cc ?? [])].some((x) => !INTERNOS.includes(x)));
// Dos pasadas: la primera ve la reunión, la segunda (10 min después) la envía
async function pasar(a: string, b: string) { reloj(a); await s.correr(); reloj(b); return s.correr(); }

beforeEach(async () => {
  vi.useFakeTimers(); reloj("09:00");
  for (const t of Object.values(db)) t.clear();
  hoja = [fila("vieja")]; enviados = []; falla = null; generados = 0; conInforme = true; parcial = "";
});
afterEach(() => { vi.useRealTimers(); });
const encender = async (modo: "prueba" | "aprobacion" | "automatico") => { await s.cambiarRemitente("alertas", INGRI); await s.cambiarModo(modo, INGRI); };

describe("envío de reuniones a clientes", () => {
  it("al publicarse parte en prueba y lo que ya estaba no sale", async () => {
    await pasar("10:00", "10:10"); hoja.push(fila("a")); await pasar("10:20", "10:30");
    expect((await s.leerModo()).modo).toBe("prueba");
    expect(enviados.map((e) => e.subject)).toEqual(["[PRUEBA, no enviado al cliente] Nueva reunión agendada: TD Synnex / Empresa a – Miércoles 13/01/2027, 10:00 AM"]);
  });
  it("apagado: no envía ni se vuelve a encender solo", async () => {
    await s.cambiarModo("apagado", INGRI); hoja.push(fila("a"));
    expect((await pasar("10:00", "10:10")).saltada).toMatch(/apagado/);
    expect((await s.leerModo()).modo).toBe("apagado");
    expect(enviados).toEqual([]);
  });
  it("prueba: con todos los clientes y un cambio de fecha, solo Ingri y copia a Robin", async () => {
    await encender("prueba");
    const clientes = ["TD Synnex", "Noventiq", "SR Soluciones Digitales", "Nisum", "Nisum Perú ", "Nisum Colombia ", "KI Technologies", "GTalent"];
    clientes.forEach((Cliente, i) => hoja.push(fila(`c${i}`, { Cliente })));
    await pasar("10:00", "10:10"); reloj("10:20"); await s.correr();
    hoja[1]["Fecha de la reunión"] = "20/01/2027"; hoja[2].Hora = "";
    await pasar("10:30", "10:40");
    expect(enviados).toHaveLength(9);
    for (const e of enviados as any[]) {
      expect([e.to, e.cc, e.bcc]).toEqual([[INGRI], ["rarredondo@bullseye-abm.com"], undefined]);
      expect(e.subject.startsWith("[PRUEBA, no enviado al cliente]")).toBe(true);
      expect(e.html).toContain("NO se le envió al cliente");
    }
    await s.probarUna("vieja"); expect((enviados.at(-1) as any).cc).toEqual([]);
    await expect(s.enviarUna("vieja", (await s.detalle("vieja")).item.huella, INGRI)).rejects.toThrow(/no está encendido/);
  });
  it("si el modo cambia a mitad de una corrida, no sale nada a clientes", async () => {
    await encender("automatico"); hoja.push(fila("a")); reloj("10:00"); await s.correr(); reloj("10:10");
    const cfg = db.sdr_cells_config, get = cfg.values.bind(cfg); let n = 0;
    // la última lectura del modo (justo antes de enviar) ya dice «prueba»
    cfg.values = (() => [...get()].map((r: any) => (r.id === "envio_clientes" && ++n > 3 ? { ...r, config: { ...r.config, modo: "prueba" } } : r))[Symbol.iterator]()) as any;
    const r = await s.correr(); cfg.values = get;
    expect(n).toBeGreaterThan(3);
    expect(r.errores[0].error).toMatch(/no está encendido/);
    expect(aClientes()).toEqual([]);
  });
  it("automático: lo que ya estaba no sale, lo nuevo sale una vez y tras 10 min", async () => {
    await encender("automatico");
    hoja.push(fila("a"));
    reloj("10:00"); await s.correr(); expect(enviados).toEqual([]);
    for (const h of ["10:10", "10:20", "10:30"]) { reloj(h); await s.correr(); }
    expect(enviados).toHaveLength(1);
    expect(enviados[0].to).toEqual(["benjamin.herrera@tdsynnex.com"]);
    expect(enviados[0].cc).toEqual(["daniel.lagarini@tdsynnex.com", "rarredondo@bullseye-abm.com", INGRI]);
  });
  it("si se mueve avisa el cambio una vez, también en las que ya estaban", async () => {
    await encender("automatico");
    hoja[0]["Realizado"] = "Reagendar"; await pasar("10:00", "10:10"); expect(enviados).toEqual([]);
    hoja[0] = fila("vieja", { "Fecha de la reunión": "20/01/2027" });
    await pasar("10:20", "10:30"); await pasar("10:40", "10:50");
    expect(aClientes().map((e) => e.subject)).toEqual(["Reunión reagendada: TD Synnex / Empresa vieja – Miércoles 20/01/2027, 10:00 AM"]);
  });
  it("lo incompleto y los clientes sin configurar no salen; a Ingri le avisa una vez", async () => {
    await encender("automatico");
    hoja.push(fila("a", { Hora: "" }), fila("b", { Cliente: "Crossnet" }), fila("c", { Cliente: "GTalent" }), fila("d", { Cliente: "Noventiq" }));
    await pasar("10:00", "10:10"); reloj("10:20"); await s.correr();
    expect(aClientes()).toEqual([]);
    expect(enviados.map((e) => e.subject)).toEqual(["Falta un dato: TD Synnex / Empresa a", "Por enviar: GTalent / Empresa c", "Falta un dato: Noventiq / Empresa d"]);
    await s.guardarRut("Empresa d", "EMPRESA D S.A.", "96.509.660-4");
    reloj("10:30"); await s.correr();
    expect(aClientes().map((e) => e.to[0])).toEqual(["lina.alba@noventiq.com"]);
    expect(aClientes()[0].html).toContain("EMPRESA D S.A., RUT 96.509.660-4");
  });
  it("con aprobación: solo sale con el botón y si no cambió", async () => {
    await encender("aprobacion");
    hoja.push(fila("a")); await pasar("10:00", "10:10");
    expect(aClientes()).toEqual([]);
    expect(enviados).toHaveLength(1); // la alerta a Ingri lleva el correo armado
    expect(enviados[0].html).toContain("envio-clientes?id=a");
    expect(enviados[0].html).toContain("Hola Benjamin ¿Cómo estás?");
    const { huella } = (await s.detalle("a")).item;
    hoja[1].Hora = "11:00";
    await expect(s.enviarUna("a", huella, INGRI)).rejects.toThrow(/cambió/);
    await s.enviarUna("a", (await s.detalle("a")).item.huella, INGRI);
    expect(aClientes()).toHaveLength(1);
    await expect(s.enviarUna("a", huella, INGRI)).rejects.toThrow();
  });
  it("dos envíos a la vez: sale uno solo", async () => {
    await encender("aprobacion");
    hoja.push(fila("a")); await pasar("10:00", "10:10");
    const { huella } = (await s.detalle("a")).item;
    await Promise.allSettled([s.enviarUna("a", huella, INGRI), s.enviarUna("a", huella, INGRI)]);
    expect(aClientes()).toHaveLength(1);
  });
  it("si no se sabe si salió no repite y pregunta; si fue rechazado, reintenta", async () => {
    await encender("automatico");
    hoja.push(fila("a")); falla = new Error("fetch failed");
    await pasar("10:00", "10:10"); falla = null;
    reloj("10:20"); await s.correr();
    expect(aClientes()).toEqual([]);
    expect((await s.panel()).items.find((i) => i.id === "a")?.incierto).toBe("fetch failed");
    await s.resolverIncierto("a", false, INGRI);
    reloj("10:30"); await s.correr(); expect(aClientes()).toHaveLength(1);
    hoja.push(fila("b")); falla = new Error("Resend 422: remitente");
    await pasar("10:40", "10:50"); falla = null; reloj("11:00"); await s.correr();
    expect(aClientes()).toHaveLength(2);
  });
  it("demasiados juntos: no sale ninguno y avisa", async () => {
    await encender("automatico");
    for (let i = 0; i < 9; i++) hoja.push(fila(`n${i}`));
    await pasar("10:00", "10:10");
    expect(aClientes()).toEqual([]); expect(enviados).toHaveLength(1);
  });
  it("sin informe lo genera (máximo dos veces) y recién entonces envía", async () => {
    await encender("automatico"); conInforme = false;
    hoja.push(fila("a")); await pasar("10:00", "10:10");
    expect([generados, aClientes().length]).toEqual([1, 0]);
    reloj("10:20"); await s.correr(); expect([generados, aClientes().length]).toEqual([1, 1]);
  });
  it("encuentra el informe aunque el cliente se llame distinto en la app o no traiga datos web", async () => {
    const c = new Map([["srsoluciones", ["id-sr"]], ["nisum", ["id-nisum"]], ["noventiq", ["id-nov"]]]);
    expect(s.clavesInforme(c, "SR Soluciones Digitales")).toEqual(["id-sr", "srsolucionesdigitales"]);
    expect(s.clavesInforme(c, "Nisum Perú ")).toEqual(["id-nisum", "nisumperu"]);
    expect(s.clavesInforme(c, "Noventiq")).toEqual(["id-nov", "noventiq"]);
    await encender("automatico"); conInforme = false; parcial = "Persona a";
    hoja.push(fila("a")); await pasar("10:00", "10:10");
    expect([generados, aClientes().length]).toEqual([0, 1]);
  });
  it("fuera de horario, feriado y fin de semana no corre", async () => {
    await encender("automatico"); hoja.push(fila("a"));
    for (const [h, d] of [["07:50", "2026-12-28"], ["20:00", "2026-12-28"], ["10:00", "2027-01-01"], ["10:00", "2027-01-02"]]) { reloj(h, d); expect((await s.correr()).saltada).toBe("Fuera de horario"); }
  });
  it("pasar de prueba a real no repite lo que Robin ya mandó; descartar no envía", async () => {
    await encender("prueba"); hoja.push(fila("a")); await pasar("10:00", "10:10");
    await s.cambiarModo("automatico", INGRI);
    hoja.push(fila("b", { Hora: "" })); await pasar("10:20", "10:30");
    expect(aClientes()).toEqual([]);
    await s.descartar("b", INGRI); hoja[2].Hora = "10:00";
    await pasar("10:40", "10:50"); expect(aClientes()).toEqual([]);
    expect((await s.panel()).items.find((i) => i.id === "a")?.yaEstaba).toBe(true);
  });
});
