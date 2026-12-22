import { describe, expect, it } from "vitest";
import { extractCommitments, kindOf, mailBody, mailHtml, mailSubject, meetingsToConfirm, nameKey, notStarted, parseWhen, pendingBySdr, phoneKey, receiptRows, worthSending, type CommitCall, type HsActivity } from "@/lib/dashboardSdr/compromisos";

// Textos con el formato real de Allo; personas y empresas inventadas.
const steps = (...items: [string, string, string, string][]) => `# Llamada\n\n## Resultado de la llamada\nCallback acordado.\n\n## Próximos pasos\n${items.map(([a, r, f, c]) => `- **ACCIÓN:** ${a}\n- **RESPONSABLE:** ${r}\n- **FECHA / HORA:** ${f}\n- **CANAL:** ${c}`).join("\n")}\n\n## Score del desempeño del SDR\nPUNTAJE TOTAL: 80/100`;
let k = 0;
const call = (o: Partial<CommitCall>): CommitCall => ({ id: `c${++k}`, date: "2026-12-21T14:37:38Z", duration: 60, result: "ANSWERED", summary: null, phone: "+56911112222", line: "+56220000001", sdr: "Marta Soto", sdrEmail: "marta@x.cl", contact: "Pedro Pérez Lagos", company: "Empresa Uno", ...o });
const TODAY = "2026-12-22";

describe("fecha de la nota", () => {
  const at = (t: string, d = "2026-12-18") => { const w = parseWhen(t, d); return [w.day, w.time]; };
  it("toma un día exacto en cualquiera de los formatos de Allo", () => {
    expect(at("22-12-2026 a las 9:00")).toEqual(["2026-12-22", "09:00"]);
    expect(at("2026-12-28; hora no definida.")).toEqual(["2026-12-28", null]);
    expect(at("Lunes 21 a las 16:00.")).toEqual(["2026-12-21", "16:00"]);
    expect(at("Jueves 7 de enero de 2027, 2:30 p. m.")).toEqual(["2027-01-07", "14:30"]);
    expect(at("7 de enero, 10:00")).toEqual(["2027-01-07", "10:00"]);
    expect(at("Mañana, 2026-12-19; hora no definida")).toEqual(["2026-12-19", null]);
  });
  it("cuenta desde la llamada solo lo literal", () => {
    expect(at("Hoy, después de las 16:00.")).toEqual(["2026-12-18", null]);
    expect(at("En 2 horas.")).toEqual(["2026-12-18", null]);
    expect(at("En 15 o 20 minutos, sin hora exacta definida.")).toEqual(["2026-12-18", null]);
    expect(at("Mañana; no se definió hora.")).toEqual(["2026-12-19", null]);
  });
  it("no supone: lo aproximado queda sin fecha", () => {
    for (const t of ["No definida.", "Sin fecha definida; hora aproximada solicitada: 17:00.", "Primera semana de enero; día y hora no definidos.", "Después del 10 de enero; día y hora exactos pendientes.",
      "Aproximadamente el 15 o 16; no se especificó el mes ni una hora.", "Mencionaste mañana; no se acordó una hora.", "La semana subsiguiente; propuso tentativamente el martes 22.", "Más tarde; sin hora definida.", "Lunes; hora no definida.", ""])
      expect(at(t)).toEqual([null, null]);
  });
  it("avisa si el día y la fecha no calzan, y no elige", () => {
    const w = parseWhen("Martes 6 de enero de 2027, 10:00.", "2026-12-17"); // es miércoles
    expect(w.day).toBeNull();
    expect(w.note).toMatch(/no calzan/);
  });
  it("no inventa la hora si es un rango, aproximada o ambigua", () => {
    expect(at("23 de diciembre de 2026, de 12:00 a 12:30.")[1]).toBeNull();
    expect(at("15 de enero de 2027, alrededor de las 16:00.")[1]).toBeNull();
    expect(at("Jueves 24 de diciembre de 2026, a la 1:30.")[1]).toBeNull();
    expect(at("Martes 22 a las 11:00, hora de Ciudad de México.")).toEqual(["2026-12-22", null]);
  });
});

describe("próximos pasos", () => {
  it("distingue llamar, enviar y reunión", () => {
    expect(kindOf("Volver a llamar a Ana.", "Llamada")).toBe("llamar");
    expect(kindOf("Llamar para confirmar la cita.", "Llamada")).toBe("llamar");
    expect(kindOf("Enviar información por correo.", "Correo electrónico")).toBe("enviar");
    expect(kindOf("Enviar un WhatsApp para confirmar la reunión.", "WhatsApp")).toBe("enviar");
    expect(kindOf("Enviar la invitación para la reunión.", "Correo electrónico")).toBe("reunion");
    expect(kindOf("Realizar la reunión confirmada.", null)).toBe("reunion");
    expect(kindOf("Reunirse.", "Google Meet")).toBe("reunion");
  });
  it("deja fuera lo del contacto y la recomendación interna", () => {
    const c = call({ summary: steps(["Llamar a Pedro.", "Tú.", "No definida.", "Llamada"], ["Confirmar la recepción.", "Pedro.", "No definida.", "WhatsApp"]).replace("\n\n## Score", "\n\nSEGUIMIENTO INTERNO RECOMENDADO: buscar otro contacto.\n\n## Score") });
    expect(extractCommitments(c).map((x) => x.action)).toEqual(["Llamar a Pedro"]);
    expect(extractCommitments(call({ summary: "## Próximos pasos\nNo se acordaron próximos pasos." }))).toEqual([]);
  });
  it("no muestra el correo ni el teléfono del prospecto", () => {
    const [x] = extractCommitments(call({ summary: steps(["Escribir a pedro@uno.cl o al +56 9 1111 2222.", "Tú.", "2026-12-23", "Email a pedro@uno.cl"]) }));
    expect(`${x.action} ${x.channel}`).not.toMatch(/@|1111/);
    expect(x.day).toBe("2026-12-23");
  });
});

describe("qué sigue pendiente", () => {
  const due = (f: string, o: Partial<CommitCall> = {}, a = "Volver a llamar a Pedro.") => call({ date: "2026-12-17T15:00:00Z", summary: steps([a, "Marta.", f, "Llamada"]), ...o });
  const run = (calls: CommitCall[], hub?: [string, Partial<HsActivity>][], booked?: () => boolean) =>
    pendingBySdr(calls, TODAY, { hubspot: hub && new Map(hub.map(([key, v]) => [key, { last: null, next: null, done: [], ...v }])), booked })[0];

  it("separa hoy, vencidos, sin fecha y próximos", () => {
    const g = run([due("2026-12-22 a las 9:00"), due("2026-12-18", { phone: "+56933334444" }), due("No definida", { phone: "+56955556666" }), due("2026-12-28", { phone: "+56977778888" })]);
    expect([g.today.length, g.late.length, g.undated.length, g.next.length]).toEqual([1, 1, 1, 1]);
  });
  it("una llamada en la fecha o después lo cierra; una anterior sin conversar, no", () => {
    expect(run([due("2026-12-18"), call({ date: "2026-12-18T13:00:00Z", result: "CLOSED", duration: 3 })])).toBeUndefined();
    expect(run([due("2026-12-21"), call({ date: "2026-12-18T13:00:00Z", result: "CLOSED", duration: 3 })]).late).toHaveLength(1);
  });
  it("una conversación posterior reemplaza el compromiso", () => {
    const g = run([due("2026-12-28"), call({ date: "2026-12-21T13:00:00Z", summary: steps(["Llamar a Pedro.", "Tú.", "2026-12-22 a las 11:00", "Llamada"]) })]);
    expect([g.today.length, g.next.length]).toEqual([1, 0]);
  });
  it("la llamada de otro SDR para otro cliente no lo cierra", () => {
    expect(run([due("2026-12-18"), call({ date: "2026-12-21T13:00:00Z", sdr: "Otra", sdrEmail: "otra@x.cl", line: "+56220000009" })]).late).toHaveLength(1);
  });
  it("usa HubSpot y la planilla", () => {
    const k1 = nameKey("Pedro Pérez Lagos");
    expect(run([due("2026-12-18")], [[k1, { done: [{ created: "2026-12-17T15:05:00Z", completed: "2026-12-18T15:00:00Z" }] }]])).toBeUndefined();
    expect(run([due("2026-12-18")], [[k1, { done: [{ created: "2026-12-10T15:05:00Z", completed: "2026-12-17T15:03:00Z" }] }]]).late).toHaveLength(1);
    expect(run([due("No definida")], [[k1, { next: "2026-12-28T11:00:00Z" }]])).toBeUndefined();
    expect(run([due("2026-12-18")], undefined, () => true)).toBeUndefined();
    const other = run([due("2026-12-18")], [[phoneKey("+56911112222"), { last: "2026-12-19T12:00:00.500Z" }]]);
    expect(other.late[0].otherAt).toBeTruthy();
    // La misma llamada registrada en HubSpot no es actividad posterior
    expect(run([due("2026-12-18")], [[phoneKey("+56911112222"), { last: "2026-12-17T15:00:00Z" }]]).late[0].otherAt).toBeUndefined();
  });
  it("arma el correo y no repite uno sin novedades", () => {
    const g = run([due("2026-12-22 a las 9:00", { contact: "Pedro <b>Pérez</b>" })]);
    expect(mailSubject(g)).toMatch(/^Hoy: llamar a .* a las 9:00$/);
    const html = mailHtml(g, TODAY, { link: "https://x.cl", clientOf: () => "Cliente" });
    expect(html).toContain(">9:00<");
    expect(html).toContain(">Llamar<");
    expect(html).not.toContain("<b>Pérez");
    expect(html).not.toMatch(/11112222/);
    const u = run([due("No definida")]);
    expect(worthSending(u, "2026-12-21")).toBe(false);
    expect(worthSending(u, "2026-12-17")).toBe(true);
  });
});

describe("reuniones de hoy por confirmar", () => {
  const row = (o: Record<string, string> = {}) => ({ "ID Reunión": "r1", Cliente: "Coderslab", Empresa: "Banco Uno", Contacto: "Ana Soto", Cargo: "Gerente TI", "Fecha de la reunión": "22/12/2026", Hora: "11:00", "País": "Chile", Realizado: "Pendiente", "Responsable de la reunión": "Marta Ruiz", Correo: "ana@uno.cl", "Teléfono": "56911112222", ...o });
  it("solo las de hoy en Pendiente, por hora", () => {
    const m = meetingsToConfirm([row({ Empresa: "B", Hora: "15:30" }), row({ Empresa: "A", Hora: "9:00" }), row({ Empresa: "S", Hora: "" }), row({ Realizado: "Reagendar" }), row({ Realizado: "Si" }), row({ "Fecha de la reunión": "23/12/2026" }), row({ "Fecha de la reunión": "" })], TODAY);
    expect(m.map((x) => x.company)).toEqual(["A", "B", "S"]);
  });
  it("Simplex: sale al reconfirmarla, y vuelve si la reunión se movió", () => {
    const s = row({ Cliente: "SIMPLEX", Reconfirmada: "Sí" });
    expect(meetingsToConfirm([s], TODAY)).toHaveLength(0);
    expect(meetingsToConfirm([s], TODAY, new Map([["r1", "2026-12-22 11:00"]]))).toHaveLength(0);
    expect(meetingsToConfirm([s], TODAY, new Map([["r1", "2026-12-18 11:00"]]))).toHaveLength(1);
    expect(meetingsToConfirm([row({ Cliente: "SIMPLEX", Reconfirmada: "No" })], TODAY)[0].pilot).toBe(true);
  });
  it("van en el correo, sin correo ni teléfono, con la hora del país", () => {
    const p = { sdr: "Marta Ruiz", email: "marta@x.cl", today: [], late: [], undated: [], next: [], meetings: meetingsToConfirm([row({ "País": "Perú" })], TODAY) };
    expect(worthSending(p, "2026-12-21")).toBe(true);
    expect(mailSubject(p)).toBe("Hoy: 1 reunión por confirmar");
    const html = mailHtml(p, TODAY, { link: "https://x.cl" });
    expect(html).toContain("hora de Perú");
    expect(html).toContain("Hoy tienes 1 reunión por confirmar<");
    expect(html).not.toMatch(/ana@uno|11112222/);
  });
  it("junta reuniones y llamadas de hoy en orden, y resume lo sin fecha", () => {
    const g = pendingBySdr([
      call({ date: "2026-12-17T15:00:00Z", contact: "Uno Llamada", summary: steps(["Volver a llamar a Uno.", "Tú.", "2026-12-22 a las 12:30", "Llamada"]) }),
      call({ date: "2026-12-17T15:10:00Z", contact: "Dos Info", phone: "+56944445555", summary: steps(["Enviar la propuesta.", "Tú.", "2026-12-22", "Correo"]) }),
      call({ date: "2026-12-21T15:10:00Z", contact: "Tres Nada", phone: "+56966667777", summary: steps(["Llamar a Tres.", "Tú.", "No definida", "Llamada"]) }),
    ], TODAY)[0];
    // 11:00 en Perú son las 13:00 en Chile: va después de las 12:30
    const p = { ...g, meetings: meetingsToConfirm([row({ "País": "Perú" }), row({ Contacto: "Leo Mora", Hora: "9:30" })], TODAY) };
    expect(mailSubject(p)).toBe("Hoy: 2 reuniones por confirmar, 1 llamada y 1 pendiente");
    const html = mailBody(p, TODAY, { link: "https://x.cl" });
    const pos = ["Leo Mora", "Uno Llamada", "Ana Soto", "Dos Info"].map((x) => html.indexOf(x));
    expect(pos.every((x) => x > 0)).toBe(true);
    expect([...pos].sort((a, b) => a - b)).toEqual(pos);
    expect(html).toContain("Enviar la propuesta");
    expect(html).not.toContain("Tres Nada");
    expect(html).toContain("compromiso quedó sin fecha exacta");
  });
  it("quien no tiene Mi día recibe la lista completa, sin botón", () => {
    const g = pendingBySdr([
      call({ date: "2026-12-21T15:10:00Z", contact: "Tres Nada", phone: "+56966667777", summary: steps(["Llamar a Tres.", "Tú.", "Primera semana de enero", "Llamada"]) }),
    ], TODAY)[0];
    const html = mailBody(g, TODAY, { link: "https://x.cl", full: true });
    expect(html).toContain("Tres Nada");
    expect(html).toContain("La nota dice: «Primera semana de enero»");
    expect(html).not.toMatch(/Mi día|https:\/\/x\.cl|66667777/);
  });
  it("el botón Recibido solo abre el portal, y la lista parte por quienes faltan", () => {
    const p = { sdr: "Marta Ruiz", email: "marta@x.cl", today: [], late: [], undated: [], next: [], meetings: meetingsToConfirm([row()], TODAY) };
    expect(mailBody(p, TODAY, { link: "https://x.cl" })).not.toContain(">Recibido<");
    expect(mailBody(p, TODAY, { link: "https://x.cl", receipt: "https://x.cl/r" })).toContain('href="https://x.cl/r"');
    const names: Record<string, string> = { "a@x.cl": "Ana", "b@x.cl": "Beto", "c@x.cl": "Carla" };
    const rows = receiptRows(["a@x.cl", "b@x.cl", "c@x.cl", "z@x.cl", "a@x.cl"], new Map([["a@x.cl", "2026-12-23T12:10:00Z"], ["b@x.cl", "2026-12-23T11:40:00Z"], ["otra@x.cl", "2026-12-23T11:00:00Z"]]), (e) => names[e] ?? null);
    expect(rows.map((r) => r.name)).toEqual(["Carla", "z@x.cl", "Beto", "Ana"]);
  });
  it("una reunión que ya empezó no se pide confirmar", () => {
    const [cl, pe, sin] = [row(), row({ "País": "Perú" }), row({ Hora: "" })].map((r) => meetingsToConfirm([r], TODAY)[0]);
    const at = 12 * 60; // mediodía en Chile: las 11:00 de Perú son las 13:00
    expect([notStarted(cl, TODAY, at), notStarted(pe, TODAY, at), notStarted(sin, TODAY, at)]).toEqual([false, true, true]);
  });
});
