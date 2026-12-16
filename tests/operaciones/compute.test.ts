import { describe, expect, it } from "vitest";
import { buildDashboard, periodLabel, periodOf, periodProgress, shiftPeriod, validPeriodKey, canalOf, estadoOf, metaNum, parseAssignments, parseDmy, parseMeetings, recomendaciones, resultadoOf, sdrRecomendaciones, sdrView, summarySentence } from "@/lib/operaciones/compute";
import { canonClient, newUnmatched, PeopleRegistry, personKey } from "@/lib/operaciones/normalize";

const HEAD = ["Cliente", "Origen", "ID Cliente", "Responsable de la reunión", "Empresa", "Contacto", "Fecha de agendamiento", "Fecha de la reunión", "Hora ", "País", "Realizado", "Propuesta/Oportunidad"];
const row = (cli: string, sdr: string, fR: string, real: string, prop = "", origen = "Llamado SDR") =>
  [cli, origen, "", sdr, "Empresa X", "Persona", fR, fR, "10:00", "Chile", real, prop];

describe("normalización", () => {
  it("clientes", () => {
    expect(canonClient("CCCH (2da fila)")).toBe("CChC");
    expect(canonClient("otic-cchc")).toBe("CChC");
    expect(canonClient("CChC - Valle")).toBe("CChC – Valle");
    expect(canonClient("Nisum Colombia ")).toBe("Nisum Colombia");
    expect(canonClient("Umine 2.0")).toBe("Umine Agente");
    expect(canonClient("umine-agente")).toBe("Umine Agente");
    expect(canonClient("sr-consultores")).toBe("SR Soluciones Digitales");
    expect(canonClient("KI")).toBe("KI Technologies");
    const um = newUnmatched();
    expect(canonClient("Webfleet", um)).toBe("Webfleet");
    expect([...um.clients.keys()]).toEqual(["Webfleet"]);
  });
  it("personas", () => {
    expect(personKey("María de los Ángeles Pérez")).toBe(personKey("Ángeles"));
    expect(personKey("Cote (María José)")).toBe(personKey("María José Espinoza"));
    expect(personKey("Jaqueline Fuentes")).toBe(personKey("Jacqueline"));
    expect(personKey("Consu")).toBe("consuelo");
    expect(personKey("Ivo Navarro")).not.toBe(personKey("Iván"));
    const p = new PeopleRegistry();
    expect(p.name(p.see("Pamela Aveal"))).toBe("Pamela Alveal");
    expect(p.name(p.see("David Steven"))).toBe("David Stevens");
    p.see("Ivo"); p.see("Ivo Navarro");
    expect(p.name("ivo")).toBe("Ivo Navarro");
  });
});

describe("clasificaciones", () => {
  it("fechas, estados, resultados y canales", () => {
    expect(parseDmy("17/2/2023")).toBeNull();
    expect(parseDmy("9/12/2026")).toBe("2026-12-09");
    expect(parseDmy("31/2/2026")).toBeNull();
    expect(estadoOf("Si")).toBe("realizada");
    expect(estadoOf("No")).toBe("noshow");
    expect(estadoOf("Reagendar")).toBe("reagendar");
    expect(estadoOf("")).toBe("pendiente");
    expect(resultadoOf("Licitación")).toBe("oportunidad");
    expect(resultadoOf("Demo")).toBe("oportunidad");
    expect(resultadoOf("Cierre perdido")).toBe("nocalifica");
    expect(resultadoOf("Feedback pendiente")).toBe("sin");
    expect(resultadoOf("Algo raro")).toBe("otro");
    expect(canalOf("Llamado SDR")).toBe("Llamada");
    expect(canalOf("SDR")).toBe("SDR (sin canal)");
    expect(canalOf("LKD")).toBe("LinkedIn");
    expect(canalOf("Web")).toBe("Inbound / otros");
    expect(metaNum("(3)")).toBe(0);
    expect(metaNum("-")).toBe(0);
    expect(metaNum("12")).toBe(12);
  });
});

describe("Asignación", () => {
  it("deduce el año y suma por SDR", () => {
    const vals = [
      ["Total", "", "", "5"],
      ["Mes", "Cliente", "me pued", "Cote (María José)", "Ángeles", "Total meta interna", "Meta cliente"],
      ["Noviembre", "Simplex", "11", "5", "(2)", "5", "10"],
      ["Diciembre", "Simplex", "12", "6", "4", "10", "10"],
      ["Enero", "CCCH", "1", "-", "3", "3", "5"],
    ];
    const p = new PeopleRegistry();
    const a = parseAssignments(vals, p, newUnmatched());
    expect(a.map((x) => x.month)).toEqual(["2026-11", "2026-12", "2027-01"]);
    expect(a[0].sdr).toEqual({ mariajose: 5 });
    expect(a[1].sdr).toEqual({ mariajose: 6, angeles: 4 });
    expect(a[2].cliente).toBe("CChC");
  });
});

describe("tablero", () => {
  const vals = [
    HEAD,
    // octubre–noviembre: asistencia 3/4 = 75%
    row("Simplex", "Ivo", "5/10/2026", "Si"), row("Simplex", "Ivo", "6/10/2026", "No"),
    row("Simplex", "Ivo", "5/11/2026", "Si"), row("Simplex", "Ivo", "6/11/2026", "Si"),
    row("Simplex", "Ivo", "2/12/2026", "Si", "Si"), row("Simplex", "Ivo", "3/12/2026", "Si", ""),
    row("Simplex", "Ivo", "10/12/2026", ""), row("Simplex", "Ivo", "20/12/2026", "Pendiente"),
    row("Vigatec", "Ivo", "4/12/2026", "Reagendar", "", "WhatsApp"),
    row("", "Ivo", "4/12/2026", "Si"), row("Simplex", "Ivo", "4/12/2020", "Si"),
  ];
  const asg = [
    ["Mes", "Cliente", "n", "Ivo", "Total meta interna", "Meta cliente"],
    ["Octubre", "Simplex", "10", "4", "4", "4"],
    ["Noviembre", "Simplex", "11", "4", "4", "4"],
    ["Diciembre", "Simplex", "12", "5", "5", "5"],
    ["Diciembre", "Vigatec", "12", "2", "2", "2"],
  ];
  const people = new PeopleRegistry();
  const um = newUnmatched();
  const { meetings, discarded } = parseMeetings(vals, people, um);
  const assignments = parseAssignments(asg, people, um);
  const d = buildDashboard({ month: "2026-12", today: "2026-12-15", meetings, assignments, people, allo: {
    total: { dials: 100, connected: 14, conversations: 9, avgConvSec: 20 }, weekly: [],
    byClient: { Vigatec: { dials: 50, connected: 5, conversations: 2, avgConvSec: null } },
    people: [{ name: "Ivo Navarro", calls: 80, over1: 6, talkSec: 900 }], errors: [] }, plans: [
      { semana: "2026-12-07", email: "gcondori@bullseye-abm.com", clienteId: "simplex", meta: 30, estado: "entregada", empresas: 30, contactos: 136, avance: 0, contactosAvance: 0, motivo: "" },
      { semana: "2026-12-07", email: "jnazar@bullseye-abm.com", clienteId: "vigatec", meta: 10, estado: "sin_gestion", empresas: 0, contactos: 0, avance: 0, contactosAvance: 0, motivo: "Falta aprobación del cliente" },
      { semana: "2026-12-14", email: "jnazar@bullseye-abm.com", clienteId: "umine-agente", meta: 20, estado: "planificada", empresas: 0, contactos: 0, avance: 5, contactosAvance: 12, motivo: "" },
    ], prospectoras: { "gcondori@bullseye-abm.com": "Gia Condori" } });

  it("descarta filas sin cliente o con año inválido", () => expect(discarded).toBe(2));
  it("KPIs del mes", () => {
    const k = d.kpis;
    expect(k.realizadas).toBe(2);
    expect(k.pendientes).toBe(2);
    expect(k.metaCliente).toBe(7);
    expect(d.teamRate).toBeCloseTo(0.75);
    expect(k.proyeccion).toBe(Math.round(2 + 2 * 0.75));
    expect(k.asistencia).toBeCloseTo(2 / 3);
    expect(k.pctResultado).toBeCloseTo(0.5);
    expect(k.tasaOportunidad).toBe(1);
    expect(k.pasadasSinEstado).toBe(1);
    expect(k.sdrConMeta).toBe(1);
    expect(k.llamadasPorRealizada).toBe(50);
  });
  it("clientes", () => {
    const v = d.clients.find((c) => c.cliente === "Vigatec")!;
    expect(v.estado).toBe("En riesgo");
    expect(v.llamadas).toBe(50);
    expect(v.llamadasPorRealizada).toBeNull();
    const s = d.clients.find((c) => c.cliente === "Simplex")!;
    expect(s.cumplAnterior).toBe(0.5);
    expect(s.fuga).toBe(true); // oct 1/4 y nov 2/4
  });
  it("SDR", () => {
    expect(d.sdrs[0].nombre).toBe("Ivo Navarro");
    expect(d.sdrs[0].meta).toBe(7);
    expect(d.sdrs[0].llamadas).toBe(80);
  });
  it("prospección", () => {
    const p = d.prospeccion!;
    expect(p.cerradas.meta).toBe(40);
    expect(p.cerradas.empresas).toBe(30);
    expect(p.cerradas.sinAprobacion).toBe(1);
    expect(p.enCurso?.empresas).toBe(5);
    expect(p.byClient.find((c) => c.cliente === "Vigatec")?.motivos).toEqual(["Falta aprobación del cliente"]);
  });
  it("frase resumen", () => {
    expect(summarySentence(d, () => "15 de diciembre")).toContain("Al 15 de diciembre van 2 reuniones realizadas de 7 comprometidas (29%)");
  });
  it("recomendaciones y alertas", () => {
    const r = recomendaciones(d);
    const t = r.map((x) => x.titulo).join(" | ");
    expect(t).toContain("1 reuniones ya pasaron y siguen sin estado");
    expect(r.find((x) => x.area === "Clientes" && x.titulo.includes("dos meses"))?.detalle).toContain("Simplex");
    expect(r.find((x) => x.area === "Prospección" && x.titulo.includes("aprobación"))?.detalle).toContain("Vigatec");
    // Propuesta/Oportunidad no se considera (decisión de Ingri)
    expect(r.some((x) => /resultado|oportunidad/i.test(x.titulo + x.detalle + x.accion))).toBe(false);
    // al hacer clic se ve el detalle: qué reuniones y qué clientes
    const sinEstado = r.find((x) => x.titulo.includes("sin estado"))!;
    expect(sinEstado.tabla?.cols).toEqual(["Fecha de la reunión", "Cliente", "SDR", "Empresa"]);
    expect(sinEstado.tabla?.rows).toHaveLength(1);
    expect(sinEstado.tabla?.rows[0][2]).toBe(d.porActualizar[0].sdr);
    expect(r.find((x) => x.titulo.includes("dos meses"))?.tabla?.rows.map((x) => x[0])).toContain("Simplex");
    // las urgentes primero
    expect(r[0].nivel).toBe("alta");
  });
  it("vista por SDR", () => {
    const v = sdrView(d, "ivo")!;
    expect(v.sdr.nombre).toBe("Ivo Navarro");
    expect(v.detail.porCliente.map((c) => [c.cliente, c.meta, c.realizadas])).toEqual([["Simplex", 5, 2], ["Vigatec", 2, 0]]);
    expect(v.detail.porActualizar).toEqual([{ fecha: "2026-12-10", cliente: "Simplex", empresa: "Empresa X" }]);
    expect(v.detail.proximas.map((m) => m.fecha)).toEqual(["2026-12-20"]);
    expect(v.detail.evolucion.map((e) => [e.month, e.realizadas, e.meta])).toEqual([["2026-10", 1, 4], ["2026-11", 2, 4], ["2026-12", 2, 7]]);
    expect(sdrView(d, "nadie")).toBeNull();
    const r = sdrRecomendaciones(v);
    expect(r[0].titulo).toContain("Tienes 1 reunión que ya pasó sin estado");
    expect(r.some((x) => x.area === "Meta" && x.detalle.includes("Vigatec"))).toBe(true);
  });
  it("trimestre: suma meses, meta y compara con el trimestre anterior", () => {
    const q = buildDashboard({ month: "2026-T4", today: "2026-12-15", meetings, assignments, people, allo: null, plans: null, prospectoras: {} });
    expect(q.period.months).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(q.isCurrent).toBe(true);
    expect(q.kpis.realizadas).toBe(5);
    expect(q.kpis.metaCliente).toBe(15);
    expect(q.kpis.sdrMeses).toBe(3);
    expect(q.kpis.realizadasPorSdr).toBeCloseTo(5 / 3);
    expect(q.kpis.prevKey).toBe("2026-T3");
    expect(q.kpis.prevCutoff).toBe("2026-09-15");
    expect(q.teamRate).toBeCloseTo(0.75);
    expect(q.clients.find((c) => c.cliente === "Simplex")?.meta).toBe(13);
    expect(recomendaciones(q).some((x) => x.titulo.includes("dos meses"))).toBe(false);
  });
});

describe("período", () => {
  it("claves, desplazamiento y etiquetas", () => {
    expect(periodOf("2026-T1")!.months).toEqual(["2026-01", "2026-02", "2026-03"]);
    expect(periodOf("2026")!.months).toHaveLength(12);
    expect(periodOf("2026-13")).toBeNull();
    expect(shiftPeriod(periodOf("2026-T1")!, -1).key).toBe("2025-T4");
    expect(shiftPeriod(periodOf("2026-01")!, -1).key).toBe("2025-12");
    expect(periodLabel(periodOf("2026-T4")!)).toBe("4.º trimestre 2026 (oct–dic)");
    expect(validPeriodKey("2027-T1", "2026-12")).toBe("2026-12");
    expect(validPeriodKey("2025-T4", "2026-12")).toBe("2026-12");
    expect(validPeriodKey("2026-T4", "2026-12")).toBe("2026-T4");
    expect(periodProgress(periodOf("2026-12")!, "2026-12-31")).toBe(1);
    expect(periodProgress(periodOf("2026-T4")!, "2026-10-01")).toBeCloseTo(1 / 92);
  });
});
