import { NextRequest, NextResponse } from "next/server";
import { currentUserEmail } from "@/lib/academiaSdr/server/client";
import { identifySdr } from "@/lib/academiaSdr/server/progress";
import { canEditMeetings } from "@/lib/celulasSdr/editors";
import { resolveSdrKey } from "@/lib/sdrAnalytics";
import { loadSdrDashboard } from "@/lib/dashboardSdr/server";
import { addToAlloQueue, completeTask, contactChannels, createActivity, loadFicha, validatePhone } from "@/lib/dashboardSdr/ficha";
import { isPhoneStatus } from "@/lib/dashboardSdr/phoneValidation";
import { canWorkCompany } from "@/lib/dashboardSdr/permissions";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Dashboard SDR → ficha de empresa (lib/dashboardSdr/ficha.ts).
//   GET  ?client_id=&sub=&hs=   → historial, contactos y seguimientos pendientes (todos ven todo)
//   GET  ?client_id=&sub=&hs=&details=<contacto> → datos de contacto + validación de teléfonos (todo el equipo) y canEdit
//   POST { client_id, sub, hs, action: "create", kind, body, subject?, due?, taskType?, contact? }
//   POST { client_id, sub, hs, action: "complete", task }
//   POST { client_id, sub, hs, action: "dial", contacts: [hs ids] } → cola de Allo de quien hace clic
//   POST { client_id, sub, hs, action: "validate_phone", contact, number, status } → valida un teléfono (app + HubSpot)
//   POST { client_id, sub, hs, action: "channels", contact } → correo, celular y LinkedIn para el agente de contenido
// Escribe el SDR dueño de la empresa (correo de la sesión = Maestra) y las
// líderes de célula e Ingri (MEETING_EDITOR_EMAILS), igual que «Cambiar status».

export async function GET(req: NextRequest) {
  try {
    const email = await currentUserEmail();
    if (!email) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
    const p = req.nextUrl.searchParams;
    const clientId = p.get("client_id"), hs = p.get("hs");
    if (!clientId || !hs) return NextResponse.json({ error: "Faltan datos" }, { status: 400 });
    const ct = p.get("details");
    if (ct) {
      // Datos de contacto y validación de teléfonos: los ve todo el equipo (pedido de BullsEye 1-dic-2026);
      // validar, llamar y escribir siguen siendo del SDR dueño, líderes e Ingri (canEdit)
      const sub = p.get("sub") || null;
      const [ch, canEdit] = await Promise.all([contactChannels(clientId, sub, hs, ct), canWorkCompany(email, clientId, sub, hs).catch(() => false)]);
      return NextResponse.json({ details: ch.details, canEdit });
    }
    return NextResponse.json(await loadFicha(clientId, p.get("sub") || null, hs));
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message || "Error interno" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const email = await currentUserEmail();
    if (!email) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
    const b = await req.json().catch(() => null);
    const clientId = String(b?.client_id ?? ""), sub = b?.sub ? String(b.sub) : null, hs = String(b?.hs ?? "");
    if (!clientId || !hs) return NextResponse.json({ error: "Faltan datos" }, { status: 400 });

    if (!canEditMeetings(email)) {
      const me = await identifySdr(email).catch(() => ({ sdrName: null }));
      const key = me.sdrName ? resolveSdrKey(me.sdrName) : null;
      if (!key) return NextResponse.json({ error: "Tu usuario no calza con un SDR de la Maestra: no puedes registrar actividades." }, { status: 403 });
      const mine = (await loadSdrDashboard({ sdr: key, email })).sdr;
      const client = mine ? Object.entries(mine.accts ?? {}).find(([, a]) => a.id === clientId && (a.sub ?? null) === sub)?.[0] : undefined;
      if (!mine || !client || !mine.companies.some((c) => c.c === client && c.hs === hs)) {
        return NextResponse.json({ error: "Solo puedes registrar actividades en tus propias empresas." }, { status: 403 });
      }
    }

    if (b?.action === "validate_phone") {
      // Validación del número por el SDR (Correcto / Equivocado / No es la persona / Buzón / No contesta / Sin validar)
      if (!isPhoneStatus(b?.status)) return NextResponse.json({ error: "Estado inválido" }, { status: 400 });
      return NextResponse.json({ ok: true, ...(await validatePhone({ clientId, sub, hsCompanyId: hs, hsContactId: String(b?.contact ?? ""), e164: String(b?.number ?? ""), status: b.status, by: email })) });
    }
        if (b?.action === "channels") {
      // Correo / celular / LinkedIn del contacto para enviar lo que genera el agente de contenido
      return NextResponse.json(await contactChannels(clientId, sub, hs, String(b?.contact ?? "")));
    }
        if (b?.action === "dial") {
      // A la cola de Allo de quien hace clic (su correo de la sesión)
      const ids = (Array.isArray(b?.contacts) ? b.contacts : []).map(String).filter((x: string) => /^\d+$/.test(x));
      return NextResponse.json({ ok: true, ...(await addToAlloQueue(clientId, sub, hs, ids, email)) });
    }
    if (b?.action === "complete") {
      await completeTask(clientId, sub, String(b?.task ?? ""));
      return NextResponse.json({ ok: true });
    }
    const kind = ["note", "whatsapp", "linkedin", "email", "task"].includes(b?.kind) ? b.kind : null;
    if (!kind) return NextResponse.json({ error: "Tipo de actividad inválido" }, { status: 400 });
    const r = await createActivity({
      clientId, sub, hsCompanyId: hs, contactHs: b?.contact ? String(b.contact) : null, kind,
      body: String(b?.body ?? "").slice(0, 10_000), subject: b?.subject ? String(b.subject) : undefined,
      due: b?.due ? String(b.due) : null, taskType: b?.taskType === "TODO" ? "TODO" : "CALL", byEmail: email,
    });
    return NextResponse.json({ ok: true, ...r });
  } catch (err) {
    console.error("Error en /api/sdr/dashboard/ficha:", err);
    return NextResponse.json({ error: (err as Error).message || "Error interno" }, { status: 500 });
  }
}
