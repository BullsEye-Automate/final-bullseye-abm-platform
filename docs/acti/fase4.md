# ACTI · Fase 4 — cómo probarla

**Incluye:** Eventos y networking. Listado de eventos de ACTI con novedades, inscripción, agenda y asistentes (empresa y cargo, sin nombres), y ronda de negocios: el socio inscrito agenda reuniones 1 a 1 con otros socios en horarios disponibles y el invitado confirma. Carga de eventos, horarios y asistentes para el equipo.

## Antes de probar

1. Correr `supabase/20261211_acti_fase4_migration.sql` (requiere las de las Fases 1 a 3). Solo tablas nuevas: `acti_events`, `acti_event_registrations`, `acti_event_slots`, `acti_event_meetings` y `acti_event_slot_busy`. Probada en Postgres (PGlite) e idempotente.

## Equipo (Menú → ACTI → Red de Negocios → Eventos)

- Lo ve todo el equipo; **cargan y editan** los administradores ACTI (Fase 5) y jguajardo@, iarrieta@ y ccontador@ (`EVENT_EDITORS` en `lib/acti/permissions.ts`; la variable `ACTI_EVENT_EDITORS` reemplaza la lista).
- **Nuevo evento**: título, inicio y término, modalidad, lugar, link, cupos, bajada, descripción, agenda, novedades, inscripciones abiertas y **ronda de negocios**. Estado: borrador (no lo ven los socios), publicado o cancelado.
- **Abrir** un evento: asistentes (socios inscritos con su correo, solo interno, y asistentes externos que carga el equipo con empresa y cargo), **generar horarios** de la ronda (desde, hasta, minutos por reunión y etiqueta, ej. "Mesa 1") y quitar horarios sin reuniones.

## Socio (`/acti/eventos`)

- Próximos eventos y anteriores, con modalidad, fecha (hora de Chile), lugar, bajada, novedades, inscritos y si tiene ronda. **Inicio** muestra el próximo evento con su botón.
- **Inscribirme** (con su cargo; los demás ven empresa y cargo, nunca nombres). Cupos y cierre de inscripciones se respetan. Cancelar la inscripción cancela también sus reuniones de la ronda.
- **Ronda de negocios**: "Mis reuniones" (por confirmar / confirmada / no pudo / cancelada) y "Agendar con otros socios", que muestra solo los horarios en que **ambos** están libres. El invitado confirma o dice que no puede; cualquiera de los dos puede cancelar.
- Avisos por correo (Resend, remitente `ACTI_ALERTS_FROM` → `CELULAS_ALERTS_FROM`) al invitado cuando recibe una solicitud y al solicitante cuando la confirman, rechazan o cancelan, a los correos con que se inscribieron.
- Solo entre socios (decisión de BullsEye): los asistentes externos aparecen en la lista pero no se pueden agendar.
- Estas reuniones **no consumen el cupo del plan ni se cobran** (viven en `acti_event_meetings`, no en `meetings`).

## Reglas en la base

- Una inscripción por socio y evento.
- Nadie puede tener dos reuniones vivas en el mismo horario (`acti_event_slot_busy`, clave horario + asistente; se libera al rechazar o cancelar).
- No se puede agendar consigo mismo; los horarios deben terminar después de empezar.

## No regresión

- `npm test`: 6 pruebas nuevas (horarios, disponibilidad, validación de eventos) + las de las fases anteriores, todas OK. `npx tsc --noEmit`: sin errores nuevos. `next build`: OK.
- Archivos compartidos: ninguno, salvo la sección de Inicio ACTI (propio de ACTI).
- Revisión visual con datos de ejemplo del listado y de la ronda de negocios.
