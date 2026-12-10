import { createFileRoute } from "@tanstack/react-router";
import { staffPageBeforeLoad } from "@/lib/pad/staff-gate";
import { useEffect, useState } from "react";
import { StaffFrame } from "@/components/pad/staff";
import { addVehicle, listCompanies, listVehicles } from "@/lib/pad/api";
import { tx, useLang } from "@/components/pad/lang";
import { useDraft } from "@/lib/pad/drafts";
import { DraftNotice } from "@/components/pad/draft-notice";
import { formatLength, formatMass, vehicleTypeLabel, VEHICLE_TYPES, VEHICLE_COLOURS, VEHICLE_MAKES, type VehicleType } from "@/lib/pad/domain";
import { ListOrOther } from "@/components/pad/list-or-other";

export const Route = createFileRoute("/company")({
  beforeLoad: ({ location }) => staffPageBeforeLoad(location),
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow" }] }), component: Company });

type Vehicle = Awaited<ReturnType<typeof listVehicles>>[number];
const HEAVY: VehicleType[] = ["truck", "tractor_trailer", "tanker"];
const empty = { plate: "", vehicleType: "truck", make: "", model: "", colour: "", axles: "", gross: "", grossUnit: "t" as "kg" | "t", length: "" };
const num = (v: string) => {
  const t = v.trim().replace(/\s/g, "").replace(",", ".");
  if (!t) return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
};

function Company() {
  const { lang } = useLang();
  const [companies, setCompanies] = useState<Awaited<ReturnType<typeof listCompanies>>>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [f, setF] = useState(empty);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const draft = useDraft("company-vehicle", f, (d) => setF((x) => ({ ...x, ...d })), { isEmpty: (v) => !v.plate && !v.make && !v.model && !v.gross });
  useEffect(() => { listCompanies().then(setCompanies).catch((e: Error) => setError(e.message)); }, []);
  const company = companies[0];
  useEffect(() => {
    if (!company) return;
    listVehicles({ data: { companyId: company.id } }).then(setVehicles).catch((e: Error) => setError(e.message));
  }, [company?.id]);
  const grossKg = (() => { const n = num(f.gross); return n === undefined ? undefined : Math.round(n * (f.grossUnit === "t" ? 1000 : 1)); })();
  const heavy = HEAVY.includes(f.vehicleType as VehicleType);
  const input = "mt-1 w-full rounded-md border border-line bg-card px-3 py-3";
  return (
    <StaffFrame perm="company">
      <div className="p-4">
        <h1 className="font-display text-2xl font-bold text-navy">{tx(lang, "Company desk", "Espace société")}</h1>
        {error ? <p className="text-sm text-danger">{error}</p> : null}
        {!company ? <p className="mt-3 text-sm text-muted">{tx(lang, "No company is linked to this account yet.", "Aucune société n'est liée à ce compte.")}</p> : (
          <>
            <p className="mt-2 font-semibold">{company.name}</p>
            <h2 className="mt-4 text-sm font-semibold text-navy">{tx(lang, "Fleet", "Flotte")}</h2>
            <ul className="mt-2 space-y-2 text-sm">
              {vehicles.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-card p-3">
                  <span className="rounded border-2 border-ink bg-white px-2 font-mono font-bold tracking-wider">{v.plate}</span>
                  <span>{v.vehicleType ? vehicleTypeLabel(v.vehicleType, lang) : v.category}</span>
                  {v.make || v.model ? <span className="text-muted">{[v.make, v.model].filter(Boolean).join(" ")}</span> : null}
                  {v.colour ? <span className="text-muted">{v.colour}</span> : null}
                  {v.axles ? <span className="tabular-nums">{v.axles} {tx(lang, "axles", "essieux")}</span> : null}
                  {v.grossKg ? <span className="tabular-nums">{formatMass(v.grossKg, lang)}</span> : null}
                  {v.lengthM ? <span className="tabular-nums">{formatLength(v.lengthM, lang)}</span> : null}
                </li>
              ))}
            </ul>
            <h2 className="mt-5 text-sm font-semibold text-navy">{tx(lang, "Add a vehicle", "Ajouter un véhicule")}</h2>
            {draft.restored ? <DraftNotice onClear={() => { setF(empty); draft.clear(); }} onDismiss={draft.dismiss} /> : null}
            <form className="mt-2 grid gap-3 sm:grid-cols-2" data-testid="company-vehicle-form" onSubmit={async (e) => {
              e.preventDefault();
              setError("");
              if (f.plate.trim().length < 2) return setError(tx(lang, "Enter the plate number.", "Saisissez l'immatriculation."));
              if (!f.vehicleType.trim()) return setError(tx(lang, "Choose a vehicle type, or type it under Other.", "Choisissez un type de véhicule, ou saisissez-le sous Autre."));
              setBusy(true);
              try {
                await addVehicle({ data: {
                  companyId: company.id, plate: f.plate, category: heavy ? "truck" : "vehicle",
                  vehicleType: f.vehicleType, vehicleMake: f.make.trim() || undefined, vehicleModel: f.model.trim() || undefined,
                  vehicleColour: f.colour.trim() || undefined, vehicleAxles: heavy ? num(f.axles) : undefined,
                  vehicleGrossKg: grossKg, vehicleLengthM: num(f.length),
                } });
                setVehicles(await listVehicles({ data: { companyId: company.id } }));
                setF(empty);
                draft.clear();
              } catch (err) {
                setError(err instanceof Error ? err.message : String(err));
              } finally { setBusy(false); }
            }}>
              <label className="text-sm">{tx(lang, "Plate number", "Immatriculation")}<input className={input} value={f.plate} onChange={(e) => setF({ ...f, plate: e.target.value.toUpperCase() })} placeholder="LT 123 AB" /></label>
              <ListOrOther
                label={tx(lang, "Vehicle type", "Type de véhicule")}
                value={f.vehicleType}
                onChange={(v) => setF({ ...f, vehicleType: v, grossUnit: HEAVY.includes(v as VehicleType) ? "t" : "kg" })}
                options={VEHICLE_TYPES.map((id) => ({ id, en: vehicleTypeLabel(id, "en"), fr: vehicleTypeLabel(id, "fr") }))}
                lang={lang}
                testId="company-vehicle-type"
                className={input}
              />
              <ListOrOther
                label={tx(lang, "Make", "Marque")}
                value={f.make}
                onChange={(v) => setF({ ...f, make: v })}
                options={VEHICLE_MAKES.map((id) => ({ id, en: id, fr: id }))}
                lang={lang}
                testId="company-vehicle-make"
                className={input}
              />
              <label className="text-sm">{tx(lang, "Model", "Modèle")}<input className={input} value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} /></label>
              <ListOrOther
                label={tx(lang, "Colour", "Couleur")}
                value={f.colour}
                onChange={(v) => setF({ ...f, colour: v })}
                options={VEHICLE_COLOURS}
                lang={lang}
                testId="company-vehicle-colour"
                className={input}
              />
              <label className="text-sm">{tx(lang, `Gross vehicle weight (${f.grossUnit})`, `Poids total en charge (${f.grossUnit})`)}
                <span className="mt-1 flex gap-2">
                  <input className="w-full rounded-md border border-line bg-card px-3 py-3" inputMode="decimal" value={f.gross} onChange={(e) => setF({ ...f, gross: e.target.value })} placeholder={f.grossUnit === "t" ? "26" : "1 450"} />
                  <select className="rounded-md border border-line bg-card px-2" value={f.grossUnit} onChange={(e) => setF({ ...f, grossUnit: e.target.value as "kg" | "t" })} aria-label={tx(lang, "Unit", "Unité")}>
                    <option value="kg">kg</option><option value="t">t</option>
                  </select>
                </span>
              </label>
              {heavy ? (
                <ListOrOther
                  label={tx(lang, "Axles", "Essieux")}
                  value={f.axles}
                  onChange={(v) => setF({ ...f, axles: v.replace(/[^0-9]/g, "") })}
                  options={Array.from({ length: 11 }, (_, i) => ({ id: String(i + 2), en: String(i + 2), fr: String(i + 2) }))}
                  lang={lang}
                  testId="company-vehicle-axles"
                  className={input}
                />
              ) : null}
              <label className="text-sm">{tx(lang, "Length (m)", "Longueur (m)")}<input className={input} inputMode="decimal" value={f.length} onChange={(e) => setF({ ...f, length: e.target.value })} placeholder={heavy ? "16,5" : "4,7"} /></label>
              <button className="rounded-md bg-ocean px-4 py-3 font-semibold text-card disabled:opacity-50 sm:col-span-2" type="submit" disabled={busy}>{tx(lang, "Add vehicle", "Ajouter le véhicule")}</button>
            </form>
          </>
        )}
      </div>
    </StaffFrame>
  );
}
