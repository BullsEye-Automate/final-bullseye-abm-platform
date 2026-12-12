import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { requireActiUser } from "@/lib/acti/server";
import { cancelPlanRequest, createPlanRequest, listClientPlanRequests, PlanRequestError } from "@/lib/acti/planRequests";

export const dynamic = "force-dynamic";

// Mi plan: solicitudes de cambio de plan del socio de la sesión
export async function GET() {
  const auth = await requireActiUser();
  if (auth.response) return auth.response;
  try {
    return NextResponse.json({ currentPlan: auth.s.member.plan, requests: await listClientPlanRequests(supabaseAdmin(), auth.s.user.clientId) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

// POST { plan, comment } pide el cambio
export async function POST(req: NextRequest) {
  const auth = await requireActiUser();
  if (auth.response) return auth.response;
  const b = await req.json().catch(() => ({}));
  try {
    return NextResponse.json({ request: await createPlanRequest(supabaseAdmin(), auth.s, b.plan, b.comment) });
  } catch (e) {
    if (e instanceof PlanRequestError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

// DELETE ?id= cancela una solicitud pendiente
export async function DELETE(req: NextRequest) {
  const auth = await requireActiUser();
  if (auth.response) return auth.response;
  const id = req.nextUrl.searchParams.get("id") ?? "";
  try {
    await cancelPlanRequest(supabaseAdmin(), auth.s.user.clientId, id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof PlanRequestError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
