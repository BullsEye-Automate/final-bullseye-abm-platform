import type { SupabaseClient } from "@supabase/supabase-js";
import { linkedinSlug } from "./sync";

// Base de contactos como primera fuente de Contactos IA (dic-2026, pedido de
// BullsEye): antes de la base de personas de Lemlist se miran las personas que
// ya tenemos en todos los HubSpot (el de BullsEye y los propios de los
// clientes), con su celular, correo y LinkedIn y la calidad que ya sabemos
// (Allo, rebotes, «ya no trabaja ahí»). Así no se gastan créditos en datos que
// ya están y la prospectora ve cuándo un contacto es antiguo y hay que verificarlo.

export const VERIFY_AFTER_MONTHS = 3;

type QMap = Record<string, { st?: string; why?: string; last?: string; at?: string }>;
type BaseRow = {
  person_key: string; name: string | null; title: string | null; company: string | null; company_domain: string | null;
  country: string | null; linkedin: string | null; email: string | null; mobiles: string[] | null; mobiles_maybe: string[] | null;
  sources: { s: string; id: string; c: string | null }[] | null;
  phone_quality?: QMap | null; email_quality?: QMap | null; left_company?: { why?: string; at?: string } | null;
};

export type BaseCandidate = {
  lead_id: string; full_name: string; title: string | null; linkedin_url: string | null; location: string | null;
  seniority: null; department: null; summary: null; company_name: string; company_domain: string | null; company_linkedin_url: null;
  email: string | null; phone: string | null; hubspot_contact_id: string | null;
};

// Lo que la pantalla muestra junto a cada contacto
export type BaseMeta = {
  creado: string | null;      // registro más antiguo en nuestros HubSpot
  meses: number | null;
  verificado: string | null;  // contestó en Allo (fecha de la última llamada) en los últimos 90 días
  malo: boolean;              // todos sus celulares están marcados como malos
  dejo: string | null;        // ya no trabajaría en la empresa (motivo)
  hubspots: number;           // en cuántos HubSpot está
};

const COLS = "person_key, name, title, company, company_domain, country, linkedin, email, mobiles, mobiles_maybe, sources";
const Q_COLS = ", phone_quality, email_quality, left_company";

let qualityCols: boolean | null = null;
async function withQuality(db: SupabaseClient) {
  if (qualityCols != null) return qualityCols;
  const { error } = await db.from("contact_base").select("left_company").limit(1);
  return (qualityCols = !error);
}

const normCo = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
  .replace(/\b(s\.?a\.?s?|spa|ltda|limitada|s\.?a\.?c|inc|llc|ltd|corp|sociedad anonima)\b\.?/g, "").replace(/[^a-z0-9]+/g, " ").trim();

const goodPhone = (r: BaseRow) => {
  const q = r.phone_quality ?? {};
  return [...(r.mobiles ?? []), ...(r.mobiles_maybe ?? [])].find((m) => q[m]?.st !== "malo") ?? null;
};
const goodEmail = (r: BaseRow) => (r.email && (r.email_quality ?? {})[r.email]?.st !== "malo" ? r.email : null);

export function metaOf(r: BaseRow, now = Date.now()): BaseMeta {
  const dates = (r.sources ?? []).map((x) => x.c).filter((x): x is string => !!x).sort();
  const creado = dates[0] ?? null;
  const meses = creado ? Math.floor((now - new Date(creado).getTime()) / (30.44 * 86400_000)) : null;
  const q = r.phone_quality ?? {};
  const okLast = Object.values(q).filter((v) => v.st === "ok").map((v) => v.last ?? v.at ?? "").sort().pop() || null;
  const verificado = okLast && now - new Date(okLast).getTime() <= 90 * 86400_000 ? okLast : null;
  const phones = [...(r.mobiles ?? []), ...(r.mobiles_maybe ?? [])];
  return {
    creado, meses, verificado,
    malo: phones.length > 0 && phones.every((m) => q[m]?.st === "malo"),
    dejo: r.left_company?.why ?? null,
    hubspots: new Set((r.sources ?? []).map((x) => x.s)).size,
  };
}

// Personas de la empresa en nuestra base (por dominio del correo corporativo o
// nombre de la empresa). Quien ya no trabaja ahí no se sugiere.
export async function findBaseEmployees(db: SupabaseClient, company: { name: string; domain: string | null }, max = 200): Promise<BaseCandidate[]> {
  const cols = COLS + ((await withQuality(db)) ? Q_COLS : "");
  const rows = new Map<string, BaseRow>();
  const take = (data: unknown) => { for (const r of (data ?? []) as BaseRow[]) rows.set(r.person_key, r); };
  if (company.domain) {
    const { data } = await db.from("contact_base").select(cols).eq("company_domain", company.domain.toLowerCase()).limit(max);
    take(data);
  }
  const name = company.name.trim();
  if (name.length >= 3 && rows.size < max) {
    // Coincidencia de nombre exacta (sin mayúsculas); luego se compara normalizado
    const { data } = await db.from("contact_base").select(cols).ilike("company", name.replace(/[%_]/g, " ")).limit(max);
    const target = normCo(name);
    take(((data ?? []) as unknown as BaseRow[]).filter((r) => r.company && normCo(r.company) === target));
  }
  return Array.from(rows.values())
    .filter((r) => r.name && !r.left_company)
    .slice(0, max)
    .map((r) => ({
      lead_id: `cb:${r.person_key}`,
      full_name: r.name!,
      title: r.title,
      linkedin_url: r.linkedin,
      location: r.country,
      seniority: null, department: null, summary: null,
      company_name: company.name,
      company_domain: company.domain,
      company_linkedin_url: null,
      email: goodEmail(r),
      phone: goodPhone(r),
      hubspot_contact_id: null,
    }));
}

// Datos de la base para mostrar junto a los contactos sugeridos (por LinkedIn,
// correo o la clave de la base)
export async function baseMetaFor(db: SupabaseClient, contacts: { id: string; lead_id: string; linkedin_url: string | null; email: string | null }[]): Promise<Record<string, BaseMeta>> {
  const keyOf = new Map<string, string[]>();
  for (const c of contacts) {
    const keys: string[] = [];
    if (c.lead_id.startsWith("cb:")) keys.push(c.lead_id.slice(3));
    const li = linkedinSlug(c.linkedin_url);
    if (li) keys.push(`li:${li}`);
    if (c.email) keys.push(`em:${c.email.trim().toLowerCase()}`);
    if (keys.length) keyOf.set(c.id, keys);
  }
  const all = Array.from(new Set(Array.from(keyOf.values()).flat()));
  if (!all.length) return {};
  const cols = "person_key, sources, mobiles, mobiles_maybe" + ((await withQuality(db)) ? Q_COLS : "");
  const byKey = new Map<string, BaseRow>();
  for (let i = 0; i < all.length; i += 150) {
    const { data } = await db.from("contact_base").select(cols).in("person_key", all.slice(i, i + 150));
    for (const r of (data ?? []) as unknown as BaseRow[]) byKey.set(r.person_key, r);
  }
  const out: Record<string, BaseMeta> = {};
  for (const [id, keys] of Array.from(keyOf.entries())) {
    const r = keys.map((k) => byKey.get(k)).find(Boolean);
    if (r) out[id] = metaOf(r);
  }
  return out;
}
