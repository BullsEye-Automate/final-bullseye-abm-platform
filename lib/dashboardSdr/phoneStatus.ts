// Estados de validación de un teléfono (sin dependencias de servidor: lo usa
// también la pantalla). Ver lib/dashboardSdr/phoneValidation.ts.
export const PHONE_STATUSES = [
  { value: "correcto", label: "Correcto" },
  { value: "equivocado", label: "Número equivocado / no existe" },
  { value: "no_es_persona", label: "No es la persona" },
  { value: "buzon", label: "Buzón de voz" },
  { value: "no_contesta", label: "No contesta" },
  { value: "sin_validar", label: "Sin validar" },
] as const;
export type PhoneStatus = (typeof PHONE_STATUSES)[number]["value"];
export const isPhoneStatus = (v: unknown): v is PhoneStatus => PHONE_STATUSES.some((s) => s.value === v);
export type PhoneValidation = { status: PhoneStatus; by: string; at: string; log: { status: PhoneStatus; by: string; at: string }[] };
export type AutoQuality = { st: "ok" | "sospechoso" | "malo"; why?: string };
