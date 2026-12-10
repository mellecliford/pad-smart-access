import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useState } from "react";
import { PublicShell, Page } from "@/components/pad/shell";
import type { TicketDto } from "@/components/pad/ticket-view";
import { tx, useLang } from "@/components/pad/lang";
import { findTickets, holderPhoto } from "@/lib/pad/api";
import { photoOnDevice, readDeviceTickets, saveDevicePhoto, saveDeviceTicket, ticketsForPhone, type DeviceTicket } from "@/lib/pad/device-tickets";

const TicketView = lazy(() => import("@/components/pad/ticket-view").then((m) => ({ default: m.TicketView })));

export const Route = createFileRoute("/retrieve")({ component: Retrieve });

function Retrieve() {
  const { lang } = useLang();
  const [phone, setPhone] = useState("");
  const [secret, setSecret] = useState("");
  const [saved, setSaved] = useState<DeviceTicket[]>([]);
  const [tickets, setTickets] = useState<TicketDto[]>([]);
  const [ticket, setTicket] = useState<TicketDto | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setSaved(readDeviceTickets());
  }, []);

  async function openTicket(next: TicketDto, lookupPhone: string) {
    setTicket(next);
    setPhoto(photoOnDevice(next.reference));
    if (!next.photoId || !lookupPhone) return;
    try {
      const pic = await holderPhoto({ data: { reference: next.reference, phone: lookupPhone } });
      if (!pic) return;
      const dataUrl = `data:${pic.mime};base64,${pic.dataBase64}`;
      setPhoto(dataUrl);
      saveDevicePhoto(next.reference, dataUrl);
    } catch {
      /* the copy saved on the phone stays on screen */
    }
  }

  return (
    <PublicShell>
      <Page
        title={tx(lang, "Find a ticket", "Retrouver un titre")}
        lede={tx(lang, "Tickets saved on this phone open immediately. A weak connection is only needed to refresh them.", "Les titres enregistrés sur ce téléphone s'ouvrent tout de suite. Une connexion faible ne sert qu'à les actualiser.")}
      >
        <form
          className="max-w-md space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError("");
            setNote("");
            setTicket(null);
            const local = ticketsForPhone(phone);
            if (local.length) {
              setTickets(local.map((row) => row.ticket));
              await openTicket(local[0].ticket, phone);
            } else {
              setTickets([]);
            }
            try {
              const res = await findTickets({ data: { phone, secret } });
              if (!res.ok) {
                if (!local.length) setError(res.error);
                else setNote(tx(lang, "Showing the copy saved on this phone.", "Copie enregistrée sur ce téléphone."));
                return;
              }
              res.tickets.forEach((item) => saveDeviceTicket(item, phone));
              setSaved(readDeviceTickets());
              setTickets(res.tickets);
              await openTicket(res.tickets[0], phone);
            } catch (err) {
              if (!local.length) setError(err instanceof Error ? err.message : "Lookup failed.");
              else setNote(tx(lang, "Connection too weak. Showing the copy saved on this phone.", "Connexion trop faible. Copie enregistrée sur ce téléphone."));
            } finally {
              setBusy(false);
            }
          }}
        >
          <input
            className="w-full rounded-md border border-line px-3 py-3"
            placeholder={tx(lang, "Telephone", "Téléphone")}
            inputMode="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          <label className="block text-sm text-navy">
            <span className="font-medium">{tx(lang, "Security code", "Code de sécurité")}</span>
            <input
              className="mt-1 w-full rounded-md border border-line px-3 py-3 font-mono uppercase tracking-widest"
              placeholder={tx(lang, "e.g. 6THK", "ex. 6THK")}
              autoComplete="off"
              autoCapitalize="characters"
              maxLength={24}
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
            />
            <span className="mt-1 block text-xs text-muted">
              {tx(
                lang,
                "The last 4 characters of your ticket number (in your payment message) or the last 4 digits of your ID card. This protects your ticket if someone knows your number.",
                "Les 4 derniers caractères du numéro de titre (dans votre message de paiement) ou les 4 derniers chiffres de votre CNI. Cela protège votre titre si quelqu'un connaît votre numéro.",
              )}
            </span>
          </label>
          <button className="w-full rounded-md bg-ocean py-3 font-semibold text-card disabled:opacity-40" type="submit" disabled={busy || phone.trim().length < 8}>
            {busy ? tx(lang, "Searching…", "Recherche…") : tx(lang, "Find ticket", "Trouver le titre")}
          </button>
        </form>
        {error ? <p className="mt-3 text-sm text-danger">{error}</p> : null}
        {note ? <p className="mt-3 text-sm text-muted">{note}</p> : null}
        {!ticket && saved.length > 0 ? (
          <div className="mt-6 max-w-md">
            <h2 className="font-semibold text-navy">{tx(lang, "On this phone", "Sur ce téléphone")}</h2>
            <div className="mt-2 flex flex-col gap-2">
              {saved.map((row) => (
                <button
                  key={row.ticket.reference}
                  type="button"
                  className="rounded-md border border-line bg-card px-3 py-3 text-left"
                  onClick={() => {
                    setPhone(row.phone || phone);
                    setTickets([row.ticket]);
                    openTicket(row.ticket, row.phone);
                  }}
                >
                  <span className="font-semibold text-navy">{row.ticket.reference}</span>
                  <span className="mt-1 block text-sm text-muted">{row.ticket.holderName} · {lang === "fr" ? row.ticket.itemFr : row.ticket.itemEn}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {tickets.length > 1 ? (
          <div className="mt-4 flex max-w-md flex-col gap-2">
            {tickets.map((item) => (
              <button
                key={item.reference}
                type="button"
                className={`rounded-md border px-3 py-3 text-left text-sm ${ticket?.reference === item.reference ? "border-ocean bg-ocean/10" : "border-line bg-card"}`}
                onClick={() => openTicket(item, phone)}
              >
                <span className="font-semibold text-navy">{item.reference}</span>
                <span className="mt-1 block text-muted">{lang === "fr" ? item.itemFr : item.itemEn}</span>
              </button>
            ))}
          </div>
        ) : null}
        {ticket ? (
          <div className="mt-6">
            <Suspense fallback={null}>
              <TicketView ticket={ticket} photo={photo} />
            </Suspense>
          </div>
        ) : null}
      </Page>
    </PublicShell>
  );
}
