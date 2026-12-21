import { beforeEach, describe, expect, it, vi } from "vitest";

// Casos reales del 21-dic-2026: recomendaciones de un cliente que ya estaban trabajadas
const state = vi.hoisted(() => ({
  snap: { data: null as unknown, error: null as null | { message: string } },
  fichas: [] as { id: string; data: Record<string, unknown> }[],
  wishlist: {} as Record<string, { company_name: string; domain: string | null; status: string }[]>,
}));

vi.mock("@/lib/centroProspeccion/portalLink", () => ({
  loadClientLinks: async () => {
    const clients = [{ id: "agente", name: "Cliente Agente", slug: null }, { id: "padre", name: "Cliente Padre", slug: null }];
    const byFicha = new Map([["cliente-agente", clients[0]], ["padre", clients[1]]]);
    return { clients, fichas: state.fichas, byFicha, fichasByClient: new Map([["agente", state.fichas]]) };
  },
}));
vi.mock("@/lib/centroProspeccion/store", () => ({ readDocs: async () => [] }));
vi.mock("@/lib/wishlist", () => ({ getClientIcpText: async () => "" }));

import { auditCompany, loadAuditContext } from "@/lib/centroProspeccion/recoAudit";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db: any = {
  from: (table: string) => {
    let client = "";
    const q = {
      select: () => q,
      eq: (k: string, v: string) => { if (k === "client_id") client = v; return q; },
      range: async () => ({ data: table === "client_wishlist" ? state.wishlist[client] ?? [] : [], error: null }),
      maybeSingle: async () => (client === "agente" ? state.snap : { data: null, error: null }),
    };
    return q;
  },
};
const load = () => loadAuditContext(db, "agente");

beforeEach(() => {
  state.snap = { data: { companies: [], others: [] }, error: null };
  state.fichas = [{ id: "cliente-agente", data: {} }];
  state.wishlist = {};
});

describe("revisión de recomendaciones", () => {
  it("bloquea por dominio aunque el nombre en HubSpot sea la razón social", async () => {
    state.snap.data = { companies: [{ n: "SOCIEDAD COMERCIALIZADORA DE REPUESTOS", dom: "autoplanet.cl" }] };
    expect(auditCompany(await load(), "Autoplanet Chile", "autoplanet.cl").level).toBe("block");
  });
  it("bloquea las que son del cliente pero quedan fuera del informe de Pulso", async () => {
    state.snap.data = { companies: [], others: [{ n: "ACME AUTOS", dom: "acmeautos.com" }] };
    expect(auditCompany(await load(), "Acme Autos", "acmeautos.com").level).toBe("block");
  });
  it("nota: mismo nombre escrito junto o separado", async () => {
    state.snap.data = { companies: [{ n: "Nuevosur" }] };
    expect(auditCompany(await load(), "Aguas Nuevo Sur", "nuevosur.cl").level).toBe("note");
  });
  it("nota, no bloqueo: marca del mismo grupo", async () => {
    state.snap.data = { companies: [{ n: "Cencosud", dom: "cencosud.com" }, { n: "Preunic", dom: "preunic.cl" }] };
    const ctx = await load();
    const easy = auditCompany(ctx, "Easy", "easy.cl");
    expect(easy.level).toBe("note");
    expect(easy.reasons[0]).toContain("Mismo grupo que «Cencosud»");
    expect(auditCompany(ctx, "Empresas SB", "empresassb.cl").level).toBe("note");
  });
  it("no confunde nombres parecidos a una marca de grupo", async () => {
    state.snap.data = { companies: [{ n: "Cencosud", dom: "cencosud.com" }, { n: "Aguas Andinas", dom: "aguasandinas.cl" }] };
    const ctx = await load();
    expect(auditCompany(ctx, "Easywood", "easywood.cl").level).toBe("ok");
    expect(auditCompany(ctx, "Kayser Chile", "kaysershop.com").level).toBe("ok");
    expect(auditCompany(ctx, "Aguas Nuevo Sur", "nuevosur.cl").level).toBe("ok");
  });
  it("cliente relacionado: deja nota y solo si la ficha lo declara", async () => {
    state.wishlist = { padre: [{ company_name: "Acme Moda", domain: "acmemoda.com", status: "new" }] };
    expect(auditCompany(await load(), "Acme Moda", "acmemoda.com").level).toBe("ok");
    state.fichas = [{ id: "cliente-agente", data: { clientesRelacionados: "padre" } }];
    const r = auditCompany(await load(), "Acme Moda", "acmemoda.com");
    expect(r.level).toBe("note");
    expect(r.reasons[0]).toContain("cliente relacionado");
  });
  it("si no se puede leer lo ya trabajado, falla en vez de dar todo por nuevo", async () => {
    state.snap = { data: null, error: { message: "timeout" } };
    await expect(load()).rejects.toThrow("timeout");
  });
});
