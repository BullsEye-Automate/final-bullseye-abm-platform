import { describe, expect, it } from "vitest";
import { neutralizar } from "@/lib/envioClientes/tono";
import type { SummaryAi } from "@/lib/formularioReunion/summary";

const f = ["https://uno.cl"];
const ai = (o: Partial<SummaryAi>): SummaryAi => ({ empresa: "Uno", contacto: "Ana", cargo: "Jefa", pais: "Chile", fecha: "", hora: "", lo_que_conto: [], sobre_empresa: { texto: "", fuentes: [] }, contexto_titulo: "C", contexto: [], sobre_contacto: { texto: "", fuentes: [] }, por_que_encaja: "", ...o });
const encaja = (t: string) => neutralizar(ai({ por_que_encaja: t })).ai!.por_que_encaja;
const conto = (...t: string[]) => neutralizar(ai({ lo_que_conto: t })).ai!.lo_que_conto;

describe("tono de lo que le llega al cliente", () => {
  it("saca lo que le resta valor a la reunión (frases de correos y comentarios reales)", () => {
    for (const t of ["Lead interesado en conocer portafolio, reunión exploratoria.", "Lead sin interés por ahora.", "Desea una reunión sin compromiso.", "No mencionó un proyecto, proveedor actual, presupuesto ni plazos específicos.",
      "No se mencionaron proyectos en curso, proveedor actual, plazos ni presupuesto.", "El SDR no dejó información de la conversación.", "Reunión de discovery para presentar la propuesta."]) expect(conto(t)).toEqual([]);
    for (const t of ["La banca no es una industria objetivo del ICP.", "Es un perfil influenciador, no decisor.", "Como la industria no es de las principales del ICP, conviene validar si hay otro partner.", "Zurich está fuera de las industrias objetivo, pero calza por el tamaño.",
      "El SDR no recogió datos de su SIEM actual.", "No pudimos verificar el stack actual.", "La decisión final probablemente involucre a la gerencia TI.", "Ya hay otra reunión agendada con Uno: coordinar ambas."]) expect(encaja(t)).toBe("");
  });
  it("deja intacto lo que contó el contacto y lo que calza con el cliente", () => {
    const hechos = ["Quiere conocer el portafolio para evaluar si agrega valor a lo que ya tienen hoy.", "Están evolucionando su plataforma de firewalls Fortinet.", "Se encuentran en cierre de año, por eso propone enero.", "Comentó que muchos de sus proyectos se desarrollan in house.", "Mostró interés en la reunión y se abrió a conversar.", "Le interesan las capacidades de inteligencia de amenazas."];
    expect(conto(...hechos)).toEqual(hechos);
    const t = "Uno es un banco regulado por la CMF que maneja datos de clientes. Esto conecta con la Ley 21.719 y con los servicios de seguridad. Conviene preguntar por proyectos con plazo.";
    expect(encaja(t)).toBe(t);
  });
  it("saca solo la frase, no el párrafo, y registra qué sacó", () => {
    const r = neutralizar(ai({ por_que_encaja: "Uno maneja datos de clientes. La banca no es una industria objetivo. Pidió ver la plataforma; no dio datos de su SIEM." }));
    expect(r.ai!.por_que_encaja).toBe("Uno maneja datos de clientes. Pidió ver la plataforma.");
    expect(r.quitado.map((q) => q.texto)).toEqual(["La banca no es una industria objetivo.", "no dio datos de su SIEM."]);
  });
  it("no deja datos de la web sin fuente ni lo que se dedujo del cargo", () => {
    const r = neutralizar(ai({ sobre_empresa: { texto: "Es líder.", fuentes: [] }, contexto: [{ texto: "Invirtió 10.", fuentes: f }, { texto: "Crece mucho.", fuentes: [] }], sobre_contacto: { texto: "Lidera un área.", fuentes: [] } }));
    expect([r.ai!.sobre_empresa.texto, r.ai!.contexto.length, r.ai!.sobre_contacto.texto, r.quitado.length]).toEqual(["", 1, "", 3]);
  });
  it("se puede volver a poner una frase y quitar una sección", () => {
    const a = ai({ lo_que_conto: ["Desea una reunión sin compromiso."], por_que_encaja: "No es un sector objetivo." });
    const r = neutralizar(a, ["por_que_encaja"], ["Desea una reunión sin compromiso."]);
    expect([r.ai!.lo_que_conto.length, r.quitado.length]).toEqual([1, 0]);
  });
  it("nunca agrega ni cambia palabras", () => {
    const t = "Uno opera en Chile; probablemente crecerá. Usa Azure.";
    for (const p of encaja(t).split(/[;.]\s*/).filter(Boolean)) expect(t).toContain(p);
  });
});
