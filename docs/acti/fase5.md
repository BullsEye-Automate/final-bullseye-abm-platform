# ACTI · Fase 5 — Administrador ACTI, Mi plan, alta demanda y revenue share

Migración: `supabase/20261212_acti_fase5_migration.sql` (solo tablas nuevas `acti_admins` y `acti_plan_requests`, con RLS). Sin ella el resto de ACTI sigue igual; las pestañas nuevas avisan que falta.

## 1. Administrador ACTI (`/acti-gremio`)

- **Rol nuevo** `app_metadata.role = "acti_admin"` + fila activa en `acti_admins` (`lib/acti/admins.ts`).
- **Middleware**: rama nueva antes de la de clientes (`actiAdminRoute` en `lib/acti/routes.ts`): solo `/acti-gremio`, `/api/acti-gremio/*` y la gestión de eventos (`/api/acti-equipo/eventos/*`). Cualquier otra página → `/acti-gremio`; otras APIs → 403. Usuarios internos, clientes normales y socios ACTI no cambian (pruebas en `tests/acti/middleware.test.ts`).
- **Se crean** en ACTI → Red de Negocios → **Administradores ACTI** (solo `ACTI_ADMIN_CREATORS`: Adolfo, Ingri, Consu, Jaime, jkarmy@) con contraseña temporal que se muestra una vez; se desactivan con `ban_duration` (igual que el portal). Usuarios ilimitados. Cambian su contraseña en `/acti-gremio/cuenta`.
- **Ve** (decisión 14): resumen del mes (socios por plan, reuniones realizadas vs garantizadas, por realizar, no-show, empresas pedidas, oportunidades, revenue share), tabla de socios con ritmo contra la garantía, detalle por socio (empresas pedidas y su etapa, reuniones con empresa / fecha / estado / **cargo** del contacto, feedback del socio, facturación e historial), revenue share mes a mes y eventos. **Nunca** nombre, correo ni teléfono de los prospectos (`lib/acti/gremio.ts`).
- **Eventos**: misma pestaña que el equipo (`EquipoEventos`); los administradores ACTI ven y editan (decisión 9). `requireEventActor` reemplaza a `requireInternalUser` en las APIs de eventos (equipo: ven todos, editan `EVENT_EDITORS`).

## 2. Mi plan → solicitar cambio

- El socio elige plan + comentario (`components/acti/PlanChange.tsx`, `POST /api/acti/plan`); una pendiente por socio (índice parcial). Puede cancelarla.
- Correo a `PLAN_EDITORS` + KAM del socio. El equipo la ve arriba de **Socios** y la aprueba o rechaza (solo `PLAN_EDITORS`, `POST /api/acti-equipo/plan-requests`). Aprobar cambia el plan con `saveActiMember` (historial en `acti_members_log`): de Freemium a pagado pasa a Activo; a Freemium, nueva prueba desde hoy. El socio recibe un correo con el resultado.

## 3. Alta demanda

- Misma empresa (dominio o, sin dominio, nombre normalizado) pedida en el mes por **N socios distintos** (parámetro `highDemandSocios`, 3 por defecto, editable en Planes y parámetros).
- Pestaña **Solicitudes** de Red de Negocios: todas las solicitudes ACTI del mes con socio, plan, prioridad, estado en la prospección (cola ACTI / estado de la wishlist / pocos contactos / error al liberar) y la marca; filtro «Solo alta demanda» y buscador.
- **Alerta**: el cron `/api/cron/acti-cola` (cada 15 min) manda un correo al equipo (`ACTI_ALERTS_TO` o `PLAN_EDITORS`) con las empresas nuevas en alta demanda, una vez por empresa y mes (`allo_response_cache` `acti_alta_demanda:<mes>:<empresa>`).
- En las recomendaciones del socio la demanda ya bajaba la prioridad (Fase 2).

## 4. Revenue share

- `revenueShareSeries` (últimos 6 meses, el actual en vivo): socios con base, base mensual, revenue share en UF y pesos. En Facturación del equipo y en la vista del administrador ACTI.
- Al cerrar el mes (cron `/api/cron/acti-facturacion`, días 1–5) se envía el **reporte del revenue share** a los administradores ACTI activos y al equipo: total y una fila por socio (plan, base, revenue share), sin reuniones ni prospectos.

## 5. Equipo: avance contra la garantía

En **Socios**: tabla de socios con plan pagado con realizadas / garantía, ritmo (al día ≥ esperado a la fecha; en riesgo ≥ 70%; atrasado; esperado = garantía × días hábiles lun–vie transcurridos ÷ del mes), por realizar, no-show, empresas pedidas / cupo y calificación promedio del socio.

## Pendiente

- Pulso ABM por plan para socios (`/acti/pulso` sigue «Pronto»).
- Lo que depende de Ingri: estado de cuentas en el portal, reemplazo de cuentas sin respuesta y completar el cupo con IA.
