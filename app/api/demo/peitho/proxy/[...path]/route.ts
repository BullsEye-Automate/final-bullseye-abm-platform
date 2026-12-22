import { supabaseAdmin } from "@/lib/supabase";
import { forwardToPeitho, PEITHO_DEMO_CLIENT } from "@/lib/peithoIntegration";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Modo Demo → Peitho (Oportunidades → Peitho y la sección Peitho de Pulso
// ABM): datos del cliente "Demo" de Peitho, solo lectura. Requiere sesión del
// equipo de BullsEye (middleware.ts: /api/demo no es pública y los usuarios
// "client" quedan confinados a /api/portal).
async function handle(req: Request, { params }: { params: { path: string[] } }) {
  return forwardToPeitho(req, supabaseAdmin(), PEITHO_DEMO_CLIENT, params.path, { internal: false, demo: true });
}

export { handle as GET, handle as POST, handle as PUT, handle as DELETE };
