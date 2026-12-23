import { describe, expect, it } from "vitest";
import { buildReport360, prevBusinessDay, scheduleCutoff, CAP_SDR } from "@/lib/reporte360/compute";
import type { CallDay, Meeting, Sdr } from "@/lib/celulasSdr/types";

const sdr = (key: string, name: string, leaderKey: string | null, active: boolean | null = true): Sdr => ({
  key, name, short: name.split(" ")[0], initials: "", group: leaderKey ? "cell" : "none", leaderKey, active, color: "",
});
const mt = (sdrKey: string, client: string, sd: string, md: string, st: Meeting["st"], company = "Empresa"): Meeting => ({
  sdr: sdrKey, client, country: "Chile", sd, md, st, opp: "", origin: "Llamada", company,
});

function fixture() {
  const sdrs = [sdr("ana", "Ana Pérez", "nicolle"), sdr("beto", "Beto Soto", "nicolle"), sdr("brisa", "Brisa Ex", "nicolle", false), sdr("nicolle", "Nicolle Nazar", null)];
  const leaders = [{ key: "nicolle", name: "Nicolle", short: "Nicolle", color: "" }];
  const clients = [{ id: "c1", name: "Cliente Uno" }, { id: "c2", name: "Cliente Dos" }];
  const goals = [
    { month: "2026-12", sdr: "ana", client: "c1", goal: 6 },
    { month: "2026-12", sdr: "beto", client: "c1", goal: 4 },
    { month: "2026-12", sdr: "brisa", client: "c1", goal: 2 },
    { month: "2026-12", sdr: "beto", client: "c2", goal: 2 },
  ];
  const meetings: Meeting[] = [];
  // Historia: 10 agendadas en nov por c1, 8 realizadas y 2 no-show
  for (let i = 0; i < 10; i++) meetings.push(mt("ana", "c1", "2026-11-05", "2026-11-12", i < 8 ? "held" : "noshow"));
  // Mes en curso: c1 3 realizadas y 1 pendiente; c2 meta cubierta
  meetings.push(mt("ana", "c1", "2026-12-02", "2026-12-04", "held"), mt("ana", "c1", "2026-12-02", "2026-12-05", "held"), mt("beto", "c1", "2026-12-03", "2026-12-09", "held"));
  meetings.push(mt("ana", "c1", "2026-12-15", "2026-12-16", "pending", "Hoy SA"));
  meetings.push(mt("beto", "c2", "2026-12-01", "2026-12-03", "held"), mt("beto", "c2", "2026-12-01", "2026-12-04", "held"));
  meetings.push(mt("beto", "c1", "2026-12-01", "2026-12-10", "pending", "Pasada SA"));
  const calls: CallDay[] = [
    { d: "2026-11-10", s: "ana", c: "c1", k: "CL", calls: 400, contacted: 40 },
    { d: "2026-12-15", s: "ana", c: "c1", k: "CL", calls: 30, contacted: 3 },
    { d: "2026-12-15", s: "beto", c: "c2", k: "CL", calls: 12, contacted: 1 },
    { d: "2026-12-15", s: "jose pablo alvarez", c: "c1", k: "CL", calls: 99, contacted: 9 },
  ];
  return { sdrs, leaders, clients, goals, meetings, calls };
}

describe("fechas", () => {
  it("día hábil anterior salta fin de semana y feriados", () => {
    expect(prevBusinessDay("2026-12-14")).toBe("2026-12-11");
    expect(prevBusinessDay("2026-12-28")).toBe("2026-12-24");
  });
  it("último día para agendar = último día hábil del mes", () => {
    expect(scheduleCutoff("2026-12")).toBe("2026-12-31");
    expect(scheduleCutoff("2027-01")).toBe("2027-01-29"); // 30 y 31 son fin de semana
    expect(scheduleCutoff("2027-02")).toBe("2027-02-26");
  });
});

describe("buildReport360", () => {
  const f = fixture();
  const r = buildReport360({ today: "2026-12-16", base: f, calls: f.calls, stock: [
    { clientId: "c1", client: "Cliente Uno", diasStock: 6, sinGestion: 120, ritmoDiario: 20, at: "2026-12-11" },
    { clientId: "c2", client: "Cliente Dos", diasStock: null, sinGestion: 0, ritmoDiario: 0, at: "2026-12-11" },
  ] });

  it("la meta del cliente incluye a la SDR que ya no está", () => {
    expect(r.clients.find((c) => c.id === "c1")!.goal).toBe(12);
    expect(r.covered).toEqual(["Cliente Dos"]);
  });

  it("asistencia del cliente y faltantes", () => {
    const c1 = r.clients[0];
    expect(c1.show).toBeCloseTo(0.8);
    expect(c1.held).toBe(3);
    expect(c1.pending).toBe(2);
    expect(c1.expected).toBe(5); // 3 + 2 × 0,8 = 4,6
    expect(c1.missing).toBe(7);
    expect(c1.toSchedule).toBe(9);
    expect(c1.need).toBeGreaterThan(0);
  });

  it("excluye inactivos, líderes y excluidos del detalle por SDR", () => {
    const names = r.cells.flatMap((c) => c.rows.map((x) => x.name));
    expect(names).toContain("Ana Pérez");
    expect(names).not.toContain("Brisa Ex");
    expect(names).not.toContain("Nicolle Nazar");
    expect(r.totals.yesterday).toBe(42); // sin José Pablo
  });

  it("tope de llamadas por SDR", () => {
    for (const c of r.cells) for (const s of c.rows) expect(s.min).toBeLessThanOrEqual(CAP_SDR);
  });

  it("reuniones de hoy y calidad del dato", () => {
    expect(r.todayMeetings.map((m) => m.company)).toEqual(["Hoy SA"]);
    expect(r.quality.pastPending.map((m) => m.company)).toEqual(["Pasada SA"]);
  });

  it("stock descuenta los días hábiles transcurridos desde el viernes", () => {
    const s1 = r.stock.find((s) => s.client === "Cliente Uno")!;
    expect(s1.days).toBe(3); // 6 − (lun, mar, mié)
    expect(s1.level).toBe("bad");
    expect(r.stock.find((s) => s.client === "Cliente Dos")!.level).toBe("none");
    expect(r.alerts.some((a) => a.owner === "Prospección")).toBe(true);
  });

  it("sin la etapa Conversación de Allo no diagnostica por contestación", () => {
    const g = fixture();
    const calls = g.calls.map((c) => ({ ...c, contacted: 0 }));
    const r2 = buildReport360({ today: "2026-12-16", base: g, calls, stock: [] });
    expect(r2.clients.every((c) => c.connectRate === null && c.diag !== "No contestan")).toBe(true);
  });
});

describe("diciembre 2026: días hábiles hasta el 31", () => {
  it("el 22-dic quedan 7 días hábiles (22, 23, 24, 28, 29, 30 y 31)", () => {
    const r = buildReport360({ today: "2026-12-22", base: { sdrs: [], leaders: [], clients: [], goals: [], meetings: [], accounts: [] }, calls: [], stock: [] });
    expect(r.cutoff).toBe("2026-12-31");
    expect(r.daysLeft).toBe(7);
  });
});
