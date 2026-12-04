import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { readyClientIds } from "@/lib/centroProspeccion/intel/readiness";
import { planningMonday, runClientIntel } from "@/lib/centroProspeccion/intel/run";
import { sendStockMail } from "@/lib/centroProspeccion/intel/stockMail";
import { allocateWeek } from "@/lib/centroProspeccion/intel/allocate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Desde dic-2026 calcula el stock para la semana siguiente (sin IA, segundos por
// cliente) y, cuando están todos, manda el correo del viernes a la líder.
// Vercel Cron (viernes, ver vercel.json): Inteligencia de la semana de cada
// cliente listo para el motor (checklist de preparación). Igual que
// /api/cron/radar-abm-sync (nov-2026): los clientes corren en esta misma
// ejecución, de a 2, sin llamarse a sí misma por HTTP (las invocaciones
// lanzadas por fetch quedaban sin terminar). Cada corrida toma los que faltan
// y vercel.json la repite varias veces el viernes; los que ya tienen la
// inteligencia de la semana se saltan (?all=1 los rehace). ?client_id= corre
// uno solo a mano.

// No se empieza un cliente nuevo pasado este punto: cada análisis toma
// ~1–2 min y la ejecución tiene 300 s
const START_BUDGET_MS = 230_000;
const PARALLEL = 4;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && (req.headers.get("authorization") ?? "") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const startedAt = Date.now();
  const one = req.nextUrl.searchParams.get("client_id");
  if (one) {
    if (!UUID_RE.test(one)) return NextResponse.json({ error: "client_id inválido" }, { status: 400 });
    const row = await runClientIntel(one, "cron");
    return NextResponse.json({ client_id: one, ok: row.status !== "error", status: row.status, error: row.error });
  }
  try {
    const all = req.nextUrl.searchParams.get("all") === "1";
    const ids = await readyClientIds();
    const { data: done } = await supabaseAdmin().from("centro_intel").select("client_id").eq("semana", planningMonday()).eq("status", "ok");
    const doneSet = new Set((done ?? []).map((d: { client_id: string }) => d.client_id));
    const queue = ids.filter((id) => all || !doneSet.has(id));
    const results: { client_id: string; ok: boolean; status?: string; error?: string }[] = [];
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(PARALLEL, queue.length) }, async () => {
      while (next < queue.length && Date.now() - startedAt < START_BUDGET_MS) {
        const id = queue[next++];
        try {
          const row = await runClientIntel(id, "cron");
          results.push({ client_id: id, ok: row.status !== "error", status: row.status, ...(row.error ? { error: row.error } : {}) });
        } catch (e) {
          results.push({ client_id: id, ok: false, error: (e as Error).message });
        }
      }
    }));
    const pending = queue.length - results.length;
    // Con todos los clientes calculados: reparto de la capacidad del equipo y correo
    let reparto: Awaited<ReturnType<typeof allocateWeek>> | { error: string } | null = null;
    let mail = null;
    if (pending === 0) {
      reparto = await allocateWeek(planningMonday()).catch((e) => ({ error: (e as Error).message }));
      // Si los mínimos por cliente no caben en la capacidad, no se envía el correo hasta decidir el ajuste
      mail = reparto && !("error" in reparto) && reparto.sobrePisos
        ? { sent: false, clientes: reparto.clientes, reason: `Los mínimos por cliente superan la capacidad en ${reparto.sobrePisos} empresas: correo retenido` }
        : await sendStockMail(planningMonday(), false, reparto && !("error" in reparto) ? reparto : undefined).catch((e) => ({ sent: false, clientes: 0, reason: (e as Error).message }));
    }
    return NextResponse.json({ semana: planningMonday(), ready: ids.length, skipped: ids.length - queue.length, pending, results, reparto, mail });
  } catch (err) {
    console.error("Error en /api/cron/centro-inteligencia:", err);
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
