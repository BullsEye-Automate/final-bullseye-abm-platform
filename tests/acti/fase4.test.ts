import { describe, expect, it, vi } from "vitest";
import { buildSlots, chileTime, freeSlots } from "@/lib/acti/eventSlots";

vi.mock("@/lib/mailer", () => ({ sendMail: async () => ({ id: "x" }) }));
const { sanitizeEvent, ActiEventError } = await import("@/lib/acti/events");

describe("horarios de la ronda de negocios", () => {
  it("bloques consecutivos sin pasarse del término", () => {
    const s = buildSlots("2026-12-15T13:00:00Z", "2026-12-15T14:10:00Z", 20);
    expect(s).toHaveLength(3);
    expect(s[0]).toEqual({ starts_at: "2026-12-15T13:00:00.000Z", ends_at: "2026-12-15T13:20:00.000Z" });
    expect(s[2].ends_at).toBe("2026-12-15T14:00:00.000Z");
  });
  it("datos inválidos no generan horarios", () => {
    expect(buildSlots("2026-12-15T14:00:00Z", "2026-12-15T13:00:00Z", 20)).toEqual([]);
    expect(buildSlots("x", "2026-12-15T13:00:00Z", 20)).toEqual([]);
    expect(buildSlots("2026-12-15T13:00:00Z", "2026-12-15T14:00:00Z", 2)).toEqual([]);
  });
  it("tope de 96 bloques", () => {
    expect(buildSlots("2026-12-15T00:00:00Z", "2026-12-20T00:00:00Z", 5)).toHaveLength(96);
  });
  it("solo horarios futuros en que ambos están libres", () => {
    const slots = [
      { id: "a", starts_at: "2026-12-15T13:00:00Z", ends_at: "x", label: null },
      { id: "b", starts_at: "2026-12-15T13:20:00Z", ends_at: "x", label: null },
      { id: "c", starts_at: "2026-12-15T13:40:00Z", ends_at: "x", label: null },
      { id: "d", starts_at: "2026-12-14T13:40:00Z", ends_at: "x", label: null },
    ];
    expect(freeSlots(slots, new Set(["a"]), new Set(["c"]), "2026-12-15T00:00:00Z").map((s) => s.id)).toEqual(["b"]);
  });
  it("hora de Chile", () => {
    expect(chileTime("2026-12-15T13:00:00Z")).toBe("10:00");
  });
});

describe("carga de eventos", () => {
  it("valida título, fechas y normaliza", () => {
    const e = sanitizeEvent({ title: "  Encuentro TI  ", starts_at: "2026-12-15T13:00:00Z", modality: "otro", capacity: "40", has_matchmaking: true, status: "publicado" });
    expect(e.title).toBe("Encuentro TI");
    expect(e.modality).toBe("presencial");
    expect(e.capacity).toBe(40);
    expect(e.has_matchmaking).toBe(true);
    expect(e.registration_open).toBe(true);
    expect(() => sanitizeEvent({ starts_at: "2026-12-15T13:00:00Z" })).toThrow(ActiEventError);
    expect(() => sanitizeEvent({ title: "X" })).toThrow(/inicio/);
    expect(() => sanitizeEvent({ title: "X", starts_at: "2026-12-15T13:00:00Z", ends_at: "2026-12-15T12:00:00Z" })).toThrow(/término/);
  });
});
