alter table orders add column if not exists id_number text;
alter table orders add column if not exists term_days int not null default 1;
alter table tickets add column if not exists id_number text;

update tariff_categories
set description_en = 'A person on foot.',
    description_fr = 'Une personne à pied.'
where id = 'cat_personal';

update tariff_categories
set description_en = 'Motorcycles, cars, heavy vehicles and buses.',
    description_fr = 'Motos, voitures, poids lourds et autobus.'
where id = 'cat_vehicle';

insert into tariff_items (
  id, category_id, name_en, name_fr, pricing, amount_flat, band_0_12, band_12_24, band_24_48,
  extra_per_12h, rate_2, tax_label, tax_bps, entry_mode, max_uses, validity_hours, assumption_en, assumption_fr
) values (
  'ti_person', 'cat_personal', 'Personal access', 'Accès personnel', 'flat', 1500, null, null, null, null, null, null, 0, 'single', 1, 24,
  'Personal access for one person. The daily price is 1,500 FCFA.',
  'Accès personnel pour une personne. Le prix journalier est de 1 500 FCFA.'
) on conflict (id) do update set
  category_id = excluded.category_id,
  name_en = excluded.name_en,
  name_fr = excluded.name_fr,
  amount_flat = excluded.amount_flat,
  assumption_en = excluded.assumption_en,
  assumption_fr = excluded.assumption_fr;

update tariff_items
set category_id = 'cat_vehicle',
    name_en = 'Motorcycle access',
    name_fr = 'Accès moto'
where id = 'ti_moto';
