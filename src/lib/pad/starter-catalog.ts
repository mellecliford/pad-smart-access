/** Shown immediately. The server catalog replaces it when it arrives. */
const day = {
  assumptionEn: "Valid for the selected calendar day.",
  assumptionFr: "Valable pour le jour civil choisi.",
};
const bandNote = {
  assumptionEn: "The selected duration is its own price, not a running total.",
  assumptionFr: "La durée choisie a son propre prix, ce n'est pas un cumul.",
};
const park = {
  assumptionEn: "After 48 hours, each started 12-hour period is 4,000 FCFA.",
  assumptionFr: "Après 48 h, chaque période de 12 h commencée coûte 4 000 FCFA.",
};

const period = {
  assumptionEn: "Daily, weekly and monthly are separate official prices. A week is 7 days and a month is 30 days, each until midnight. The pass stays usable for the whole period.",
  assumptionFr: "Journalier, hebdomadaire et mensuel sont des prix officiels distincts. Une semaine compte 7 jours et un mois 30 jours, chacun jusqu'à minuit. Le titre reste utilisable pendant toute la période.",
};

function item(
  id: string,
  categoryId: string,
  nameEn: string,
  nameFr: string,
  pricing: "flat" | "bands" | "periods",
  amountFlat: number | null,
  bands: [number, number, number] | null,
  extraPer12h: number | null,
  entryMode: string,
  note: { assumptionEn: string; assumptionFr: string },
  prices: { day: number | null; week: number | null; month: number | null } = { day: null, week: null, month: null },
) {
  return {
    id,
    categoryId,
    nameEn,
    nameFr,
    pricing,
    amountFlat,
    priceDay: prices.day,
    priceWeek: prices.week,
    priceMonth: prices.month,
    band012: bands?.[0] ?? null,
    band1224: bands?.[1] ?? null,
    band2448: bands?.[2] ?? null,
    extraPer12h,
    rate2: null,
    taxLabel: null,
    entryMode,
    status: "active",
    version: 1,
    ...note,
  };
}

export const starterCatalog = {
  assumptions: [] as string[],
  categories: [
    { id: "cat_personal", slug: "personal", nameEn: "Personal access", nameFr: "Accès personnel", descriptionEn: "A person on foot.", descriptionFr: "Une personne à pied.", status: "active" },
    { id: "cat_vehicle", slug: "vehicle", nameEn: "Vehicle access", nameFr: "Accès véhicule", descriptionEn: "Motorcycles, cars, heavy vehicles and buses.", descriptionFr: "Motos, voitures, poids lourds et autobus.", status: "active" },
    { id: "cat_parking", slug: "parking", nameEn: "Truck parking", nameFr: "Stationnement camions", descriptionEn: "Parking by load and duration.", descriptionFr: "Selon le chargement.", status: "active" },
    { id: "cat_company", slug: "company", nameEn: "Company access", nameFr: "Accès société", descriptionEn: "Forwarders and company staff.", descriptionFr: "Transitaires et employés.", status: "active" },
  ],
  items: [
    item("ti_person", "cat_personal", "Personal access", "Accès personnel", "periods", null, null, null, "single", period, { day: 1500, week: 8350, month: 23850 }),
    item("ti_expert", "cat_personal", "Maritime transport experts", "Experts maritimes trans.", "flat", 10000, null, null, "single", day),
    item("ti_moto", "cat_vehicle", "Motorcycle access", "Accès moto", "flat", 1500, null, null, "single", day),
    item("ti_forwarder", "cat_company", "Freight forwarders and commission agents", "Transitaires, commissionnaires", "flat", 20000, null, null, "single", day),
    item("ti_employee", "cat_company", "Company employees", "Employés de sociétés", "flat", 10000, null, null, "single", day),
    item("ti_veh_light", "cat_vehicle", "Vehicle up to 3.5 t (gross weight)", "Véhicule jusqu'à 3,5 t (poids total)", "periods", null, null, null, "period", period, { day: 3600, week: 12000, month: 18000 }),
    item("ti_veh_heavy_t1", "cat_vehicle", "Vehicle over 3.5 t (gross weight) · tariff 1", "Véhicule de plus de 3,5 t (poids total) · tarif 1", "periods", null, null, null, "period", period, { day: 5963, week: 18000, month: 38000 }),
    item("ti_veh_heavy", "cat_vehicle", "Vehicle over 3.5 t (gross weight) · tariff 2", "Véhicule de plus de 3,5 t (poids total) · tarif 2", "periods", null, null, null, "period", period, { day: 8350, week: 24000, month: 42000 }),
    item("ti_bus", "cat_vehicle", "Bus", "Autobus", "bands", null, [5000, 3000, 5100], null, "entry_exit", bandNote),
    item("ti_park_empty", "cat_parking", "Empty trucks", "Camions vides", "bands", null, [1000, 2000, 3000], 4000, "parking", park),
    item("ti_park_import", "cat_parking", "Trucks loaded for import", "Camions chargés à l'import", "bands", null, [2000, 2500, 3000], 4000, "parking", park),
    item("ti_park_export_ctn", "cat_parking", "Trucks carrying export containers", "Camions chargés de conteneurs à l'export", "bands", null, [2000, 2500, 3000], 4000, "parking", park),
    item("ti_park_export_bulk", "cat_parking", "Trucks loaded for bulk export", "Camions chargés à l'export en vrac", "bands", null, [2000, 2500, 3000], 4000, "parking", park),
  ],
};
