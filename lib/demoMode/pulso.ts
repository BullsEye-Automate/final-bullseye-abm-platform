import type { RadarClientData, RadarCompany, RadarContact, RadarDataset, RadarMeeting } from "@/lib/radarAbm/types";

// Modo Demo (dic-2026, pedido de BullsEye para mostrar la app en reuniones
// comerciales): informe Pulso ABM de un cliente ficticio (Nexo Andino) con
// empresas reales y personas y cargos inventados. Se arma en el navegador,
// sin consultar HubSpot ni la base: no hay datos de ningún cliente real.
// Muestra de 8 meses (may–dic 2026, pedido de Cote 16-dic): 220 empresas,
// realizadas por mes 3 / 6 / 10 / 12 / 11 / 15 / 12 / 16 (85), tasa de
// realización ~82% (19 no-show o canceladas), 71 empresas con reunión
// realizada y 52 con oportunidad (73%); 690 llamadas conectadas.

export const DEMO_CLIENT_NAME = "Nexo Andino";
const GENERATED = "2026-12-16";
const PERIOD: [string, string] = ["2026-05-01", GENERATED];

// [empresa, país, industria, tamaño]
const E = "Enterprise", MM = "Mid-market";
export const COMPANIES: [string, string, string, string][] = [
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
  // Más cuentas para la muestra de 8 meses (may–dic 2026)
  ["Scotiabank Chile", "Chile", "Servicios Financieros", E], ["Banco Consorcio", "Chile", "Servicios Financieros", MM], ["Banco Internacional", "Chile", "Servicios Financieros", MM],
  ["MetLife Chile", "Chile", "Seguros", E], ["Zurich Chile", "Chile", "Seguros", MM], ["HDI Seguros", "Chile", "Seguros", MM],
  ["Walmart Chile", "Chile", "Retail", E], ["Tottus", "Chile", "Retail", E], ["Mall Plaza", "Chile", "Inmobiliaria", E],
  ["Tricot", "Chile", "Retail", MM], ["Forus", "Chile", "Retail", MM], ["Salcobrand", "Chile", "Salud", E],
  ["Farmacias Ahumada", "Chile", "Salud", E], ["Laboratorio Chile", "Chile", "Salud", MM], ["Isapre Cruz Blanca", "Chile", "Salud", MM],
  ["Consalud", "Chile", "Salud", MM], ["Clínica Dávila", "Chile", "Salud", MM], ["Clínica Indisa", "Chile", "Salud", MM],
  ["ACHS", "Chile", "Salud", E], ["CGE", "Chile", "Servicios básicos", E], ["Chilquinta", "Chile", "Servicios básicos", MM],
  ["Saesa", "Chile", "Servicios básicos", MM], ["Abastible", "Chile", "Minería y Energía", E], ["CAP", "Chile", "Minería y Energía", E],
  ["Enaex", "Chile", "Industrial", E], ["Masisa", "Chile", "Forestal", MM], ["Cementos Bío Bío", "Chile", "Construcción", MM],
  ["Melón", "Chile", "Construcción", MM], ["Cintac", "Chile", "Industrial", MM], ["Soprole", "Chile", "Consumo masivo", E],
  ["Colún", "Chile", "Consumo masivo", E], ["Nestlé Chile", "Chile", "Consumo masivo", E], ["Movistar Chile", "Chile", "Telecomunicaciones", E],
  ["VTR", "Chile", "Telecomunicaciones", E], ["Claro Chile", "Chile", "Telecomunicaciones", E], ["GTD", "Chile", "Telecomunicaciones", MM],
  ["Sky Airline", "Chile", "Transporte", MM], ["JetSMART", "Chile", "Transporte", MM], ["EFE Trenes de Chile", "Chile", "Transporte", E],
  ["SAAM", "Chile", "Transporte", E], ["Chilexpress", "Chile", "Transporte", MM], ["Correos de Chile", "Chile", "Transporte", E],
  ["Socovesa", "Chile", "Construcción", MM], ["Ingevec", "Chile", "Construcción", MM],
  ["BanBif", "Perú", "Servicios Financieros", MM], ["Caja Huancayo", "Perú", "Servicios Financieros", MM], ["Financiera Oh!", "Perú", "Servicios Financieros", MM],
  ["Interseguro", "Perú", "Seguros", MM], ["Saga Falabella Perú", "Perú", "Retail", E], ["Tottus Perú", "Perú", "Retail", E],
  ["Ajegroup", "Perú", "Consumo masivo", E], ["Nestlé Perú", "Perú", "Consumo masivo", E], ["Yanbal", "Perú", "Consumo masivo", E],
  ["San Miguel Industrias", "Perú", "Industrial", MM], ["Quimpac", "Perú", "Industrial", MM], ["AENZA", "Perú", "Construcción", E],
  ["Cosapi", "Perú", "Construcción", MM], ["Repsol Perú", "Perú", "Minería y Energía", E], ["Engie Perú", "Perú", "Minería y Energía", E],
  ["Kallpa Generación", "Perú", "Minería y Energía", MM], ["Statkraft Perú", "Perú", "Minería y Energía", MM], ["Las Bambas", "Perú", "Minería y Energía", E],
  ["Cerro Verde", "Perú", "Minería y Energía", E], ["Yanacocha", "Perú", "Minería y Energía", E], ["Marcobre", "Perú", "Minería y Energía", MM],
  ["Claro Perú", "Perú", "Telecomunicaciones", E], ["Bitel", "Perú", "Telecomunicaciones", MM], ["Oncosalud", "Perú", "Salud", MM],
  ["Clínica Ricardo Palma", "Perú", "Salud", MM], ["Clínica San Pablo", "Perú", "Salud", MM], ["PeruRail", "Perú", "Transporte", MM],
  ["Ransa", "Perú", "Transporte", E], ["DP World Callao", "Perú", "Transporte", MM],
  ["Itaú Colombia", "Colombia", "Servicios Financieros", E], ["Banco Caja Social", "Colombia", "Servicios Financieros", E], ["Banco AV Villas", "Colombia", "Servicios Financieros", E],
  ["Bancamía", "Colombia", "Servicios Financieros", MM], ["Positiva Compañía de Seguros", "Colombia", "Seguros", E], ["Mapfre Colombia", "Colombia", "Seguros", MM],
  ["Allianz Colombia", "Colombia", "Seguros", MM], ["Vanti", "Colombia", "Servicios básicos", E], ["Canacol Energy", "Colombia", "Minería y Energía", MM],
  ["Cenit", "Colombia", "Minería y Energía", E], ["Frontera Energy", "Colombia", "Minería y Energía", MM], ["Cerrejón", "Colombia", "Minería y Energía", E],
  ["Mineros", "Colombia", "Minería y Energía", MM], ["Grupo Argos", "Colombia", "Construcción", E], ["Odinsa", "Colombia", "Construcción", MM],
  ["Conconcreto", "Colombia", "Construcción", MM], ["Amarilo", "Colombia", "Inmobiliaria", MM], ["Constructora Bolívar", "Colombia", "Construcción", E],
  ["Falabella Colombia", "Colombia", "Retail", E], ["Alkosto", "Colombia", "Retail", E], ["Tiendas D1", "Colombia", "Retail", E],
  ["Arturo Calle", "Colombia", "Retail", MM], ["Servientrega", "Colombia", "Transporte", E], ["Clínica del Country", "Colombia", "Salud", MM],
  ["Clínica Imbanaco", "Colombia", "Salud", MM], ["Procafecol", "Colombia", "Consumo masivo", MM], ["Productos Ramo", "Colombia", "Consumo masivo", MM],
];

const SDRS = ["Valentina Pérez", "Tomás Herrera", "Fernanda Lagos"];

// Contactos ficticios: nombres y cargos inventados (3 roles para agendar + uno de apoyo)
export const FIRST = ["Carolina", "Felipe", "Daniela", "Martín", "Lucía", "Gonzalo", "Paula", "Andrés", "Mariana", "Ignacio", "Camila", "Rodrigo", "Valeria", "Sebastián", "Natalia", "Javier", "Catalina", "Diego", "Fernanda", "Matías", "Isabel", "Tomás", "Antonia", "Nicolás", "Gabriela", "Pablo", "Josefina", "Cristián", "Laura", "Alejandro"];
export const LAST = ["Vergara", "Contreras", "Ríos", "Ocampo", "Fernández", "Paredes", "Quiroga", "Castañeda", "Salinas", "Morales", "Navarro", "Espinoza", "Cárdenas", "Rojas", "Herrera", "Gutiérrez", "Molina", "Fuentes", "Restrepo", "Zapata", "Mendoza", "Aguirre", "Valdivia", "Soto", "Peña", "Ortiz", "Cifuentes", "Montoya", "Arias", "Lagos", "Becerra"];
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
// Cuántas empresas quedan en cada etapa (suman 220)
const CATS: [Cat, number, string][] = [
  ["opp", 52, `En conversaciones con ${DEMO_CLIENT_NAME}`],
  ["held", 19, "En seguimiento"],
  ["sched", 5, "Reunión Agendada"],
  ["fu", 22, "En seguimiento"],
  ["retomar", 16, "Sin interés ahora - Retomar"],
  ["noint", 12, "No interesados"],
  ["gest", 50, "En gestión"],
  ["li", 10, "Gestionada por LinkedIn"],
  ["sincom", 10, "Gestionada - sin comunicación"],
  ["nutrir", 10, "Nutrir"],
  ["nocal", 4, "No califica"],
  ["sinfit", 4, "Gestionada - sin contactos fit"],
  ["asig", 6, "Asignada"],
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
    // Las empresas con reunión se ajustan después (asignadas antes de agendar)
    const asg = cat === "asig" ? "2026-12-09" : businessDay(addDays("2026-04-20", int(0, 200)));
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

  // 690 llamadas conectadas en total (ajuste sobre los contactos efectivos)
  const effCts = contacts.filter((c) => EFF.has(c.st));
  let delta = 690 - contacts.reduce((s, c) => s + (c.conv ?? 0), 0);
  for (let k = 0; delta !== 0 && k < 10_000; k++) {
    const c = effCts[k % effCts.length];
    if (delta > 0) { c.conv = (c.conv ?? 0) + 1; c.calls = (c.calls ?? 0) + 1; c.att = c.calls; delta--; }
    // Algunos contactos efectivos conversaron por WhatsApp o LinkedIn (sin llamada conectada)
    else if ((c.conv ?? 0) > (c.st === "Reunión Agendada" ? 1 : 0)) { c.conv = (c.conv ?? 0) - 1; if (!c.conv) c.wa = Math.max(c.wa ?? 0, 1); delta++; }
  }

  // Reuniones (muestra de 8 meses): realizadas por mes según Cote y 19 con
  // fecha pasada que no se realizaron (13 no-show, 6 canceladas) → ~82%.
  const MONTHS = ["2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
  const HELD_BY_MONTH = [3, 6, 10, 12, 11, 15, 12, 16];
  const FAILED_BY_MONTH = [1, 1, 2, 3, 3, 3, 3, 3];
  const prevBusinessDay = (s: string) => { let d = s; while ([0, 6].includes(day(d).getUTCDay())) d = addDays(d, -1); return d; };
  // n fechas hábiles repartidas en el mes (diciembre hasta el 15). El día
  // nunca baja de 1: con «-1» al azar salía «2026-12-00» (fecha inválida) y
  // Pulso ABM del Demo se caía con «Application error».
  const datesIn = (mo: string, n: number) => {
    const last = mo === "2026-12" ? 15 : 28;
    return Array.from({ length: n }, (_, k) => businessDay(`${mo}-${String(Math.max(1, Math.min(last, 1 + Math.floor(((k + 0.5) * last) / n) + int(-1, 1)))).padStart(2, "0")}`)).sort();
  };
  type Slot = { fecha: string; kind: "held" | "failed"; failIdx?: number };
  const slots: Slot[] = [];
  let failIdx = 0;
  MONTHS.forEach((mo, i) => {
    for (const f of datesIn(mo, HELD_BY_MONTH[i])) slots.push({ fecha: f, kind: "held" });
    for (const f of datesIn(mo, FAILED_BY_MONTH[i])) slots.push({ fecha: f, kind: "failed", failIdx: failIdx++ });
  });
  slots.sort((x, y) => (x.fecha < y.fecha ? -1 : x.fecha > y.fecha ? 1 : 0));

  const oppCos = companies.filter((_, i) => catOf[i] === "opp");
  const segCos = companies.filter((_, i) => catOf[i] === "held");
  const schedCos = companies.filter((_, i) => catOf[i] === "sched");
  const failOnly = companies.filter((_, i) => catOf[i] === "fu" || catOf[i] === "retomar");
  const ctsOf = (co: RadarCompany) => contacts.filter((c) => c.co === co.id);

  // Realizadas: 71 primeras reuniones (52 con oportunidad, 19 en seguimiento)
  // y 14 segundas reuniones con otra área en empresas con oportunidad
  const held = slots.filter((x) => x.kind === "held");
  const SECOND = new Set([22, 27, 33, 38, 44, 49, 54, 58, 63, 67, 72, 76, 80, 83]);
  const firstMt = new Map<RadarCompany["id"], string>();
  const secondDone = new Set<RadarCompany["id"]>();
  let oi = 0, si = 0, j = 0;
  const heldAssign: { co: RadarCompany; second: boolean; opp: boolean }[] = [];
  held.forEach((x, idx) => {
    if (SECOND.has(idx)) {
      const co = oppCos.find((c) => firstMt.has(c.id) && !secondDone.has(c.id) && addDays(firstMt.get(c.id)!, 14) <= x.fecha);
      if (co) { secondDone.add(co.id); heldAssign.push({ co, second: true, opp: true }); return; }
    }
    const seg = (j % 4 === 2 || j === 68) && si < segCos.length;
    const co = seg || oi >= oppCos.length ? segCos[si++] : oppCos[oi++];
    j++;
    firstMt.set(co.id, x.fecha);
    heldAssign.push({ co, second: false, opp: oppCos.includes(co) });
  });

  const meetings: RadarMeeting[] = [];
  let mId = 1;
  const PROP_FU = ["No aún", "Falta otra reunión", "No aún", "Falta otra reunión", "No aún"];
  const NO_FB_FROM = held.length - 4;           // las 4 más recientes aún sin feedback
  let segN = 0;
  const failedFor = new Set<RadarCompany["id"]>();
  const mk = (co: RadarCompany, ct: RadarContact, fecha: string, st: string): RadarMeeting => {
    const agendada = prevBusinessDay(addDays(fecha, -int(3, 12)));
    return {
      id: mId++, ct: ct.id, ctn: ct.n, co: co.id, emp: co.n, cargo: ct.cargo, pais: co.pais, sdr: co.sdr,
      agendada, fecha, hora: pick(HOURS), org: pick(ORIGINS), st, need: pick(NEEDS),
    };
  };
  let hIdx = 0, failAlt = 0;
  for (const x of slots) {
    if (x.kind === "held") {
      const a = heldAssign[hIdx];
      const K = ctsOf(a.co);
      const ct = a.second ? K[1] : K[0];
      if (a.second) ct.st = "Reunión Agendada";
      const m = mk(a.co, ct, x.fecha, "Realizada");
      m.next = true;
      m.res = a.opp ? "Oportunidad" : "Seguimiento";
      if (hIdx < NO_FB_FROM) {
        m.fbk = 1;
        if (a.opp) {
          m.cal = pick([10, 9, 9, 10, 9, 10]);
          m.prob = a.second ? pick([75, 80, 85]) : pick([65, 70, 70, 75, 80]);
          m.prop = "Si";
          m.icpfit = true; m.okct = true;
          m.fb = pick(FB_OPP);
        } else {
          const f = segN++;
          m.cal = pick([8, 9, 9]);
          m.prob = pick([35, 40, 45]);
          m.prop = PROP_FU[f % PROP_FU.length];
          m.icpfit = f % 9 !== 4;          // 2 de 19 empresas no calificadas
          m.okct = f % 6 !== 1;            // 3 de 19 contactos no eran los correctos
          m.fb = pick(FB_FU);
        }
        m.com = m.fb;
      }
      meetings.push(m);
      hIdx++;
    } else {
      // La mitad fue un primer intento de una empresa que después sí tuvo reunión
      let co: RadarCompany | undefined;
      if (failAlt++ % 2 === 0) {
        co = [...oppCos, ...segCos].find((c) => !failedFor.has(c.id) && firstMt.has(c.id) && firstMt.get(c.id)! > addDays(x.fecha, 5));
      }
      if (!co) co = failOnly.find((c) => !failedFor.has(c.id))!;
      failedFor.add(co.id);
      const m = mk(co, ctsOf(co)[0], x.fecha, x.failIdx! % 3 === 2 ? "Cancelada" : "No-show");
      meetings.push(m);
    }
  }
  schedCos.forEach((co, k) => {
    const ct = ctsOf(co)[0];
    const fecha = businessDay(addDays(GENERATED, 1 + k * 2));
    meetings.push({
      id: mId++, ct: ct.id, ctn: ct.n, co: co.id, emp: co.n, cargo: ct.cargo, pais: co.pais, sdr: co.sdr,
      agendada: businessDay(`2026-12-${String(8 + k).padStart(2, "0")}`), fecha, hora: HOURS[(k * 3) % HOURS.length], org: ORIGINS[k % ORIGINS.length],
      st: k === 4 ? "Reprogramada" : "Pendiente", need: NEEDS[k % NEEDS.length], ...(k === 4 ? { reprog: true } : {}),
    });
  });
  meetings.sort((x, y) => (x.fecha! < y.fecha! ? -1 : x.fecha! > y.fecha! ? 1 : 0)).forEach((m, k) => { m.id = k + 1; });
  // SDR de las empresas con reunión realizada: por turno, en orden de la
  // primera reunión, para que cada mes las tres tengan realizadas
  const turn = new Map<RadarCompany["id"], string>();
  for (const m of meetings) if (m.st === "Realizada" && !turn.has(m.co!)) turn.set(m.co!, SDRS[turn.size % SDRS.length]);
  for (const co of companies) {
    const sdr = turn.get(co.id);
    if (!sdr) continue;
    co.sdr = sdr;
    for (const c of contacts) if (c.co === co.id) c.sdr = sdr;
    for (const m of meetings) if (m.co === co.id) m.sdr = sdr;
  }
  // Empresas con reunión: asignadas entre 2 y 5 semanas antes de su primer agendamiento
  for (const co of companies) {
    const first = meetings.filter((m) => m.co === co.id).map((m) => m.agendada!).sort()[0];
    if (first) co.asg = prevBusinessDay(addDays(first, -int(14, 35)));
  }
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
