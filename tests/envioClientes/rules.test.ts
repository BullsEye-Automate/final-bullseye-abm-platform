import { describe, expect, it } from "vitest";
import { armarMensaje, DESTINOS, destinoDe, fechaIso, horaHM, informeLimpio, leerFila, queToca, revisar, rutValido, telefonoReal, type Reunion } from "@/lib/envioClientes/rules";
import type { SummaryAi } from "@/lib/formularioReunion/summary";

// Personas y empresas inventadas; destinatarios reales de lib/envioClientes/rules.ts
const HOY = "2026-12-28";
const fila = (o: Record<string, string> = {}) => ({
  Cliente: "Noventiq", Empresa: "Empresa Uno", Contacto: "Pedro Pérez", Cargo: "Gerente de TI", País: "Chile", "Fecha de la reunión": "13/01/2027", Hora: "10:00",
  Teléfono: "+56911112222", Correo: "pedro@uno.cl", "URL Linkedin": "https://www.linkedin.com/in/pedro/", Realizado: "Pendiente", "Responsable de la reunión": "Marta Soto",
  "ID Reunión": "id-1", "Fecha de agendamiento": "28/12/2026", "Comentario de la reunión": "Quiere conocer la solución", ...o,
});
const m = (o: Record<string, string> = {}): Reunion => leerFila(fila(o));
const ai: SummaryAi = {
  empresa: "Empresa Uno", contacto: "Pedro Pérez", cargo: "Gerente de TI", pais: "Chile", fecha: "", hora: "", lo_que_conto: ["Busca renovar su plataforma."],
  sobre_empresa: { texto: "Empresa de prueba.", fuentes: ["https://uno.cl/nosotros"] }, contexto_titulo: "Contexto", contexto: [], sobre_contacto: { texto: "", fuentes: [] }, por_que_encaja: "Calza con el cliente.",
};
const nueva = { tipo: "nueva" as const, antes: null, dudaHora: false };
const armar = (r: Reunion, o: Partial<Parameters<typeof armarMensaje>[0]> = {}) => armarMensaje({ m: r, destino: destinoDe(r.cliente)!, toca: nueva, ai: { ...ai, empresa: r.empresa }, sociedad: null, firma: "Ingri", ...o });

describe("destinatarios", () => {
  it("reconoce los nombres de la planilla y a nadie más", () => {
    const id = (c: string) => destinoDe(c)?.id;
    expect([id("TD Synnex"), id("Nisum"), id("Nisum Perú "), id("Nisum Colombia "), id("KI Technologies"), id("SR Soluciones Digitales"), id("GTalent")])
      .toEqual(["td-synnex", "nisum-chile", "nisum-peru", "nisum-colombia", "ki", "sr-soluciones", "gtalent"]);
    for (const c of ["Crossnet", "Vigatec", "BullsEye", "Nisum México", "Kinesis", ""]) expect(id(c)).toBeUndefined();
  });
  it("ningún correo sale sin destinatario y WhatsApp no lleva correos", () => {
    for (const d of DESTINOS) {
      expect(d.para.length > 0).toBe(d.canal === "correo");
      for (const e of [...d.para, ...d.copia]) expect(e).toMatch(/^[^\s@]+@(tdsynnex|noventiq|sr-consultores|nisum|kitechnologies|bullseye-abm)\.com$/);
      expect(new Set([...d.para, ...d.copia]).size).toBe(d.para.length + d.copia.length);
    }
  });
  it("usa el asunto de cada cliente", () => {
    expect(armar(m()).asunto).toBe("Nueva reunión agendada: Noventiq / Empresa Uno – Miércoles 13/01/2027, 10:00 AM");
    expect(armar(m({ Cliente: "SR Soluciones Digitales" })).asunto).toBe("Nueva reunión agendada: SR Soluciones / Empresa Uno – Miércoles 13/01/2027, 10:00 AM");
    expect(armar(m({ Cliente: "Nisum", Empresa: "CCU" })).asunto).toBe("Reunión (Cuenta Estratégica) CCU <> Nisum Chile - BullsEye");
    expect(armar(m({ Cliente: "Nisum Perú ", Empresa: "Credicorp" })).asunto).toBe("Reunión (Cuenta Estratégica) Credicorp <> Nisum Perú - BullsEye");
    expect(armar(m({ Cliente: "KI Technologies", Empresa: "Banco Uno Perú" })).asunto).toBe("Reunión Banco Uno Perú <> KI - BullsEye");
  });
});

describe("datos de la planilla", () => {
  it("recupera el teléfono que Sheets tomó como fórmula", () => {
    expect(telefonoReal("#ERROR!", "+56 9 1111 2222")).toBe("+56 9 1111 2222");
    expect(telefonoReal("-11112253", "=+56-9-1111-2222")).toBe("+56-9-1111-2222");
    expect(telefonoReal("56911112222", "56911112222")).toBe("56911112222");
    for (const [v, f] of [["#ERROR!", ""], ["#ERROR!", undefined], ["#REF!", "=A1+B2"], ["No tiene", ""], ["123", ""]] as const) expect(telefonoReal(v, f)).toBe("");
  });
  it("no acepta fechas, horas ni LinkedIn que no lo son", () => {
    expect([fechaIso("6/1/2027"), fechaIso("31/02/2027"), fechaIso("por definir")]).toEqual(["2027-01-06", "", ""]);
    expect([horaHM("9:00"), horaHM("25:00"), horaHM("")]).toEqual(["09:00", "", ""]);
    expect([m({ "URL Linkedin": "No tiene" }).linkedin, m({ "URL Linkedin": "0" }).linkedin]).toEqual(["", ""]);
  });
});

describe("qué se informa", () => {
  const antes = { fecha: "2027-01-13", hora: "10:00" };
  it("nueva una sola vez; después solo si se mueve", () => {
    expect(queToca(m(), null, HOY)?.tipo).toBe("nueva");
    expect(queToca(m(), antes, HOY)).toBeNull();
    expect(queToca(m({ "Fecha de la reunión": "20/01/2027" }), antes, HOY)).toEqual({ tipo: "reagendada", antes, dudaHora: false });
    expect(queToca(m({ Hora: "12:00" }), antes, HOY)?.tipo).toBe("reagendada");
  });
  it("si la planilla pierde la hora no es un cambio, y si aparece se duda", () => {
    expect(queToca(m({ Hora: "" }), antes, HOY)).toBeNull();
    expect(queToca(m(), { ...antes, hora: "" }, HOY)?.dudaHora).toBe(true);
  });
  it("«Reagendar» sin fecha nueva, realizadas y pasadas no se informan", () => {
    for (const Realizado of ["Reagendar", "Si", "No"]) expect(queToca(m({ Realizado, "Fecha de la reunión": "01/02/2027" }), antes, HOY)).toBeNull();
    expect(queToca(m({ "Fecha de la reunión": "20/12/2026" }), null, HOY)).toBeNull();
  });
});

describe("revisión", () => {
  const ver = (r: Reunion, o: Partial<Parameters<typeof revisar>[0]> = {}) => revisar({ m: r, destino: destinoDe(r.cliente)!, toca: nueva, ai, interno: [], sociedad: { razon: "UNO S.A.", rut: "76.123.456-0" }, hoy: HOY, otras: [], ...o });
  it("completa: sale sola", () => expect(ver(m())).toEqual({ falta: [], duda: [] }));
  it("lo que falta bloquea", () => {
    expect(ver(m({ Hora: "", Cargo: "" })).falta).toEqual(["Falta el cargo", "Falta la hora"]);
    expect(ver(m(), { ai: null }).falta).toEqual(["Falta el informe de la empresa"]);
    expect(ver(m(), { sociedad: null }).falta).toEqual(["Falta la razón social y el RUT de la empresa"]);
    expect(ver(m({ Cliente: "TD Synnex" }), { sociedad: null }).falta).toEqual([]);
  });
  it("lo dudoso espera aprobación", () => {
    expect(ver(m({ Correo: "", Teléfono: "" })).duda).toHaveLength(1);
    expect(ver(m({ Cliente: "Nisum", Empresa: "Caja Uno" })).duda).toHaveLength(1);
    expect(ver(m({ Cliente: "Nisum Perú", Empresa: "Caja Uno" })).duda).toHaveLength(0);
    const p = m({ "Comentario de la reunión": "Reunión PRESENCIAL" });
    expect(ver(p).duda).toEqual(["Es presencial: agrega la dirección"]);
    expect(ver(p, { nota: "Calle Uno 100" }).duda).toEqual([]);
    expect(armar(p, { nota: "Calle <Uno> 100" }).html).toContain("📍 Calle &lt;Uno&gt; 100");
    const otra = m({ "ID Reunión": "id-2", "Fecha de la reunión": "15/01/2027" });
    expect(ver(m(), { otras: [m(), otra] }).duda[0]).toMatch(/mismo contacto/);
  });
});

describe("mensaje", () => {
  it("Noventiq lleva razón social y RUT antes del informe", () => {
    const t = armar(m(), { sociedad: { razon: "UNO S.A.", rut: "76.123.456-0" } });
    expect(t.html).toContain("Hola Lina ¿Cómo estás?");
    expect(t.html.indexOf("UNO S.A., RUT 76.123.456-0")).toBeGreaterThan(t.html.indexOf("+56 9 1111 2222"));
    expect(t.html.indexOf("UNO S.A.")).toBeLessThan(t.html.indexOf("Lo que nos contó"));
  });
  it("GTalent lleva quién agendó, en el texto de WhatsApp", () => {
    const t = armar(m({ Cliente: "GTalent" })).texto;
    expect(t.indexOf("SDR que agendó: Marta Soto")).toBeGreaterThan(0);
    expect(t.indexOf("SDR que agendó")).toBeLessThan(t.indexOf("Lo que nos contó"));
  });
  it("reagendada lo dice en el asunto y en el cuerpo", () => {
    const toca = { tipo: "reagendada" as const, antes: { fecha: "2027-01-06", hora: "10:00" }, dudaHora: false };
    const a = armar(m({ Cliente: "TD Synnex" }), { toca }), b = armar(m({ Cliente: "Nisum Colombia ", Empresa: "Darnel", País: "Colombia" }), { toca });
    expect(a.asunto).toBe("Reunión reagendada: TD Synnex / Empresa Uno – Miércoles 13/01/2027, 10:00 AM");
    expect(b.asunto).toBe("Reunión reagendada (Cuenta Estratégica) Darnel <> Nisum Colombia - BullsEye");
    expect(a.html).toContain("se reagenda para el miércoles 13/01/2027, 10:00 AM");
    expect(b.html).toContain("10:00 AM (hora de Colombia)");
    expect(a.html).not.toContain("Nueva reunión");
  });
  it("saca notas internas y escapa lo que viene de la planilla", () => {
    const l = informeLimpio({ ...ai, lo_que_conto: ["El SDR no dejó información de la conversación.", "Usa SAP."], por_que_encaja: "El SDR no registró detalles." });
    expect(l.ai?.lo_que_conto).toEqual(["Usa SAP."]);
    expect(l.interno).toHaveLength(1);
    expect(informeLimpio({ ...ai, por_que_encaja: "El SDR no registró detalles." }, ["por_que_encaja"]).interno).toEqual([]);
    expect(armar(m({ Contacto: "<img src=x>" }), { ai: { ...ai, contacto: "" } }).html).not.toContain("<img");
  });
  it("valida el dígito del RUT", () => {
    expect([rutValido("96.509.660-4"), rutValido("966893109"), rutValido("96.509.660-5"), rutValido("abc")]).toEqual(["96.509.660-4", "96.689.310-9", null, null]);
  });
});
