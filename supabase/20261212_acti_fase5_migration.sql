-- ACTI · Red de Negocios — Fase 5 (administrador ACTI y cambios de plan)
-- Solo tablas NUEVAS (prefijo acti_). No modifica tablas existentes.
-- Idempotente. Requiere las migraciones de las Fases 1 a 4.

-- ============================================================
-- 1. Administradores ACTI (rol app_metadata.role = 'acti_admin')
-- ============================================================
-- Usuarios del gremio ACTI: ven lo gestionado con los socios en /acti-gremio
-- (sin nombre, correo ni teléfono de prospectos) y cargan eventos. Los crea el
-- equipo de BullsEye (ACTI_ADMIN_CREATORS) desde Red de Negocios.
create table if not exists acti_admins (
  id           uuid primary key default uuid_generate_v4(),
  auth_user_id uuid not null unique,
  email        text not null unique,
  full_name    text,
  is_active    boolean not null default true,
  created_by   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
alter table acti_admins enable row level security;

drop trigger if exists acti_admins_set_updated_at on acti_admins;
create trigger acti_admins_set_updated_at
  before update on acti_admins
  for each row execute function set_updated_at();

-- ============================================================
-- 2. Solicitudes de cambio de plan (Mi plan)
-- ============================================================
-- El socio pide el cambio; el equipo (PLAN_EDITORS) lo aprueba o rechaza.
-- Aprobar cambia acti_members.plan (con su historial en acti_members_log).
create table if not exists acti_plan_requests (
  id              uuid primary key default uuid_generate_v4(),
  client_id       uuid not null references clients(id) on delete cascade,
  current_plan    text not null,
  requested_plan  text not null check (requested_plan in ('freemium', 'conecta', 'crece', 'acelera')),
  comment         text,
  status          text not null default 'pendiente' check (status in ('pendiente', 'aprobada', 'rechazada', 'cancelada')),
  requested_by    text,
  resolved_by     text,
  resolved_at     timestamptz,
  resolution_note text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
-- Una sola solicitud pendiente por socio
create unique index if not exists acti_plan_requests_pending_uidx
  on acti_plan_requests (client_id) where status = 'pendiente';
create index if not exists acti_plan_requests_client_idx on acti_plan_requests (client_id, created_at desc);
alter table acti_plan_requests enable row level security;

drop trigger if exists acti_plan_requests_set_updated_at on acti_plan_requests;
create trigger acti_plan_requests_set_updated_at
  before update on acti_plan_requests
  for each row execute function set_updated_at();
