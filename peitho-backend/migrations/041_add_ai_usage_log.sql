-- Costos de Claude por proceso, reunión y cliente (dic-2026). Lo llena
-- callClaude (src/claude.ts) después de cada llamada: brief pre-reunión,
-- análisis post-reunión y lectura del sitio web del cliente. key_name es el
-- NOMBRE de la llave usada (o ANTHROPIC_API_KEY si se usó el fallback),
-- nunca su valor. client_id = clients.id de Peitho; clients.external_id es el
-- ID Cliente de BullsEye (Maestra), así que se puede cruzar con el portal.
create table if not exists ai_usage_log (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  proceso text not null,
  area text not null default 'Peitho',
  dueno text,
  key_name text,
  meeting_id uuid references meetings(id) on delete set null,
  client_id uuid references clients(id) on delete set null,
  model text not null,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cache_read_tokens integer not null default 0,
  cache_creation_tokens integer not null default 0,
  web_searches integer not null default 0,
  web_fetches integer not null default 0,
  stop_reason text,
  cost_usd numeric(12,6) not null default 0
);

create index if not exists ai_usage_log_created_at_idx on ai_usage_log (created_at desc);
create index if not exists ai_usage_log_client_idx on ai_usage_log (client_id, created_at desc);
create index if not exists ai_usage_log_proceso_idx on ai_usage_log (proceso, created_at desc);

-- El backend escribe con la conexión directa a Postgres (no pasa por RLS);
-- con RLS activo la anon key del frontend no puede leer la tabla.
alter table ai_usage_log enable row level security;

-- Costo por cliente, proceso y mes (hora de Chile).
create or replace view ai_usage_by_client as
select
  date_trunc('month', l.created_at at time zone 'America/Santiago')::date as mes,
  c.name as cliente,
  c.external_id as id_cliente_bullseye,
  l.proceso,
  count(*) as llamadas,
  count(distinct l.meeting_id) as reuniones,
  sum(l.web_searches) as busquedas_web,
  round(sum(l.cost_usd), 4) as costo_usd
from ai_usage_log l
left join clients c on c.id = l.client_id
group by 1, 2, 3, 4;
