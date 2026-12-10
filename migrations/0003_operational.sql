-- Operating system: tickets are valid access documents.
-- Only the payment confirmation stays simulated (payments.environment = simulation).

update checkpoints set name_en = 'Gate 1', name_fr = 'Poste 1', code = 'GATE-1' where id = 'cp_gate1';
update checkpoints set name_en = 'Gate 4', name_fr = 'Poste 4', code = 'GATE-4' where id = 'cp_gate4';
update checkpoints set name_en = 'Bonabéri', name_fr = 'Bonabéri', code = 'BONABERI' where id = 'cp_bonaberi';

update app_settings
set value = '{"mode":"production"}'::jsonb, updated_at = now()
where key = 'operations.checkpoint_mode';

update tickets
set watermark = null
where watermark = 'DEMO — NOT VALID FOR ACTUAL PORT ACCESS';

update tickets set environment = 'operational' where environment = 'simulation';
update orders set environment = 'operational' where environment = 'simulation';

update tariff_items set
  assumption_en = 'Main price is HT. Rate 1 is charged. Rate 2 (2,500) is stored but its meaning is unconfirmed and is not charged.',
  assumption_fr = 'Prix principal HT. Le taux 1 est facturé. Le taux 2 (2 500) est enregistré mais son sens n''est pas confirmé et n''est pas facturé.'
where id = 'ti_docker';
