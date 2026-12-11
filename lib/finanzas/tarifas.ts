// Tarifas de cobro por cliente (dic-2026, tabla entregada por Ingri) para
// Sistema → Reuniones a facturar. Cobro del mes = fee mensual + variable ×
// reuniones marcadas «Por facturar» + extras × cantidad ingresada a mano.
// Simplex no tiene variable fijo: se calcula por reunión según tramo SII y
// cargo (simplexUf). Montos en UF o USD (sin conversión: se suman por moneda).
// Para cambiar una tarifa, editar esta lista.

export type Money = { amt: number; cur: "UF" | "USD" };
export type Tariff = {
  key: string;            // nombre visible
  match: string[];        // nombres compactos (sin espacios ni tildes) que calzan con el cliente
  fee: Money;
  variable?: Money | "simplex";
  extra?: Money;
};

const uf = (amt: number): Money => ({ amt, cur: "UF" });
const usd = (amt: number): Money => ({ amt, cur: "USD" });

export const TARIFFS: Tariff[] = [
  { key: "Grupo Tress", match: ["grupotress", "tress"], fee: usd(2280), variable: usd(150), extra: usd(100) },
  { key: "Nisum Chile", match: ["nisumchile"], fee: uf(45) },
  { key: "Nisum Perú", match: ["nisumperu"], fee: uf(45) },
  { key: "Nisum Colombia", match: ["nisumcolombia"], fee: uf(45) },
  { key: "KI Technologies", match: ["kitechnologies", "kitecnology", "kitech"], fee: uf(45) },
  { key: "Crossnet", match: ["crossnet"], fee: uf(60), variable: uf(3), extra: uf(3.58) },
  { key: "Umine", match: ["umine"], fee: uf(60), variable: uf(3) },
  { key: "Acid Labs", match: ["acidlabs", "acidlab"], fee: uf(60), variable: uf(3), extra: usd(200) },
  { key: "Simplex", match: ["simplex"], fee: uf(60), variable: "simplex" },
  { key: "CChC", match: ["ccch", "cchc", "oticcchc"], fee: uf(67), variable: uf(3), extra: uf(7) },
  { key: "Apply Digital", match: ["applydigital", "apply"], fee: uf(60), variable: uf(3) },
  { key: "Vigatec", match: ["vigatec"], fee: uf(35), variable: uf(3) },
  { key: "Coderslab", match: ["coderslab"], fee: uf(48), variable: uf(3) },
  { key: "G-Talent", match: ["gtalent"], fee: uf(45), variable: uf(3) },
  { key: "TD Synnex", match: ["tdsynnex", "tydsynnex", "synnex"], fee: uf(30), variable: uf(3) },
  { key: "Noventiq", match: ["noventiq"], fee: usd(2500) },
];

export const compactName = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

// Tarifa del cliente (por el nombre que muestra la vista). Se compara el
// nombre compacto: igual o que empiece con alguna clave (ej. "Coderslab Chile").
export function tariffFor(label: string): Tariff | null {
  const c = compactName(label);
  if (!c) return null;
  for (const t of TARIFFS) if (t.match.some((m) => c === m)) return t;
  for (const t of TARIFFS) if (t.match.some((m) => m.length >= 4 && c.startsWith(m))) return t;
  return null;
}

// ── Simplex: UF por reunión según tramo SII y cargo ─────────────────────
// Chile: tramo 12 → GG 2 UF · CMO 1,5 UF · Head / Jefatura / Subgerente 1 UF;
// tramo 13 → Gerente y subgerente 2 UF · Champion (jefe) 1 UF.
// México: siempre la regla del tramo 13. Sin tramo o cargo reconocible queda
// sin sugerencia y se elige a mano en la vista.
export type SimplexSuggestion = { uf: number | null; why: string };
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function simplexUf(cargoRaw: string, paisRaw: string, tramoRaw: string | null): SimplexSuggestion {
  const cargo = fold(cargoRaw || "");
  const pais = fold(paisRaw || "");
  const mexico = /mexic/.test(pais);
  const tramoN = tramoRaw ? Number((tramoRaw.match(/\d+/) ?? [])[0]) : NaN;
  const rule = mexico ? 13 : tramoN === 12 || tramoN === 13 ? tramoN : null;
  if (!rule) return { uf: null, why: tramoRaw ? `Tramo SII «${tramoRaw}» sin tarifa definida: elegir a mano.` : "Sin tramo SII de la empresa: elegir a mano." };
  if (!cargo.trim()) return { uf: null, why: `Tramo ${rule}${mexico ? " (México)" : ""}, sin cargo: elegir a mano.` };
  const isSub = /subgerente|sub gerente|sub-gerente/.test(cargo);
  const isGG = !isSub && /gerente general|\bgg\b|\bceo\b|director(a)? general|country manager|general manager|managing director/.test(cargo);
  const isGerente = /gerente|\bmanager\b|director|\bc[a-z]o\b|chief/.test(cargo);
  const isJefe = /\bjef[ea]|jefatura|\bhead\b|coordinador|encargad|supervisor|lider|champion/.test(cargo);
  if (rule === 13) {
    if (isGG || isSub || isGerente) return { uf: 2, why: `Tramo 13${mexico ? " (México)" : ""}: gerente o subgerente = 2 UF.` };
    if (isJefe) return { uf: 1, why: `Tramo 13${mexico ? " (México)" : ""}: champion (jefe) = 1 UF.` };
    return { uf: null, why: `Tramo 13${mexico ? " (México)" : ""}: cargo no reconocido, elegir a mano.` };
  }
  if (isGG) return { uf: 2, why: "Tramo 12: gerente general = 2 UF." };
  if (isSub || isJefe) return { uf: 1, why: "Tramo 12: head / jefatura / subgerente = 1 UF." };
  if (isGerente) return { uf: 1.5, why: "Tramo 12: CMO / gerente de área = 1,5 UF." };
  return { uf: null, why: "Tramo 12: cargo no reconocido, elegir a mano." };
}
