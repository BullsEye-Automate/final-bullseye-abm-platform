import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// Contratos (BETA): los portales de clientes y ACTI no llegan a /contratos
// ni a /api/contratos bajo ninguna ruta; el equipo interno sí.
let currentUser: Record<string, unknown> | null = null;
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({ auth: { getUser: async () => ({ data: { user: currentUser }, error: null }) } }),
}));
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
const { middleware } = await import("@/middleware");

async function hit(path: string, method = "GET") {
  const res = await middleware(new NextRequest(new URL(path, "https://portal.bullseye-abm.com"), { method }));
  const location = res.headers.get("location");
  return { status: res.status, location: location ? new URL(location).pathname : null };
}

const PAGES = ["/contratos", "/contratos/abc", "/contratos/nuevo", "/contratos/abc/editar"];
const APIS = ["/api/contratos", "/api/contratos/abc", "/api/contratos?check=1"];

describe("middleware · contratos", () => {
  beforeEach(() => { currentUser = null; });
  it("anónimo: login / 401", async () => {
    for (const p of PAGES) expect((await hit(p)).location).toBe("/login");
    for (const a of APIS) expect((await hit(a)).status).toBe(401);
  });
  it("cliente del portal: nunca entra", async () => {
    currentUser = { id: "c", email: "c@x.com", app_metadata: { role: "client", client_id: "c1" } };
    for (const p of PAGES) expect(await hit(p)).toEqual({ status: 307, location: "/portal" });
    for (const a of APIS) { expect((await hit(a)).status).toBe(403); expect((await hit(a, "PATCH")).status).toBe(403); }
  });
  it("socio y administrador ACTI: nunca entran", async () => {
    currentUser = { id: "s", email: "s@x.com", app_metadata: { role: "client", client_id: "c2", acti: true } };
    for (const p of PAGES) expect((await hit(p)).location).toBe("/acti");
    for (const a of APIS) expect((await hit(a)).status).toBe(403);
    currentUser = { id: "a", email: "a@acti.cl", app_metadata: { role: "acti_admin" } };
    for (const p of PAGES) expect((await hit(p)).location).toBe("/acti-gremio");
    for (const a of APIS) expect((await hit(a)).status).toBe(403);
  });
  it("equipo interno: pasa (la API valida además sesión, flag y editores)", async () => {
    currentUser = { id: "i", email: "equipo@bullseye-abm.com", app_metadata: {} };
    for (const p of PAGES) expect((await hit(p)).status).toBe(200);
  });
});
