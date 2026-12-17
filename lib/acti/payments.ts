// ACTI · datos de facturación y estado de pago (funciones puras, sin base de datos).
//
// Regla del convenio BullsEye–ACTI: el revenue share de ACTI (10% del fee fijo)
// se libera solo cuando el socio pagó esa factura mensual.

export const PAYMENT_STATUSES = ["pendiente", "pagada", "atrasada"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_LABEL: Record<PaymentStatus, string> = {
  pendiente: "Pendiente",
  pagada: "Pagada",
  atrasada: "Atrasada",
};

export const isPaymentStatus = (v: unknown): v is PaymentStatus =>
  typeof v === "string" && (PAYMENT_STATUSES as readonly string[]).includes(v);

// ── RUT chileno ──────────────────────────────────────────────────────────

export function cleanRut(v: string): string {
  return (v ?? "").replace(/[^0-9kK]/g, "").toUpperCase();
}

export function rutDv(body: string): string {
  let sum = 0;
  let mul = 2;
  for (let i = body.length - 1; i >= 0; i--) {
    sum += Number(body[i]) * mul;
    mul = mul === 7 ? 2 : mul + 1;
  }
  const r = 11 - (sum % 11);
  return r === 11 ? "0" : r === 10 ? "K" : String(r);
}

export function validRut(v: string): boolean {
  const c = cleanRut(v);
  if (c.length < 8 || c.length > 9) return false;
  const body = c.slice(0, -1);
  if (!/^\d+$/.test(body)) return false;
  return rutDv(body) === c.slice(-1);
}

// 76123456K → 76.123.456-K
export function formatRut(v: string): string {
  const c = cleanRut(v);
  if (c.length < 2) return c;
  const body = c.slice(0, -1).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${body}-${c.slice(-1)}`;
}

// ── Datos de facturación ─────────────────────────────────────────────────

export type BillingProfile = {
  razon_social: string | null;
  rut: string | null;
  giro: string | null;
  direccion: string | null;
  comuna: string | null;
  ciudad: string | null;
  contacto_nombre: string | null;
  contacto_email: string | null;
  contacto_telefono: string | null;
};

export const PROFILE_FIELDS: { key: keyof BillingProfile; label: string; required: boolean; max: number }[] = [
  { key: "razon_social", label: "Razón social", required: true, max: 200 },
  { key: "rut", label: "RUT", required: true, max: 15 },
  { key: "giro", label: "Giro", required: true, max: 200 },
  { key: "direccion", label: "Dirección", required: true, max: 200 },
  { key: "comuna", label: "Comuna", required: true, max: 80 },
  { key: "ciudad", label: "Ciudad", required: false, max: 80 },
  { key: "contacto_nombre", label: "Contacto de facturación", required: true, max: 120 },
  { key: "contacto_email", label: "Correo de facturación", required: true, max: 160 },
  { key: "contacto_telefono", label: "Teléfono del contacto", required: false, max: 40 },
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Normaliza lo que manda el socio y devuelve los errores por campo
export function normalizeProfile(input: Record<string, unknown>): { profile: BillingProfile; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const profile = {} as BillingProfile;
  for (const f of PROFILE_FIELDS) {
    const raw = typeof input[f.key] === "string" ? (input[f.key] as string).trim().replace(/\s+/g, " ") : "";
    if (raw.length > f.max) errors[f.key] = `Máximo ${f.max} caracteres`;
    profile[f.key] = raw || null;
  }
  if (profile.rut) {
    if (!validRut(profile.rut)) errors.rut = "RUT inválido";
    else profile.rut = formatRut(profile.rut);
  }
  if (profile.contacto_email) {
    profile.contacto_email = profile.contacto_email.toLowerCase();
    if (!EMAIL_RE.test(profile.contacto_email)) errors.contacto_email = "Correo inválido";
  }
  return { profile, errors };
}

// Campos obligatorios que faltan (vacío = completo)
export function missingProfileFields(p: Partial<BillingProfile> | null | undefined): string[] {
  return PROFILE_FIELDS.filter((f) => f.required && !(p?.[f.key] ?? "").toString().trim()).map((f) => f.label);
}

export const profileComplete = (p: Partial<BillingProfile> | null | undefined) =>
  !!p && missingProfileFields(p).length === 0 && validRut(p.rut ?? "");

// ── Estado de pago y revenue share ───────────────────────────────────────

export type PaymentInfo = {
  closed: boolean;
  paymentStatus: PaymentStatus | null;
  revenueShareUf: number;
};

// El 10% se libera solo con la factura cerrada y pagada
export const revenueShareReleased = (b: PaymentInfo) => b.closed && b.paymentStatus === "pagada" && b.revenueShareUf > 0;

export function splitRevenueShare(rows: PaymentInfo[]) {
  let releasedUf = 0;
  let pendingUf = 0;
  for (const r of rows) {
    if (!(r.revenueShareUf > 0)) continue;
    if (revenueShareReleased(r)) releasedUf += r.revenueShareUf;
    else pendingUf += r.revenueShareUf;
  }
  const round2 = (n: number) => Math.round(n * 100) / 100;
  return { releasedUf: round2(releasedUf), pendingUf: round2(pendingUf) };
}

// Correo mensual: separa el revenue share liberado en `month` (facturas que el
// socio pagó ese mes, de cualquier mes de facturación) del que sigue por
// liberar (facturas cerradas sin pagar, informativo: no es pagable).
export function revenueShareReport<T extends PaymentInfo & { month: string; paidAt: string | null; revenueShareClp: number | null }>(rows: T[], month: string) {
  const withShare = rows.filter((r) => r.closed && r.revenueShareUf > 0);
  const released = withShare.filter((r) => revenueShareReleased(r) && (r.paidAt ?? "").slice(0, 7) === month);
  const pending = withShare.filter((r) => !revenueShareReleased(r)).sort((a, b) => a.month.localeCompare(b.month));
  const clpParts = released.map((r) => r.revenueShareClp);
  const round2 = (n: number) => Math.round(n * 100) / 100;
  return {
    released,
    pending,
    releasedUf: round2(released.reduce((s, r) => s + r.revenueShareUf, 0)),
    releasedClp: clpParts.every((x) => x !== null) ? Math.round(clpParts.reduce((s, x) => s + (x ?? 0), 0)) : null,
    pendingUf: round2(pending.reduce((s, r) => s + r.revenueShareUf, 0)),
  };
}

// Pendiente con fecha de vencimiento pasada: sugerir marcarla atrasada
export const looksOverdue = (status: PaymentStatus | null, dueDate: string | null, today: string) =>
  status === "pendiente" && !!dueDate && dueDate < today;
