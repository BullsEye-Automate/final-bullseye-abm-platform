import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { requireActiAdmin } from "@/lib/acti/admins";
import { gremioSocioDetail } from "@/lib/acti/gremio";
import { getActiMember } from "@/lib/acti/server";
import { currentMonth } from "@/lib/acti/quota";

export const dynamic = "force-dynamic";

// Administrador ACTI: detalle de un socio (empresas pedidas, reuniones,
// feedback y facturación) sin nombre, correo ni teléfono de prospectos.
export async function GET(req: NextRequest, { params }: { params: { clientId: string } }) {
  const auth = await requireActiAdmin();
  if (auth.response) return auth.response;
  const db = supabaseAdmin();
  const member = await getActiMember(params.clientId, db);
  if (!member) return NextResponse.json({ error: "Socio no encontrado" }, { status: 404 });
  const m = req.nextUrl.searchParams.get("month");
  const month = m && /^\d{4}-\d{2}$/.test(m) ? m : currentMonth();
  try {
    return NextResponse.json(await gremioSocioDetail(db, member, month));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
