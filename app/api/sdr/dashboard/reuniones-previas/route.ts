import { NextRequest, NextResponse } from "next/server";
import { currentUserEmail } from "@/lib/academiaSdr/server/client";
import { prevMeetingsByName } from "@/lib/dashboardSdr/prevMeetings";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Dashboard SDR → reuniones previas de los contactos (16-dic-2026, pedido de BullsEye).
//   POST { names: string[] } → { prev: { [nombre]: PrevMeeting[] } }
// Planilla de reuniones (tabla meetings), cualquier cliente. Sin teléfono ni correo.
const MAX_NAMES = 3000;

export async function POST(req: NextRequest) {
  try {
    const email = await currentUserEmail();
    if (!email) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
    const b = await req.json().catch(() => null);
    const names = Array.from(new Set((Array.isArray(b?.names) ? b.names : []).map((n: unknown) => String(n ?? "").trim()).filter((n: string) => n && n.length <= 120))).slice(0, MAX_NAMES) as string[];
    return NextResponse.json({ prev: names.length ? await prevMeetingsByName(names) : {} });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message || "Error interno" }, { status: 500 });
  }
}
