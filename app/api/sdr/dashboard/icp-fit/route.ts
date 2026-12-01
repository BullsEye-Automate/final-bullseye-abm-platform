import { NextRequest, NextResponse } from "next/server";
import { currentUserEmail } from "@/lib/academiaSdr/server/client";
import { supabaseAdmin } from "@/lib/supabase";
import { normTitle, scoreTitlesForClient } from "@/lib/wishlistContacts";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Dashboard SDR → columna «Calce ICP» de la tabla de contactos (1-dic-2026, pedido de BullsEye).
//   POST { items: { [clientId]: string[] cargos } } → { fits: { [clientId]: { [cargo]: { fit, why } } }, noIcp: clientId[] }
// Misma IA y caché que la ficha / Contactos IA (persona_title_scores): solo cobra cargos nuevos.
const MAX_CLIENTS = 15, MAX_TITLES = 400;

export async function POST(req: NextRequest) {
  try {
    const email = await currentUserEmail();
    if (!email) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
    const b = await req.json().catch(() => null);
    const items = (b?.items && typeof b.items === "object" ? b.items : {}) as Record<string, unknown>;
    const db = supabaseAdmin();
    const fits: Record<string, Record<string, { fit: number; why: string }>> = {};
    const noIcp: string[] = [];
    await Promise.all(Object.entries(items).slice(0, MAX_CLIENTS).map(async ([clientId, raw]) => {
      if (!/^[\w-]{1,64}$/.test(clientId)) return;
      const titles = Array.from(new Set((Array.isArray(raw) ? raw : []).map((t) => String(t ?? "").trim()).filter(Boolean))).slice(0, MAX_TITLES);
      if (!titles.length) return;
      try {
        const norm = Array.from(new Set(titles.map(normTitle).filter(Boolean)));
        const { scores, hasIcp } = await scoreTitlesForClient(db, clientId, norm);
        if (!hasIcp) { noIcp.push(clientId); return; }
        const out: Record<string, { fit: number; why: string }> = {};
        for (const t of titles) { const s = scores.get(normTitle(t)); if (s) out[t] = { fit: s.fit_score, why: s.reason }; }
        fits[clientId] = out;
      } catch (e) { console.error("icp-fit", clientId, (e as Error).message); }
    }));
    return NextResponse.json({ fits, noIcp });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message || "Error interno" }, { status: 500 });
  }
}
