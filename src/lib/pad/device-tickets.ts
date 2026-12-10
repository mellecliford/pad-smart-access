import type { TicketDto } from "@/components/pad/ticket-view";

const KEY = "pad-tickets";
const PHOTO_KEY = "pad-ticket-photos";

export type DeviceTicket = { phone: string; ticket: TicketDto };

export function phoneDigits(phone: string) {
  return phone.replace(/\D/g, "");
}

export function readDeviceTickets(): DeviceTicket[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    if (!Array.isArray(raw)) return [];
    const saved: DeviceTicket[] = [];
    for (const row of raw) {
      if (!row || typeof row !== "object") continue;
      const record = row as { phone?: unknown; ticket?: TicketDto; reference?: unknown };
      if (record.ticket && typeof record.ticket.reference === "string") {
        saved.push({ phone: String(record.phone ?? ""), ticket: record.ticket });
      } else if (typeof record.reference === "string") {
        saved.push({ phone: "", ticket: row as TicketDto });
      }
    }
    return saved;
  } catch {
    return [];
  }
}

export function saveDeviceTicket(ticket: TicketDto, phone: string) {
  const next = [
    { phone, ticket },
    ...readDeviceTickets().filter((row) => row.ticket.reference !== ticket.reference),
  ].slice(0, 8);
  localStorage.setItem(KEY, JSON.stringify(next));
  sessionStorage.setItem(`pad-phone-${ticket.reference}`, phone);
  const photos = readPhotoMap();
  const kept: Record<string, string> = {};
  for (const row of next) {
    const pic = photos[row.ticket.reference];
    if (pic) kept[row.ticket.reference] = pic;
  }
  try {
    localStorage.setItem(PHOTO_KEY, JSON.stringify(kept));
  } catch {
    /* the ticket list still opens if the portraits do not fit */
  }
}

export function saveDevicePhoto(reference: string, dataUrl: string) {
  const photos = readPhotoMap();
  photos[reference] = dataUrl;
  try {
    localStorage.setItem(PHOTO_KEY, JSON.stringify(photos));
  } catch {
    /* a full store should not block the ticket */
  }
}

export function photoOnDevice(reference: string) {
  return readPhotoMap()[reference] ?? null;
}

function readPhotoMap(): Record<string, string> {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = JSON.parse(localStorage.getItem(PHOTO_KEY) ?? "{}") as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const photos: Record<string, string> = {};
    for (const [key, value] of Object.entries(raw)) {
      if (typeof value === "string" && value.startsWith("data:image/")) photos[key] = value;
    }
    return photos;
  } catch {
    return {};
  }
}

export function ticketsForPhone(phone: string) {
  const digits = phoneDigits(phone);
  if (digits.length < 8) return [];
  const tail = digits.slice(-9);
  return readDeviceTickets().filter((row) => {
    const saved = phoneDigits(row.phone);
    if (!saved) return false;
    return saved === digits || saved.endsWith(tail) || digits.endsWith(saved.slice(-9));
  });
}

export function ticketOnDevice(reference: string) {
  return readDeviceTickets().find((row) => row.ticket.reference === reference) ?? null;
}
