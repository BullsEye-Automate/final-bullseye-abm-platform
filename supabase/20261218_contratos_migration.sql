-- BullsEye · Contratos (BETA, dic-2026, pedido de Ingri)
-- Colección nueva "contratos" en centro_docs: un documento por contrato.
-- Solo agrega 'contratos' a la lista de colecciones permitidas; no toca la
-- tabla, sus datos ni las otras colecciones. RLS ya está activo en
-- centro_docs y centro_docs_log (migración 20261103). La lee y escribe solo
-- el servidor (service role) desde /api/contratos: la colección NO está en
-- las colecciones del Centro (lib/centroProspeccion/store.ts), así que ni sus
-- APIs ni el conector MCP pueden leerla ni escribirla.
-- Idempotente: se puede ejecutar más de una vez.

alter table centro_docs drop constraint if exists centro_docs_collection_check;
alter table centro_docs add constraint centro_docs_collection_check check (collection in (
  'clientes', 'solicitudes', 'registro', 'plan', 'cuentas', 'mantenimiento',
  'docs_cliente', 'historial', 'vinculos', 'config', 'adjuntos', 'resultados',
  'contratos'
));
