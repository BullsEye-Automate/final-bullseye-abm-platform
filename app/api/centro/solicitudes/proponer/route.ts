import { NextRequest, NextResponse } from "next/server";
import { requireCentroUser } from "@/lib/centroProspeccion/access";
import { isDocId } from "@/lib/centroProspeccion/store";
import { HttpError, previewProposal, sendProposal } from "@/lib/centroProspeccion/proponerSolicitud";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Proponer al cliente las empresas de una solicitud «Listado de empresas»
// (ver lib/centroProspeccion/proponerSolicitud.ts).
//   GET  ?id=  vista previa: cada fila con su estado (nueva / por revisar / ya trabajada / en la wishlist)
//   POST { id, idxs, includeLowFit } envía una tanda (máx. 30) como propuestas de BullsEye;
//        el navegador repite con las siguientes.
function fail(e: unknown) {
  const status = e instanceof HttpError ? e.status : 500;
  return NextResponse.json({ error: (e as Error).message }, { status });
}

export async function GET(req: NextRequest) {
  const u = await requireCentroUser();
  if (u.response) return u.response;
  const id = req.nextUrl.searchParams.get("id");
  if (!isDocId(id)) return NextResponse.json({ error: "Falta el id de la solicitud" }, { status: 400 });
  try { return NextResponse.json(await previewProposal(id, u.email)); } catch (e) { return fail(e); }
}

export async function POST(req: Request) {
  const u = await requireCentroUser();
  if (u.response) return u.response;
  const body = (await req.json().catch(() => ({}))) as { id?: unknown; idxs?: unknown; includeLowFit?: unknown };
  if (!isDocId(body.id)) return NextResponse.json({ error: "Falta el id de la solicitud" }, { status: 400 });
  const idxs = Array.isArray(body.idxs) ? body.idxs.map(Number) : [];
  try { return NextResponse.json(await sendProposal(body.id, u.email, idxs, { includeLowFit: body.includeLowFit === true })); } catch (e) { return fail(e); }
}
