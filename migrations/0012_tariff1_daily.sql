-- Official access prices, confirmed again by the owner on 6 Dec 2026.
-- Tariff 1 daily is 5 963 FCFA. Weekly stays 18 000. Monthly is 38 000.
-- The other figure that appeared on the board (32 000) is not stored and is not sold.
-- Daily, weekly and monthly stay three separate prices. Nothing is added or multiplied.
-- Tickets and orders already issued are not touched.

insert into tariff_history (item_id, version, snapshot, actor)
select id, version, to_jsonb(t), 'migration 0012'
from tariff_items t
where id = 'ti_veh_heavy_t1';

update tariff_items set
  price_day = 5963,
  price_month = 38000,
  assumption_en = 'Tariff 1. Daily 5,963 FCFA, weekly 18,000 FCFA, monthly 38,000 FCFA. The pass stays usable for the whole period, through any number of entries and exits.',
  assumption_fr = 'Tarif 1. Journalier 5 963 FCFA, hebdomadaire 18 000 FCFA, mensuel 38 000 FCFA. Le titre reste utilisable pendant toute la période, pour autant d''entrées et de sorties que nécessaire.',
  version = version + 1
where id = 'ti_veh_heavy_t1';
