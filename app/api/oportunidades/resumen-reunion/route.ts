import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { supabaseServer } from "@/lib/supabase/server";
import { currentUserEmail } from "@/lib/academiaSdr/server/client";
import { canSeeFinanzas } from "@/lib/finanzas/access";
import { generateMeetingSummary } from "@/lib/formularioReunion/summary";

export const dynamic = "force-dynamic";
// La IA con búsqueda web puede tardar 1-2 min
export const maxDuration = 300;

// Oportunidades → Resumen de reunión (dic-2026, pedido de BullsEye): el KAM
// (por ahora Robin), con el cliente elegido en el selector del menú, pega la
// reunión tal como la mandó el SDR y la IA la complementa con la web y el ICP
// de ESE cliente (por id, no por nombre). La página saca correo, teléfono y
// LinkedIn del texto antes de mandarlo (no van a la IA) y arma las versiones
// WhatsApp y correo. Acceso: las personas de «Reuniones a facturar»
// (canSeeFinanzas: Ingri, Robin, Cote, Colomba y las líderes).
//
// GET ?check=1 → { allowed }
// POST { client_id, cliente, texto } → { ai }

export async function GET(req: NextRequest) {
  const email = await currentUserEmail();
  if (req.nextUrl.searchParams.get("check")) return NextResponse.json({ allowed: canSeeFinanzas(email) });
  return NextResponse.json({ error: "Falta ?check=1" }, { status: 400 });
}

export async function POST(req: NextRequest) {
  const email = await currentUserEmail();
  if (!canSeeFinanzas(email)) return NextResponse.json({ error: "Sin acceso" }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const clientId = String(body.client_id ?? "");
  const texto = String(body.texto ?? "").trim().slice(0, 6000);
  if (!clientId || !texto) return NextResponse.json({ error: "Elige el cliente y pega la reunión" }, { status: 400 });
  const { data: client } = await supabaseAdmin().from("clients").select("id, name").eq("id", clientId).maybeSingle();
  if (!client) return NextResponse.json({ error: "Cliente no encontrado" }, { status: 404 });
  const cliente = String(body.cliente ?? "").trim().slice(0, 120) || client.name;
  let userId: string | null = null;
  try {
    userId = (await supabaseServer().auth.getUser()).data.user?.id ?? null;
  } catch {}
  try {
    const ai = await generateMeetingSummary(
      { cliente, empresa: "", pais: "", contacto: "", cargo: "", origen: "", industria: "", comentario: texto, fecha_reunion: "" },
      userId,
      { clientId: client.id, pasted: true }
    );
    return NextResponse.json({ ai });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message || "No se pudo generar el resumen" }, { status: 502 });
  }
}
