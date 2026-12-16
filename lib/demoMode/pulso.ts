import type { RadarClientData, RadarCompany, RadarContact, RadarDataset, RadarMeeting } from "@/lib/radarAbm/types";

// Modo Demo (dic-2026, pedido de BullsEye para mostrar la app en reuniones
// comerciales): informe Pulso ABM de un cliente ficticio (Nexo Andino) con
// empresas reales y personas y cargos inventados. Se arma en el navegador,
// sin consultar HubSpot ni la base: no hay datos de ningún cliente real.
// Cifras pedidas (doc «Cliente Demo en Pulso ABM: lista de cambios»):
// 120 empresas → 116 en gestión → 64 con respuesta → 48 con interés →
// 34 con reunión (34 reuniones) → 30 realizadas → 22 con oportunidad;
// agendadas por mes 10 / 11 / 13 y realizadas 9 / 10 / 11; feedback en
// 27 de 30 realizadas; 408 contactos; 223 llamadas conectadas.

export const DEMO_CLIENT_NAME = "Nexo Andino";
const GENERATED = "2026-12-16";
const PERIOD: [string, string] = ["2026-10-01", GENERATED];

// [empresa, país, industria, tamaño]
const E = "Enterprise", MM = "Mid-market";
const COMPANIES: [string, string, string, string][] = [
  // Chile
  ["Banco de Chile", "Chile", "Servicios Financieros", E], ["Falabella", "Chile", "Retail", E], ["Codelco", "Chile", "Minería y Energía", E],
  ["Entel", "Chile", "Telecomunicaciones", E], ["LATAM Airlines", "Chile", "Transporte", E], ["Arauco", "Chile", "Forestal", E],
  ["Enel Chile", "Chile", "Minería y Energía", E], ["Banco BCI", "Chile", "Servicios Financieros", E], ["Cencosud", "Chile", "Retail", E],
  ["Aguas Andinas", "Chile", "Servicios básicos", E], ["Copec", "Chile", "Minería y Energía", E], ["CMPC", "Chile", "Forestal", E],
  ["Clínica Alemana", "Chile", "Salud", MM], ["Sodexo Chile", "Chile", "Servicios", MM], ["Parque Arauco", "Chile", "Inmobiliaria", MM],
  ["Sigdo Koppers", "Chile", "Industrial", E], ["Viña Concha y Toro", "Chile", "Consumo masivo", E], ["SMU", "Chile", "Retail", E],
  ["CCU", "Chile", "Consumo masivo", E], ["Embotelladora Andina", "Chile", "Consumo masivo", E], ["Agrosuper", "Chile", "Consumo masivo", E],
  ["Sonda", "Chile", "Tecnología", E], ["Banco Security", "Chile", "Servicios Financieros", MM], ["Banco Itaú Chile", "Chile", "Servicios Financieros", E],
  ["BancoEstado", "Chile", "Servicios Financieros", E], ["Metro de Santiago", "Chile", "Transporte", E], ["Colmena Salud", "Chile", "Salud", MM],
  ["AFP Habitat", "Chile", "Servicios Financieros", MM], ["AFP Provida", "Chile", "Servicios Financieros", MM], ["Mutual de Seguridad", "Chile", "Salud", MM],
  ["Clínica Las Condes", "Chile", "Salud", MM], ["RedSalud", "Chile", "Salud", MM], ["Salfacorp", "Chile", "Construcción", E],
  ["Besalco", "Chile", "Construcción", MM], ["Antofagasta Minerals", "Chile", "Minería y Energía", E], ["SQM", "Chile", "Minería y Energía", E],
  ["Molymet", "Chile", "Industrial", MM], ["Coopeuch", "Chile", "Servicios Financieros", MM], ["Caja Los Andes", "Chile", "Servicios Financieros", E],
  ["WOM", "Chile", "Telecomunicaciones", E], ["Watt's", "Chile", "Consumo masivo", MM], ["Empresas Iansa", "Chile", "Consumo masivo", MM],
  ["Hites", "Chile", "Retail", MM], ["Esval", "Chile", "Servicios básicos", MM], ["Echeverría Izquierdo", "Chile", "Construcción", MM],
  ["Clínica Santa María", "Chile", "Salud", MM],
  // Perú
  ["BCP", "Perú", "Servicios Financieros", E], ["Interbank", "Perú", "Servicios Financieros", E], ["Alicorp", "Perú", "Consumo masivo", E],
  ["Backus", "Perú", "Consumo masivo", E], ["Rimac Seguros", "Perú", "Seguros", E], ["Ferreycorp", "Perú", "Maquinaria", E],
  ["Supermercados Peruanos", "Perú", "Retail", E], ["Pacífico Seguros", "Perú", "Seguros", E], ["Credicorp Capital", "Perú", "Servicios Financieros", MM],
  ["Unacem", "Perú", "Construcción", E], ["BBVA Perú", "Perú", "Servicios Financieros", E], ["Scotiabank Perú", "Perú", "Servicios Financieros", E],
  ["La Positiva Seguros", "Perú", "Seguros", MM], ["Mapfre Perú", "Perú", "Seguros", MM], ["Southern Peru", "Perú", "Minería y Energía", E],
  ["Antamina", "Perú", "Minería y Energía", E], ["Buenaventura", "Perú", "Minería y Energía", E], ["Volcan", "Perú", "Minería y Energía", MM],
  ["Telefónica del Perú", "Perú", "Telecomunicaciones", E], ["Entel Perú", "Perú", "Telecomunicaciones", E], ["Petroperú", "Perú", "Minería y Energía", E],
  ["Luz del Sur", "Perú", "Servicios básicos", E], ["Sedapal", "Perú", "Servicios básicos", E], ["San Fernando", "Perú", "Consumo masivo", MM],
  ["Química Suiza", "Perú", "Salud", MM], ["Clínica Internacional", "Perú", "Salud", MM], ["Laive", "Perú", "Consumo masivo", MM],
  ["Hochschild Mining", "Perú", "Minería y Energía", MM], ["Minsur", "Perú", "Minería y Energía", E], ["Cálidda", "Perú", "Servicios básicos", MM],
  ["Aceros Arequipa", "Perú", "Industrial", E], ["Tasa", "Perú", "Consumo masivo", MM], ["Siderperú", "Perú", "Industrial", MM],
  ["Pluz Energía", "Perú", "Servicios básicos", MM], ["Corporación Lindley", "Perú", "Consumo masivo", E], ["Primax Perú", "Perú", "Minería y Energía", E],
  ["Cementos Yura", "Perú", "Construcción", MM],
  // Colombia
  ["Bancolombia", "Colombia", "Servicios Financieros", E], ["Grupo Éxito", "Colombia", "Retail", E], ["Ecopetrol", "Colombia", "Minería y Energía", E],
  ["Grupo Sura", "Colombia", "Seguros", E], ["Avianca", "Colombia", "Transporte", E], ["Grupo Nutresa", "Colombia", "Consumo masivo", E],
  ["Cementos Argos", "Colombia", "Construcción", E], ["Claro Colombia", "Colombia", "Telecomunicaciones", E], ["Banco de Bogotá", "Colombia", "Servicios Financieros", E],
  ["Promigas", "Colombia", "Minería y Energía", E], ["Banco de Occidente", "Colombia", "Servicios Financieros", E], ["Banco Popular", "Colombia", "Servicios Financieros", MM],
  ["BBVA Colombia", "Colombia", "Servicios Financieros", E], ["Scotiabank Colpatria", "Colombia", "Servicios Financieros", E], ["Colsubsidio", "Colombia", "Servicios", E],
  ["Compensar", "Colombia", "Servicios", E], ["Cafam", "Colombia", "Servicios", MM], ["ISA", "Colombia", "Servicios básicos", E],
  ["EPM", "Colombia", "Servicios básicos", E], ["Grupo Energía Bogotá", "Colombia", "Servicios básicos", E], ["Terpel", "Colombia", "Minería y Energía", E],
  ["Postobón", "Colombia", "Consumo masivo", E], ["Alpina", "Colombia", "Consumo masivo", E], ["Colombina", "Colombia", "Consumo masivo", MM],
  ["Corona", "Colombia", "Industrial", E], ["Bavaria", "Colombia", "Consumo masivo", E], ["Alquería", "Colombia", "Consumo masivo", MM],
  ["Olímpica", "Colombia", "Retail", E], ["Tecnoquímicas", "Colombia", "Salud", E], ["Seguros Bolívar", "Colombia", "Seguros", E],
  ["Keralty", "Colombia", "Salud", E], ["Grupo Familia", "Colombia", "Consumo masivo", MM], ["Tigo Colombia", "Colombia", "Telecomunicaciones", E],
  ["ETB", "Colombia", "Telecomunicaciones", MM], ["Haceb", "Colombia", "Industrial", MM], ["Banco Agrario", "Colombia", "Servicios Financieros", E],
  ["Coomeva", "Colombia", "Servicios Financieros", E],
];

const SDRS = ["Valentina Pérez", "Tomás Herrera", "Fernanda Lagos"];

// Contactos ficticios: nombres y cargos inventados (3 roles para agendar + uno de apoyo)
const FIRST = ["Carolina", "Felipe", "Daniela", "Martín", "Lucía", "Gonzalo", "Paula", "Andrés", "Mariana", "Ignacio", "Camila", "Rodrigo", "Valeria", "Sebastián", "Natalia", "Javier", "Catalina", "Diego", "Fernanda", "Matías", "Isabel", "Tomás", "Antonia", "Nicolás", "Gabriela", "Pablo", "Josefina", "Cristián", "Laura", "Alejandro"];
const LAST = ["Vergara", "Contreras", "Ríos", "Ocampo", "Fernández", "Paredes", "Quiroga", "Castañeda", "Salinas", "Morales", "Navarro", "Espinoza", "Cárdenas", "Rojas", "Herrera", "Gutiérrez", "Molina", "Fuentes", "Restrepo", "Zapata", "Mendoza", "Aguirre", "Valdivia", "Soto", "Peña", "Ortiz", "Cifuentes", "Montoya", "Arias", "Lagos", "Becerra"];
const ROLES: { cargo: string; area: string; sen: string }[][] = [
  [{ cargo: "Gerente de TI", area: "Tecnología", sen: "Gerente" }, { cargo: "CIO", area: "Tecnología", sen: "C-Level" }],
  [{ cargo: "Gerente de Operaciones", area: "Operaciones", sen: "Gerente" }, { cargo: "Director de Operaciones", area: "Operaciones", sen: "Director" }],
  [{ cargo: "Gerente de Transformación Digital", area: "Transformación Digital", sen: "Gerente" }, { cargo: "Head de Innovación", area: "Transformación Digital", sen: "Director" }],
  [{ cargo: "Jefe de Proyectos TI", area: "Tecnología", sen: "Jefatura" }, { cargo: "Subgerente de Procesos", area: "Operaciones", sen: "Gerente" }],
];

// Generador determinista (mismo resultado en cada carga)
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const day = (s: string) => new Date(s + "T12:00:00Z");
const addDays = (s: string, n: number) => { const d = day(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
// Día hábil (lun–vie) en o después de la fecha
const businessDay = (s: string) => { let d = s; while ([0, 6].includes(day(d).getUTCDay())) d = addDays(d, 1); return d; };

type Cat = "opp" | "held" | "sched" | "fu" | "retomar" | "noint" | "gest" | "li" | "sincom" | "nutrir" | "nocal" | "sinfit" | "asig";
// Cuántas empresas quedan en cada etapa (suman 120)
const CATS: [Cat, number, string][] = [
  ["opp", 22, `En conversaciones con ${DEMO_CLIENT_NAME}`],
  ["held", 8, "En seguimiento"],
  ["sched", 4, "Reunión Agendada"],
  ["fu", 14, "En seguimiento"],
  ["retomar", 10, "Sin interés ahora - Retomar"],
  ["noint", 6, "No interesados"],
  ["gest", 30, "En gestión"],
  ["li", 6, "Gestionada por LinkedIn"],
  ["sincom", 6, "Gestionada - sin comunicación"],
  ["nutrir", 6, "Nutrir"],
  ["nocal", 2, "No califica"],
  ["sinfit", 2, "Gestionada - sin contactos fit"],
  ["asig", 4, "Asignada"],
];

// Status de cada contacto según la etapa de su empresa (el primero es el de la reunión)
const CT_ST: Record<Cat, string[]> = {
  opp: ["Reunión Agendada", "Hacer Seguimiento", "Refiere con el Tomador de Decisiones", "Hacer Seguimiento"],
  held: ["Reunión Agendada", "Hacer Seguimiento", "Refiere con el Tomador de Decisiones", "No Contestó"],
  sched: ["Reunión Agendada", "Hacer Seguimiento", "Refiere con el Tomador de Decisiones", "No Contestó"],
  fu: ["Hacer Seguimiento", "Refiere con el Tomador de Decisiones", "Hacer Seguimiento", "En Gestión LinkedIn"],
  retomar: ["Hacer Seguimiento", "No Contestó", "Por gestionar"],
  noint: ["Gestionado - No Interesado", "NO gestionar", "No Contestó"],
  gest: ["Hacer Seguimiento", "No Contestó", "En Gestión LinkedIn"],
  li: ["En Gestión LinkedIn", "En Gestión LinkedIn", "Por gestionar"],
  sincom: ["No Contestó", "No Contestó", "Sin Información de Contacto"],
  nutrir: ["No Contestó", "Sin Información de Contacto", "No Contestó"],
  nocal: ["Contacto No Fit para gestión", "Contacto No Fit para gestión", "Por gestionar"],
  sinfit: ["Contacto No Fit para gestión", "Contacto No Fit para gestión", "Contacto No Fit para gestión"],
  asig: ["Por gestionar", "Por gestionar", "Por gestionar"],
};
const EFF = new Set(["Hacer Seguimiento", "Gestionado - No Interesado", "Reunión Agendada", "Refiere con el Tomador de Decisiones", "Contacto No Fit para gestión", "NO gestionar"]);
const PEND = new Set(["Hot Calling 🔥", "Por gestionar", "Buscar"]);

const SIGNALS = [
  "Tiene un proyecto de automatización de procesos aprobado para el próximo año",
  "Pidió una propuesta para su área de operaciones",
  "Está evaluando proveedores para su transformación digital",
  "Quiere ver casos de su industria antes de una segunda reunión",
  "Su equipo interno no da abasto con los proyectos en curso",
  "Busca reducir tiempos de atención con agentes de IA",
];
const OBJECTIONS = [
  "No es el momento: presupuesto del próximo año aún sin cerrar",
  "Contrato vigente con otro proveedor hasta mediados de año",
  "Lo resuelven con su equipo interno por ahora",
  "Proyecto postergado por cambios en la gerencia",
];
const NEEDS = [
  "Automatizar la atención de clientes con agentes de IA",
  "Integrar sistemas heredados con su nueva plataforma",
  "Acelerar proyectos de transformación digital con un equipo externo",
  "Reducir tiempos de procesos internos de back office",
  "Analítica de datos para la toma de decisiones operativas",
];
const FB_OPP = [
  "Reunión muy buena: entendieron el problema y quieren una propuesta",
  "El contacto es quien decide y pidió avanzar con una propuesta formal",
  "Muy buen fit con el ICP; ya hay presupuesto para el proyecto",
  "Quedamos de enviar propuesta y agendar sesión con su equipo técnico",
  "Interés alto: pidió casos de su industria y una propuesta",
];
const FB_FU = [
  "Buena conversación; quieren retomar después del cierre de presupuesto",
  "Interesados, falta una segunda reunión con el área de operaciones",
  "Hay interés, pero el proyecto parte el próximo trimestre",
];
const HOURS = ["09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "12:00", "15:00", "15:30", "16:00", "16:30"];
const ORIGINS = ["Llamada", "Llamada", "Llamada", "LinkedIn", "Correo"];

export function demoPulsoDataset(): RadarDataset {
  const rand = rng(20261216);
  const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];
  const int = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));

  // Orden mezclado para repartir las etapas entre países e industrias
  const order = COMPANIES.map((_, i) => i).sort(() => rand() - 0.5);
  const catOf: Cat[] = [];
  let p = 0;
  for (const [cat, n] of CATS) for (let k = 0; k < n; k++) catOf[order[p++]] = cat;
  const stOf = Object.fromEntries(CATS.map(([c, , st]) => [c, st])) as Record<Cat, string>;

  const companies: RadarCompany[] = [];
  const contacts: RadarContact[] = [];
  let ctId = 1;
  const usedNames = new Set<string>();
  const personName = () => {
    for (;;) {
      const n = `${pick(FIRST)} ${pick(LAST)}`;
      if (!usedNames.has(n)) { usedNames.add(n); return n; }
    }
  };

  COMPANIES.forEach(([n, pais, ind, size], i) => {
    const cat = catOf[i];
    const id = 1000 + i;
    const sdr = SDRS[i % SDRS.length];
    const asg = cat === "asig" ? "2026-12-09" : businessDay(addDays("2026-09-22", int(0, 30)));
    const statuses = CT_ST[cat];
    const K: RadarContact[] = statuses.map((st, j) => {
      const role = ROLES[j][int(0, 1)];
      const eff = EFF.has(st), pend = PEND.has(st), li = st === "En Gestión LinkedIn";
      const conv = eff ? int(1, 3) : 0;
      const calls = pend ? 0 : li ? int(0, 1) : eff ? conv + int(2, 4) : int(5, 8);
      const fu: RadarContact["fu"] = cat === "opp" && st !== "No Contestó" ? "conv" : cat === "retomar" && j === 0 ? "retomar" : st === "Hacer Seguimiento" || st === "Refiere con el Tomador de Decisiones" ? "interes" : undefined;
      const c: RadarContact = {
        id: ctId++, co: id, n: personName(), cargo: role.cargo, area: role.area, sen: role.sen, sdr, st,
        att: calls, calls, wa: pend ? 0 : int(0, 2), li: pend ? 0 : li ? int(2, 4) : int(0, 2), em: pend ? 0 : int(1, 3),
        conv, ps: "",
      };
      if (!pend) c.last = businessDay(addDays("2026-11-20", int(0, 24)));
      if (fu) { c.fu = fu; c.next = businessDay(addDays(GENERATED, int(1, 10))); }
      if (fu && st !== "No Contestó" && (cat === "opp" || cat === "held" || cat === "sched" || cat === "fu")) c.sig = pick(SIGNALS);
      if (cat === "noint" && j === 0) c.obj = OBJECTIONS[i % 2 ? 1 : 2];
      if (cat === "retomar" && j === 0) c.obj = OBJECTIONS[i % 2 ? 0 : 3];
      if (st === "Refiere con el Tomador de Decisiones" && j > 0) c.refBy = ctId - 1 - j;
      c.ps = pend ? "Iniciar gestión" : fu ? "Seguimiento con fecha" : st === "No Contestó" ? "Reintentar por otro canal" : li ? "Seguir por LinkedIn" : eff ? "Sin acción" : "Revisar dato de contacto";
      // Disponibilidad del dato (Dashboard SDR): ~95% correo, ~78% teléfono, ~90% LinkedIn
      if (rand() < 0.78) c.ph = 1;
      if (rand() < 0.95) c.ml = 1;
      if (rand() < 0.9) c.lk = 1;
      c.own = 1;
      return c;
    });
    contacts.push(...K);
    const effK = K.filter((k) => EFF.has(k.st));
    const fu = K.some((k) => !!k.fu) || ["held", "fu", "retomar"].includes(cat);
    const neff = effK.length;
    companies.push({
      id, n, ind, pais, size, icp: cat === "nocal" ? "C" : i % 3 === 0 ? "B" : "A", sdr, asg, st: stOf[cat],
      nct: K.length, nmg: K.filter((k) => !PEND.has(k.st)).length, neff,
      areas: Array.from(new Set(effK.map((k) => k.area))),
      msch: 0, mheld: 0, fu, opp: false,
      depth: neff >= 3 ? "Profunda" : neff === 2 ? "Multi-thread" : neff === 1 ? "Single-thread" : "Sin contacto efectivo",
      prio: cat === "opp" || cat === "sched" ? "Alta" : cat === "held" || cat === "fu" ? "Media" : cat === "retomar" ? "Baja" : "",
      why: cat === "opp" ? "Oportunidad abierta: propuesta en curso" : cat === "sched" ? "Reunión por realizarse" : cat === "held" || cat === "fu" ? "Interés con seguimiento agendado" : cat === "retomar" ? "Retomar el próximo trimestre" : "",
      ...(fu || cat === "sched" ? { next: businessDay(addDays(GENERATED, int(1, 12))) } : {}),
    });
  });

  // 223 llamadas conectadas en total (ajuste sobre los contactos efectivos)
  const effCts = contacts.filter((c) => EFF.has(c.st));
  let delta = 223 - contacts.reduce((s, c) => s + (c.conv ?? 0), 0);
  for (let k = 0; delta !== 0 && k < 10_000; k++) {
    const c = effCts[k % effCts.length];
    if (delta > 0) { c.conv = (c.conv ?? 0) + 1; c.calls = (c.calls ?? 0) + 1; c.att = c.calls; delta--; }
    // Algunos contactos efectivos conversaron por WhatsApp o LinkedIn (sin llamada conectada)
    else if ((c.conv ?? 0) > (c.st === "Reunión Agendada" ? 1 : 0)) { c.conv = (c.conv ?? 0) - 1; if (!c.conv) c.wa = Math.max(c.wa ?? 0, 1); delta++; }
  }

  // Reuniones: 30 realizadas (9 oct, 10 nov, 11 dic), 3 pendientes y 1 reagendada.
  // [mes de agendamiento, mes de la reunión] de las realizadas, en orden de fecha
  const heldPlan: [string, string][] = [
    ...Array(9).fill(["2026-10", "2026-10"]), ["2026-10", "2026-11"],
    ...Array(9).fill(["2026-11", "2026-11"]), ["2026-11", "2026-12"], ["2026-11", "2026-12"],
    ...Array(9).fill(["2026-12", "2026-12"]),
  ];
  // Las 8 realizadas sin oportunidad (seguimiento) y, de ellas, las 3 más recientes aún sin feedback
  const NO_OPP = new Set([3, 8, 12, 16, 20, 24, 27, 29]);
  const NO_FB = new Set([24, 27, 29]);
  const oppCos = companies.filter((_, i) => catOf[i] === "opp");
  const heldCos = companies.filter((_, i) => catOf[i] === "held");
  const schedCos = companies.filter((_, i) => catOf[i] === "sched");
  const meetingContact = (co: RadarCompany) => contacts.find((c) => c.co === co.id)!;
  const meetings: RadarMeeting[] = [];
  let mId = 1, oi = 0, hi = 0, fbNo = 0;
  // Calificaciones (promedio 9,2 de 10 ≈ 4,6 de 5) y probabilidad de cierre (promedio ~65%)
  const CAL_OPP = [10, 9, 9, 10, 9, 10, 10, 9, 9, 9, 10, 9, 9, 10, 9, 9, 10, 10, 9, 9, 9, 9];
  const CAL_FU = [9, 8, 9, 8, 9];
  const PROB_OPP = [70, 70, 75, 70, 70, 65, 75, 70, 70, 70, 80, 65, 65, 75, 70, 70, 70, 75, 70, 70, 65, 65];
  const PROB_FU = [40, 35, 45, 40, 35];
  const PROP_FU = ["No aún", "Falta otra reunión", "No aún", "Falta otra reunión", "No aún"];
  const monthDay = (mo: string, lo: number, hi2: number) => businessDay(`${mo}-${String(int(lo, hi2)).padStart(2, "0")}`);
  heldPlan.forEach(([agMo, mtMo], idx) => {
    const isOpp = !NO_OPP.has(idx);
    const co = isOpp ? oppCos[oi++] : heldCos[hi++];
    const ct = meetingContact(co);
    // Fecha de la reunión dentro de su mes (diciembre hasta el 15) y agendamiento 2 a 9 días antes, en su mes
    const fecha = mtMo === "2026-12" ? monthDay(mtMo, agMo === "2026-12" ? 4 : 1, agMo === "2026-12" ? 15 : 4) : monthDay(mtMo, agMo === mtMo ? 10 : 2, agMo === mtMo ? 28 : 6);
    let agendada = addDays(fecha, -int(2, 9));
    if (agendada.slice(0, 7) !== agMo) agendada = agMo === mtMo ? `${agMo}-0${int(1, 3)}` : `${agMo}-${int(24, 26)}`;
    if (agendada >= fecha) agendada = addDays(fecha, -1);
    const m: RadarMeeting = {
      id: mId++, ct: ct.id, ctn: ct.n, co: co.id, emp: co.n, cargo: ct.cargo, pais: co.pais, sdr: co.sdr,
      agendada, fecha, hora: pick(HOURS), org: pick(ORIGINS), st: "Realizada",
      need: pick(NEEDS), next: true, res: isOpp ? "Oportunidad" : "Seguimiento",
    };
    if (!NO_FB.has(idx)) {
      const f = isOpp ? null : fbNo++;
      m.fbk = 1;
      m.cal = isOpp ? CAL_OPP[oi - 1] : CAL_FU[f!];
      m.prob = isOpp ? PROB_OPP[oi - 1] : PROB_FU[f!];
      m.prop = isOpp ? "Si" : PROP_FU[f!];
      m.icpfit = isOpp || f! >= 2;       // 25 de 27 empresas calificadas
      m.okct = isOpp || f! >= 3;         // 24 de 27 contactos correctos
      m.fb = isOpp ? pick(FB_OPP) : pick(FB_FU);
      m.com = m.fb;
    }
    meetings.push(m);
  });
  schedCos.forEach((co, k) => {
    const ct = meetingContact(co);
    const fecha = businessDay(addDays(GENERATED, 1 + k * 2));
    meetings.push({
      id: mId++, ct: ct.id, ctn: ct.n, co: co.id, emp: co.n, cargo: ct.cargo, pais: co.pais, sdr: co.sdr,
      agendada: businessDay(`2026-12-${String(9 + k).padStart(2, "0")}`), fecha, hora: HOURS[(k * 3) % HOURS.length], org: ORIGINS[k % ORIGINS.length],
      st: k === 3 ? "Reprogramada" : "Pendiente", need: NEEDS[k % NEEDS.length], ...(k === 3 ? { reprog: true } : {}),
    });
  });
  // Conteos de reuniones por empresa
  for (const co of companies) {
    const Mc = meetings.filter((m) => m.co === co.id);
    co.msch = Mc.length;
    co.mheld = Mc.filter((m) => m.st === "Realizada").length;
    co.opp = Mc.some((m) => m.st === "Realizada" && m.res === "Oportunidad");
  }

  // Ningún contacto con el nombre de un SDR del Demo (se prestaría a confusión)
  const ALT = ["Larraín", "Hurtado", "Benavides"];
  for (const c of contacts) {
    if (!SDRS.includes(c.n)) continue;
    const n = `${c.n.split(" ")[0]} ${ALT[Number(c.id) % ALT.length]}`;
    for (const m of meetings) if (m.ct === c.id) m.ctn = n;
    c.n = n;
  }

  const client: RadarClientData = {
    name: DEMO_CLIENT_NAME,
    universe: companies.length,
    sdrs: SDRS,
    pipeline: false,
    deep: false,
    companies,
    contacts,
    meetings,
    deals: [],
    ctData: 1,
    ownData: 1,
  };
  return { client, generated: GENERATED, period: PERIOD, source: "demo", syncedAt: null };
}
