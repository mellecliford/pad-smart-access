import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PublicShell } from "@/components/pad/shell";
import { TicketView, type TicketDto } from "@/components/pad/ticket-view";
import { tx, useLang } from "@/components/pad/lang";
import { getTicket, holderPhoto } from "@/lib/pad/api";
import { photoOnDevice, saveDevicePhoto, saveDeviceTicket, ticketOnDevice } from "@/lib/pad/device-tickets";

export const Route = createFileRoute("/ticket/$ref")({ component: TicketPage });

function TicketPage() {
  const { ref } = Route.useParams();
  const { lang } = useLang();
  const [phone, setPhone] = useState("");
  const [ticket, setTicket] = useState<TicketDto | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function load(p: string) {
    try {
      const res = await getTicket({ data: { reference: ref, phone: p } });
      if (!res.ok || !res.ticket) {
        if (!ticketOnDevice(ref)) setError(res.ok ? tx(lang, "No ticket matches that telephone number.", "Aucun titre pour ce téléphone.") : res.error);
        return;
      }
      setError("");
      setTicket(res.ticket);
      saveDeviceTicket(res.ticket, p);
      if (!res.ticket.photoId) return;
      const pic = await holderPhoto({ data: { reference: ref, phone: p } });
      if (!pic) return;
      const dataUrl = `data:${pic.mime};base64,${pic.dataBase64}`;
      setPhoto(dataUrl);
      saveDevicePhoto(ref, dataUrl);
    } catch {
      if (!ticketOnDevice(ref)) {
        setError(tx(lang, "The connection is too weak to refresh this ticket.", "Connexion trop faible pour actualiser ce titre."));
      }
    }
  }

  useEffect(() => {
    const local = ticketOnDevice(ref);
    const saved = local?.phone || sessionStorage.getItem(`pad-phone-${ref}`) || "";
    if (local) {
      setTicket(local.ticket);
      setPhone(local.phone);
      setPhoto(photoOnDevice(ref));
    }
    if (saved) load(saved).catch(() => undefined);
  }, [ref]);

  return (
    <PublicShell>
      <div className="mx-auto max-w-2xl px-4 py-6">
        {!ticket ? (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); load(phone); }}>
            <h1 className="font-display text-2xl font-bold text-navy">{ref}</h1>
            <input className="w-full rounded-md border border-line px-3 py-3" value={phone} placeholder={tx(lang, "Telephone on the ticket", "Téléphone du titre")} onChange={(e) => setPhone(e.target.value)} />
            <button className="w-full rounded-md bg-ocean py-3 font-semibold text-card" type="submit">{tx(lang, "Show ticket", "Afficher le titre")}</button>
            {error ? <p className="text-sm text-danger">{error}</p> : null}
          </form>
        ) : (
          <>
            <TicketView ticket={ticket} photo={photo} />
            <div className="no-print mt-3">
              <button type="button" className="rounded-md border border-line px-4 py-3 text-sm" onClick={() => {
                saveDeviceTicket(ticket, phone);
              }}>{tx(lang, "Save on device", "Enregistrer")}</button>
            </div>
          </>
        )}
      </div>
    </PublicShell>
  );
}
