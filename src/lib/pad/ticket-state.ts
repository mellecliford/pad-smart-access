/** Status shown on the access card (person, vehicle and truck). */

export type TicketStatusKey = "valid" | "used" | "expired" | "cancelled" | "pending" | "test";

export type TicketStatus = { key: TicketStatusKey; en: string; fr: string; tone: string };

/** Calendar-day access (person, company, motorcycle). Not parking or timed entry/exit. */
export function isCalendarDayPass(entryMode?: string | null): boolean {
  return entryMode === "single";
}

export function ticketStatus(
  t: { environment?: string | null; status?: string | null; expiresAt: string; startsAt: string; entryMode?: string | null },
  now: number,
): TicketStatus {
  if (t.environment === "api_test") return { key: "test", en: "TEST TICKET — NOT VALID", fr: "TITRE DE TEST — NON VALABLE", tone: "#b45309" };
  if (t.status === "revoked" || t.status === "reversed") return { key: "cancelled", en: "CANCELLED", fr: "ANNULÉ", tone: "#c62828" };
  if (new Date(t.expiresAt).getTime() <= now) return { key: "expired", en: "EXPIRED", fr: "EXPIRÉ", tone: "#c62828" };
  // Day-pass tickets stay valid until midnight even if a first entry was recorded as consumed.
  if (t.status === "consumed" && !isCalendarDayPass(t.entryMode)) {
    return { key: "used", en: "USED", fr: "UTILISÉ", tone: "#536779" };
  }
  if (new Date(t.startsAt).getTime() > now) return { key: "pending", en: "VALID FROM START DATE", fr: "VALABLE À PARTIR DU DÉBUT", tone: "#d97706" };
  return { key: "valid", en: "VALID TICKET", fr: "TITRE VALIDE", tone: "#16803c" };
}
