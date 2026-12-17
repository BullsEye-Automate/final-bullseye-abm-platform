-- ACTI · datos de facturación del socio y estado de pago de cada factura mensual
-- (convenio BullsEye–ACTI, parte el 12-ene-2027).
--
-- Solo cambios aditivos:
--   * tabla nueva acti_billing_profiles (una fila por socio)
--   * columnas nuevas opcionales / con valor por defecto en acti_billing_months
--     (tabla propia de ACTI, Fase 3)
--   * tabla nueva acti_billing_payment_log (historial de cambios de pago)
-- No toca tablas de otros clientes ni del resto de la plataforma.

-- 1. Datos de facturación del socio ------------------------------------------
create table if not exists acti_billing_profiles (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null unique references clients(id) on delete cascade,
  razon_social text,
  rut text,
  giro text,
  direccion text,
  comuna text,
  ciudad text,
  contacto_nombre text,
  contacto_email text,
  contacto_telefono text,
  updated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table acti_billing_profiles enable row level security;

drop trigger if exists acti_billing_profiles_set_updated_at on acti_billing_profiles;
create trigger acti_billing_profiles_set_updated_at
  before update on acti_billing_profiles
  for each row execute function set_updated_at();

-- 2. Estado de pago de la factura mensual -------------------------------------
alter table acti_billing_months
  add column if not exists payment_status text not null default 'pendiente',
  add column if not exists invoice_number text,
  add column if not exists invoiced_at date,
  add column if not exists due_date date,
  add column if not exists paid_at date,
  add column if not exists payment_note text,
  add column if not exists payment_updated_by text,
  add column if not exists payment_updated_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'acti_billing_months_payment_status_check') then
    alter table acti_billing_months
      add constraint acti_billing_months_payment_status_check
      check (payment_status in ('pendiente', 'pagada', 'atrasada'));
  end if;
end $$;

create index if not exists acti_billing_months_paid_at_idx on acti_billing_months (paid_at);

-- 3. Historial de cambios de pago ---------------------------------------------
create table if not exists acti_billing_payment_log (
  id uuid primary key default gen_random_uuid(),
  billing_month_id uuid not null references acti_billing_months(id) on delete cascade,
  client_id uuid not null references clients(id) on delete cascade,
  month text not null,
  from_status text,
  to_status text not null,
  detail jsonb not null default '{}'::jsonb,
  changed_by text,
  changed_at timestamptz not null default now()
);

create index if not exists acti_billing_payment_log_bm_idx on acti_billing_payment_log (billing_month_id, changed_at desc);

alter table acti_billing_payment_log enable row level security;
