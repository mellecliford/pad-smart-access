-- Security hardening (additive only; no data is removed).
-- 1. One-time-code replay protection for staff MFA.
alter table staff_profiles add column if not exists mfa_last_counter bigint;
-- 2. Server-side signing key for QR signatures and card control codes.
--    Generated at runtime on first use when PAD_SIGNING_KEY is not set.
insert into app_settings (key, value) values
  ('security.signing_key', '{"v":""}'::jsonb),
  ('simulation.client_outcome', '{"allowed":false}'::jsonb)
on conflict (key) do nothing;
-- 3. Faster lookups used by verification and recovery.
create index if not exists tickets_phone_idx on tickets (phone);
create index if not exists tickets_reference_idx on tickets (reference);
-- 4. Card detail: the employee reference printed next to the company name.
alter table tickets add column if not exists employee_ref text;
