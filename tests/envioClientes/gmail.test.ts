import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/supabase", () => ({ supabaseAdmin: () => { throw new Error("sin red en las pruebas"); } }));
const { cabecera, crudo } = await import("@/lib/envioClientes/gmail");

const leer = (raw: string) => Buffer.from(raw, "base64url").toString("utf8");
describe("correo desde Gmail", () => {
  it("lleva copia y el asunto con tildes en tramos válidos", () => {
    const asunto = "Nueva reunión agendada: Noventiq / Compañía de Prueba y Asociados – Miércoles 13/01/2027, 10:00 AM";
    const t = leer(crudo({ de: "a@x.cl", nombre: "Ingri Hincapié", para: ["b@y.cl"], copia: ["c@y.cl", "d@x.cl"], asunto, html: "<p>¿Cómo estás?</p>" }));
    expect(t).toContain("To: b@y.cl\r\nCc: c@y.cl, d@x.cl\r\n");
    const c = cabecera(asunto);
    expect(c.split("\r\n ").every((p) => p.length <= 75)).toBe(true);
    expect(c.split("\r\n ").map((p) => Buffer.from(p.slice(10, -2), "base64").toString("utf8")).join("")).toBe(asunto);
    expect(Buffer.from(t.split("\r\n\r\n")[1].replace(/\r\n/g, ""), "base64").toString("utf8")).toBe("<p>¿Cómo estás?</p>");
  });
  it("no deja colar encabezados ni direcciones raras", () => {
    expect(cabecera("Hola\r\nBcc: x@z.cl")).toBe("Hola Bcc: x@z.cl");
    expect(() => crudo({ de: "a@x.cl", nombre: "", para: ["b@y.cl\r\nBcc: z@z.cl"], copia: [], asunto: "a", html: "" })).toThrow();
  });
});
