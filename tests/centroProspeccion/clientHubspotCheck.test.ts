import { beforeEach, describe, expect, it, vi } from "vitest";

const st = vi.hoisted(() => ({ source: "client", rows: [] as unknown[], fail: false, calls: 0 }));
vi.mock("@/lib/supabase", () => ({ supabaseAdmin: () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { hubspot_source: st.source }, error: null }) }) }) }) }) }));
vi.mock("@/lib/radarAbm/server/store", () => ({ hubspotTokenFor: async () => "t" }));
vi.mock("@/lib/radarAbm/server/hubspot", () => ({ searchAll: async () => { st.calls++; if (st.fail) throw new Error("429"); return st.rows; } }));

import { checkClientHubspot } from "@/lib/centroProspeccion/clientHubspotCheck";

const row = (domain: string, p: Record<string, string> = {}) => ({ id: domain, properties: { name: domain, domain, ...p } });
beforeEach(() => Object.assign(st, { source: "client", rows: [], fail: false, calls: 0 }));

describe("checkClientHubspot", () => {
  it("cliente u oportunidad bloquea; el resto deja nota con la última actividad", async () => {
    st.rows = [row("acmeautos.com", { lifecyclestage: "customer" }), row("acmepagos.com", { lifecyclestage: "lead", notes_last_contacted: "2026-04-10T12:00:00Z" })];
    const r = await checkClientHubspot("x", ["acmeautos.com", "https://www.acmepagos.com/", "nueva.cl"]);
    expect(r!.hits.get("acmeautos.com")!.level).toBe("block");
    expect(r!.hits.get("acmepagos.com")).toEqual({ level: "note", reason: "Ya existe en el HubSpot del cliente: «acmepagos.com» (último contacto 2026-04-10)" });
    expect(r!.hits.has("nueva.cl")).toBe(false);
  });
  it("con duplicados manda la que bloquea", async () => {
    st.rows = [row("a.cl", { lifecyclestage: "customer" }), row("a.cl", { lifecyclestage: "lead" })];
    expect((await checkClientHubspot("x", ["a.cl"]))!.hits.get("a.cl")!.level).toBe("block");
  });
  it("si HubSpot falla informa el error (la empresa queda con nota, no como nueva)", async () => {
    st.fail = true;
    expect((await checkClientHubspot("x", ["a.cl"]))!.error).toBe("429");
  });
  it("no consulta si el cliente se trabaja en el HubSpot de BullsEye", async () => {
    st.source = "bullseye";
    expect(await checkClientHubspot("x", ["a.cl"])).toBeNull();
    expect(st.calls).toBe(0);
  });
});
