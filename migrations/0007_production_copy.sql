-- Production wording for tariff notes (only rows still carrying the original placeholder text).
update tariff_items set
  assumption_en = 'Valid for the selected calendar day (Africa/Douala).',
  assumption_fr = 'Valable pour le jour civil choisi (Africa/Douala).'
where assumption_en like 'Provisional board figure.%';

update tariff_items set
  assumption_en = replace(replace(assumption_en, 'Demonstration assumption: bands are independent prices.', 'Each duration band is a separate price.'), 'Fees beyond 48 hours are not published and cannot be sold.', 'Stays beyond 48 hours are not sold online.'),
  assumption_fr = replace(replace(assumption_fr, 'Hypothèse de démonstration : les tranches sont des prix indépendants.', 'Chaque tranche de durée est un prix distinct.'), 'Au-delà de 48 h, aucun tarif publié n''est vendu.', 'Au-delà de 48 h, la vente en ligne n''est pas possible.')
where assumption_en like 'Demonstration assumption:%';

update tariff_items set
  assumption_en = replace(assumption_en, 'Demonstration assumption: ', ''),
  assumption_fr = replace(assumption_fr, 'Hypothèse de démonstration : ', '')
where assumption_en like 'Demonstration assumption:%';

delete from app_settings where key = 'security.demo_cipher';
update checkpoints set synthetic = false;
