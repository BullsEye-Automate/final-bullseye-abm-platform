import { hsFetchWithRetry, hsHeaders } from "@/lib/hubspot";
import { supabaseAdmin } from "@/lib/supabase";

// Validación de teléfonos por el SDR (1-dic-2026, pedido de BullsEye).
// - Se valida el NÚMERO (E.164), no el campo: el mismo número en dos campos,
//   en otro contacto o en otro HubSpot comparte la validación. Se guarda en
//   allo_response_cache `phone_validation:<+56…>` (sin migración) con el
//   historial de quién marcó qué y cuándo.
// - En HubSpot se llenan dos propiedades, solo de los campos principales:
//   «Validación - Número de teléfono» (bullseye_validacion_telefono, campo
//   phone) y «Validación - Teléfono Lemlist» (bullseye_validacion_telefono_lemlist,
//   campo telefono_lemlist). Si no existen en ese HubSpot se crean (requiere
//   permiso de esquema; si falta, la validación queda igual en la app y se avisa).
// - Se combina con la calidad automática de la Base de contactos
//   (contact_base.phone_quality: verificado / sospechoso / malo con Allo).

import { PHONE_STATUSES, type AutoQuality, type PhoneStatus, type PhoneValidation } from "./phoneStatus";
export { PHONE_STATUSES, isPhoneStatus, type AutoQuality, type PhoneStatus, type PhoneValidation } from "./phoneStatus";

// Campo de HubSpot → propiedad de validación
export const HS_VALIDATION_PROPS: Record<string, { name: string; label: string }> = {
  phone: { name: "bullseye_validacion_telefono", label: "Validación - Número de teléfono" },
  telefono_lemlist: { name: "bullseye_validacion_telefono_lemlist", label: "Validación - Teléfono Lemlist" },
};

const KEY = (n: string) => `phone_validation:${n}`;
const TTL = 5 * 365 * 86_400_000;

export async function readValidations(numbers: string[]): Promise<Map<string, PhoneValidation>> {
  const out = new Map<string, PhoneValidation>();
  const keys = Array.from(new Set(numbers.filter(Boolean))).map(KEY);
  if (!keys.length) return out;
  try {
    const { data } = await supabaseAdmin().from("allo_response_cache").select("cache_key, response").in("cache_key", keys);
    for (const r of (data ?? []) as { cache_key: string; response: PhoneValidation }[]) out.set(r.cache_key.slice("phone_validation:".length), r.response);
  } catch { /* sin validaciones */ }
  return out;
}

// Calidad automática de la Base de contactos (solo celulares; sin la columna, nada)
export async function readAutoQuality(numbers: string[]): Promise<Map<string, AutoQuality>> {
  const out = new Map<string, AutoQuality>();
  for (const n of Array.from(new Set(numbers.filter(Boolean))).slice(0, 15)) {
    try {
      const { data, error } = await supabaseAdmin().from("contact_base").select("phone_quality").contains("mobiles", [n]).limit(3);
      if (error) break;
      for (const r of (data ?? []) as { phone_quality: Record<string, AutoQuality> | null }[]) {
        const q = r.phone_quality?.[n];
        if (q?.st && (!out.get(n) || q.st === "malo")) out.set(n, { st: q.st, why: q.why });
      }
    } catch { break; }
  }
  return out;
}

export async function saveValidation(number: string, status: PhoneStatus, by: string): Promise<PhoneValidation> {
  const prev = (await readValidations([number])).get(number);
  const at = new Date().toISOString();
  const v: PhoneValidation = { status, by, at, log: [...(prev?.log ?? []), { status, by, at }].slice(-30) };
  const { error } = await supabaseAdmin().from("allo_response_cache")
    .upsert({ cache_key: KEY(number), response: v, expires_at: new Date(Date.now() + TTL).toISOString() }, { onConflict: "cache_key" });
  if (error) throw new Error(`No se pudo guardar la validación: ${error.message}`);
  return v;
}

// Crea las propiedades de validación en el HubSpot si faltan (una vez por token y proceso)
const ensured = new Map<string, Promise<string | null>>();
export function ensureHsValidationProps(token?: string): Promise<string | null> {
  const k = token ?? "bullseye";
  if (!ensured.has(k)) ensured.set(k, (async () => {
    for (const { name, label } of Object.values(HS_VALIDATION_PROPS)) {
      const r = await hsFetchWithRetry(`https://api.hubapi.com/crm/properties/2026-09/contacts/${name}`, { headers: hsHeaders(token) });
      if (r.ok) continue;
      if (r.status !== 404) return `No se pudo revisar la propiedad «${label}» en HubSpot (${r.status}).`;
      const c = await hsFetchWithRetry("https://api.hubapi.com/crm/properties/2026-09/contacts", {
        method: "POST", headers: hsHeaders(token),
        body: JSON.stringify({
          name, label, groupName: "contactinformation", type: "enumeration", fieldType: "select",
          description: "Validación del número que marca el SDR desde la plataforma BullsEye (ficha del contacto).",
          options: PHONE_STATUSES.map((s, i) => ({ label: s.label, value: s.value, displayOrder: i, hidden: false })),
        }),
      });
      // Sin permiso no se reintenta en cada ficha (queda el aviso hasta el próximo despliegue)
      if (!c.ok) { return `No se pudo crear la propiedad «${label}» en HubSpot (${c.status}): falta permiso de esquema de contactos (crm.schemas.contacts.write) o créala a mano con las 6 opciones.`; }
    }
    return null;
  })());
  return ensured.get(k)!;
}
