import { NextResponse } from "next/server";
import { requireActiUser } from "@/lib/acti/server";
import { pulsoAllowedSlugs, sanitizePulsoDataset } from "@/lib/acti/pulso";
import { loadClientSettings, loadRadarConfig, loadSnapshot, subAccounts } from "@/lib/radarAbm/server/store";
import { loadFeedbackOverlay } from "@/lib/radarAbm/server/sheetMeetings";
import { applyFeedback } from "@/lib/radarAbm/fetchDataset";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// ACTI · Pulso ABM del socio. El client_id sale de la sesión y las vistas del
// plan (lib/acti/plans.ts). A diferencia del portal, el informe se arma en el
// servidor y llega ya filtrado (sin nombres de contactos sin reunión si el
// plan no trae Pulso completo): el navegador no recibe el archivo original.
export async function GET() {
  const { s, response } = await requireActiUser();
  if (!s) return response;
  const views = pulsoAllowedSlugs(s.plan.pulsoViews);
  if (!views.length) return NextResponse.json({ error: "Tu plan no incluye Pulso ABM" }, { status: 403 });
  try {
    const [settings, snapshot, config] = await Promise.all([loadClientSettings(s.user.clientId), loadSnapshot(s.user.clientId, "full"), loadRadarConfig()]);
    if (!snapshot?.dataset) return NextResponse.json({ dataset: null, views, reason: "pending" });
    const feedback = await loadFeedbackOverlay(s.user.clientId, subAccounts(settings)).catch(() => ({}));
    const dataset = sanitizePulsoDataset(applyFeedback(snapshot.dataset, feedback as any)!, s.plan.pulsoShowContacts);
    const safeConfig = { ...config, properties: {}, contactAliases: {}, companyAliases: {} };
    return NextResponse.json({ dataset, config: safeConfig, views });
  } catch (err) {
    console.error("ACTI Pulso ABM:", err);
    return NextResponse.json({ error: "No se pudo cargar el informe" }, { status: 500 });
  }
}
