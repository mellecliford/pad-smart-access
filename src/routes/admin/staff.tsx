import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { assignStaff, listCheckpoints, listStaff, revokeSessions, stepUp } from "@/lib/pad/api";
import { ROLES } from "@/lib/pad/domain";
import { useDraft } from "@/lib/pad/drafts";
import { DraftNotice } from "@/components/pad/draft-notice";

export const Route = createFileRoute("/admin/staff")({ component: StaffPage });

function StaffPage() {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof listStaff>>>([]);
  const [checkpoints, setChecks] = useState<{ id: string; nameEn: string; status: string }[]>([]);
  const [email, setEmail] = useState("");
  const [fullName, setName] = useState("");
  const [role, setRole] = useState("security_agent");
  const [checkpointId, setCheckpoint] = useState("cp_gate4");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  // MFA code is never saved.
  const draft = useDraft("admin-staff", { email, fullName, role, checkpointId }, (d) => {
    if (typeof d.email === "string") setEmail(d.email);
    if (typeof d.fullName === "string") setName(d.fullName);
    if (typeof d.role === "string") setRole(d.role);
    if (typeof d.checkpointId === "string") setCheckpoint(d.checkpointId);
  }, { isEmpty: (v) => !v.email && !v.fullName });
  const load = () => listStaff().then(setRows).catch((e: Error) => setError(e.message));
  useEffect(() => {
    load();
    listCheckpoints().then((c) => {
      const live = c.checkpoints.filter((g) => g.status === "operational");
      setChecks(live);
      setCheckpoint((cur) => (live.some((g) => g.id === cur) ? cur : live[0]?.id ?? cur));
    }).catch(() => undefined);
  }, []);
  return (
    <div className="p-4">
      <h1 className="font-display text-2xl font-bold text-navy">Staff</h1>
      <p className="text-sm text-muted">Create a new staff account with a password, or assign a role to an existing email. Staff cannot sign up themselves. The password is not stored in a draft and is never shown again.</p>
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      <form className="mt-3 grid max-w-lg gap-2" onSubmit={async (e) => {
        e.preventDefault();
        const res = await assignStaff({ data: { email, fullName, role, checkpointId, password: password || undefined } });
        setError(res.ok ? "" : (res as { error?: string }).error ?? "");
        setNote(res.ok ? ((res as { created?: boolean }).created ? "Staff account created. They can sign in and must set up MFA." : "Role assigned. They can sign in and must set up MFA if they have not already.") : "");
        if (res.ok) { setEmail(""); setName(""); setPassword(""); draft.clear(); }
        load();
      }}>
        {draft.restored ? <DraftNotice onClear={() => { setEmail(""); setName(""); draft.clear(); }} onDismiss={draft.dismiss} /> : null}
        <input className="rounded-md border border-line px-3 py-3" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <input className="rounded-md border border-line px-3 py-3" placeholder="Full name" value={fullName} onChange={(e) => setName(e.target.value)} />
        <input className="rounded-md border border-line px-3 py-3" type="password" autoComplete="new-password" placeholder="Password for a new account (leave blank if they already have one)" value={password} onChange={(e) => setPassword(e.target.value)} />
        <select className="rounded-md border border-line px-3 py-3" value={role} onChange={(e) => setRole(e.target.value)}>
          {ROLES.map((r) => <option key={r} value={r}>{r.replaceAll("_", " ")}</option>)}
        </select>
        <select className="rounded-md border border-line px-3 py-3" value={checkpointId} onChange={(e) => setCheckpoint(e.target.value)}>
          {checkpoints.map((c) => <option key={c.id} value={c.id}>{c.nameEn}</option>)}
        </select>
        {note ? <p className="text-sm text-success">{note}</p> : null}
        <button className="rounded-md bg-navy py-3 font-semibold text-card" type="submit">Add staff</button>
      </form>
      <input className="mt-3 rounded-md border border-line px-3 py-3" placeholder="MFA to revoke sessions" value={code} onChange={(e) => setCode(e.target.value)} />
      <div className="mt-4 overflow-x-auto">
        <table>
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.userId}>
                <td>{r.fullName}</td>
                <td>{r.email}</td>
                <td className="capitalize">{r.role.replaceAll("_", " ")}</td>
                <td>{r.active ? "Active" : "Inactive"}{r.mfaConfirmed ? "" : " · MFA pending"}</td>
                <td>
                  <button type="button" className="text-danger" onClick={async () => {
                    const up = await stepUp({ data: { code } });
                    if (!up.ok) { setError(up.error); return; }
                    await revokeSessions({ data: { userId: r.userId } });
                    setError("Sessions revoked");
                  }}>Revoke sessions</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
