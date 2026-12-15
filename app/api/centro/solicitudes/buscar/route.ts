import { NextResponse } from "next/server";
import { requireCentroUser } from "@/lib/centroProspeccion/access";
import { isDocId } from "@/lib/centroProspeccion/store";
import { runTanda } from "@/lib/centroProspeccion/solicitudInstantanea";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Una tanda del «Listado de empresas al instante» (ver lib/centroProspeccion/solicitudInstantanea.ts).
// El navegador la llama de nuevo mientras responda seguir = true.
export async function POST(req: Request) {
  const u = await requireCentroUser();
  if (u.response) return u.response;
  const body = (await req.json().catch(() => ({}))) as { id?: unknown };
  if (!isDocId(body.id)) return NextResponse.json({ error: "Falta el id de la solicitud" }, { status: 400 });
  try {
    return NextResponse.json(await runTanda(body.id, u.email, Date.now() + 230_000));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
