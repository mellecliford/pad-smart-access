-- Managed gates and checkpoints.
-- Staff can now create, edit and deactivate these from the admin (hidden staff path).
-- Known main gates: A0, A1, A2, A3 (Bonabéri), B2. The dockers gate is NOT seeded:
-- its name and code were not given. Staff add it from admin.

alter table checkpoints add column if not exists kind text not null default 'gate';
alter table checkpoints add column if not exists sort int not null default 1000;
alter table checkpoints add column if not exists updated_at timestamptz not null default now();

-- Bonabéri is gate A3. The same record is kept (same id) so staff already linked to it stay linked.
update checkpoints
set code = 'A3', name_en = 'A3 · Bonabéri', name_fr = 'A3 · Bonabéri', kind = 'gate', sort = 40, updated_at = now()
where id = 'cp_bonaberi' and code = 'BONABERI';

insert into checkpoints (id, name_en, name_fr, code, kind, sort, status, synthetic, allowed) values
  ('cp_a0', 'A0', 'A0', 'A0', 'gate', 10, 'operational', false, '["personal","company","vehicle","parking","stevedore"]'::jsonb),
  ('cp_a1', 'A1', 'A1', 'A1', 'gate', 20, 'operational', false, '["personal","company","vehicle","parking","stevedore"]'::jsonb),
  ('cp_a2', 'A2', 'A2', 'A2', 'gate', 30, 'operational', false, '["personal","company","vehicle","parking","stevedore"]'::jsonb),
  ('cp_b2', 'B2', 'B2', 'B2', 'gate', 50, 'operational', false, '["personal","company","vehicle","parking","stevedore"]'::jsonb)
on conflict (id) do nothing;

-- Gate 1 and Gate 4 are left as they are (active, same staff links). Staff can deactivate them from admin.
update checkpoints set sort = 100 where id = 'cp_gate1' and sort = 1000;
update checkpoints set sort = 110 where id = 'cp_gate4' and sort = 1000;
