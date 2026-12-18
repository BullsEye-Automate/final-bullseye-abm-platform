-- Research automático (18-12-2026, pedido de Ingri): cada reunión de un
-- cliente con Peitho contratado trae sola el informe de BullsEye copiado al
-- agendar (sin IA) — ver autoResearch.ts. research_auto marca esos casos y
-- research_email_* evitan mandar dos veces el correo con el link del research
-- (el modo test se registra aparte para que el envío real igual salga).
alter table meetings add column if not exists research_auto boolean not null default false;
alter table meetings add column if not exists research_email_sent_at timestamptz;
alter table meetings add column if not exists research_email_mode text;
