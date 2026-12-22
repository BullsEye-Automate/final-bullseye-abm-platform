-- Análisis por correo al ejecutivo (22-12-2026, ver analisisCorreo.ts, que
-- también crea estas columnas solo si faltan).
alter table meetings add column if not exists analysis_email_sent_at timestamptz;
alter table meetings add column if not exists analysis_email_mode text;
