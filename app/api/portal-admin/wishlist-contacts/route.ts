import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { getReviewerEmail } from "@/lib/portalAdmin";
import {
  approveWishlistContact,
  FEW_CONTACTS,
  MAX_CONTACTS,
  refreshEnrichments,
  rejectWishlistContact,
  searchWishlistContacts,
} from "@/lib/wishlistContacts";
import { checkApprovedContacts, pushContactToHubspot, tagApprovedContacts } from "@/lib/wishlistHubspot";
import { baseMetaFor, VERIFY_AFTER_MONTHS } from "@/lib/baseContactos/lookup";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET ?client_id= — empresas de la wishlist del cliente con sus contactos sugeridos / revisados
export async function GET(req: NextRequest) {
  const clientId = req.nextUrl.searchParams.get("client_id");
  if (!clientId) return NextResponse.json({ error: "Falta client_id" }, { status: 400 });
  const db = supabaseAdmin();
  const [{ data: items, error }, { data: contacts }] = await Promise.all([
    db
      .from("client_wishlist")
      .select("id, company_name, domain, linkedin_url, status, fit_score, lemlist_status, contacts_status, contacts_found, contacts_searched_at, contacts_error, contacts_debug, created_at")
      .eq("client_id", clientId)
      .neq("status", "discarded")
      .order("created_at", { ascending: false })
      .limit(500),
    db
      .from("wishlist_contacts")
      .select("id, wishlist_id, lead_id, full_name, title, linkedin_url, location, seniority, department, fit_score, buying_role, fit_reason, status, reject_reason, reviewed_by_email, lemlist_contact_id, lemlist_error, enrich_status, email, phone, hubspot_contact_id, hubspot_error")
      .eq("client_id", clientId)
      .order("fit_score", { ascending: false })
      .limit(5000),
  ]);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  // Lo que ya sabemos de cada sugerido en la Base de contactos: antigüedad, verificación, calidad
  const pending = ((contacts ?? []) as { id: string; lead_id: string; linkedin_url: string | null; email: string | null; status: string }[]).filter((c) => c.status === "suggested");
  const base = await baseMetaFor(db, pending).catch((e) => { console.warn("[contactos] base:", (e as Error).message); return {}; });
  return NextResponse.json(
    { items: items ?? [], contacts: contacts ?? [], base, verify_after_months: VERIFY_AFTER_MONTHS, max_contacts: MAX_CONTACTS, few_contacts: FEW_CONTACTS },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}

// POST
//   { action: "search", wishlist_id }          busca contactos de UNA empresa (el navegador recorre la selección)
//   { action: "approve" | "reject", contact_id, reason? }
//   { action: "push_hubspot", contact_id }     reintenta el envío de un aprobado a HubSpot
//   { action: "refresh", client_id }           revisa emails / teléfonos pendientes
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const db = supabaseAdmin();
  try {
    switch (body?.action) {
      case "search": {
        if (typeof body.wishlist_id !== "string") return NextResponse.json({ error: "Falta wishlist_id" }, { status: 400 });
        return NextResponse.json(await searchWishlistContacts(db, body.wishlist_id));
      }
      case "approve": {
        if (typeof body.contact_id !== "string") return NextResponse.json({ error: "Falta contact_id" }, { status: 400 });
        return NextResponse.json(await approveWishlistContact(db, body.contact_id, await getReviewerEmail()));
      }
      case "reject": {
        if (typeof body.contact_id !== "string") return NextResponse.json({ error: "Falta contact_id" }, { status: 400 });
        const reason = typeof body.reason === "string" ? body.reason.trim() : null;
        const { error } = await rejectWishlistContact(db, body.contact_id, reason, await getReviewerEmail());
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
        return NextResponse.json({ ok: true });
      }
      case "push_hubspot": {
        if (typeof body.contact_id !== "string") return NextResponse.json({ error: "Falta contact_id" }, { status: 400 });
        return NextResponse.json(await pushContactToHubspot(db, body.contact_id));
      }
      case "check_hubspot": {
        // Solo lectura: ¿existen en HubSpot los contactos aprobados del cliente?
        if (typeof body.client_id !== "string") return NextResponse.json({ error: "Falta client_id" }, { status: 400 });
        return NextResponse.json(await checkApprovedContacts(db, body.client_id));
      }
      case "tag_client": {
        // Agrega «Cliente BullsEye» a los contactos ya aprobados del cliente
        if (typeof body.client_id !== "string") return NextResponse.json({ error: "Falta client_id" }, { status: 400 });
        return NextResponse.json(await tagApprovedContacts(db, body.client_id));
      }
      case "refresh": {
        if (typeof body.client_id !== "string") return NextResponse.json({ error: "Falta client_id" }, { status: 400 });
        return NextResponse.json(await refreshEnrichments(db, body.client_id));
      }
      default:
        return NextResponse.json({ error: "Acción inválida" }, { status: 400 });
    }
  } catch (err) {
    console.error("wishlist-contacts:", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "Error inesperado" }, { status: 500 });
  }
}
