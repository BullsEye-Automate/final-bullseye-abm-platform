import type { SupabaseClient } from "@supabase/supabase-js";
import { PLAN_IDS, type ActiPlanId } from "@/lib/acti/plans";
import { PLAN_EDITORS } from "@/lib/acti/permissions";
import { getActiMember, loadActiConfig, saveActiMember, type ActiSession } from "@/lib/acti/server";
import { escHtml, sendActiMail } from "@/lib/acti/mail";

// ACTI · Mi plan → solicitud de cambio de plan. El socio la pide; el equipo
// (PLAN_EDITORS) la aprueba o rechaza. Aprobar cambia el plan del socio con
// saveActiMember (queda en acti_members_log). No cobra nada automáticamente.

export class PlanRequestError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export type PlanRequest = {
  id: string;
  client_id: string;
  current_plan: ActiPlanId;
  requested_plan: ActiPlanId;
  comment: string | null;
  status: "pendiente" | "aprobada" | "rechazada" | "cancelada";
  requested_by: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  resolution_note: string | null;
  created_at: string;
};

const COLS = "id, client_id, current_plan, requested_plan, comment, status, requested_by, resolved_by, resolved_at, resolution_note, created_at";
export const PLAN_REQUESTS_MIGRATION = "Falta correr la migración supabase/20261212_acti_fase5_migration.sql";
const missing = (m: string | undefined) => !!m && /acti_plan_requests|does not exist|relation/i.test(m);

export async function listClientPlanRequests(db: SupabaseClient, clientId: string): Promise<PlanRequest[]> {
  const { data, error } = await db.from("acti_plan_requests").select(COLS).eq("client_id", clientId).order("created_at", { ascending: false }).limit(20);
  if (error) {
    if (missing(error.message)) return [];
    throw new Error(error.message);
  }
  return (data ?? []) as PlanRequest[];
}

export async function createPlanRequest(db: SupabaseClient, s: ActiSession, requested: unknown, comment: unknown) {
  if (!(PLAN_IDS as unknown[]).includes(requested)) throw new PlanRequestError("Elige un plan válido");
  const plan = requested as ActiPlanId;
  if (plan === s.member.plan) throw new PlanRequestError("Ya estás en ese plan");
  const note = typeof comment === "string" ? comment.trim().slice(0, 1000) || null : null;
  const { data, error } = await db
    .from("acti_plan_requests")
    .insert({ client_id: s.user.clientId, current_plan: s.member.plan, requested_plan: plan, comment: note, requested_by: s.user.email })
    .select(COLS)
    .single();
  if (error) {
    if (error.code === "23505") throw new PlanRequestError("Ya tienes una solicitud de cambio pendiente.", 409);
    if (missing(error.message)) throw new PlanRequestError("La solicitud de cambio de plan aún no está disponible.", 503);
    throw new Error(error.message);
  }
  const plans = s.config.plans;
  await sendActiMail(
    [...PLAN_EDITORS, s.member.kam_email],
    `ACTI · ${s.user.clientName} pide cambiar a ${plans[plan].name}`,
    `<p><b>${escHtml(s.user.clientName)}</b> pidió pasar del plan <b>${escHtml(plans[s.member.plan].name)}</b> al plan <b>${escHtml(plans[plan].name)}</b>.</p>` +
      (note ? `<p>Comentario: ${escHtml(note)}</p>` : "") +
      `<p>Lo pidió ${escHtml(s.user.email)}. Apruébala o recházala en ACTI → Red de Negocios → Socios.</p>`,
    { href: "/acti-equipo", label: "Abrir Red de Negocios" }
  ).catch((e) => console.error("acti plan correo:", e));
  return data as PlanRequest;
}

export async function cancelPlanRequest(db: SupabaseClient, clientId: string, id: string) {
  const { data, error } = await db.from("acti_plan_requests").update({ status: "cancelada" }).eq("id", id).eq("client_id", clientId).eq("status", "pendiente").select("id");
  if (error) throw new Error(error.message);
  if (!data?.length) throw new PlanRequestError("La solicitud ya no está pendiente", 409);
}

// Equipo: pendientes (y las últimas resueltas) con el nombre del socio
export async function listPlanRequestsForTeam(db: SupabaseClient) {
  const { data, error } = await db.from("acti_plan_requests").select(COLS).order("created_at", { ascending: false }).limit(100);
  if (error) return { requests: [], ready: !missing(error.message) };
  const rows = (data ?? []) as PlanRequest[];
  const ids = [...new Set(rows.map((r) => r.client_id))];
  const { data: clients } = ids.length ? await db.from("clients").select("id, name").in("id", ids) : { data: [] };
  const names = new Map(((clients ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name]));
  return { requests: rows.map((r) => ({ ...r, client_name: names.get(r.client_id) ?? "—" })), ready: true };
}

export async function resolvePlanRequest(db: SupabaseClient, id: string, approve: boolean, noteRaw: unknown, by: string) {
  const { data: req } = await db.from("acti_plan_requests").select(COLS).eq("id", id).maybeSingle();
  if (!req) throw new PlanRequestError("Solicitud no encontrada", 404);
  const r = req as PlanRequest;
  if (r.status !== "pendiente") throw new PlanRequestError("La solicitud ya fue resuelta", 409);
  const note = typeof noteRaw === "string" ? noteRaw.trim().slice(0, 1000) || null : null;
  const member = await getActiMember(r.client_id, db);
  if (!member) throw new PlanRequestError("El cliente ya no es socio ACTI", 409);

  // Marca primero la solicitud (condicionada a seguir pendiente) y después cambia el plan
  const { data: upd, error } = await db
    .from("acti_plan_requests")
    .update({ status: approve ? "aprobada" : "rechazada", resolved_by: by, resolved_at: new Date().toISOString(), resolution_note: note })
    .eq("id", id)
    .eq("status", "pendiente")
    .select("id");
  if (error) throw new Error(error.message);
  if (!upd?.length) throw new PlanRequestError("La solicitud ya fue resuelta", 409);

  if (approve) {
    // Freemium → pagado: pasa a activo. Pagado → Freemium: nueva prueba desde hoy.
    const toTrial = r.requested_plan === "freemium";
    const today = new Date().toISOString().slice(0, 10);
    await saveActiMember(
      r.client_id,
      {
        is_acti: true,
        plan: r.requested_plan,
        status: toTrial ? "en_prueba" : member.status === "en_prueba" ? "activo" : member.status,
        ...(toTrial ? { trial_start: today, trial_end: null } : {}),
      },
      by
    );
  }

  const config = await loadActiConfig(db);
  const p = config.plans[r.requested_plan];
  await sendActiMail(
    [r.requested_by],
    approve ? `Tu cambio al plan ${p.name} fue aprobado` : `Sobre tu solicitud de cambio al plan ${p.name}`,
    approve
      ? `<p>Tu cuenta ya está en el plan <b>${escHtml(p.name)}</b>. Los nuevos cupos y vistas ya están disponibles.</p>`
      : `<p>Por ahora no aplicamos el cambio al plan <b>${escHtml(p.name)}</b>.</p>` + (note ? `<p>${escHtml(note)}</p>` : "") + `<p>Tu ejecutivo de BullsEye te contactará.</p>`,
    { href: "/acti/mi-plan", label: "Ver Mi plan" }
  ).catch((e) => console.error("acti plan correo:", e));
}
