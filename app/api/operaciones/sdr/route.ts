import { NextRequest, NextResponse } from "next/server";
import { currentUserEmail } from "@/lib/academiaSdr/server/client";
import { sdrAccess } from "@/lib/operaciones/access";
import { sdrView, validPeriodKey } from "@/lib/operaciones/compute";
import { buildOperaciones, todayChile } from "@/lib/operaciones/server";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Vista «Mis números» del Tablero de Operaciones.
// GET ?check=1 → { allowed, all } (menú).
// GET ?periodo=YYYY-MM|YYYY-Tn|YYYY[&sdr=<clave>][&fresh=1] → números de un SDR. Un SDR solo
// recibe los suyos (la clave se toma de su sesión); quien ve el tablero completo
// elige cualquiera y recibe además la lista de SDR para el selector.
export async function GET(req: NextRequest) {
  const email = await currentUserEmail();
  const acc = await sdrAccess(email);
  const allowed = acc.all || !!acc.key;
  const sp = req.nextUrl.searchParams;
  if (sp.get("check")) return NextResponse.json({ allowed, all: acc.all });
  if (!allowed) return NextResponse.json({ error: "Tu correo no calza con un SDR de la Maestra" }, { status: 403 });
  const cur = todayChile().slice(0, 7);
  // Período: ?periodo=2026-12 | 2026-T4 | 2026 (?month= sigue sirviendo)
  const month = validPeriodKey(sp.get("periodo") ?? sp.get("month"), cur);
  try {
    const d = await buildOperaciones(month, { fresh: sp.get("fresh") === "1" });
    const list = acc.all ? d.sdrs.map((s) => ({ key: s.key, nombre: s.nombre, meta: s.meta })) : null;
    const key = acc.all ? sp.get("sdr") || d.sdrs.find((s) => s.meta > 0)?.key || d.sdrs[0]?.key || "" : acc.key!;
    const view = sdrView(d, key);
    return NextResponse.json({
      view, list, all: acc.all, generatedAt: d.generatedAt, sources: d.sources,
      nombre: view?.sdr.nombre ?? acc.name ?? null,
    });
  } catch (e: any) {
    console.error("operaciones/sdr:", e);
    return NextResponse.json({ error: e?.message ?? "Error" }, { status: 500 });
  }
}
