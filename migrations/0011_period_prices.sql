-- Official access price structure (Tableau des tarifs d'accès, confirmed by the owner on 4 Dec 2026).
-- Daily, weekly and monthly are three separate stored prices. A week or a month is never daily x 7 or x 30.
--
--   Personnes physiques                   1 500    8 350   23 850
--   Véhicules de 3,5 t ou moins           3 600   12 000   18 000
--   Véhicules de 3,5 t et plus (tarif 1)  to confirm  18 000  to confirm (38 000 or 32 000 on the document)
--   Véhicules de 3,5 t et plus (tarif 2)  8 350   24 000   42 000
--
-- NULL on a "periods" item means "price not confirmed yet": it cannot be bought until staff enter it in Admin > Tariffs.
-- Tickets and orders already issued are not touched.

alter table tariff_items add column if not exists price_day int;
alter table tariff_items add column if not exists price_week int;
alter table tariff_items add column if not exists price_month int;

-- Keep a snapshot of every row this migration changes.
insert into tariff_history (item_id, version, snapshot, actor)
select id, version, to_jsonb(t), 'migration 0011'
from tariff_items t
where id in ('ti_person', 'ti_veh_light', 'ti_veh_heavy');

-- Personal access
update tariff_items set
  pricing = 'periods', price_day = 1500, price_week = 8350, price_month = 23850,
  assumption_en = 'Personal access for one person. Daily 1,500 FCFA, weekly 8,350 FCFA, monthly 23,850 FCFA. A week is 7 days and a month is 30 days, each until midnight (Africa/Douala).',
  assumption_fr = 'Accès personnel pour une personne. Journalier 1 500 FCFA, hebdomadaire 8 350 FCFA, mensuel 23 850 FCFA. Une semaine compte 7 jours et un mois 30 jours, chacun jusqu''à minuit (Afrique/Douala).',
  version = version + 1
where id = 'ti_person';

-- Vehicles of 3.5 t or less: the hour bands are replaced by the official calendar periods.
update tariff_items set
  pricing = 'periods', price_day = 3600, price_week = 12000, price_month = 18000,
  band_0_12 = null, band_12_24 = null, band_24_48 = null, extra_per_12h = null,
  entry_mode = 'period', max_uses = null,
  assumption_en = 'Exactly 3.5 t (3 500 kg) uses this tariff. Daily 3,600 FCFA, weekly 12,000 FCFA, monthly 18,000 FCFA. The pass stays usable for the whole period, through any number of entries and exits.',
  assumption_fr = '3,5 t (3 500 kg) exactement relève de ce tarif. Journalier 3 600 FCFA, hebdomadaire 12 000 FCFA, mensuel 18 000 FCFA. Le titre reste utilisable pendant toute la période, pour autant d''entrées et de sorties que nécessaire.',
  version = version + 1
where id = 'ti_veh_light';

-- Vehicles above 3.5 t, tariff 2 (keeps the existing record).
update tariff_items set
  name_en = 'Vehicle over 3.5 t (gross weight) · tariff 2',
  name_fr = 'Véhicule de plus de 3,5 t (poids total) · tarif 2',
  pricing = 'periods', price_day = 8350, price_week = 24000, price_month = 42000,
  band_0_12 = null, band_12_24 = null, band_24_48 = null, extra_per_12h = null,
  entry_mode = 'period', max_uses = null,
  assumption_en = 'Tariff 2. Daily 8,350 FCFA, weekly 24,000 FCFA, monthly 42,000 FCFA. The pass stays usable for the whole period, through any number of entries and exits.',
  assumption_fr = 'Tarif 2. Journalier 8 350 FCFA, hebdomadaire 24 000 FCFA, mensuel 42 000 FCFA. Le titre reste utilisable pendant toute la période, pour autant d''entrées et de sorties que nécessaire.',
  version = version + 1
where id = 'ti_veh_heavy';

-- Vehicles above 3.5 t, tariff 1. Only the weekly price (18,000) is confirmed.
-- Daily (5,963 has a handwritten overwrite) and monthly (38,000 and 32,000 both appear) stay empty on purpose.
insert into tariff_items (
  id, category_id, name_en, name_fr, pricing, amount_flat, band_0_12, band_12_24, band_24_48,
  extra_per_12h, rate_2, tax_label, tax_bps, entry_mode, max_uses, validity_hours,
  price_day, price_week, price_month, assumption_en, assumption_fr
) values (
  'ti_veh_heavy_t1', 'cat_vehicle', 'Vehicle over 3.5 t (gross weight) · tariff 1', 'Véhicule de plus de 3,5 t (poids total) · tarif 1',
  'periods', null, null, null, null, null, null, null, 0, 'period', null, null,
  null, 18000, null,
  'Tariff 1. Weekly 18,000 FCFA. The daily and monthly prices are not confirmed yet and cannot be bought for now. The pass stays usable for the whole period, through any number of entries and exits.',
  'Tarif 1. Hebdomadaire 18 000 FCFA. Les prix journalier et mensuel ne sont pas encore confirmés et ne peuvent pas être achetés pour le moment. Le titre reste utilisable pendant toute la période, pour autant d''entrées et de sorties que nécessaire.'
) on conflict (id) do nothing;
