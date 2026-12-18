import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { compactName } from "@/lib/academiaSdr/catalog";
import { peithoKeyOk } from "@/lib/peithoInbound";
import { findMeetingReport } from "@/lib/formularioReunion/reportStore";

export const dynamic = "force-dynamic";

// Informe de reunión que ya se le mandó al cliente (Formulario de reuniones u
// Oportunidades → Resumen de reunión), para que Peitho lo use en el research
// de la misma reunión sin repetir la investigación web. Lo llama el backend de
// Peitho con x-peitho-integration-key (ruta pública en middleware.ts).
// Parámetros: cliente_id (ID Cliente de la Maestra o slug), cliente (nombre),
// contacto, empresa. Devuelve { informe: null } si no hay uno guardado.
export async function GET(req: NextRequest) {
  if (!peithoKeyOk(req)) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const q = req.nextUrl.searchParams;
  const clienteId = (q.get("cliente_id") ?? "").trim().slice(0, 120);
  const cliente = (q.get("cliente") ?? "").trim().slice(0, 200);
  const contacto = (q.get("contacto") ?? "").trim().slice(0, 200);
  const empresa = (q.get("empresa") ?? "").trim().slice(0, 200);
  if ((!clienteId && !cliente) || (!contacto && !empresa)) {
    return NextResponse.json({ error: "Faltan el cliente y el contacto o la empresa" }, { status: 400 });
  }

  // Claves posibles del cliente: su id en la app (si cliente_id o el nombre lo
  // identifican) y los nombres compactados (cliente no reconocido al guardar).
  const keys = new Set<string>();
  const wanted = [clienteId, cliente].map(compactName).filter(Boolean);
  try {
    const { data } = await supabaseAdmin().from("clients").select("id, name, slug");
    for (const r of (data ?? []) as { id: string; name: string; slug: string | null }[]) {
      const names = [compactName(r.name), compactName(r.slug ?? "")].filter(Boolean);
      if (r.id === clienteId || names.some((n) => wanted.includes(n))) keys.add(r.id);
    }
  } catch (err) {
    console.error("integracion-peitho/informe-reunion: no se pudo leer clients", err);
  }
  for (const w of wanted) keys.add(w);

  try {
    const found = await findMeetingReport([...keys], contacto, empresa);
    if (!found) return NextResponse.json({ informe: null });
    return NextResponse.json({ ...found.report, match: found.match });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message || "No se pudo leer el informe" }, { status: 500 });
  }
}
