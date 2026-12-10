/** Access date on a purchase form: YYYY-MM-DD, never auto-filled with today. */
export const ACCESS_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Africa/Douala is UTC+1 with no DST. */
const DOUALA_OFFSET_MS = 60 * 60 * 1000;

export function isAccessDate(value: unknown): value is string {
  return typeof value === "string" && ACCESS_DATE.test(value);
}

/** Today's civil date in Africa/Douala (YYYY-MM-DD). */
export function doualaToday(now: number = Date.now()): string {
  return new Date(now + DOUALA_OFFSET_MS).toISOString().slice(0, 10);
}

/** True when the date is today or a later Douala civil day. Today itself is allowed. */
export function isAccessDateOnOrAfterToday(date: string, today: string = doualaToday()): boolean {
  return isAccessDate(date) && date >= today;
}

export const PAST_ACCESS_DATE_EN = "The access date cannot be a past day. Choose today or a later date.";
export const PAST_ACCESS_DATE_FR = "La date d'accès ne peut pas être un jour déjà passé. Choisissez aujourd'hui ou une date ultérieure.";

const TYPED_DRAFT_FIELDS = [
  "holderName",
  "phone",
  "payerPhone",
  "companyName",
  "employeeRef",
  "vehiclePlate",
  "vehicleMake",
  "vehicleModel",
  "vehicleColour",
  "vehicleAxles",
  "vehicleGross",
  "vehicleLength",
  "cargo",
] as const;

function draftHasTypedFields(draft: Record<string, unknown>): boolean {
  return TYPED_DRAFT_FIELDS.some((key) => {
    const value = draft[key];
    return typeof value === "string" && value.trim().length > 0;
  });
}

/**
 * Date to restore from a session draft.
 * New drafts set `accessDateChosen` when the user picks a date.
 * Old drafts that only stored the automatic today (no other typed fields) stay empty.
 * If the same draft already has a name, phone or other typed field, the saved date is kept so that data is not wiped.
 * A date before today in Africa/Douala is never restored.
 */
export function restoreDraftAccessDate(
  draft: Record<string, unknown>,
  today: string = doualaToday(),
): string {
  const date = typeof draft.accessDate === "string" ? draft.accessDate : "";
  if (!isAccessDate(date)) return "";
  if (date < today) return "";
  if (draft.accessDateChosen === true) return date;
  if (draftHasTypedFields(draft)) return date;
  if (date === today) return "";
  return date;
}
