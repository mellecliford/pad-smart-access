/**
 * Wording for the validity condition printed on the back of every card.
 * It is derived from the ticket's own startsAt / expiresAt (Africa/Douala), never from a fixed phrase.
 * Pure and client-safe. It does not decide validity; ticketStatus() and the server do.
 */
const OFFSET_MS = 3_600_000; // Africa/Douala, UTC+1, no DST
const DAY_MS = 86_400_000;

export type ValidityKind = "day" | "days" | "hours";
export type ValidityRule = { kind: ValidityKind; days: number; hours: number; en: string; fr: string };

function fmt(iso: string, locale: "en-GB" | "fr-FR", withTime: boolean) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const date = new Intl.DateTimeFormat(locale, { timeZone: "Africa/Douala", day: "numeric", month: "long", year: "numeric" }).format(d);
  if (!withTime) return date;
  const time = new Intl.DateTimeFormat(locale, { timeZone: "Africa/Douala", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  return `${date}, ${time}`;
}

/** True when the window runs from 00:00 of a Douala day to 23:59:59 of the same or a later day. */
export function isCalendarWindow(startsAt: string, expiresAt: string): boolean {
  const s = new Date(startsAt).getTime();
  const e = new Date(expiresAt).getTime();
  if (Number.isNaN(s) || Number.isNaN(e)) return false;
  return (s + OFFSET_MS) % DAY_MS === 0 && (e + 1000 + OFFSET_MS) % DAY_MS === 0;
}

export function validityRule(t: { startsAt: string; expiresAt: string }): ValidityRule {
  const s = new Date(t.startsAt).getTime();
  const e = new Date(t.expiresAt).getTime();
  if (isCalendarWindow(t.startsAt, t.expiresAt)) {
    const days = Math.max(1, Math.round((e + 1000 - s) / DAY_MS));
    if (days === 1) {
      return {
        kind: "day", days, hours: 24,
        en: `Valid all day on ${fmt(t.startsAt, "en-GB", false)}, until midnight (Africa/Douala). It can be used for entry at any time that day.`,
        fr: `Valable toute la journée du ${fmt(t.startsAt, "fr-FR", false)}, jusqu'à minuit (Afrique/Douala). Il peut servir pour entrer à tout moment ce jour-là.`,
      };
    }
    const last = new Date(e).toISOString();
    return {
      kind: "days", days, hours: days * 24,
      en: `Valid for ${days} days: from ${fmt(t.startsAt, "en-GB", false)} at 00:00 to ${fmt(last, "en-GB", false)} at 23:59 (Africa/Douala). It can be used for entry at any time on each of those days.`,
      fr: `Valable ${days} jours : du ${fmt(t.startsAt, "fr-FR", false)} à 00:00 au ${fmt(last, "fr-FR", false)} à 23:59 (Afrique/Douala). Il peut servir pour entrer à tout moment chacun de ces jours.`,
    };
  }
  const hours = Math.max(1, Math.round((e - s) / 3_600_000));
  return {
    kind: "hours", days: Math.ceil(hours / 24), hours,
    en: `Valid for ${hours} hours: from ${fmt(t.startsAt, "en-GB", true)} to ${fmt(t.expiresAt, "en-GB", true)} (Africa/Douala). It expires at that exact time.`,
    fr: `Valable ${hours} heures : du ${fmt(t.startsAt, "fr-FR", true)} au ${fmt(t.expiresAt, "fr-FR", true)} (Afrique/Douala). Il expire à cette heure précise.`,
  };
}

/** "Entry type" label on the back. A calendar-day pass is not "single entry": it is valid all day. */
export function entryTypeLabel(
  t: { startsAt: string; expiresAt: string; entryMode?: string },
  lang: "en" | "fr",
): string {
  const mode = t.entryMode;
  const calendar = isCalendarWindow(t.startsAt, t.expiresAt);
  const pick = (en: string, fr: string) => (lang === "fr" ? fr : en);
  if (calendar && (mode === "single" || mode === undefined)) {
    return validityRule(t).kind === "day" ? pick("Valid all day", "Valable toute la journée") : pick("Valid all day, each day", "Valable chaque jour, toute la journée");
  }
  if (mode === "period") return pick("Any number of entries and exits", "Entrées et sorties illimitées");
  if (mode === "multi") return pick("Several entries", "Entrées multiples");
  if (mode === "entry_exit") return pick("One entry + exit", "Une entrée + sortie");
  if (mode === "parking") return pick("Parking stay", "Séjour parking");
  return pick("Single entry", "Entrée unique");
}
