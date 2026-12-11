-- ACTI · Red de Negocios — Fase 4 (Eventos y networking)
-- Solo tablas NUEVAS (prefijo acti_). No modifica tablas existentes.
-- Idempotente. Requiere las migraciones de las Fases 1 a 3.
--
-- Las reuniones de la ronda de negocios viven aquí (acti_event_meetings), no
-- en `meetings`: no consumen el cupo del plan ni se cobran.

-- ============================================================
-- 1. Eventos
-- ============================================================
create table if not exists acti_events (
  id                uuid primary key default uuid_generate_v4(),
  title             text not null,
  summary           text,                          -- bajada corta para el listado
  description       text,
  agenda            text,                          -- programa del evento (texto)
  news              text,                          -- novedades del evento
  modality          text not null default 'presencial' check (modality in ('presencial', 'online', 'hibrido')),
  location          text,
  url               text,                          -- link de la transmisión o del evento
  starts_at         timestamptz not null,
  ends_at           timestamptz,
  capacity          integer check (capacity is null or capacity > 0),
  registration_open boolean not null default true,
  has_matchmaking   boolean not null default false, -- ronda de negocios 1 a 1
  status            text not null default 'borrador' check (status in ('borrador', 'publicado', 'cancelado')),
  created_by        text,
  updated_by        text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists acti_events_start_idx on acti_events (status, starts_at);
alter table acti_events enable row level security;

drop trigger if exists acti_events_set_updated_at on acti_events;
create trigger acti_events_set_updated_at
  before update on acti_events
  for each row execute function set_updated_at();

-- ============================================================
-- 2. Asistentes (inscripciones de socios + asistentes cargados por el equipo)
-- ============================================================
-- Los demás socios solo ven empresa y cargo, nunca nombres ni correos.
create table if not exists acti_event_registrations (
  id             uuid primary key default uuid_generate_v4(),
  event_id       uuid not null references acti_events(id) on delete cascade,
  client_id      uuid references clients(id) on delete cascade, -- socio ACTI (null = asistente externo)
  company_name   text not null,
  attendee_title text,                                          -- cargo
  attendee_email text,                                          -- interno: avisos (nunca se muestra a otros)
  status         text not null default 'inscrito' check (status in ('inscrito', 'cancelado')),
  source         text not null default 'socio' check (source in ('socio', 'equipo')),
  created_by     text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
-- Una inscripción por socio y evento. Índice completo (no parcial) para que el
-- upsert por (event_id, client_id) funcione; los asistentes externos tienen
-- client_id null y no chocan entre sí (en Postgres los null son distintos).
create unique index if not exists acti_event_reg_member_uidx
  on acti_event_registrations (event_id, client_id);
create index if not exists acti_event_reg_event_idx on acti_event_registrations (event_id, status);
alter table acti_event_registrations enable row level security;

drop trigger if exists acti_event_registrations_set_updated_at on acti_event_registrations;
create trigger acti_event_registrations_set_updated_at
  before update on acti_event_registrations
  for each row execute function set_updated_at();

-- ============================================================
-- 3. Horarios de la ronda de negocios
-- ============================================================
create table if not exists acti_event_slots (
  id         uuid primary key default uuid_generate_v4(),
  event_id   uuid not null references acti_events(id) on delete cascade,
  starts_at  timestamptz not null,
  ends_at    timestamptz not null,
  label      text,                                  -- ej. "Mesa 3" o "Bloque 1"
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create unique index if not exists acti_event_slots_uidx on acti_event_slots (event_id, starts_at);
alter table acti_event_slots enable row level security;

-- ============================================================
-- 4. Reuniones 1 a 1 de la ronda (solo entre socios)
-- ============================================================
create table if not exists acti_event_meetings (
  id            uuid primary key default uuid_generate_v4(),
  event_id      uuid not null references acti_events(id) on delete cascade,
  slot_id       uuid not null references acti_event_slots(id) on delete cascade,
  requester_reg uuid not null references acti_event_registrations(id) on delete cascade,
  invitee_reg   uuid not null references acti_event_registrations(id) on delete cascade,
  message       text,
  status        text not null default 'solicitada' check (status in ('solicitada', 'confirmada', 'rechazada', 'cancelada')),
  responded_at  timestamptz,
  created_by    text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (requester_reg <> invitee_reg)
);
create index if not exists acti_event_meetings_event_idx on acti_event_meetings (event_id, status);

-- Ocupación de cada asistente en cada horario: impide que alguien quede con
-- dos reuniones vivas en el mismo horario (como solicitante o invitado).
create table if not exists acti_event_slot_busy (
  slot_id    uuid not null references acti_event_slots(id) on delete cascade,
  reg_id     uuid not null references acti_event_registrations(id) on delete cascade,
  meeting_id uuid not null references acti_event_meetings(id) on delete cascade,
  primary key (slot_id, reg_id)
);
alter table acti_event_meetings enable row level security;
alter table acti_event_slot_busy enable row level security;

drop trigger if exists acti_event_meetings_set_updated_at on acti_event_meetings;
create trigger acti_event_meetings_set_updated_at
  before update on acti_event_meetings
  for each row execute function set_updated_at();
