-- "Pedir research completo" desde el link público (18-12-2026). La ruta
-- POST /public/research/:token/solicitar también la crea sola si falta.
alter table meetings add column if not exists research_requested_at timestamptz;
