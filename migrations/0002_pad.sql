-- PAD Smart Access institutional demonstration schema.
-- Monetary amounts are integer XAF. Simulation is the default environment.

create table if not exists app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists checkpoints (
  id text primary key,
  name_en text not null,
  name_fr text not null,
  code text not null unique,
  status text not null default 'operational',
  synthetic boolean not null default true,
  allowed jsonb not null default '[]'::jsonb
);

create table if not exists tariff_categories (
  id text primary key,
  slug text not null unique,
  name_en text not null,
  name_fr text not null,
  description_en text not null,
  description_fr text not null,
  sort int not null default 0,
  status text not null default 'active'
);

create table if not exists tariff_items (
  id text primary key,
  category_id text not null references tariff_categories(id),
  name_en text not null,
  name_fr text not null,
  pricing text not null,
  amount_flat int,
  band_0_12 int,
  band_12_24 int,
  band_24_48 int,
  extra_per_12h int,
  rate_2 int,
  tax_label text,
  tax_bps int not null default 0,
  entry_mode text not null,
  max_uses int,
  validity_hours int,
  version int not null default 1,
  status text not null default 'active',
  assumption_en text not null,
  assumption_fr text not null
);

create table if not exists tariff_history (
  id bigserial primary key,
  item_id text not null,
  version int not null,
  snapshot jsonb not null,
  actor text,
  created_at timestamptz not null default now()
);

create table if not exists staff_profiles (
  user_id text primary key,
  role text not null,
  full_name text not null,
  phone text,
  checkpoint_id text references checkpoints(id),
  company_id text,
  shift_label text,
  active boolean not null default false,
  mfa_secret text,
  mfa_confirmed boolean not null default false,
  step_up_until timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists companies (
  id text primary key,
  name text not null,
  status text not null default 'pending',
  admin_user_id text,
  created_at timestamptz not null default now()
);

create table if not exists company_employees (
  id text primary key,
  company_id text not null references companies(id),
  full_name text not null,
  phone text,
  employee_ref text,
  created_at timestamptz not null default now()
);

create table if not exists vehicles (
  id text primary key,
  company_id text references companies(id),
  plate text not null,
  category text,
  created_at timestamptz not null default now()
);

create table if not exists orders (
  id text primary key,
  reference text not null unique,
  idempotency_key text not null unique,
  environment text not null,
  channel text not null default 'online',
  tariff_item_id text not null,
  tariff_version int not null,
  tariff_snapshot jsonb not null,
  band text,
  extra_periods int not null default 0,
  amount int not null,
  tax int not null default 0,
  total int not null,
  currency text not null default 'XAF',
  holder_name text not null,
  phone text not null,
  payer_phone text,
  id_type text,
  id_hmac text,
  id_last4 text,
  company_name text,
  employee_ref text,
  vehicle_plate text,
  photo_id text,
  access_date date not null,
  user_id text,
  counter_agent_id text,
  company_id text,
  status text not null,
  created_at timestamptz not null default now()
);

create table if not exists payments (
  id text primary key,
  order_id text not null references orders(id),
  environment text not null,
  method text not null,
  amount int not null,
  currency text not null default 'XAF',
  status text not null,
  provider_ref text,
  provider_amount int,
  reason text,
  confirm_after timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists payment_events (
  id bigserial primary key,
  payment_id text not null references payments(id),
  kind text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists photos (
  id text primary key,
  mime text not null,
  data_base64 text not null,
  created_at timestamptz not null default now()
);

create table if not exists tickets (
  id text primary key,
  reference text not null unique,
  order_id text not null references orders(id),
  payment_id text not null references payments(id),
  environment text not null,
  token_hash text not null unique,
  category_slug text not null,
  category_name_en text not null,
  category_name_fr text not null,
  item_name_en text not null,
  item_name_fr text not null,
  holder_name text not null,
  phone text not null,
  id_last4 text,
  id_hmac text,
  company_name text,
  vehicle_plate text,
  photo_id text,
  amount int not null,
  method text not null,
  payment_reference text not null,
  entry_mode text not null,
  uses_remaining int not null,
  status text not null,
  starts_at timestamptz not null,
  expires_at timestamptz not null,
  assumption text not null,
  watermark text,
  open_entry boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists access_events (
  id bigserial primary key,
  ticket_id text not null references tickets(id),
  kind text not null,
  agent_id text not null,
  checkpoint_id text,
  identity_result text,
  vehicle_result text,
  result text not null,
  created_at timestamptz not null default now()
);

create table if not exists parking_sessions (
  id text primary key,
  ticket_id text not null unique references tickets(id),
  plate text not null,
  category_name text not null,
  entered_at timestamptz,
  expires_at timestamptz not null,
  amount_paid int not null,
  extra_due int not null default 0,
  extra_unit int not null default 0,
  status text not null,
  created_at timestamptz not null default now()
);

create table if not exists support_cases (
  id text primary key,
  reference text not null unique,
  kind text not null,
  phone text,
  order_reference text,
  summary text not null,
  status text not null default 'open',
  assignee_id text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists refund_requests (
  id text primary key,
  order_id text not null references orders(id),
  amount int not null,
  reason text not null,
  status text not null default 'requested',
  requested_by text not null,
  approved_by text,
  created_at timestamptz not null default now()
);

create table if not exists approval_requests (
  id text primary key,
  kind text not null,
  payload jsonb not null,
  status text not null default 'pending',
  requested_by text not null,
  approved_by text,
  reason text,
  created_at timestamptz not null default now()
);

create table if not exists incidents (
  id text primary key,
  ticket_ref text,
  checkpoint_id text,
  agent_id text,
  summary text not null,
  status text not null default 'open',
  created_at timestamptz not null default now()
);

create table if not exists notifications (
  id bigserial primary key,
  channel text not null,
  destination text,
  template text not null,
  body text not null,
  status text not null,
  environment text not null,
  created_at timestamptz not null default now()
);

create table if not exists audit_logs (
  id bigserial primary key,
  actor text,
  action text not null,
  record_ref text,
  outcome text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists payment_secrets (
  environment text primary key,
  api_key_masked text,
  secret_cipher text,
  merchant_id text,
  note text,
  updated_at timestamptz not null default now()
);

create index if not exists orders_phone_idx on orders (phone);
create index if not exists tickets_phone_idx on tickets (phone);
create index if not exists payments_status_idx on payments (status);
create index if not exists access_events_ticket_idx on access_events (ticket_id);
create index if not exists audit_logs_created_idx on audit_logs (created_at desc);

insert into tariff_categories (id, slug, name_en, name_fr, description_en, description_fr, sort)
values
  ('cat_personal', 'personal', 'Personal access', 'Accès personnel', 'People entering on foot or by motorcycle.', 'Personnes entrant à pied ou à moto.', 1),
  ('cat_vehicle', 'vehicle', 'Vehicle access', 'Accès véhicule', 'Cars, heavy vehicles and buses.', 'Voitures, poids lourds et autobus.', 2),
  ('cat_parking', 'parking', 'Truck parking', 'Stationnement camions', 'Parking for trucks by load and duration.', 'Stationnement des camions selon le chargement et la durée.', 3),
  ('cat_company', 'company', 'Port company access', 'Accès société portuaire', 'Forwarders, commission agents and company employees.', 'Transitaires, commissionnaires et employés de sociétés.', 4),
  ('cat_stevedore', 'stevedore', 'Stevedoring and consignment', 'Acconage', 'Dock labour and machinery. Rate columns need institutional confirmation.', 'Dockers et engins. Les colonnes de tarifs exigent une confirmation institutionnelle.', 5)
on conflict (id) do nothing;

insert into tariff_items (
  id, category_id, name_en, name_fr, pricing, amount_flat, band_0_12, band_12_24, band_24_48,
  extra_per_12h, rate_2, tax_label, tax_bps, entry_mode, max_uses, validity_hours, assumption_en, assumption_fr
) values
  ('ti_forwarder', 'cat_company', 'Freight forwarders and commission agents', 'Transitaires, commissionnaires', 'flat', 20000, null, null, null, null, null, null, 0, 'single', 1, 24,
   'Provisional board figure. Validity period was not printed and is assumed to be the selected calendar day.',
   'Montant provisoire du tableau. La durée de validité n''était pas indiquée : hypothèse du jour civil choisi.'),
  ('ti_expert', 'cat_personal', 'Maritime transport experts', 'Experts maritimes trans.', 'flat', 10000, null, null, null, null, null, null, 0, 'single', 1, 24,
   'Provisional board figure. Validity period was not printed and is assumed to be the selected calendar day.',
   'Montant provisoire du tableau. La durée de validité n''était pas indiquée : hypothèse du jour civil choisi.'),
  ('ti_employee', 'cat_company', 'Company employees', 'Employés de sociétés', 'flat', 10000, null, null, null, null, null, null, 0, 'single', 1, 24,
   'Provisional board figure. Validity period was not printed and is assumed to be the selected calendar day.',
   'Montant provisoire du tableau. La durée de validité n''était pas indiquée : hypothèse du jour civil choisi.'),
  ('ti_moto', 'cat_personal', 'Motorcycle access', 'Par moto', 'flat', 1500, null, null, null, null, null, null, 0, 'single', 1, 24,
   'Provisional board figure. Validity period was not printed and is assumed to be the selected calendar day.',
   'Montant provisoire du tableau. La durée de validité n''était pas indiquée : hypothèse du jour civil choisi.'),
  ('ti_veh_light', 'cat_vehicle', 'Vehicle at or below 3.5 tonnes', 'Véhicule inférieur ou égal à 3,5 tonnes', 'bands', null, 3000, 1000, 4000, null, null, null, 0, 'entry_exit', 1, null,
   'Demonstration assumption: bands are independent prices. Exactly 3.5 tonnes uses this row. Fees beyond 48 hours are not published and cannot be sold.',
   'Hypothèse de démonstration : les tranches sont des prix indépendants. 3,5 tonnes exactement utilise cette ligne. Au-delà de 48 h, aucun tarif publié n''est vendu.'),
  ('ti_veh_heavy', 'cat_vehicle', 'Vehicle above 3.5 tonnes', 'Véhicule supérieur à 3,5 tonnes', 'bands', null, 12000, 2500, 3000, null, null, null, 0, 'entry_exit', 1, null,
   'Demonstration assumption: bands are independent prices. Fees beyond 48 hours are not published and cannot be sold.',
   'Hypothèse de démonstration : les tranches sont des prix indépendants. Au-delà de 48 h, aucun tarif publié n''est vendu.'),
  ('ti_bus', 'cat_vehicle', 'Bus', 'Autobus', 'bands', null, 5000, 3000, 5100, null, null, null, 0, 'entry_exit', 1, null,
   'Demonstration assumption: bands are independent prices. Fees beyond 48 hours are not published and cannot be sold.',
   'Hypothèse de démonstration : les tranches sont des prix indépendants. Au-delà de 48 h, aucun tarif publié n''est vendu.'),
  ('ti_park_empty', 'cat_parking', 'Empty trucks', 'Camions vides', 'bands', null, 1000, 2000, 3000, 4000, null, null, 0, 'parking', 1, null,
   'Additional time beyond 48 hours is 4,000 FCFA per 12-hour period. Rounding of partial periods is an assumption: each started period is billed.',
   'Au-delà de 48 h : 4 000 FCFA par période de 12 h. Hypothèse : toute période commencée est facturée.'),
  ('ti_park_import', 'cat_parking', 'Trucks loaded for import', 'Camions chargés à l''import', 'bands', null, 2000, 2500, 3000, 4000, null, null, 0, 'parking', 1, null,
   'Additional time beyond 48 hours is 4,000 FCFA per 12-hour period. Rounding of partial periods is an assumption: each started period is billed.',
   'Au-delà de 48 h : 4 000 FCFA par période de 12 h. Hypothèse : toute période commencée est facturée.'),
  ('ti_park_export_ctn', 'cat_parking', 'Trucks carrying export containers', 'Camions chargés de conteneurs à l''export', 'bands', null, 2000, 2500, 3000, 4000, null, null, 0, 'parking', 1, null,
   'Additional time beyond 48 hours is 4,000 FCFA per 12-hour period. Rounding of partial periods is an assumption: each started period is billed.',
   'Au-delà de 48 h : 4 000 FCFA par période de 12 h. Hypothèse : toute période commencée est facturée.'),
  ('ti_park_export_bulk', 'cat_parking', 'Trucks loaded for bulk export', 'Camions chargés à l''export en vrac', 'bands', null, 2000, 2500, 3000, 4000, null, null, 0, 'parking', 1, null,
   'Additional time beyond 48 hours is 4,000 FCFA per 12-hour period. Rounding of partial periods is an assumption: each started period is billed.',
   'Au-delà de 48 h : 4 000 FCFA par période de 12 h. Hypothèse : toute période commencée est facturée.'),
  ('ti_docker', 'cat_stevedore', 'Temporary dock workers', 'Dockers temporaires', 'flat', 2500, null, null, null, 1500, 2500, 'HT', 0, 'multi', 8, 24,
   'Main price is HT. Rate 1 is charged. Rate 2 (2,500) is stored but its meaning is unconfirmed and is not charged.',
   'Prix principal HT. Le taux 1 est facturé. Le taux 2 (2 500) est enregistré mais son sens n''est pas confirmé et n''est pas facturé.'),
  ('ti_month', 'cat_stevedore', 'Per month', 'Par mois', 'flat', 10000, null, null, null, 3000, 10000, 'HT', 0, 'multi', 30, 720,
   'Main price is HT. Rate 1 is used. Rate 2 meaning is unconfirmed and is not charged. Month length is assumed as 30 days.',
   'Prix principal HT. Le taux 1 est utilisé. Le sens du taux 2 n''est pas confirmé. Le mois est supposé de 30 jours.'),
  ('ti_machinery', 'cat_stevedore', 'Machinery and trailers', 'Engins et remorques', 'flat', 3000, null, null, null, 5100, 25000, 'HT', 0, 'entry_exit', 1, 24,
   'Main price is HT. Rate 1 (3,000) is used. Rate 2 (25,000) is stored but not charged until its meaning is confirmed.',
   'Prix principal HT. Le taux 1 (3 000) est utilisé. Le taux 2 (25 000) est enregistré mais non facturé tant que son sens n''est pas confirmé.')
on conflict (id) do nothing;

insert into checkpoints (id, name_en, name_fr, code, allowed) values
  ('cp_gate1', 'Gate 1', 'Poste 1', 'GATE-1', '["personal","company","stevedore"]'::jsonb),
  ('cp_gate4', 'Gate 4', 'Poste 4', 'GATE-4', '["vehicle","parking"]'::jsonb),
  ('cp_bonaberi', 'Bonabéri', 'Bonabéri', 'BONABERI', '["personal","company","vehicle","parking","stevedore"]'::jsonb)
on conflict (id) do nothing;

insert into app_settings (key, value) values
  ('payment.active_env', '{"env":"simulation"}'::jsonb),
  ('payment.live_enabled', '{"enabled":false}'::jsonb),
  ('operations.checkpoint_mode', '{"mode":"production"}'::jsonb),
  ('simulation.default_outcome', '{"outcome":"success"}'::jsonb),
  ('simulation.response_ms', '{"ms":700}'::jsonb),
  ('simulation.pending_ms', '{"ms":20000}'::jsonb),
  ('simulation.provider_available', '{"available":true}'::jsonb),
  ('simulation.delay_ms', '{"ms":15000}'::jsonb),
  ('maintenance.purchases_open', '{"open":true}'::jsonb),
  ('security.id_pepper', '{"v":""}'::jsonb),
  ('security.demo_cipher', '{"note":"Demonstration AES key is generated at runtime and is not a production secret manager."}'::jsonb)
on conflict (key) do nothing;
