import { describe, expect, it } from "vitest";
import {
  formatRut,
  looksOverdue,
  missingProfileFields,
  normalizeProfile,
  profileComplete,
  revenueShareReleased,
  revenueShareReport,
  splitRevenueShare,
  validRut,
} from "@/lib/acti/payments";

describe("RUT", () => {
  it("valida dígito verificador", () => {
    expect(validRut("76.086.428-5")).toBe(true);
    expect(validRut("760864285")).toBe(true);
    expect(validRut("76.086.428-4")).toBe(false);
    expect(validRut("12.345.678-5")).toBe(true);
    expect(validRut("10.000.013-K")).toBe(true);
    expect(validRut("10000013k")).toBe(true);
    expect(validRut("")).toBe(false);
    expect(validRut("abc")).toBe(false);
  });
  it("formatea", () => {
    expect(formatRut("760864285")).toBe("76.086.428-5");
    expect(formatRut("10000013k")).toBe("10.000.013-K");
  });
});

describe("datos de facturación", () => {
  const full = {
    razon_social: "Socio SpA",
    rut: "760864285",
    giro: "Servicios TI",
    direccion: "Av. Siempre Viva 123",
    comuna: "Providencia",
    contacto_nombre: "Ana",
    contacto_email: "Facturas@Socio.cl",
  };
  it("normaliza y queda completo", () => {
    const { profile, errors } = normalizeProfile(full);
    expect(errors).toEqual({});
    expect(profile.rut).toBe("76.086.428-5");
    expect(profile.contacto_email).toBe("facturas@socio.cl");
    expect(profile.ciudad).toBeNull();
    expect(profileComplete(profile)).toBe(true);
  });
  it("marca RUT y correo inválidos", () => {
    const { errors } = normalizeProfile({ ...full, rut: "76.086.428-4", contacto_email: "no-es-correo" });
    expect(Object.keys(errors).sort()).toEqual(["contacto_email", "rut"]);
  });
  it("lista lo que falta", () => {
    expect(missingProfileFields(null)).toContain("RUT");
    expect(missingProfileFields({ ...full, giro: " " } as never)).toEqual(["Giro"]);
    expect(profileComplete(null)).toBe(false);
  });
});

describe("revenue share liberado solo con la factura pagada", () => {
  const row = (month: string, status: "pendiente" | "pagada" | "atrasada" | null, uf: number, paidAt: string | null = null, closed = true) => ({
    month,
    closed,
    paymentStatus: status,
    revenueShareUf: uf,
    paidAt,
    revenueShareClp: uf * 39000,
  });

  it("solo pagada y cerrada libera", () => {
    expect(revenueShareReleased(row("2027-01", "pagada", 1.2))).toBe(true);
    expect(revenueShareReleased(row("2027-01", "pendiente", 1.2))).toBe(false);
    expect(revenueShareReleased(row("2027-01", "atrasada", 1.2))).toBe(false);
    expect(revenueShareReleased(row("2027-01", null, 1.2, null, false))).toBe(false);
    expect(revenueShareReleased(row("2027-01", "pagada", 0))).toBe(false);
  });

  it("separa liberado y por liberar", () => {
    const s = splitRevenueShare([row("2027-01", "pagada", 1.2), row("2027-01", "pendiente", 0.8), row("2027-01", "atrasada", 2), row("2027-02", null, 1, null, false)]);
    expect(s).toEqual({ releasedUf: 1.2, pendingUf: 3.8 });
  });

  it("el correo solo presenta como pagable lo pagado en el mes", () => {
    const rows = [
      row("2027-01", "pagada", 1.2, "2027-02-10"), // pagada en febrero → liberada en febrero
      row("2027-01", "pagada", 1, "2027-01-28"),   // pagada en enero → no entra en febrero
      row("2027-01", "atrasada", 2),
      row("2027-02", "pendiente", 0.8),
    ];
    const r = revenueShareReport(rows, "2027-02");
    expect(r.releasedUf).toBe(1.2);
    expect(r.released).toHaveLength(1);
    expect(r.pendingUf).toBe(2.8);
    expect(r.pending.map((x) => x.month)).toEqual(["2027-01", "2027-02"]);
    expect(r.releasedClp).toBe(Math.round(1.2 * 39000));
  });

  it("sin pagos en el mes, nada liberado", () => {
    const r = revenueShareReport([row("2027-01", "pendiente", 1.2)], "2027-02");
    expect(r.releasedUf).toBe(0);
    expect(r.releasedClp).toBe(0);
    expect(r.pendingUf).toBe(1.2);
  });

  it("sugiere atrasada si venció", () => {
    expect(looksOverdue("pendiente", "2027-02-10", "2027-02-11")).toBe(true);
    expect(looksOverdue("pendiente", "2027-02-10", "2027-02-10")).toBe(false);
    expect(looksOverdue("pagada", "2027-02-10", "2027-03-01")).toBe(false);
  });
});
