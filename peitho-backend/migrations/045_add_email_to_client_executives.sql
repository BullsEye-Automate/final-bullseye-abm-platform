-- Correo del ejecutivo (22-12-2026): a quién se le manda el análisis de la
-- reunión (analisisCorreo.ts). routes/clients.ts también la crea sola.
alter table client_executives add column if not exists email text;
