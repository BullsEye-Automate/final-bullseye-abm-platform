import { describe, expect, it, vi } from "vitest";

// Los módulos de servidor importan el cliente de Supabase: se simula para
// poder probar las funciones puras sin conexión.
vi.mock("@/lib/supabase", () => ({ supabaseAdmin: () => ({}) }));
vi.mock("@/lib/supabase/server", () => ({ supabaseServer: () => ({ auth: { getUser: async () => ({ data: { user: null } }) } }) }));

const { DEFAULT_CONFIG, normalizeConfig } = await import("@/lib/acti/plans");
const { actiAdminRoute, actiClientRoute, isActiRoute } = await import("@/lib/acti/routes");
const { companyKey, demandGroups } = await import("@/lib/acti/demand");
const { paceOf } = await import("@/lib/acti/gremio");

describe("Fase 5 · parámetros", () => {
  it("alta demanda: 3 socios por defecto, con mínimo 2", () => {
    expect(DEFAULT_CONFIG.params.highDemandSocios).toBe(3);
    expect(normalizeConfig({}).params.highDemandSocios).toBe(3);
    expect(normalizeConfig({ params: { highDemandSocios: 1 } }).params.highDemandSocios).toBe(2);
    expect(normalizeConfig({ params: { highDemandSocios: "5" } }).params.highDemandSocios).toBe(5);
  });

  it("una configuración guardada antes de la Fase 5 sigue igual en lo demás", () => {
    const saved = { params: { conversionRate: 0.12, revenueSharePct: 8 } };
    const c = normalizeConfig(saved);
    expect(c.params.conversionRate).toBe(0.12);
    expect(c.params.revenueSharePct).toBe(8);
    expect(c.params.highDemandSocios).toBe(3);
  });
});

describe("Fase 5 · rutas del administrador ACTI", () => {
  it("solo /acti-gremio, sus APIs y la gestión de eventos", () => {
    expect(actiAdminRoute("/acti-gremio")).toBe("allow");
    expect(actiAdminRoute("/acti-gremio/socios/abc")).toBe("allow");
    expect(actiAdminRoute("/api/acti-gremio/resumen")).toBe("allow");
    expect(actiAdminRoute("/api/acti-equipo/eventos")).toBe("allow");
    expect(actiAdminRoute("/api/acti-equipo/eventos/e1")).toBe("allow");
    expect(actiAdminRoute("/api/acti-equipo/members")).toBe("forbid");
    expect(actiAdminRoute("/api/acti-equipo/admins")).toBe("forbid");
    expect(actiAdminRoute("/api/acti/home")).toBe("forbid");
    expect(actiAdminRoute("/acti")).toBe("redirect");
    expect(actiAdminRoute("/acti-equipo")).toBe("redirect");
    expect(actiAdminRoute("/dashboard")).toBe("redirect");
  });

  it("el socio ACTI no entra a /acti-gremio (prefijo parecido)", () => {
    expect(isActiRoute("/acti-gremio")).toBe(false);
    expect(isActiRoute("/api/acti-gremio/resumen")).toBe(false);
    expect(actiClientRoute("/acti-gremio")).toBe("redirect");
    expect(actiClientRoute("/api/acti-gremio/resumen")).toBe("forbid");
  });
});

describe("Fase 5 · alta demanda", () => {
  it("agrupa por dominio o, sin dominio, por nombre, y cuenta socios distintos", () => {
    const g = demandGroups([
      { clientId: "a", domain: "acme.cl", company: "Acme" },
      { clientId: "b", domain: "ACME.cl", company: "Acme S.A." },
      { clientId: "b", domain: "acme.cl", company: "Acme" },          // mismo socio: no suma
      { clientId: "c", domain: null, company: "Banco Sur" },
      { clientId: "d", domain: null, company: "Banco Sur" },
    ]);
    expect(g.get(companyKey("acme.cl", "Acme"))?.size).toBe(2);
    expect(g.get(companyKey(null, "Banco Sur"))?.size).toBe(2);
  });
});

describe("Fase 5 · ritmo contra la garantía", () => {
  it("al día, en riesgo o atrasado según lo esperado a la fecha", () => {
    expect(paceOf(0, 0, 0.5).onTrack).toBeNull();
    expect(paceOf(10, 5, 0.5)).toEqual({ expected: 5, onTrack: "al_dia" });
    expect(paceOf(10, 4, 0.5).onTrack).toBe("en_riesgo");
    expect(paceOf(10, 3, 0.5).onTrack).toBe("atrasado");
  });
});
