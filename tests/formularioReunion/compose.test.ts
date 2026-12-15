import { describe, expect, it } from "vitest";
import { emailHtml, whatsappText, type MeetingData } from "@/lib/formularioReunion/compose";
import type { SummaryAi } from "@/lib/formularioReunion/summary";

const d = { cliente: "Ki", empresa: "Caja Arequipa", pais: "Perú", contacto: "Juan Pérez", cargo: "Gerente de CX", fecha: "04/12/2026", hora: "10:45" } as unknown as MeetingData;
const empty = { texto: "", fuentes: [] };
const ai: SummaryAi = {
  empresa: "Caja Arequipa", contacto: "Juan Pérez", cargo: "Gerente de CX", pais: "Perú", fecha: "04/12/2026", hora: "10:45",
  lo_que_conto: ["Está evaluando cambiar su plataforma de atención.", "Decide en el primer trimestre de 2027."],
  sobre_empresa: { texto: "Caja municipal líder del sur.", fuentes: [] },
  contexto_titulo: "Contexto digital", contexto: [], sobre_contacto: empty, por_que_encaja: "Calza con el ICP.",
};

describe("lo que contó el prospecto al SDR", () => {
  it("va en WhatsApp antes de la investigación", () => {
    const t = whatsappText(d, ai);
    expect(t).toContain("Lo que nos contó Juan\n• Está evaluando cambiar su plataforma de atención.");
    expect(t.indexOf("Lo que nos contó")).toBeLessThan(t.indexOf("Sobre la empresa"));
  });
  it("va en el correo", () => {
    expect(emailHtml(d, ai)).toContain("<li>Decide en el primer trimestre de 2027.</li>");
  });
  it("sin información del SDR no aparece la sección", () => {
    expect(whatsappText(d, { ...ai, lo_que_conto: [] })).not.toContain("Lo que nos contó");
  });
});
