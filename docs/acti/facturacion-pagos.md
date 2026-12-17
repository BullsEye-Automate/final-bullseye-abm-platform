# ACTI · datos de facturación, estado de pago y 10% liberado (dic-2026)

Pedido para el convenio BullsEye–ACTI (parte el 12-ene-2027). Solo cambios
aditivos sobre las tablas propias de ACTI; ningún otro cliente cambia.

Migración: `supabase/20261217_acti_facturacion_pagos_migration.sql`
(tabla `acti_billing_profiles`, columnas de pago en `acti_billing_months`,
tabla `acti_billing_payment_log`; las tres con RLS). Sin la migración la app
sigue funcionando: las facturas cerradas se ven como «Pendiente» y no se
pueden guardar datos ni pagos.

## 1. Datos de facturación del socio

- El socio los completa en `/acti/facturacion` → «Datos de facturación»:
  razón social, RUT (se valida el dígito verificador y se guarda con formato
  76.123.456-7), giro, dirección, comuna, ciudad (opcional), contacto de
  facturación, correo de facturación y teléfono (opcional).
- En planes pagados, mientras falte algo, Inicio y Facturación muestran el
  aviso «Completa tus datos de facturación antes de tu primer cobro». No se
  bloquea el cierre del mes: el equipo ve qué socios no tienen datos.
- API del socio: `GET /api/acti/facturacion` (incluye `billingProfile`),
  `PUT /api/acti/facturacion` (guarda; 400 con `fields` si hay errores).
- Los ve el equipo en ACTI → Red de Negocios → Facturación (columna «Datos de
  facturación», al hacer clic se despliegan). El administrador ACTI no los ve.

## 2. Estado de pago de cada factura mensual

- `acti_billing_months.payment_status`: `pendiente` (por defecto) / `pagada`
  / `atrasada`, más n° de factura, fecha de emisión, vencimiento, fecha de
  pago y nota. Cada cambio queda en `acti_billing_payment_log`.
- Lo marca el equipo en Facturación, solo en meses cerrados:
  `POST /api/acti-equipo/facturacion` `{ action: "pago", clientId, month,
  status, invoiceNumber?, invoicedAt?, dueDate?, paidAt?, note? }`.
  Pagada sin fecha = hoy; la fecha de pago no puede ser futura.
- Quién: `PLAN_EDITORS` (amadriz@, ihincapie@, jkarmy@) y, si se define,
  `ACTI_PAYMENT_EDITORS` (por ejemplo, finanzas).
- Pendiente con vencimiento pasado se marca en rojo («Venció el …») como
  sugerencia; el cambio a «Atrasada» es manual.
- «Volver a cerrar el mes» no recalcula las facturas ya pagadas (se informa
  cuántas se saltaron).
- El socio ve el estado de pago en su historial.

## 3. El 10% de ACTI se libera solo con la factura pagada

- Regla: `revenueShareReleased` en `lib/acti/payments.ts` = mes cerrado +
  factura pagada + revenue share > 0.
- Panel del administrador ACTI (`/acti-gremio`): por socio, facturación del
  mes, estado de pago y «Liberado» / «Por liberar»; resumen con lo liberado;
  pestaña Revenue share con columnas Liberado y Por liberar por mes; detalle
  del socio con el historial de pagos.
- Correo mensual (cron `acti-facturacion`, al cerrar el mes M): «Liberado para
  pago en M» = facturas que los socios pagaron durante M (de cualquier mes de
  facturación). Las facturas sin pagar van aparte como «Por liberar — no es
  pagable todavía», y lo generado por las facturas de M solo como dato.

Pruebas: `tests/acti/payments.test.ts`.
