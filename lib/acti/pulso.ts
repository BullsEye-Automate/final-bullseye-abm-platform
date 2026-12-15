// ACTI · Pulso ABM por plan. Puro (sin servidor): lo usan la API, la página
// y las pruebas. El informe es el mismo de Pulso ABM (lib/radarAbm); acá solo
// se decide qué vistas ve el socio y qué datos de contactos le llegan.

import { INTERNAL_PARTS, PART_SLUGS } from "@/lib/radarAbm/render";
import type { RadarDataset } from "@/lib/radarAbm/types";

// Vistas del informe que el plan permite, en el orden del informe (nunca las
// internas del equipo BullsEye)
export function pulsoAllowedSlugs(planViews: string[]): string[] {
  const allowed = new Set(planViews);
  return PART_SLUGS.filter((s) => allowed.has(s) && !INTERNAL_PARTS.has(s));
}

// Datos que viajan al navegador del socio. Sin "Pulso completo" (todos los
// planes menos Acelera) los contactos que no tienen reunión van sin nombre:
// se muestran por cargo. Con reunión agendada el socio sí ve al contacto
// (decisión de BullsEye). Nunca van los avisos internos del sync, el mapeo de
// propiedades ni las notas de los contactos.
export function sanitizePulsoDataset(ds: RadarDataset, showContacts: boolean): RadarDataset {
  const { warnings: _w, mapping: _m, ...rest } = ds;
  const withMeeting = new Set(ds.client.meetings.map((m) => String(m.ct)));
  const contacts = ds.client.contacts.map((c) => {
    const { note: _n, ...ct } = c;
    if (showContacts || withMeeting.has(String(c.id))) return ct;
    return { ...ct, n: c.cargo?.trim() || "Contacto" };
  });
  return { ...rest, client: { ...ds.client, contacts } };
}
