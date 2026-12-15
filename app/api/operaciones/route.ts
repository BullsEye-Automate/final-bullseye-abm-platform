import { NextRequest, NextResponse } from "next/server";
import { currentUserEmail } from "@/lib/academiaSdr/server/client";
import { canSeeOperaciones } from "@/lib/operaciones/access";
import { validPeriodKey } from "@/lib/operaciones/compute";
import { buildOperaciones, loadLines, saveLines, todayChile } from "@/lib/operaciones/server";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Tablero de Operaciones (Análisis → Operaciones), solo canSeeOperaciones.
// GET ?check=1 → { allowed } (menú). GET ?periodo=YYYY-MM|YYYY-Tn|YYYY[&fresh=1] → tablero.
// GET ?lines=1 → tabla cliente ↔ líneas de Allo. PUT { lines } → la reemplaza.
export async function GET(req: NextRequest) {
  const email = await currentUserEmail();
  const allowed = canSeeOperaciones(email);
  const sp = req.nextUrl.searchParams;
  if (sp.get("check")) return NextResponse.json({ allowed });
  if (!allowed) return NextResponse.json({ error: "Sin acceso" }, { status: 403 });
  if (sp.get("lines")) return NextResponse.json(await loadLines());
  const cur = todayChile().slice(0, 7);
  // Período: ?periodo=2026-12 | 2026-T4 | 2026 (?month= sigue sirviendo)
  const month = validPeriodKey(sp.get("periodo") ?? sp.get("month"), cur);
  try {
    return NextResponse.json(await buildOperaciones(month, { fresh: sp.get("fresh") === "1" }));
  } catch (e: any) {
    console.error("operaciones:", e);
    return NextResponse.json({ error: e?.message ?? "Error" }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const email = await currentUserEmail();
  if (!canSeeOperaciones(email)) return NextResponse.json({ error: "Sin acceso" }, { status: 403 });
  const body = await req.json().catch(() => null);
  if (!body?.lines || typeof body.lines !== "object") return NextResponse.json({ error: "Falta lines" }, { status: 400 });
  return NextResponse.json({ lines: await saveLines(body.lines, email!) });
}
