-- Research automático (18-12-2026, pedido de Ingri): el research ya no
-- depende de que el cliente apriete "Iniciar research" — ver autoResearch.ts.
-- research_auto marca los que corrió Peitho solo (no cuentan para el tope de
-- 2 del rol cliente) y research_email_sent_at evita mandar dos veces el
-- correo con el link del research.
alter table meetings add column if not exists research_auto boolean not null default false;
alter table meetings add column if not exists research_email_sent_at timestamptz;
