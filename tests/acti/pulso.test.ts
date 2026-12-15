import { describe, expect, it } from "vitest";
import { pulsoAllowedSlugs, sanitizePulsoDataset } from "@/lib/acti/pulso";
import { DEFAULT_CONFIG } from "@/lib/acti/plans";
const DEFAULT_PLANS = DEFAULT_CONFIG.plans;
import type { RadarDataset } from "@/lib/radarAbm/types";

const ds = {
  client: {
    name: "Socio", universe: 2, sdrs: [], pipeline: false, deep: false, deals: [],
    companies: [],
    contacts: [
      { id: 1, co: 10, n: "Ana Pérez", cargo: "Gerente TI", area: "", sen: "", sdr: "", st: "", ps: "", note: "llamar el lunes" },
      { id: 2, co: 10, n: "Juan Soto", cargo: "", area: "", sen: "", sdr: "", st: "", ps: "" },
      { id: 3, co: 11, n: "Rosa Díaz", cargo: "CFO", area: "", sen: "", sdr: "", st: "", ps: "" },
    ],
    meetings: [{ id: 99, ct: 3, ctn: "Rosa Díaz" }],
  },
  generated: "2026-12-14", period: ["2026-07-01", "2026-12-14"], source: "hubspot",
  warnings: ["interno"], mapping: [{ label: "x", property: "y" }],
} as unknown as RadarDataset;

describe("ACTI · Pulso ABM por plan", () => {
  it("vistas del plan en el orden del informe, sin vistas internas", () => {
    expect(pulsoAllowedSlugs(DEFAULT_PLANS.freemium.pulsoViews)).toEqual([]);
    expect(pulsoAllowedSlugs(DEFAULT_PLANS.conecta.pulsoViews)).toEqual(["vision-ejecutiva", "reuniones"]);
    expect(pulsoAllowedSlugs(DEFAULT_PLANS.crece.pulsoViews)).toEqual(["vision-ejecutiva", "avance-cuentas", "reuniones", "feedback-manual", "peitho", "icp-proyecto"]);
    expect(pulsoAllowedSlugs(DEFAULT_PLANS.acelera.pulsoViews)).toHaveLength(8);
    expect(pulsoAllowedSlugs(["tablas-maestras", "inteligencia", "reuniones"])).toEqual(["reuniones"]);
  });

  it("sin Pulso completo: contactos sin reunión por cargo, sin notas ni avisos internos", () => {
    const out = sanitizePulsoDataset(ds, false);
    expect(out.warnings).toBeUndefined();
    expect(out.mapping).toBeUndefined();
    expect(out.client.contacts.map((c) => c.n)).toEqual(["Gerente TI", "Contacto", "Rosa Díaz"]);
    expect(out.client.contacts.every((c) => !("note" in c))).toBe(true);
    expect(out.client.meetings[0].ctn).toBe("Rosa Díaz");
  });

  it("con Pulso completo (Acelera): nombres de todos los contactos", () => {
    const out = sanitizePulsoDataset(ds, true);
    expect(out.client.contacts.map((c) => c.n)).toEqual(["Ana Pérez", "Juan Soto", "Rosa Díaz"]);
    expect(out.client.contacts[0]).not.toHaveProperty("note");
  });
});
