import { NextRequest, NextResponse } from "next/server";
import { currentUserEmail } from "@/lib/academiaSdr/server/client";
import { canManageMail, getMailMode, getSnapshot, mailContent, pendingFor, previewDay, renderMail, sendDaily, sendTest, setMailMode } from "@/lib/dashboardSdr/compromisosMail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Compromisos de las llamadas de un SDR, con sesión:
//   GET  ?sdr=<clave>[&fresh=1]  → sus compromisos + modo del correo
//   GET  ?sdr=<clave>&html=1     → vista previa del correo
//   GET  ?plan=1                 → a quién le tocaría hoy, sin enviar (solo Ingri)
//   POST { action: "today" }     → los correos de hoy, una vez por persona (solo Ingri, con el envío activo)
//   POST { sdr, action: "test" } → le llega solo a Ingri
//   POST { action: "mode", mode: "activo" | "apagado" } → solo Ingri
const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function GET(req: NextRequest) {
  try {
    const email = await currentUserEmail();
    if (!email) return fail("Sin sesión", 401);
    const q = req.nextUrl.searchParams, sdr = q.get("sdr") ?? "";
    if (q.get("plan") === "1") return canManageMail(email) ? NextResponse.json(await previewDay()) : fail("Solo Ingri puede revisar los envíos.", 403);
    if (!sdr) return fail("Falta el SDR", 400);
    const snap = await getSnapshot(q.get("fresh") === "1");
    if (q.get("html") === "1") {
      const m = await mailContent(snap, sdr);
      if (!m) return fail("Este SDR no tiene reuniones por confirmar ni compromisos pendientes hoy: no habría correo.", 404);
      return new NextResponse(renderMail(snap, m, false).html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
    }
    const g = await pendingFor(snap, sdr);
    // El teléfono no viaja al navegador (regla del dashboard)
    const strip = <T extends { phone: string; line: string }>(l: T[]) => l.map(({ phone: _p, line, ...x }) => ({ ...x, client: snap.lines[line] || null }));
    const can = canManageMail(email);
    return NextResponse.json({
      at: snap.at, today: snap.today, warnings: snap.warnings,
      pending: g ? { today: strip(g.today), late: strip(g.late), undated: strip(g.undated), next: strip(g.next) } : null,
      canManage: can, mail: can ? await getMailMode() : null,
    });
  } catch (err) {
    console.error("Error en /api/sdr/compromisos:", err);
    return fail((err as Error).message || "Error interno", 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const email = await currentUserEmail();
    if (!email) return fail("Sin sesión", 401);
    if (!canManageMail(email)) return fail("Solo Ingri puede probar o activar este correo.", 403);
    const b = await req.json().catch(() => null);
    if (b?.action === "test") return NextResponse.json(await sendTest(String(b?.sdr ?? "")));
    if (b?.action === "today") return NextResponse.json(await sendDaily(true));
    if (b?.action === "mode" && (b?.mode === "activo" || b?.mode === "apagado")) {
      await setMailMode(b.mode, email);
      return NextResponse.json({ mail: await getMailMode() });
    }
    return fail("Acción inválida", 400);
  } catch (err) {
    console.error("Error en /api/sdr/compromisos:", err);
    return fail((err as Error).message || "Error interno", 500);
  }
}
