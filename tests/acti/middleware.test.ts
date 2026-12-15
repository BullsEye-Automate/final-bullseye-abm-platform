import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// No regresión del middleware: un usuario interno, un cliente normal del
// portal y un anónimo siguen exactamente igual; el socio ACTI va a /acti.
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

const internal = { id: "u1", email: "equipo@bullseye-abm.com", app_metadata: {} };
const client = { id: "u2", email: "cliente@x.com", app_metadata: { role: "client", client_id: "c1" } };
const actiClient = { id: "u3", email: "socio@x.com", app_metadata: { role: "client", client_id: "c2", acti: true } };
const actiAdmin = { id: "u4", email: "admin@acti.cl", app_metadata: { role: "acti_admin" } };

describe("middleware", () => {
  beforeEach(() => { currentUser = null; });

  it("anónimo: login para páginas, 401 para APIs, públicas abiertas", async () => {
    expect(await hit("/dashboard")).toEqual({ status: 307, location: "/login" });
    expect((await hit("/api/companies")).status).toBe(401);
    expect((await hit("/acti")).location).toBe("/login");
    expect((await hit("/encuesta/abc")).status).toBe(200);
  });

  it("anónimo: /chat, /chat-v2 y sus APIs ya no son públicas", async () => {
    expect(await hit("/chat")).toEqual({ status: 307, location: "/login" });
    expect(await hit("/chat-v2")).toEqual({ status: 307, location: "/login" });
    for (const api of ["/api/agente-contenido", "/api/agente-contenido-v2", "/api/hubspot/contact-search",
      "/api/hubspot/contact-meetings", "/api/allo/contact-calls", "/api/training/segments", "/api/clients", "/api/admin/debug-ai-usage"]) {
      expect((await hit(api, "POST")).status).toBe(401);
      expect((await hit(api)).status).toBe(401);
    }
  });

  it("equipo interno: /chat y el agente siguen funcionando", async () => {
    currentUser = internal;
    expect((await hit("/chat")).status).toBe(200);
    expect((await hit("/chat-v2")).status).toBe(200);
    expect((await hit("/api/agente-contenido", "POST")).status).toBe(200);
    expect((await hit("/api/clients")).status).toBe(200);
  });

  it("cliente del portal: no entra al agente", async () => {
    currentUser = client;
    expect(await hit("/chat")).toEqual({ status: 307, location: "/portal" });
    expect((await hit("/api/agente-contenido-v2", "POST")).status).toBe(403);
  });

  it("equipo interno: igual que hoy, y puede abrir la vista interna de ACTI", async () => {
    currentUser = internal;
    expect((await hit("/dashboard")).status).toBe(200);
    expect((await hit("/clientes")).status).toBe(200);
    expect((await hit("/api/clients/abc/config")).status).toBe(200);
    expect(await hit("/portal")).toEqual({ status: 307, location: "/empresas" });
    expect((await hit("/acti-equipo")).status).toBe(200);
  });

  it("cliente normal del portal: igual que hoy", async () => {
    currentUser = client;
    expect((await hit("/portal")).status).toBe(200);
    expect((await hit("/portal/radar")).status).toBe(200);
    expect((await hit("/api/portal/radar")).status).toBe(200);
    expect(await hit("/dashboard")).toEqual({ status: 307, location: "/portal" });
    expect((await hit("/api/companies")).status).toBe(403);
    expect(await hit("/acti")).toEqual({ status: 307, location: "/portal" });
    expect((await hit("/api/acti/home")).status).toBe(403);
  });

  it("socio ACTI: solo /acti", async () => {
    currentUser = actiClient;
    expect((await hit("/acti")).status).toBe(200);
    expect((await hit("/api/acti/home")).status).toBe(200);
    expect(await hit("/portal")).toEqual({ status: 307, location: "/acti" });
    expect(await hit("/dashboard")).toEqual({ status: 307, location: "/acti" });
    expect((await hit("/api/portal/radar")).status).toBe(403);
    expect((await hit("/api/acti-equipo/members")).status).toBe(403);
  });

  it("socio ACTI y cliente normal: no entran a la vista del administrador ACTI", async () => {
    currentUser = actiClient;
    expect(await hit("/acti-gremio")).toEqual({ status: 307, location: "/acti" });
    expect((await hit("/api/acti-gremio/resumen")).status).toBe(403);
    expect((await hit("/api/acti-equipo/eventos")).status).toBe(403);
    currentUser = client;
    expect(await hit("/acti-gremio")).toEqual({ status: 307, location: "/portal" });
    expect((await hit("/api/acti-gremio/resumen")).status).toBe(403);
  });

  it("administrador ACTI: solo /acti-gremio, sus APIs y eventos", async () => {
    currentUser = actiAdmin;
    expect((await hit("/acti-gremio")).status).toBe(200);
    expect((await hit("/acti-gremio/socios/c2")).status).toBe(200);
    expect((await hit("/api/acti-gremio/resumen")).status).toBe(200);
    expect((await hit("/api/acti-equipo/eventos")).status).toBe(200);
    expect((await hit("/api/acti-equipo/eventos/e1", "POST")).status).toBe(200);
    for (const page of ["/dashboard", "/acti", "/portal", "/acti-equipo", "/clientes"]) {
      expect(await hit(page)).toEqual({ status: 307, location: "/acti-gremio" });
    }
    for (const api of ["/api/acti-equipo/members", "/api/acti-equipo/config", "/api/acti/home", "/api/portal/radar", "/api/clients", "/api/companies"]) {
      expect((await hit(api)).status).toBe(403);
    }
  });
});
