// «Llamar ahora» (1-dic-2026): abre la llamada en Allo con un link tel:. Allo
// lo atiende si el SDR activó «Use Allo for phone links» en Allo web (Chrome o
// Edge; ver https://www.withallo.com/help/features/browser-phone-links). El
// número se pide al servidor al hacer clic (solo para quien puede trabajar la
// empresa) y no se muestra en la pantalla. Allo registra la llamada.
import { sdrFetch } from "@/lib/demoMode/sdrFetch";

export const ALLO_LINKS_HELP = "https://www.withallo.com/help/features/browser-phone-links";

export async function callNow(o: { clientId: string; sub: string | null; companyHs: string; contactHs: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const r = await sdrFetch("/api/sdr/dashboard/ficha", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: o.clientId, sub: o.sub, hs: o.companyHs, action: "channels", contact: o.contactHs }),
    });
    const j = await r.json();
    if (!r.ok) return { ok: false, error: j.error || `Error ${r.status}` };
    if (!j.phone) return { ok: false, error: "El contacto no tiene teléfono en HubSpot." };
    const a = document.createElement("a");
    a.href = `tel:${j.phone}`;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message || "No se pudo iniciar la llamada" };
  }
}
