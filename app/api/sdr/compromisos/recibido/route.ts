import { NextResponse } from "next/server";
import { currentUserEmail } from "@/lib/academiaSdr/server/client";
import { confirmReceipt, getReceipts } from "@/lib/dashboardSdr/compromisosMail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// «Recibido» del correo diario de compromisos, con sesión:
//   GET  → si la persona de la sesión ya confirmó el de hoy (e Ingri, la lista del día)
//   POST → confirma el de hoy a nombre de la sesión; repetirlo no cambia la hora
async function run(f: (email: string) => Promise<unknown>) {
  try {
    const email = await currentUserEmail();
    if (!email) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
    return NextResponse.json(await f(email));
  } catch (err) {
    console.error("Error en /api/sdr/compromisos/recibido:", err);
    return NextResponse.json({ error: (err as Error).message || "Error interno" }, { status: 500 });
  }
}
export const GET = () => run(getReceipts);
export const POST = () => run(confirmReceipt);
