-- Real Smobilpay (Maviance S3P) payments: provider tracking, idempotent collection,
-- server-side status verification and mode switching from the admin section.
alter table payments add column if not exists provider text not null default 'simulation';
alter table payments add column if not exists trid text;
alter table payments add column if not exists ptn text;
alter table payments add column if not exists pay_item_id text;
alter table payments add column if not exists quote_id text;
alter table payments add column if not exists quote_price int;
alter table payments add column if not exists provider_status text;
alter table payments add column if not exists error_code bigint;
alter table payments add column if not exists checks int not null default 0;
alter table payments add column if not exists last_checked_at timestamptz;
alter table payments add column if not exists collect_started_at timestamptz;
create unique index if not exists payments_trid_idx on payments (trid) where trid is not null;
create index if not exists payments_ptn_idx on payments (ptn);
create index if not exists payments_provider_status_idx on payments (provider, status);

alter table payment_secrets add column if not exists key_fingerprint text;
alter table payment_secrets add column if not exists last_test_ok boolean;
alter table payment_secrets add column if not exists last_test_at timestamptz;
alter table payment_secrets add column if not exists last_test_detail text;
alter table payment_secrets add column if not exists last_test_fingerprint text;

insert into app_settings (key, value) values
  ('payment.active_env', '{"env":"simulation"}'::jsonb)
on conflict (key) do nothing;
