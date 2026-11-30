-- Costos de IA por área, proceso, dueño y cliente (dic-2026).
-- Cada llamada a Claude pasa por callClaude (lib/claude.ts) con un proceso de
-- lib/aiProcesses.ts y se registra aquí con su área, dueño y el NOMBRE de la
-- llave usada (nunca su valor). Las filas anteriores quedan con estas
-- columnas en null: la pantalla /admin/uso-ia las clasifica por function_name.
-- Sin esta migración la app sigue registrando con las columnas antiguas
-- (lib/aiUsageLogger.ts reintenta sin las nuevas).

alter table ai_usage_log add column if not exists area                  text;
alter table ai_usage_log add column if not exists proceso               text;
alter table ai_usage_log add column if not exists dueno                 text;
alter table ai_usage_log add column if not exists key_name              text;     -- nombre de la llave en la consola (o ANTHROPIC_API_KEY si se usó el fallback)
alter table ai_usage_log add column if not exists cache_read_tokens     int  not null default 0;
alter table ai_usage_log add column if not exists cache_creation_tokens int  not null default 0;  -- 5 min + 1 h (el desglose va en metadata.cache_creation_1h_tokens)
alter table ai_usage_log add column if not exists is_batch              boolean not null default false;

create index if not exists ai_usage_log_proceso_idx on ai_usage_log(proceso, created_at desc);
create index if not exists ai_usage_log_area_idx    on ai_usage_log(area, created_at desc);

-- ai_usage_log no estaba en enable_rls_all_tables_migration.sql: con la anon
-- key (pública) se podía leer. La app escribe y lee con service role.
alter table ai_usage_log enable row level security;
