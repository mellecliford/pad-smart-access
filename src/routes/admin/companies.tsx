import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { approveCompany, createCompany, listCompanies } from "@/lib/pad/api";
import { useDraft } from "@/lib/pad/drafts";
import { DraftNotice } from "@/components/pad/draft-notice";

export const Route = createFileRoute("/admin/companies")({ component: Companies });

function Companies() {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof listCompanies>>>([]);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const draft = useDraft("admin-company", { name }, (d) => setName(String(d.name ?? "")), { isEmpty: (v) => !v.name });
  const load = () => listCompanies().then(setRows).catch((e: Error) => setError(e.message));
  useEffect(() => { load(); }, []);
  return (
    <div className="p-4">
      <h1 className="font-display text-2xl font-bold text-navy">Companies</h1>
      {error ? <p className="text-danger">{error}</p> : null}
      {draft.restored ? <div className="mt-3 max-w-lg"><DraftNotice onClear={() => { setName(""); draft.clear(); }} onDismiss={draft.dismiss} /></div> : null}
      <form className="mt-3 flex max-w-lg gap-2" onSubmit={async (e) => { e.preventDefault(); try { await createCompany({ data: { name } }); setName(""); draft.clear(); load(); } catch (err) { setError(err instanceof Error ? err.message : String(err)); } }}>
        <input className="flex-1 rounded-md border border-line px-3 py-3" value={name} onChange={(e) => setName(e.target.value)} placeholder="Company name" />
        <button className="rounded-md bg-ocean px-4 font-semibold text-card" type="submit">Add</button>
      </form>
      <ul className="mt-3 space-y-2 text-sm" data-testid="companies-list">{rows.map((c) => (
        <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-card p-3">
          <span>{c.name} · {c.status}</span>
          {c.status === "pending" ? (
            <span className="flex gap-2">
              <button type="button" className="rounded-md bg-ocean px-3 py-2 text-xs font-semibold text-card" onClick={() => approveCompany({ data: { companyId: c.id, approve: true } }).then(load).catch((e: Error) => setError(e.message))}>Approve</button>
              <button type="button" className="rounded-md border border-danger px-3 py-2 text-xs font-semibold text-danger" onClick={() => approveCompany({ data: { companyId: c.id, approve: false } }).then(load).catch((e: Error) => setError(e.message))}>Reject</button>
            </span>
          ) : null}
        </li>
      ))}</ul>
    </div>
  );
}
