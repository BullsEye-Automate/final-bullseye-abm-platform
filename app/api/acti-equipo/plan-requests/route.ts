import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { requireInternalUser } from "@/lib/acti/server";
import { canEditPlans } from "@/lib/acti/permissions";
import { listPlanRequestsForTeam, PlanRequestError, resolvePlanRequest } from "@/lib/acti/planRequests";

export const dynamic = "force-dynamic";

// Solicitudes de cambio de plan de los socios (las ve el equipo; resuelven PLAN_EDITORS)
export async function GET() {
  const auth = await requireInternalUser();
  if (auth.response) return auth.response;
  return NextResponse.json({ ...(await listPlanRequestsForTeam(supabaseAdmin())), canResolve: canEditPlans(auth.email) });
}

// POST { id, action: "aprobar" | "rechazar", note }
export async function POST(req: NextRequest) {
  const auth = await requireInternalUser();
  if (auth.response) return auth.response;
  if (!canEditPlans(auth.email)) return NextResponse.json({ error: "Solo Adolfo, Ingri y jkarmy@ resuelven cambios de plan" }, { status: 403 });
  const b = await req.json().catch(() => ({}));
  if (b.action !== "aprobar" && b.action !== "rechazar") return NextResponse.json({ error: "Acción inválida" }, { status: 400 });
  try {
    await resolvePlanRequest(supabaseAdmin(), String(b.id ?? ""), b.action === "aprobar", b.note, auth.email);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof PlanRequestError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
