-- Más de un ejecutivo por reunión (22-12-2026). client_executive_id sigue
-- siendo el principal; los demás van acá. meetingExecutives.ts también la
-- crea sola si falta.
create table if not exists meeting_extra_executives (
  meeting_id uuid not null references meetings(id) on delete cascade,
  client_executive_id uuid not null references client_executives(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (meeting_id, client_executive_id)
);
