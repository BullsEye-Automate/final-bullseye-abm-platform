import type { SupabaseClient } from "@supabase/supabase-js";
import { listActiMembers, loadActiConfig } from "@/lib/acti/server";
import { PLAN_EDITORS } from "@/lib/acti/permissions";
import { currentMonth } from "@/lib/acti/quota";
import { normalizeName } from "@/lib/syncMeetings";
import { escHtml, sendActiMail } from "@/lib/acti/mail";

// ACTI · solicitudes de los socios para el equipo (con plan, prioridad y la
// marca "Alta demanda") y alertas de alta demanda.
//
// Alta demanda = la misma empresa (por dominio o, sin dominio, por nombre)
// pedida en el mes por `highDemandSocios` socios distintos o más. Para el
// equipo es la señal para coordinar los contactos entre socios; en las
// recomendaciones del socio la demanda ya baja la prioridad (lib/acti/reco.ts).

export type TeamRequest = {
  id: string;
  clientId: string;
  clientName: string;
  plan: string;
  priority: number;
  company: string;
  domain: string | null;
  status: string;            // en_cola | liberada
  releaseError: string | null;
  wishlistStatus: string | null;
  contactsStatus: string | null;
  origin: string;
  fit: number | null;
  createdAt: string;
  demand: number;            // socios distintos que la pidieron en el mes
  highDemand: boolean;
};

export const companyKey = (domain: string | null, name: string) => (domain ? `d:${domain.toLowerCase()}` : `n:${normalizeName(name)}`);

// Agrupa por empresa y cuenta socios distintos (función pura, la usan las pruebas)
export function demandGroups<T extends { clientId: string; domain: string | null; company: string }>(rows: T[]) {
  const groups = new Map<string, Set<string>>();
  for (const r of rows) {
    const k = companyKey(r.domain, r.company);
    const s = groups.get(k) ?? new Set<string>();
    s.add(r.clientId);
    groups.set(k, s);
  }
  return groups;
}

export async function loadTeamRequests(db: SupabaseClient, month = currentMonth()) {
  const config = await loadActiConfig(db);
  const threshold = config.params.highDemandSocios;
  const { data, error } = await db
    .from("acti_requests")
    .select("id, client_id, company_name, domain, status, release_error, wishlist_id, origin, fit_score, priority, created_at")
    .eq("month", month)
    .neq("status", "cancelada")
    .order("priority", { ascending: false })
    .order("created_at", { ascending: true })
    .limit(5000);
  if (error) throw new Error(error.message);
  const raw = (data ?? []) as {
    id: string; client_id: string; company_name: string; domain: string | null; status: string; release_error: string | null;
    wishlist_id: string | null; origin: string; fit_score: number | null; priority: number; created_at: string;
  }[];
  const { members } = await listActiMembers(db);
  const planBy = new Map(members.map((m) => [m.client_id, m.plan]));
  const ids = [...new Set(raw.map((r) => r.client_id))];
  const wlIds = raw.map((r) => r.wishlist_id).filter((x): x is string => !!x);
  const [{ data: clients }, { data: wls }] = await Promise.all([
    ids.length ? db.from("clients").select("id, name").in("id", ids) : Promise.resolve({ data: [] }),
    wlIds.length ? db.from("client_wishlist").select("id, status, contacts_status").in("id", wlIds) : Promise.resolve({ data: [] }),
  ]);
  const names = new Map(((clients ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name]));
  const wlBy = new Map(((wls ?? []) as { id: string; status: string; contacts_status: string | null }[]).map((w) => [w.id, w]));
  const groups = demandGroups(raw.map((r) => ({ clientId: r.client_id, domain: r.domain, company: r.company_name })));

  const requests: TeamRequest[] = raw.map((r) => {
    const demand = groups.get(companyKey(r.domain, r.company_name))?.size ?? 1;
    const wl = r.wishlist_id ? wlBy.get(r.wishlist_id) : undefined;
    const plan = planBy.get(r.client_id);
    return {
      id: r.id,
      clientId: r.client_id,
      clientName: names.get(r.client_id) ?? "—",
      plan: plan ? config.plans[plan].name : "—",
      priority: r.priority,
      company: r.company_name,
      domain: r.domain,
      status: r.status,
      releaseError: r.release_error,
      wishlistStatus: wl?.status ?? null,
      contactsStatus: wl?.contacts_status ?? null,
      origin: r.origin,
      fit: r.fit_score,
      createdAt: r.created_at,
      demand,
      highDemand: demand >= threshold,
    };
  });

  // Resumen de alta demanda: una fila por empresa con sus socios
  const hot = new Map<string, { company: string; domain: string | null; socios: { name: string; plan: string }[] }>();
  for (const r of requests.filter((x) => x.highDemand)) {
    const k = companyKey(r.domain, r.company);
    const h = hot.get(k) ?? { company: r.company, domain: r.domain, socios: [] };
    if (!h.socios.some((s) => s.name === r.clientName)) h.socios.push({ name: r.clientName, plan: r.plan });
    hot.set(k, h);
  }
  return { month, threshold, requests, highDemand: [...hot.entries()].map(([key, v]) => ({ key, ...v })) };
}

// Destinatarios de las alertas ACTI del equipo: ACTI_ALERTS_TO o PLAN_EDITORS
export const teamAlertRecipients = () =>
  (process.env.ACTI_ALERTS_TO ? process.env.ACTI_ALERTS_TO.split(",") : PLAN_EDITORS).map((e) => e.trim().toLowerCase()).filter(Boolean);

// Alerta de alta demanda (cron acti-cola): una vez por empresa y mes, en un solo correo
export async function alertHighDemand(db: SupabaseClient) {
  const { month, threshold, highDemand } = await loadTeamRequests(db);
  if (!highDemand.length) return { alerted: 0 };
  const keys = highDemand.map((h) => `acti_alta_demanda:${month}:${h.key}`);
  const { data: seen } = await db.from("allo_response_cache").select("cache_key").in("cache_key", keys);
  const done = new Set(((seen ?? []) as { cache_key: string }[]).map((r) => r.cache_key));
  const fresh = highDemand.filter((h) => !done.has(`acti_alta_demanda:${month}:${h.key}`));
  if (!fresh.length) return { alerted: 0 };

  const items = fresh
    .map((h) => `<li><b>${escHtml(h.company)}</b>${h.domain ? ` (${escHtml(h.domain)})` : ""}: ${h.socios.map((s) => `${escHtml(s.name)} · ${escHtml(s.plan)}`).join(", ")}</li>`)
    .join("");
  const sent = await sendActiMail(
    teamAlertRecipients(),
    `ACTI · Alta demanda: ${fresh.length} ${fresh.length === 1 ? "empresa pedida" : "empresas pedidas"} por ${threshold}+ socios`,
    `<p>Estas empresas las pidieron ${threshold} o más socios ACTI este mes. Coordina los contactos para no llegar a la misma persona desde varios socios:</p><ul>${items}</ul>`,
    { href: "/acti-equipo", label: "Ver solicitudes ACTI" }
  ).catch((e) => {
    console.error("acti alta demanda correo:", e);
    return false;
  });
  if (!sent) return { alerted: 0 };
  const expires = new Date(Date.now() + 120 * 86_400_000).toISOString();
  await db.from("allo_response_cache").upsert(
    fresh.map((h) => ({ cache_key: `acti_alta_demanda:${month}:${h.key}`, response: { at: new Date().toISOString(), socios: h.socios.length }, expires_at: expires })),
    { onConflict: "cache_key" }
  );
  return { alerted: fresh.length };
}
