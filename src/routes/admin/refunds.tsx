import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { decideRefund, listRefunds, requestRefund, stepUp } from "@/lib/pad/api";
import { fcfa } from "@/lib/pad/domain";
import { useDraft } from "@/lib/pad/drafts";
import { DraftNotice } from "@/components/pad/draft-notice";

export const Route = createFileRoute("/admin/refunds")({ component: Refunds });

function Refunds() {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof listRefunds>>>([]);
  const [orderReference, setOrder] = useState("");
  const [reason, setReason] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  // MFA code is never saved.
  const draft = useDraft("admin-refund", { orderReference, reason }, (d) => {
    if (typeof d.orderReference === "string") setOrder(d.orderReference);
    if (typeof d.reason === "string") setReason(d.reason);
  }, { isEmpty: (v) => !v.orderReference && !v.reason });
  const load = () => listRefunds().then(setRows).catch((e: Error) => setError(e.message));
  useEffect(() => { load(); }, []);
  return (
    <div className="p-4">
      <h1 className="font-display text-2xl font-bold text-navy">Refunds</h1>
      <p className="text-sm text-muted">Provider refund API is NOT TESTED. Approval revokes the ticket and records a manual decision. You cannot approve your own request.</p>
      <form className="mt-3 grid max-w-lg gap-2" onSubmit={async (e) => {
        e.preventDefault();
        const res = await requestRefund({ data: { orderReference, reason } });
        setError(res.ok ? "" : res.error);
        if (res.ok) { setOrder(""); setReason(""); draft.clear(); }
        load();
      }}>
        {draft.restored ? <DraftNotice onClear={() => { setOrder(""); setReason(""); draft.clear(); }} onDismiss={draft.dismiss} /> : null}
        <input className="rounded-md border border-line px-3 py-3" placeholder="ORD-…" value={orderReference} onChange={(e) => setOrder(e.target.value)} />
        <input className="rounded-md border border-line px-3 py-3" placeholder="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
        <button className="rounded-md bg-navy py-3 font-semibold text-card" type="submit">Request refund</button>
      </form>
      <input className="mt-3 rounded-md border border-line px-3 py-3" placeholder="MFA code to decide" value={code} onChange={(e) => setCode(e.target.value)} />
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      <ul className="mt-3 space-y-2 text-sm">
        {rows.map((r) => (
          <li key={r.id} className="rounded-md bg-card p-3">
            {r.orderReference} · {fcfa(r.amount)} · {r.status}
            {r.status === "requested" ? (
              <button type="button" className="ml-2 text-ocean" onClick={async () => {
                const up = await stepUp({ data: { code } });
                if (!up.ok) { setError(up.error); return; }
                const res = await decideRefund({ data: { id: r.id, approve: true } });
                setError(res.ok ? `Provider refund: ${"providerRefund" in res ? res.providerRefund : "recorded"}` : res.error);
                load();
              }}>Approve</button>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
