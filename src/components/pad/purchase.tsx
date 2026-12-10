import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useDraft, clearDraft } from "@/lib/pad/drafts";
import { doualaToday, isAccessDate, isAccessDateOnOrAfterToday, PAST_ACCESS_DATE_EN, PAST_ACCESS_DATE_FR, restoreDraftAccessDate } from "@/lib/pad/access-date";
import { DraftNotice } from "@/components/pad/draft-notice";
import { Camera, ImagePlus } from "lucide-react";
import { tx, useLang } from "@/components/pad/lang";
import type { TicketDto } from "@/components/pad/ticket-view";

const TicketView = lazy(() => import("@/components/pad/ticket-view").then((m) => ({ default: m.TicketView })));
import { fcfa, quotePrice, periodOffer, PRICE_NOT_CONFIRMED_EN, PRICE_NOT_CONFIRMED_FR, cardKind, formatMass, formatLength, vehicleTypeLabel, VEHICLE_TYPES, VEHICLE_COLOURS, VEHICLE_MAKES, VISIT_PURPOSES, CARGO_KINDS, listedOrOther, type PurchaseInput, type VehicleType } from "@/lib/pad/domain";
import { ListOrOther } from "@/components/pad/list-or-other";
import { starterCatalog } from "@/lib/pad/starter-catalog";
import { saveDeviceTicket, saveDevicePhoto } from "@/lib/pad/device-tickets";
import { getCatalog, paymentStatus } from "@/lib/pad/api";
import { usePaymentMode } from "@/components/pad/payment-mode";

type Catalog = Awaited<ReturnType<typeof getCatalog>>;
type Item = Catalog["items"][number];
type Result = {
  ok: boolean;
  error?: string;
  orderReference?: string;
  total?: number;
  status?: string;
  reason?: string;
  simulation?: boolean;
  provider?: string;
  environment?: string;
  ticket?: TicketDto | null;
};

const OPEN_STATUSES = ["initiated", "pending", "timeout"];

function reasonText(lang: string, reason?: string, status?: string) {
  const r = reason ?? "";
  const map: Record<string, [string, string]> = {
    customer_rejected: ["The payment was rejected on the phone.", "Le paiement a été refusé sur le téléphone."],
    customer_did_not_confirm: ["The payment was not confirmed on the phone in time.", "Le paiement n'a pas été confirmé à temps sur le téléphone."],
    insufficient_balance: ["The wallet balance is too low.", "Le solde du portefeuille est insuffisant."],
    wallet_limit_reached: ["The wallet has reached its transaction limit.", "Le portefeuille a atteint sa limite de transaction."],
    provider_unavailable: ["The payment service is not reachable. No money was taken. Try again in a few minutes.", "Le service de paiement est injoignable. Aucun argent n'a été prélevé. Réessayez dans quelques minutes."],
    amount_mismatch: ["The amount paid does not match the ticket price. The order is held for review by the cashier's office.", "Le montant payé ne correspond pas au prix. La commande est en vérification."],
    provider_reversed: ["The payment was reversed by the operator.", "Le paiement a été annulé par l'opérateur."],
  };
  const hit = map[r];
  if (hit) return lang === "fr" ? hit[1] : hit[0];
  if (status === "cancelled") return lang === "fr" ? "Le paiement a été annulé." : "The payment was cancelled.";
  return lang === "fr" ? "Le paiement n'a pas abouti." : "The payment was not completed.";
}

const bands = [
  { id: "0_12" as const, en: "0 to 12 hours", fr: "0 à 12 heures" },
  { id: "12_24" as const, en: "12 to 24 hours", fr: "12 à 24 heures" },
  { id: "24_48" as const, en: "24 to 48 hours", fr: "24 à 48 heures" },
];

type Term = "day" | "week" | "month";
type Band = "0_12" | "12_24" | "24_48";
const TERMS: Term[] = ["day", "week", "month"];
const HEAVY_TYPES: VehicleType[] = ["truck", "tractor_trailer", "tanker"];

function intOr(v: unknown, min: number, max: number, fallback: number) {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}
/** "12,5" or "12.5" → 12.5 (French decimal comma accepted). */
function num(v: string): number | undefined {
  const t = v.trim().replace(/\s/g, "").replace(",", ".");
  if (!t) return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
}

const emptyForm = () => ({
  holderName: "",
  phone: "",
  payerPhone: "",
  idType: "cni",
  idNumber: "",
  companyName: "",
  employeeRef: "",
  vehiclePlate: "",
  vehicleType: "",
  vehicleMake: "",
  vehicleModel: "",
  vehicleColour: "",
  vehicleAxles: "",
  vehicleGross: "",
  grossUnit: "kg" as "kg" | "t",
  vehicleLength: "",
  cargo: "",
  accessDate: "",
  accessDateChosen: false,
  method: "mtn" as "mtn" | "orange",
  photoBase64: "",
  photoMime: "" as "" | "image/jpeg" | "image/png" | "image/webp",
});
type FormState = ReturnType<typeof emptyForm>;
/** Never written to browser storage: full ID number and the photograph. */
const NOT_SAVED: (keyof (FormState & { idem: string }))[] = ["idNumber", "photoBase64", "photoMime"];

export function PurchaseWizard({
  initialSlug,
  initialTerm = "day",
  initialStep = 0,
  submit,
  counter = false,
  draftKey,
}: {
  initialSlug?: string;
  initialTerm?: Term;
  initialStep?: number;
  counter?: boolean;
  /** Per-form autosave key (sessionStorage). */
  draftKey?: string;
  submit: (input: PurchaseInput) => Promise<Result>;
}) {
  const { lang } = useLang();
  const payMode = usePaymentMode();
  const [catalog, setCatalog] = useState<Catalog>(() => {
    if (typeof window === "undefined") return starterCatalog;
    try {
      const raw = sessionStorage.getItem("pad:catalog:v1");
      if (!raw) return starterCatalog;
      const parsed = JSON.parse(raw) as { at: number; data: Catalog };
      if (parsed?.data?.items?.length && Date.now() - parsed.at < 6 * 3600_000) return parsed.data;
    } catch { /* ignore */ }
    return starterCatalog;
  });
  // Wizard position lives in the URL (?step=&service=&term=&item=&band=…): a refresh lands on the same step.
  const navigate = useNavigate();
  const search = useRouterState({ select: (s) => s.location.search as Record<string, unknown> });
  const urlStep = intOr(search.step, 0, 4, initialStep);
  const term: Term = TERMS.includes(search.term as Term) ? (search.term as Term) : initialTerm;
  const rawSlug = typeof search.service === "string" && search.service ? search.service : initialSlug ?? "personal";
  const slug = rawSlug === "stevedore" ? "personal" : rawSlug;
  const itemId = typeof search.item === "string" ? search.item : "";
  const band: Band | "" = ["0_12", "12_24", "24_48"].includes(String(search.band)) ? (search.band as Band) : "";
  const extra = intOr(search.extra, 0, 20, 0);
  function setUrl(patch: Record<string, string | number | undefined>, push = false) {
    navigate({
      to: ".",
      replace: !push,
      resetScroll: push,
      search: (prev: Record<string, unknown>) => {
        const next: Record<string, unknown> = { ...prev, ...patch };
        for (const k of Object.keys(next)) if (next[k] === undefined || next[k] === "") delete next[k];
        return next;
      },
    } as never);
  }
  const setStep = (n: number) => setUrl({ step: n || undefined }, true);
  const setTerm = (t: Term) => setUrl({ term: t });
  const setExtra = (n: number) => setUrl({ extra: n || undefined });
  const setBand = (b: Band) => setUrl({ band: b });

  const [form, setForm] = useState<FormState>(emptyForm);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [idem, setIdem] = useState(() => `idem-${crypto.randomUUID()}`);
  const key = draftKey ?? (counter ? "counter" : "buy");
  const draftValue = useMemo(() => ({ ...form, idem }), [form, idem]);
  const draft = useDraft(key, draftValue, (d) => {
    const raw = d as Partial<FormState & { idem: string }>;
    const { idem: savedIdem, accessDate: _ignoredDate, accessDateChosen: _ignoredChosen, ...rest } = raw;
    const accessDate = restoreDraftAccessDate(raw as Record<string, unknown>);
    setForm((f) => ({
      ...f,
      ...rest,
      idNumber: "",
      photoBase64: "",
      photoMime: "",
      accessDate,
      accessDateChosen: isAccessDate(accessDate),
    }));
    if (typeof savedIdem === "string" && savedIdem.startsWith("idem-")) setIdem(savedIdem);
  }, {
    exclude: NOT_SAVED,
    isEmpty: (v) => !v.holderName && !v.phone && !v.vehiclePlate && !v.companyName && !v.employeeRef && !v.vehicleMake && !v.cargo && !v.accessDateChosen && !isAccessDate(v.accessDate),
    enabled: !result?.ticket,
  });
  const pendingKey = `pad:pending:v1:${key}`;
  // A payment waiting for the phone survives a refresh: resume polling instead of starting over.
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(pendingKey);
      if (!raw) return;
      const p = JSON.parse(raw) as { orderReference: string; phone: string; total?: number; method?: string; at: number };
      if (!p?.orderReference || Date.now() - p.at > 2 * 3600_000) { sessionStorage.removeItem(pendingKey); return; }
      setForm((f) => ({ ...f, phone: p.phone || f.phone, method: p.method === "orange" ? "orange" : f.method }));
      setResult({ ok: true, orderReference: p.orderReference, total: p.total, status: "pending", provider: "smobilpay" });
    } catch { /* ignore */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const waiting = Boolean(result?.ok && !result.ticket && result.provider === "smobilpay" && OPEN_STATUSES.includes(result.status ?? ""));
  useEffect(() => {
    if (!waiting || !result?.orderReference) return;
    let stop = false;
    const tick = async () => {
      try {
        const next = (await paymentStatus({ data: { orderReference: result.orderReference!, phone: form.phone } })) as Result;
        if (stop || !next.ok) return;
        setResult(next);
        if (next.ticket || !OPEN_STATUSES.includes(next.status ?? "")) finish(next);
        if (next.ticket) {
          saveDeviceTicket(next.ticket, form.phone);
          if (form.photoBase64) saveDevicePhoto(next.ticket.reference, `data:image/jpeg;base64,${form.photoBase64}`);
        }
      } catch { /* keep waiting */ }
    };
    const t = setInterval(tick, 10_000);
    const first = setTimeout(tick, 5_000);
    return () => { stop = true; clearInterval(t); clearTimeout(first); };
  }, [waiting, result?.orderReference]);

  useEffect(() => {
    getCatalog().then((c) => {
      setCatalog(c);
      try { sessionStorage.setItem("pad:catalog:v1", JSON.stringify({ at: Date.now(), data: c })); } catch { /* ignore */ }
    }).catch(() => undefined);
  }, []);

  /** A purchase reached a final state: drop the draft and the pending marker, new idempotency key for the next one. */
  function finish(res: Result) {
    try { sessionStorage.removeItem(pendingKey); } catch { /* ignore */ }
    if (res.ticket) { draft.clear(); clearDraft(key); }
    setIdem(`idem-${crypto.randomUUID()}`);
    setUrl({ step: undefined });
  }

  const items = catalog?.items.filter((i) => {
    const cat = catalog.categories.find((c) => c.id === i.categoryId);
    return cat?.slug === slug && i.status === "active" && cat.status === "active";
  }) ?? [];
  const category = catalog?.categories.find((c) => c.slug === slug) ?? null;
  const item = items.find((i) => i.id === itemId) ?? null;
  const asTariff = (it: NonNullable<typeof item>) => ({
    id: it.id,
    pricing: (it.pricing === "bands" ? "bands" : it.pricing === "periods" ? "periods" : "flat") as "flat" | "bands" | "periods",
    amount_flat: it.amountFlat,
    price_day: it.priceDay,
    price_week: it.priceWeek,
    price_month: it.priceMonth,
    band_0_12: it.band012,
    band_12_24: it.band1224,
    band_24_48: it.band2448,
    extra_per_12h: it.extraPer12h,
    tax_bps: 0,
    entry_mode: it.entryMode,
    validity_hours: null,
  });
  /** What this product offers for the chosen period: a price, "to be confirmed", or not sold for it. */
  const offerFor = (it: NonNullable<typeof item>) => (it.pricing === "bands" && term === "day" ? ({ kind: "price", amount: it.band012 ?? 0 } as const) : periodOffer(asTariff(it), term));
  const offer = item ? offerFor(item) : null;
  const quote = useMemo(() => {
    if (!item) return null;
    if (item.pricing === "bands" && term === "day" && !band) return null;
    try {
      const priced = quotePrice(
        asTariff(item),
        item.pricing === "bands" && term === "day" && band ? band : undefined,
        extra,
        term,
      );
      return {
        total: priced.total,
        tax: priced.tax,
        assumption: lang === "fr" ? item.assumptionFr : item.assumptionEn,
      };
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item, band, extra, lang, term]);

  // Vehicle details (metric: kg / t, m).
  const grossKg = (() => {
    const n = num(form.vehicleGross);
    return n === undefined ? undefined : Math.round(n * (form.grossUnit === "t" ? 1000 : 1));
  })();
  const kind = cardKind({ categorySlug: slug, vehicleType: form.vehicleType || null, itemEn: item?.nameEn, vehicleGrossKg: grossKg ?? null });
  const isVehicle = kind !== "person";
  const isHeavy = kind === "truck" || HEAVY_TYPES.includes(form.vehicleType as VehicleType);
  const typeChoices: VehicleType[] = slug === "parking" ? ["truck", "tractor_trailer", "tanker"] : [...VEHICLE_TYPES];
  const vehicleProblem = (() => {
    if (!isVehicle) return "";
    if (form.vehiclePlate.trim().length < 3) return tx(lang, "Enter the vehicle registration (plate number).", "Saisissez l'immatriculation du véhicule.");
    if (form.vehicleGross && (grossKg === undefined || grossKg < 50 || grossKg > 120000)) return tx(lang, "Gross weight must be between 50 kg and 120 t.", "Le poids total doit être compris entre 50 kg et 120 t.");
    const axles = num(form.vehicleAxles);
    if (form.vehicleAxles && (axles === undefined || !Number.isInteger(axles) || axles < 1 || axles > 24)) return tx(lang, "Axles: a whole number from 1 to 24.", "Essieux : nombre entier de 1 à 24.");
    const len = num(form.vehicleLength);
    if (form.vehicleLength && (len === undefined || len < 1 || len > 30)) return tx(lang, "Length must be between 1 m and 30 m.", "La longueur doit être comprise entre 1 m et 30 m.");
    const en = item?.nameEn ?? "";
    if (grossKg !== undefined && /up to 3\.5/.test(en) && grossKg > 3500) return tx(lang, "This tariff is for vehicles up to 3.5 t (3 500 kg). Choose the tariff for vehicles over 3.5 t.", "Ce tarif concerne les véhicules jusqu'à 3,5 t (3 500 kg). Choisissez le tarif des véhicules de plus de 3,5 t.");
    if (grossKg !== undefined && /over 3\.5/.test(en) && grossKg <= 3500) return tx(lang, "This tariff is for vehicles over 3.5 t (3 500 kg).", "Ce tarif concerne les véhicules de plus de 3,5 t (3 500 kg).");
    return "";
  })();
  const step1Ok = Boolean(item && offer?.kind === "price" && (item.pricing !== "bands" || band));
  const hasAccessDate = isAccessDate(form.accessDate);
  const accessToday = doualaToday();
  const accessDateOk = hasAccessDate && isAccessDateOnOrAfterToday(form.accessDate, accessToday);
  const pastAccessDate = hasAccessDate && !accessDateOk;
  const identityOk = form.holderName.trim().length >= 2 && form.phone.trim().length >= 8 && form.idNumber.trim().length >= 4;
  const step2Ok = identityOk && !vehicleProblem && accessDateOk;
  const maxStep = !step1Ok ? 1 : !step2Ok ? 2 : 4;
  // Until the draft and the live catalogue are loaded, do not clamp (otherwise a refresh would fall back a step).
  const settled = true;
  const step = settled ? Math.min(urlStep, Math.max(maxStep, urlStep === 0 ? 0 : 1)) : urlStep;
  const [needId, setNeedId] = useState(false);
  // Separate from URL clamp: on a refresh the draft lands after the first paint,
  // so this must watch the restored name, not only the step.
  useEffect(() => {
    if (step === 2 && !form.idNumber && form.holderName.trim().length >= 2) setNeedId(true);
  }, [step, form.idNumber, form.holderName]);
  useEffect(() => {
    if (!settled || result || step === urlStep) return;
    setUrl({ step: step || undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled, step, urlStep, result]);
  const clampedForId = needId && step === 2 && form.idNumber.trim().length < 4;

  function newPurchase() {
    setResult(null);
    setForm(emptyForm());
    draft.clear();
    setUrl({ step: undefined, item: undefined, band: undefined, extra: undefined });
  }

  const steps = [
    tx(lang, "Period", "Période"),
    tx(lang, "Details", "Détails"),
    tx(lang, "Identity", "Identité"),
    tx(lang, "Review", "Récapitulatif"),
    tx(lang, "Payment", "Paiement"),
  ];

  const cameraRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);

  async function onPhoto(file: File | null) {
    if (!file) {
      setForm((f) => ({ ...f, photoBase64: "", photoMime: "" }));
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setError(tx(lang, "Photograph must be under 50 MB.", "La photo doit faire moins de 50 Mo."));
      return;
    }
    const mime = file.type;
    if (mime !== "image/jpeg" && mime !== "image/png" && mime !== "image/webp") {
      setError(tx(lang, "Use a JPEG, PNG or WebP photograph.", "Utilisez une photo JPEG, PNG ou WebP."));
      return;
    }
    try {
      const prepared = await shrinkPhoto(file);
      setError("");
      setForm((f) => ({ ...f, photoBase64: prepared, photoMime: "image/jpeg" }));
    } catch {
      setError(tx(lang, "That photograph could not be prepared. Try another one.", "Cette photo n'a pas pu être préparée. Essayez-en une autre."));
    }
  }

  async function pay() {
    if (!item || !quote) return;
    if (!isAccessDate(form.accessDate)) {
      setError(tx(lang, "Choose the access date to continue.", "Choisissez la date d'accès pour continuer."));
      return;
    }
    if (!isAccessDateOnOrAfterToday(form.accessDate)) {
      setError(tx(lang, PAST_ACCESS_DATE_EN, PAST_ACCESS_DATE_FR));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await submit({
        tariffItemId: item.id,
        band: item.pricing === "bands" && term === "day" ? (band as "0_12" | "12_24" | "24_48") : undefined,
        extraPeriods: extra,
        accessDate: form.accessDate,
        holderName: form.holderName,
        phone: form.phone,
        payerPhone: form.payerPhone || form.phone,
        idType: form.idType,
        idNumber: form.idNumber || undefined,
        term,
        companyName: form.companyName || undefined,
        employeeRef: form.employeeRef || undefined,
        vehiclePlate: form.vehiclePlate.trim().toUpperCase() || undefined,
        ...(isVehicle
          ? {
              vehicleType: form.vehicleType || undefined,
              vehicleMake: form.vehicleMake.trim() || undefined,
              vehicleModel: form.vehicleModel.trim() || undefined,
              vehicleColour: form.vehicleColour.trim() || undefined,
              vehicleAxles: num(form.vehicleAxles),
              vehicleGrossKg: grossKg,
              vehicleLengthM: num(form.vehicleLength),
              cargo: form.cargo.trim() || undefined,
            }
          : {}),
        photoBase64: form.photoBase64 || undefined,
        photoMime: form.photoMime || undefined,
        method: form.method,
        idempotencyKey: idem,
        simulationOutcome: "success",
        channel: counter ? "counter" : "online",
      });
      setResult(res);
      const stillOpen = res.ok && !res.ticket && res.provider === "smobilpay" && OPEN_STATUSES.includes(res.status ?? "");
      if (stillOpen && res.orderReference) {
        try { sessionStorage.setItem(pendingKey, JSON.stringify({ orderReference: res.orderReference, phone: form.phone, total: res.total, method: form.method, at: Date.now() })); } catch { /* ignore */ }
      } else if (res.ok) finish(res);
      if (res.ok && res.ticket) {
        saveDeviceTicket(res.ticket, form.phone);
        if (form.photoBase64) saveDevicePhoto(res.ticket.reference, `data:image/jpeg;base64,${form.photoBase64}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Payment failed.");
    } finally {
      setBusy(false);
    }
  }

  if (result?.ok && waiting) {
    const wallet = (result as { method?: string }).method === "orange" || form.method === "orange" ? "orange" : "mtn";
    return (
      <div className="mx-auto max-w-lg px-4 py-6" data-testid="payment-pending">
        <h1 className="font-display text-2xl font-bold text-navy">{tx(lang, "Approve the payment on your phone", "Validez le paiement sur votre téléphone")}</h1>
        <p className="mt-2 text-sm text-muted">{tx(lang, "Order", "Commande")} {result.orderReference} · {fcfa(result.total ?? 0)}</p>
        <div className="mt-4 rounded-card border border-line bg-card p-4 text-sm">
          <p className="flex items-center gap-2 font-semibold"><span className="inline-block h-3 w-3 animate-pulse rounded-full bg-ocean" aria-hidden />
            {result.status === "timeout"
              ? tx(lang, "Still waiting for the operator's confirmation…", "Toujours en attente de la confirmation de l'opérateur…")
              : tx(lang, "Waiting for your confirmation…", "En attente de votre confirmation…")}
          </p>
          <p className="mt-2">
            {wallet === "orange"
              ? tx(lang, "An Orange Money prompt was sent to the paying number. Enter your PIN to approve. If no prompt appears, dial #150*50# to approve pending payments.", "Une demande Orange Money a été envoyée au numéro payeur. Saisissez votre code pour valider. Sans notification, composez #150*50#.")
              : tx(lang, "An MTN MoMo prompt was sent to the paying number. Enter your PIN to approve. If no prompt appears, dial *126# to approve pending payments.", "Une demande MTN MoMo a été envoyée au numéro payeur. Saisissez votre code pour valider. Sans notification, composez *126#.")}
          </p>
          <p className="mt-2 text-muted">{tx(lang, "This page checks with Smobilpay every few seconds. Your ticket appears here as soon as the operator confirms the payment. Do not pay twice.", "Cette page vérifie auprès de Smobilpay toutes les quelques secondes. Votre titre apparaît dès que l'opérateur confirme. Ne payez pas deux fois.")}</p>
        </div>
        <a className="mt-4 inline-flex rounded-md border border-navy px-4 py-3 font-semibold" href="/recover">{tx(lang, "Find my order later", "Retrouver ma commande plus tard")}</a>
      </div>
    );
  }

  if (result?.ok) {
    return (
      <div className="mx-auto max-w-lg px-4 py-6">
        <h1 className="font-display text-2xl font-bold text-navy">
          {result.ticket
            ? tx(lang, "Ticket issued", "Titre émis")
            : tx(lang, "Payment not completed", "Paiement non abouti")}
        </h1>
        <p className="mt-2 text-sm text-muted">
          {tx(lang, "Order", "Commande")} {result.orderReference} · {fcfa(result.total ?? 0)} · {result.status}
        </p>
        {result.ticket ? (
          <p className="mt-3 text-sm text-ink">
            <span className="mb-2 inline-flex rounded-full border border-success px-2 py-1 text-xs font-medium">{tx(lang, "Issued", "Émis")}</span>
            <span className="mt-2 block">
            {result.simulation
              ? tx(lang, "Ticket issued in simulated mode. No money was taken. Simulated tickets are refused at the gate once live payments are on.", "Titre émis en mode simulé. Aucun argent n'a été prélevé. Les titres simulés sont refusés à la barrière une fois les paiements réels activés.")
              : result.environment === "api_test"
                ? tx(lang, "Ticket issued after a confirmed sandbox payment (test platform, no real money). It is marked TEST.", "Titre émis après un paiement sandbox confirmé (plateforme de test, sans argent réel). Il est marqué TEST.")
                : tx(lang, "Payment confirmed by the operator. Your access ticket is issued and valid at the checkpoint.", "Paiement confirmé par l'opérateur. Votre titre d'accès est émis et valable au poste.")}
            </span>
          </p>
        ) : (
          <p className="mt-3 rounded-sm border border-line bg-cloud px-3 py-2 text-sm" data-testid="payment-failed">
            {reasonText(lang, result.reason, result.status)}
            {result.reason !== "amount_mismatch" && result.status !== "reversed" ? ` ${tx(lang, "No ticket was issued. You can start a new purchase.", "Aucun titre n'a été émis. Vous pouvez recommencer l'achat.")}` : ""}
          </p>
        )}
        {result.ticket ? (
          <Suspense fallback={null}>
            <TicketView ticket={result.ticket} photo={form.photoBase64 ? `data:image/jpeg;base64,${form.photoBase64}` : null} />
          </Suspense>
        ) : (
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="rounded-md bg-ocean px-4 py-3 font-semibold text-card" onClick={() => { setResult(null); setStep(4); }}>
              {tx(lang, "Try again", "Réessayer")}
            </button>
            <a className="inline-flex rounded-md border border-navy px-4 py-3 font-semibold" href="/recover">
              {tx(lang, "My money was deducted", "Mon argent a été débité")}
            </a>
          </div>
        )}
        {result.ticket ? (
          <button type="button" data-testid="new-purchase" className="mt-4 rounded-md border border-navy px-4 py-3 font-semibold" onClick={newPurchase}>
            {counter ? tx(lang, "New sale", "Nouvelle vente") : tx(lang, "Buy another ticket", "Acheter un autre titre")}
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg px-4 py-6">
      <div className="mb-4">
        <div className="flex items-center justify-between text-xs font-semibold">
          <span className="text-muted">{tx(lang, "Step", "Étape")} {step + 1} / {steps.length}</span>
          <span className="text-navy">{steps[step]}</span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line" aria-hidden>
          <div className="h-full bg-ocean" style={{ width: `${((step + 1) / steps.length) * 100}%` }} />
        </div>
      </div>
      {draft.restored ? (
        <DraftNotice
          onClear={newPurchase}
          onDismiss={draft.dismiss}
          note={tx(lang, "For your security the ID number and the photograph are never saved on this device: enter them again.", "Pour votre sécurité, le numéro de pièce et la photo ne sont jamais enregistrés sur cet appareil : saisissez-les à nouveau.")}
        />
      ) : null}
      {clampedForId ? <p className="mb-3 rounded-md bg-gold/20 px-3 py-2 text-sm" data-testid="reenter-id">{tx(lang, "Re-enter the ID number to continue to the review.", "Saisissez à nouveau le numéro de pièce pour continuer.")}</p> : null}
      {error ? <p className="mb-3 rounded-md bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p> : null}
      {step === 0 ? (
        <div className="grid grid-cols-1 gap-2">
          <h1 className="font-display text-xl font-bold text-navy">
            {tx(lang, "Choose a period", "Choisissez une période")}
          </h1>
          {([
            ["day", "Daily access", "Accès journalier", "One day, until midnight.", "Un jour, jusqu'à minuit."],
            ["week", "Weekly", "Hebdomadaire", "Seven days, at the weekly price.", "Sept jours, au prix hebdomadaire."],
            ["month", "Monthly", "Mensuel", "Thirty days, at the monthly price.", "Trente jours, au prix mensuel."],
          ] as const).map(([id, en, fr, noteEn, noteFr]) => (
            <button
              key={id}
              type="button"
              data-testid={`term-${id}`}
              className={`rounded-card border p-4 text-left ${term === id ? "border-ocean bg-ocean/10" : "border-line bg-card"}`}
              onClick={() => setTerm(id)}
            >
              <span className="block font-semibold text-navy">{tx(lang, en, fr)}</span>
              <span className="mt-1 block text-xs text-muted">{tx(lang, noteEn, noteFr)}</span>
            </button>
          ))}
          <button type="button" className="rounded-md bg-ocean py-3 font-semibold text-card" onClick={() => setStep(1)}>
            {tx(lang, "Continue", "Continuer")}
          </button>
        </div>
      ) : null}
      {step === 1 ? (
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-3">
            <h1 className="font-display text-xl font-bold text-navy">
              {category ? (lang === "fr" ? category.nameFr : category.nameEn) : tx(lang, "Service", "Service")}
            </h1>
            <button type="button" className="shrink-0 text-sm font-semibold text-ocean" onClick={() => setStep(0)}>
              {tx(lang, "Change", "Changer")}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="access-types">
            {catalog.categories.filter((c) => c.slug !== "stevedore").map((c) => (
              <button
                key={c.id}
                type="button"
                className={`min-h-[5.5rem] rounded-card border p-3 text-left ${slug === c.slug ? "border-ocean bg-ocean/10 ring-2 ring-ocean" : "border-line bg-card"}`}
                onClick={() => setUrl({ service: c.slug, item: undefined, band: undefined })}
              >
                <span className="block text-sm font-semibold leading-snug text-navy">{lang === "fr" ? c.nameFr : c.nameEn}</span>
                <span className="mt-1 block text-xs leading-snug text-muted">{lang === "fr" ? c.descriptionFr : c.descriptionEn}</span>
              </button>
            ))}
          </div>
          {items.length === 0 ? (
            <p className="rounded-sm border border-line bg-cloud px-3 py-2 text-sm">
              {tx(lang, "No tariff is available for this service.", "Aucun tarif n'est disponible pour ce service.")}
            </p>
          ) : null}
          {items.map((it) => {
            const o = offerFor(it);
            const off = o.kind === "unavailable";
            return (
              <button key={it.id} type="button" disabled={off} data-testid={`tariff-${it.id}`} className={`block w-full rounded-card border p-3 text-left disabled:opacity-60 ${itemId === it.id ? "border-teal bg-teal/10" : "border-line bg-card"}`} onClick={() => setUrl({ item: it.id, band: undefined })}>
                <span className="font-semibold">{lang === "fr" ? it.nameFr : it.nameEn}</span>
                <span className="mt-1 block text-sm tabular-nums text-navy" data-testid={`tariff-price-${it.id}`}>
                  {o.kind === "price"
                    ? (it.pricing === "bands" ? tx(lang, "Choose a duration", "Choisir une durée") : fcfa(o.amount))
                    : o.kind === "unconfirmed"
                      ? <span className="font-semibold text-danger">{tx(lang, "Price to be confirmed", "Prix à confirmer")}</span>
                      : <span className="text-muted">{tx(lang, "Sold for one day only", "Vendu à la journée seulement")}</span>}
                  {it.taxLabel ? ` · ${it.taxLabel}` : ""}
                </span>
              </button>
            );
          })}
          {item && offer?.kind === "unconfirmed" ? (
            <p className="rounded-md bg-danger/10 px-3 py-2 text-sm text-danger" role="alert" data-testid="price-unconfirmed">
              {tx(lang, PRICE_NOT_CONFIRMED_EN, PRICE_NOT_CONFIRMED_FR)}
            </p>
          ) : null}
          {item?.pricing === "bands" && term === "day" ? (
            <div className="grid gap-2">
              {bands.map((b) => (
                <button key={b.id} type="button" className={`rounded-md border px-3 py-3 text-left ${band === b.id ? "border-teal bg-teal/10" : "border-line bg-card"}`} onClick={() => setBand(b.id)}>
                  {tx(lang, b.en, b.fr)} {fcfa(b.id === "0_12" ? item.band012 ?? 0 : b.id === "12_24" ? item.band1224 ?? 0 : item.band2448 ?? 0)}
                </button>
              ))}
            </div>
          ) : null}
          {item?.extraPer12h ? (
            <label className="block text-sm">
              {tx(lang, "Extra 12-hour periods after 48h", "Périodes de 12 h au-delà de 48 h")} ({fcfa(item.extraPer12h)})
              <input className="mt-1 w-full rounded-md border border-line px-3 py-3" type="number" min={0} max={20} value={extra} onChange={(e) => setExtra(Number(e.target.value))} />
            </label>
          ) : null}
          <label className="block text-sm">
            {tx(lang, "Access date", "Date d'accès")} <span className="text-danger" aria-hidden>*</span>
            <input
              className="mt-1 w-full rounded-md border border-line px-3 py-3"
              type="date"
              required
              min={accessToday}
              data-testid="access-date"
              aria-required="true"
              value={form.accessDate}
              onChange={(e) => {
                const accessDate = e.target.value;
                setForm({ ...form, accessDate, accessDateChosen: isAccessDate(accessDate) });
              }}
            />
          </label>
          <p className="text-xs text-muted">{item ? (lang === "fr" ? item.assumptionFr : item.assumptionEn) : null}</p>
          {!item ? (
            <p className="text-sm text-muted">{tx(lang, "Select a tariff to continue.", "Sélectionnez un tarif pour continuer.")}</p>
          ) : offer?.kind !== "price" ? (
            <p className="text-sm text-muted">{tx(lang, "This tariff cannot be bought for the chosen period.", "Ce tarif ne peut pas être acheté pour la période choisie.")}</p>
          ) : item.pricing === "bands" && !band ? (
            <p className="text-sm text-muted">{tx(lang, "Choose a duration to continue.", "Choisissez une durée pour continuer.")}</p>
          ) : !hasAccessDate ? (
            <p className="text-sm text-muted" data-testid="access-date-needed">{tx(lang, "Choose the access date to continue.", "Choisissez la date d'accès pour continuer.")}</p>
          ) : pastAccessDate ? (
            <p className="text-sm text-danger" data-testid="access-date-past">{tx(lang, PAST_ACCESS_DATE_EN, PAST_ACCESS_DATE_FR)}</p>
          ) : null}
          <div className="flex gap-2">
            <button type="button" className="rounded-md border border-line px-4 py-3" onClick={() => setStep(0)}>{tx(lang, "Back", "Retour")}</button>
            <button type="button" className="flex-1 rounded-md bg-ocean py-3 font-semibold text-card disabled:opacity-40" disabled={!step1Ok || !accessDateOk} onClick={() => setStep(2)}>
              {tx(lang, "Continue", "Continuer")}
            </button>
          </div>
        </div>
      ) : null}
      {step === 2 ? (
        <div className="space-y-3">
          {isVehicle ? (
            <p className="rounded-md bg-teal/10 px-3 py-2 text-sm text-navy">{tx(lang, "Vehicle ticket: enter the driver's details, then the vehicle.", "Titre véhicule : saisissez les informations du conducteur, puis du véhicule.")}</p>
          ) : null}
          <Field label={isVehicle ? tx(lang, "Driver's full name", "Nom complet du conducteur") : tx(lang, "Full legal name", "Nom complet")} value={form.holderName} onChange={(v) => setForm({ ...form, holderName: v })} />
          <Field label={tx(lang, "Mobile number", "Téléphone")} value={form.phone} onChange={(v) => setForm({ ...form, phone: v })} placeholder="+237 6XX XX XX XX" />
          <ListOrOther
            label={tx(lang, "Identity card", "Carte d'identité")}
            value={form.idType === "none" ? "" : form.idType}
            onChange={(v) => setForm({ ...form, idType: v || "none" })}
            options={[{ id: "cni", en: "National identity card", fr: "Carte nationale d'identité" }, { id: "passport", en: "Passport", fr: "Passeport" }]}
            lang={lang}
            testId="id-type"
          />
          <Field label={tx(lang, "Document number", "Numéro du document")} value={form.idNumber} onChange={(v) => setForm({ ...form, idNumber: v })} />
          <Field label={tx(lang, "Company (if applicable)", "Société (si applicable)")} value={form.companyName} onChange={(v) => setForm({ ...form, companyName: v })} />
          {isVehicle ? (
            <fieldset className="space-y-3 rounded-card border border-teal/50 bg-card p-3" data-testid="vehicle-fields">
              <legend className="px-1 text-sm font-semibold text-navy">{tx(lang, "Vehicle", "Véhicule")}</legend>
              <Field label={tx(lang, "Registration (plate number) *", "Immatriculation *")} value={form.vehiclePlate} placeholder="LT 123 AB" onChange={(v) => setForm({ ...form, vehiclePlate: v.toUpperCase() })} />
              <ListOrOther
                label={tx(lang, "Vehicle type", "Type de véhicule")}
                value={form.vehicleType}
                onChange={(v) => setForm({ ...form, vehicleType: v, grossUnit: HEAVY_TYPES.includes(v as VehicleType) ? "t" : form.grossUnit })}
                options={typeChoices.map((id) => ({ id, en: vehicleTypeLabel(id, "en"), fr: vehicleTypeLabel(id, "fr") }))}
                lang={lang}
                testId="vehicle-type"
              />
              <div className="grid grid-cols-2 gap-2">
                <ListOrOther
                  label={tx(lang, "Make", "Marque")}
                  value={form.vehicleMake}
                  onChange={(v) => setForm({ ...form, vehicleMake: v })}
                  options={VEHICLE_MAKES.map((id) => ({ id, en: id, fr: id }))}
                  lang={lang}
                  testId="vehicle-make"
                />
                <Field label={tx(lang, "Model", "Modèle")} value={form.vehicleModel} placeholder="Hilux" onChange={(v) => setForm({ ...form, vehicleModel: v })} />
              </div>
              <ListOrOther
                label={tx(lang, "Colour", "Couleur")}
                value={form.vehicleColour}
                onChange={(v) => setForm({ ...form, vehicleColour: v })}
                options={VEHICLE_COLOURS}
                lang={lang}
                testId="vehicle-colour"
              />
              <div className="grid grid-cols-[1fr_auto] items-end gap-2">
                <Field label={tx(lang, "Gross vehicle weight (laden)", "Poids total en charge")} value={form.vehicleGross} placeholder={form.grossUnit === "t" ? "26" : "1 450"} inputMode="decimal" onChange={(v) => setForm({ ...form, vehicleGross: v })} />
                <div className="flex overflow-hidden rounded-md border border-line" role="group" aria-label={tx(lang, "Unit", "Unité")}>
                  {(["kg", "t"] as const).map((u) => (
                    <button key={u} type="button" className={`px-3 py-3 text-sm font-semibold ${form.grossUnit === u ? "bg-navy text-card" : "bg-card text-navy"}`} onClick={() => setForm({ ...form, grossUnit: u })}>{u}</button>
                  ))}
                </div>
              </div>
              {grossKg !== undefined && grossKg >= 50 ? <p className="-mt-2 text-xs text-muted">= {formatMass(grossKg, lang)}{grossKg >= 3500 ? ` (${new Intl.NumberFormat("fr-FR").format(grossKg)} kg)` : ""}</p> : null}
              <div className="grid grid-cols-2 gap-2">
                {isHeavy ? (
                  <ListOrOther
                    label={tx(lang, "Axles", "Essieux")}
                    value={form.vehicleAxles}
                    onChange={(v) => setForm({ ...form, vehicleAxles: v.replace(/[^0-9]/g, "") })}
                    options={Array.from({ length: 11 }, (_, i) => ({ id: String(i + 2), en: String(i + 2), fr: String(i + 2) }))}
                    lang={lang}
                    testId="vehicle-axles"
                  />
                ) : null}
                <Field label={tx(lang, "Length (m)", "Longueur (m)")} value={form.vehicleLength} placeholder={isHeavy ? "16,5" : "4,7"} inputMode="decimal" onChange={(v) => setForm({ ...form, vehicleLength: v })} />
              </div>
              <ListOrOther
                label={isHeavy ? tx(lang, "Cargo", "Marchandise") : tx(lang, "Purpose of the visit", "Motif de la visite")}
                value={form.cargo}
                onChange={(v) => setForm({ ...form, cargo: v })}
                options={isHeavy ? CARGO_KINDS : VISIT_PURPOSES}
                lang={lang}
                testId="vehicle-cargo"
              />
            </fieldset>
          ) : null}
          <div className="rounded-card border border-dashed border-ocean bg-cloud p-4">
            <div className="flex items-center gap-3">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-ocean text-card">
                <Camera className="h-6 w-6" aria-hidden />
              </span>
              <div>
                <p className="font-medium text-navy">{tx(lang, "Photograph (optional)", "Photographie (facultatif)")}</p>
                <p className="text-xs text-muted">{tx(lang, "Take a photo or choose one. We shrink it to save your data. You can continue without it.", "Prenez une photo ou choisissez-en une. Nous la réduisons pour économiser vos données. Vous pouvez continuer sans.")}</p>
              </div>
            </div>
            {form.photoBase64 ? (
              <div className="mt-3 h-24 w-24 shrink-0 overflow-hidden rounded-md">
                <img src={`data:image/jpeg;base64,${form.photoBase64}`} alt="" className="h-full w-full object-cover" />
              </div>
            ) : null}
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-md bg-ocean px-3 text-sm font-medium text-card" onClick={() => cameraRef.current?.click()}>
                <Camera className="h-4 w-4" aria-hidden />
                {tx(lang, "Take photo", "Prendre une photo")}
              </button>
              <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-md border border-line bg-card px-3 text-sm font-medium text-navy" onClick={() => uploadRef.current?.click()}>
                <ImagePlus className="h-4 w-4" aria-hidden />
                {tx(lang, "Upload photo", "Importer une photo")}
              </button>
              {form.photoBase64 ? (
                <button type="button" className="min-h-11 rounded-md px-3 text-sm text-danger" onClick={() => onPhoto(null)}>{tx(lang, "Remove", "Retirer")}</button>
              ) : null}
            </div>
            <input ref={cameraRef} className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" capture="user" onChange={(e) => { onPhoto(e.target.files?.[0] ?? null); e.target.value = ""; }} />
            <input ref={uploadRef} className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => { onPhoto(e.target.files?.[0] ?? null); e.target.value = ""; }} />
          </div>
          <div className="flex gap-2">
            <button type="button" className="rounded-md border border-line px-4 py-3" onClick={() => setStep(1)}>{tx(lang, "Back", "Retour")}</button>
            <button type="button" className="flex-1 rounded-md bg-ocean py-3 font-semibold text-card disabled:opacity-40" disabled={!step2Ok} onClick={() => setStep(3)}>
              {tx(lang, "Review", "Vérifier")}
            </button>
          </div>
          {!hasAccessDate ? (
            <p className="text-sm text-muted" data-testid="access-date-needed">{tx(lang, "Choose the access date to continue.", "Choisissez la date d'accès pour continuer.")}</p>
          ) : pastAccessDate ? (
            <p className="text-sm text-danger" data-testid="access-date-past">{tx(lang, PAST_ACCESS_DATE_EN, PAST_ACCESS_DATE_FR)}</p>
          ) : !identityOk ? (
            <p className="text-sm text-muted">{tx(lang, "Enter your name, mobile number and identity card number.", "Saisissez le nom, le téléphone et le numéro de la carte.")}</p>
          ) : vehicleProblem ? (
            <p className="text-sm text-danger" data-testid="vehicle-problem">{vehicleProblem}</p>
          ) : null}
        </div>
      ) : null}
      {step === 3 && item && quote ? (
        <div className="space-y-3 rounded-card border border-line bg-card p-4" data-testid="order-summary">
          <h1 className="font-display text-xl font-bold text-navy">{tx(lang, "Order summary", "Récapitulatif de la commande")}</h1>
          <Row k={tx(lang, "Service", "Service")} v={category ? (lang === "fr" ? category.nameFr : category.nameEn) : ""} />
          <Row k={tx(lang, "Tariff", "Tarif")} v={lang === "fr" ? item.nameFr : item.nameEn} />
          <Row k={tx(lang, "Duration", "Durée")} v={durationLabel(lang, term, band, extra)} />
          <Row k={tx(lang, "Quantity", "Quantité")} v="1" />
          <Row k={tx(lang, "Unit price", "Prix unitaire")} v={fcfa(quote.total)} />
          <Row k={tx(lang, "Name", "Nom")} v={form.holderName} />
          <Row k={tx(lang, "Phone", "Téléphone")} v={form.phone} />
          {isVehicle ? (
            <>
              <Row k={tx(lang, "Plate", "Immatriculation")} v={form.vehiclePlate.toUpperCase()} />
              {form.vehicleType ? <Row k={tx(lang, "Type", "Type")} v={vehicleTypeLabel(form.vehicleType, lang) || form.vehicleType} /> : null}
              {form.vehicleMake || form.vehicleModel ? <Row k={tx(lang, "Make / model", "Marque / modèle")} v={`${form.vehicleMake} ${form.vehicleModel}`.trim()} /> : null}
              {grossKg !== undefined ? <Row k={tx(lang, "Gross weight", "Poids total")} v={formatMass(grossKg, lang)} /> : null}
              {num(form.vehicleAxles) ? <Row k={tx(lang, "Axles", "Essieux")} v={String(num(form.vehicleAxles))} /> : null}
              {num(form.vehicleLength) ? <Row k={tx(lang, "Length", "Longueur")} v={formatLength(num(form.vehicleLength), lang)} /> : null}
              {form.cargo ? <Row k={isHeavy ? tx(lang, "Cargo", "Marchandise") : tx(lang, "Purpose", "Motif")} v={form.cargo} /> : null}
            </>
          ) : null}
          <Row k={tx(lang, "Tax", "Taxe")} v={fcfa(quote.tax)} />
          <Row k={tx(lang, "Payment method", "Moyen de paiement")} v={tx(lang, "Chosen on the next screen (MTN MoMo or Orange Money)", "Choisi à l'écran suivant (MTN MoMo ou Orange Money)")} />
          <div className="flex items-end justify-between gap-3 rounded-card bg-navy px-4 py-4 text-card">
            <span className="text-sm font-semibold uppercase tracking-wide text-gold">{tx(lang, "Total to pay", "Total à payer")}</span>
            <span className="font-display text-3xl font-bold tabular-nums sm:text-4xl" data-testid="order-total">{fcfa(quote.total)}</span>
          </div>
          <p className="text-xs text-muted">{quote.assumption}</p>
          <p className="text-xs">{tx(lang, "No hidden charges. The server calculates the amount.", "Aucun frais caché. Le serveur calcule le montant.")}</p>
          <div className="flex gap-2 pt-2">
            <button type="button" className="rounded-md border border-line px-4 py-3" onClick={() => setStep(2)}>{tx(lang, "Back", "Retour")}</button>
            <button type="button" className="flex-1 rounded-md bg-ocean py-3 font-semibold text-card disabled:opacity-40" disabled={!accessDateOk} onClick={() => setStep(4)}>{tx(lang, "Pay", "Payer")}</button>
          </div>
        </div>
      ) : null}
      {step === 4 && quote ? (
        <div className="overflow-hidden rounded-pass border border-line bg-card shadow-quiet">
          <div className="bg-navy px-5 py-5 text-card">
            <p className="text-[0.7rem] font-semibold tracking-[0.18em] text-gold">{payMode === "live" ? tx(lang, "MOBILE MONEY PAYMENT", "PAIEMENT MOBILE MONEY") : payMode === "api_test" ? tx(lang, "SANDBOX PAYMENT — NO REAL MONEY", "PAIEMENT SANDBOX — SANS ARGENT RÉEL") : tx(lang, "SIMULATED PAYMENT — NO MONEY TAKEN", "PAIEMENT SIMULÉ — AUCUN DÉBIT")}</p>
            <p className="mt-2 font-display text-3xl tabular-nums">{fcfa(quote.total)}</p>
            <p className="mt-1 text-sm text-card/80">
              {item ? (lang === "fr" ? item.nameFr : item.nameEn) : ""}
              {form.holderName ? ` · ${form.holderName}` : ""}
            </p>
          </div>
          <div className="space-y-4 p-4" data-testid="payment-summary">
            <div className="space-y-1 rounded-md bg-cloud p-3">
              <Row k={tx(lang, "Service", "Service")} v={category ? (lang === "fr" ? category.nameFr : category.nameEn) : ""} />
              <Row k={tx(lang, "Tariff", "Tarif")} v={item ? (lang === "fr" ? item.nameFr : item.nameEn) : ""} />
              <Row k={tx(lang, "Duration", "Durée")} v={durationLabel(lang, term, band, extra)} />
              <Row k={tx(lang, "Quantity", "Quantité")} v="1" />
              <Row k={tx(lang, "Unit price", "Prix unitaire")} v={fcfa(quote.total)} />
              <Row k={tx(lang, "Total", "Total")} v={fcfa(quote.total)} />
            </div>
            <p className="text-xs font-medium tracking-wide text-muted">{tx(lang, "Payment method", "Moyen de paiement")}</p>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                className={`flex min-h-28 flex-col items-start justify-between rounded-pass border bg-white p-3 text-left text-navy ${form.method === "mtn" ? "border-[#FFCC00] ring-2 ring-[#FFCC00]" : "border-line"}`}
                onClick={() => setForm({ ...form, method: "mtn" })}
              >
                <img src="/brand/mtn.svg" alt="MTN" className="h-8 w-auto" />
                <span className="font-display text-base">MoMo</span>
              </button>
              <button
                type="button"
                className={`flex min-h-28 flex-col items-start justify-between rounded-pass border bg-white p-3 text-left text-navy ${form.method === "orange" ? "border-[#FF7900] ring-2 ring-[#FF7900]" : "border-line"}`}
                onClick={() => setForm({ ...form, method: "orange" })}
              >
                <img src="/brand/orange-money.svg" alt="Orange Money" className="h-8 w-auto max-w-full" />
                <span className="text-xs text-muted">Orange Money</span>
              </button>
            </div>
            <Field label={tx(lang, "Payer telephone", "Téléphone du payeur")} value={form.payerPhone} placeholder={form.phone || "+237"} onChange={(v) => setForm({ ...form, payerPhone: v })} />
            <p className="rounded-pass border border-gold/60 bg-gold/20 px-4 py-3 text-sm leading-relaxed text-ink">
              {payMode === "live"
                ? tx(lang, "After you confirm, a payment request is sent to the paying number. Approve it on your phone with your PIN (never type your PIN on this site). The ticket is issued when the operator confirms.", "Après confirmation, une demande de paiement est envoyée au numéro payeur. Validez-la sur votre téléphone avec votre code (ne saisissez jamais votre code sur ce site). Le titre est émis dès la confirmation de l'opérateur.")
                : payMode === "api_test"
                  ? tx(lang, "Sandbox payment on the Smobilpay test platform: no real money. The ticket is marked TEST and is refused at the gate once live payments are on.", "Paiement sandbox sur la plateforme de test Smobilpay : sans argent réel. Le titre est marqué TEST et refusé à la barrière une fois les paiements réels activés.")
                  : tx(lang, "Simulated payment: no money is taken. The ticket is marked SIMULATED and is refused at the gate once live payments are on.", "Paiement simulé : aucun argent n'est prélevé. Le titre est marqué SIMULÉ et refusé à la barrière une fois les paiements réels activés.")}
            </p>
            {busy ? (
              <div className="rounded-pass bg-navy px-4 py-4 text-card">
                <p className="font-display text-lg">{tx(lang, "Confirming", "Confirmation")}</p>
                <p className="mt-1 text-sm text-card/80">
                  {form.method === "mtn" ? "MTN MoMo" : "Orange Money"} · {form.payerPhone || form.phone}
                </p>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-card/20">
                  <div className="h-full w-1/2 animate-pulse rounded-full bg-gold" />
                </div>
              </div>
            ) : null}
            <div className="flex gap-2">
              <button type="button" className="rounded-full border border-line px-4 py-3" onClick={() => setStep(3)} disabled={busy}>{tx(lang, "Back", "Retour")}</button>
              <button
                type="button"
                disabled={busy || !accessDateOk}
                className={`flex-1 rounded-full py-3 font-semibold text-card disabled:opacity-60 ${form.method === "orange" ? "bg-orange" : "bg-navy"}`}
                onClick={pay}
              >
                {busy
                  ? tx(lang, "Issuing the ticket…", "Émission du titre…")
                  : tx(lang, `Confirm ${fcfa(quote.total)}`, `Confirmer ${fcfa(quote.total)}`)}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function durationLabel(lang: "en" | "fr", term: Term, band: Band | "", extra: number) {
  const t = term === "day" ? (lang === "fr" ? "1 jour" : "1 day")
    : term === "week" ? (lang === "fr" ? "7 jours" : "7 days")
    : (lang === "fr" ? "30 jours" : "30 days");
  const b = band === "0_12" ? (lang === "fr" ? "0 à 12 h" : "0 to 12 h")
    : band === "12_24" ? (lang === "fr" ? "12 à 24 h" : "12 to 24 h")
    : band === "24_48" ? (lang === "fr" ? "24 à 48 h" : "24 to 48 h")
    : "";
  const x = extra ? (lang === "fr" ? ` + ${extra} × 12 h` : ` + ${extra} × 12 h`) : "";
  return [t, b].filter(Boolean).join(" · ") + x;
}

function Field({ label, value, onChange, placeholder, inputMode }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; inputMode?: "decimal" | "numeric" | "tel" }) {
  return (
    <label className="block text-sm">
      {label}
      <input className="mt-1 w-full rounded-md border border-line bg-card px-3 py-3" value={value} placeholder={placeholder} inputMode={inputMode ?? (placeholder?.includes("+237") ? "tel" : undefined)} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <p className="flex justify-between gap-3 text-sm">
      <span className="text-muted">{k}</span>
      <span className="font-semibold tabular-nums">{v}</span>
    </p>
  );
}

/** Phone cameras often exceed several megabytes. Accept up to 50 MB on the phone, then send a small JPEG (saves data). */
async function shrinkPhoto(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const maxEdge = 640; // ~60–90 KB: fast on 2G/3G and plenty for a face check
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
  if (!blob) throw new Error("blob");
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  const comma = dataUrl.indexOf(",");
  return comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
}
