-- Vehicle and truck details for vehicle access cards (metric units: kg, m).
alter table orders add column if not exists vehicle_type text;
alter table orders add column if not exists vehicle_make text;
alter table orders add column if not exists vehicle_model text;
alter table orders add column if not exists vehicle_colour text;
alter table orders add column if not exists vehicle_axles smallint;
alter table orders add column if not exists vehicle_gross_kg int;
alter table orders add column if not exists vehicle_length_m numeric(4,1);
alter table orders add column if not exists cargo text;

alter table tickets add column if not exists vehicle_type text;
alter table tickets add column if not exists vehicle_make text;
alter table tickets add column if not exists vehicle_model text;
alter table tickets add column if not exists vehicle_colour text;
alter table tickets add column if not exists vehicle_axles smallint;
alter table tickets add column if not exists vehicle_gross_kg int;
alter table tickets add column if not exists vehicle_length_m numeric(4,1);
alter table tickets add column if not exists cargo text;

alter table vehicles add column if not exists vehicle_type text;
alter table vehicles add column if not exists make text;
alter table vehicles add column if not exists model text;
alter table vehicles add column if not exists colour text;
alter table vehicles add column if not exists axles smallint;
alter table vehicles add column if not exists gross_kg int;
alter table vehicles add column if not exists length_m numeric(4,1);

-- Metric notation for tariff names: "3.5 t" (tonnes).
update tariff_items set name_en = 'Vehicle up to 3.5 t (gross weight)', name_fr = 'Véhicule jusqu''à 3,5 t (poids total)' where id = 'ti_veh_light' and name_en = 'Vehicle at or below 3.5 tonnes';
update tariff_items set name_en = 'Vehicle over 3.5 t (gross weight)', name_fr = 'Véhicule de plus de 3,5 t (poids total)' where id = 'ti_veh_heavy' and name_en = 'Vehicle above 3.5 tonnes';
update tariff_items set assumption_en = replace(assumption_en, 'Exactly 3.5 tonnes', 'Exactly 3.5 t (3 500 kg)'), assumption_fr = replace(assumption_fr, '3,5 tonnes exactement', '3,5 t (3 500 kg) exactement') where id = 'ti_veh_light';
