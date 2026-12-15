// Tablero de Operaciones (dic-2026, pedido de Ingri): unificación de nombres
// de clientes y SDR entre la planilla de reuniones, «Asignación», Allo y el
// Centro de prospección. Sin dependencias de Node (lo usan las pruebas).

// Clave de comparación: minúsculas, sin tildes, sin espacios ni símbolos
export function normKey(s: string | null | undefined): string {
  return String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

// Alias de clientes (clave normalizada → nombre canónico). Incluye los slugs
// del Centro de prospección (clienteId) y los nombres de la planilla.
const CLIENT_ALIASES: Record<string, string> = {
  acidlab: "Acid Labs", acidlabs: "Acid Labs",
  apply: "Apply Digital", applydigital: "Apply Digital",
  ccch: "CChC", ccch2dafila: "CChC", cchc: "CChC", oticcchc: "CChC",
  ccchvalle: "CChC – Valle", cchcvalle: "CChC – Valle",
  dsac: "DSAC",
  ki: "KI Technologies", kitechnologies: "KI Technologies",
  nisum: "Nisum Chile", nisumchile: "Nisum Chile",
  nisumperu: "Nisum Perú", nisumcolombia: "Nisum Colombia",
  simplex: "Simplex",
  umine: "Umine",
  umine20: "Umine Agente", umineagente: "Umine Agente",
  gtalent: "G-Talent",
  srsolucionesdigitales: "SR Soluciones Digitales", srconsultores: "SR Soluciones Digitales",
  tdsynnex: "TD SYNNEX",
  bullseye: "BullsEye (interno)", bullseyeinterno: "BullsEye (interno)",
  coderslab: "CodersLab",
  noventiq: "Noventiq",
  crossnet: "Crossnet",
  vigatec: "Vigatec",
  grupotress: "Grupo Tress",
};
const CANONICAL_CLIENTS = new Set(Object.values(CLIENT_ALIASES));
for (const c of CANONICAL_CLIENTS) CLIENT_ALIASES[normKey(c)] = c;

// Nisum Chile, Perú, Colombia y KI cuentan como un solo cliente en la cartera
const NISUM_GROUP = new Set(["Nisum Chile", "Nisum Perú", "Nisum Colombia", "KI Technologies"]);
export function carteraKey(client: string): string {
  return NISUM_GROUP.has(client) ? "Nisum (grupo)" : client;
}

export type Unmatched = { clients: Map<string, number>; people: Map<string, number> };
export function newUnmatched(): Unmatched {
  return { clients: new Map(), people: new Map() };
}

// Nombre canónico del cliente; si no calza con la tabla de alias se deja el
// nombre tal cual (sin espacios de más) y se anota para corregir alias.
export function canonClient(raw: string | null | undefined, um?: Unmatched): string {
  const k = normKey(raw);
  if (!k) return "";
  const hit = CLIENT_ALIASES[k];
  if (hit) return hit;
  const name = String(raw).trim().replace(/\s+/g, " ");
  if (um) um.clients.set(name, (um.clients.get(name) ?? 0) + 1);
  return name;
}

// Personas: clave = primer nombre normalizado, con excepciones
const FIXED_PEOPLE: Record<string, string> = {
  angeles: "María de los Ángeles Pérez",
  mariajose: "María José Espinoza",
  jacqueline: "Jacqueline Fuentes",
  consuelo: "Consuelo Contador",
  pamela: "Pamela Alveal",
  david: "David Stevens",
};
const FIRST_NAME_ALIASES: Record<string, string> = { nico: "nicolle", jacque: "jacqueline", lore: "lorena", matias: "matias" };
export function personKey(raw: string | null | undefined): string {
  const full = normKey(raw);
  if (!full) return "";
  if (full.startsWith("mariadelosangeles") || full === "angeles") return "angeles";
  if (full.startsWith("mariajose") || full.includes("cote")) return "mariajose";
  const first = normKey(String(raw).trim().split(/\s+/)[0]);
  if (first === "jaqueline" || first === "jacqueline") return "jacqueline";
  if (first === "consu" || first === "consuelo") return "consuelo";
  return FIRST_NAME_ALIASES[first] ?? first;
}

// Personas que no entran a la reportería de SDR (mismo criterio que Células SDR)
const EXCLUDED = new Set(["adolfomadriz", "josepabloalvarez"]);
export function isExcludedPerson(raw: string | null | undefined): boolean {
  return EXCLUDED.has(normKey(raw));
}

// Registro de nombres visibles: fijo para las excepciones y, para el resto,
// el nombre más completo visto (sin paréntesis), primero el de la planilla.
export class PeopleRegistry {
  private names = new Map<string, string>();
  see(raw: string | null | undefined): string {
    const k = personKey(raw);
    if (!k) return "";
    if (FIXED_PEOPLE[k]) { this.names.set(k, FIXED_PEOPLE[k]); return k; }
    const clean = String(raw).replace(/\(.*?\)/g, "").trim().replace(/\s+/g, " ");
    const prev = this.names.get(k);
    if (!prev || clean.split(" ").length > prev.split(" ").length) this.names.set(k, clean);
    return k;
  }
  name(k: string): string {
    return this.names.get(k) ?? FIXED_PEOPLE[k] ?? k;
  }
}
