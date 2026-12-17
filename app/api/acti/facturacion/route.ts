import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { requireActiUser } from "@/lib/acti/server";
import { isTrialPlan } from "@/lib/acti/plans";
import { ActiBillingError, closedBills, EMPTY_PROFILE, liveBill, loadBillingProfile, saveBillingProfile } from "@/lib/acti/billingServer";
import { missingProfileFields, profileComplete } from "@/lib/acti/payments";
import { chileToday } from "@/lib/acti/home";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Facturación del socio: mes en curso (en vivo) + historial de meses cerrados
// (con su estado de pago) + datos de facturación.
export async function GET() {
  const { s, response } = await requireActiUser();
  if (response) return response;
  const db = supabaseAdmin();
  const month = chileToday().slice(0, 7);
  const [current, history, profile] = await Promise.all([
    liveBill(db, s.member, s.config, month),
    closedBills(db, s.user.clientId),
    loadBillingProfile(db, s.user.clientId).catch(() => null),
  ]);
  const paidPlan = !isTrialPlan(s.plan) && (s.plan.baseUf > 0 || s.plan.perMeetingUf > 0);
  return NextResponse.json({
    current,
    history: history.filter((h) => h.month !== month),
    planName: s.plan.name,
    billingProfile: {
      data: profile ?? EMPTY_PROFILE,
      complete: profileComplete(profile),
      missing: missingProfileFields(profile),
      // Planes pagados deben tener los datos antes del primer cobro
      required: paidPlan,
      updatedAt: profile?.updated_at ?? null,
    },
  });
}

// PUT { razon_social, rut, giro, direccion, comuna, ciudad, contacto_nombre, contacto_email, contacto_telefono }
export async function PUT(req: NextRequest) {
  const { s, response } = await requireActiUser();
  if (response) return response;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Datos inválidos" }, { status: 400 });
  try {
    const saved = await saveBillingProfile(supabaseAdmin(), s.user.clientId, body, s.user.email ?? "socio");
    return NextResponse.json({ data: saved, complete: profileComplete(saved), missing: missingProfileFields(saved) });
  } catch (e) {
    if (e instanceof ActiBillingError) return NextResponse.json({ error: e.message, fields: e.fields ?? {} }, { status: e.status });
    console.error("acti facturacion datos:", e);
    return NextResponse.json({ error: "No se pudieron guardar los datos" }, { status: 500 });
  }
}
