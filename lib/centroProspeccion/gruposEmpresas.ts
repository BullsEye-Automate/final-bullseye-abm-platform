// Grupos empresariales con marcas de nombre y dominio distintos (21-dic-2026,
// pedido de Adolfo: se recomendó «Easy» para Umine Agente con «Cencosud» ya
// trabajada). Coincidir en grupo NO oculta la empresa: la deja con nota
// «Revisar a mano», porque hay clientes que sí trabajan cada marca por separado.
// Solo marcas inequívocas: nombre completo (sin tildes, sin país) o dominio.
// Para sumar un grupo basta una línea más.

type Group = { id: string; names: string[]; domains: string[] };

const GROUPS: Group[] = [
  { id: "Cencosud", names: ["cencosud", "jumbo", "santa isabel", "supermercados santa isabel", "easy", "tiendas paris", "paris cencosud"], domains: ["cencosud.com", "cencosud.cl", "jumbo.cl", "santaisabel.cl", "easy.cl", "paris.cl"] },
  { id: "Falabella", names: ["falabella", "sodimac", "tottus", "banco falabella", "mallplaza"], domains: ["falabella.com", "falabella.cl", "sodimac.cl", "sodimac.com", "tottus.cl", "tottus.com", "bancofalabella.cl", "mallplaza.com", "mallplaza.cl"] },
  { id: "Empresas SB", names: ["empresas sb", "salcobrand", "preunic", "pre unic"], domains: ["empresassb.cl", "sb.cl", "salcobrand.cl", "preunic.cl"] },
  { id: "Walmart", names: ["walmart", "lider", "acuenta"], domains: ["walmart.com", "walmartchile.cl", "lider.cl", "acuenta.cl"] },
  { id: "SMU", names: ["smu", "unimarc", "alvi"], domains: ["smu.cl", "unimarc.cl", "alvi.cl"] },
  { id: "Ripley", names: ["ripley", "banco ripley"], domains: ["ripley.cl", "ripley.com", "bancoripley.cl"] },
  { id: "Grupo Security", names: ["grupo security", "banco security", "vida security", "seguros vida security"], domains: ["security.cl", "bancosecurity.cl", "vidasecurity.cl"] },
  { id: "Tanner", names: ["tanner", "tanner servicios financieros", "tanner banco digital"], domains: ["tanner.cl", "tbd.cl"] },
  { id: "Bupa Chile", names: ["bupa", "integramedica", "isapre cruz blanca", "cruz blanca"], domains: ["bupa.cl", "integramedica.cl", "cruzblanca.cl"] },
  { id: "MK", names: ["mk", "grupo k"], domains: ["mk.cl"] },
];

const COUNTRY = new Set(["chile", "peru", "mexico", "colombia", "argentina", "brasil"]);
const LEGAL = new Set(["sa", "s", "a", "spa", "ltda", "limitada"]);
const clean = (s: string) =>
  s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
    .split(" ").filter((w) => w && !COUNTRY.has(w) && !LEGAL.has(w)).join(" ");

export function businessGroups(name: string, domain: string | null): string[] {
  const n = clean(name);
  return GROUPS.filter((g) => (!!n && g.names.includes(n)) || (!!domain && g.domains.includes(domain))).map((g) => g.id);
}
