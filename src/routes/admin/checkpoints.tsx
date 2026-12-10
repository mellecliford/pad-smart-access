import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { listCheckpoints, saveCheckpoint, setCheckpointStatus } from "@/lib/pad/api";
import { GATE_KINDS, GATE_STATUSES, isGateLive } from "@/lib/pad/gates";
import { ListOrOther } from "@/components/pad/list-or-other";
import { tx, useLang } from "@/components/pad/lang";

export const Route = createFileRoute("/admin/checkpoints")({ component: Checkpoints });

type Data = Awaited<ReturnType<typeof listCheckpoints>>;
type Gate = Data["checkpoints"][number];

type Form = { id: string | null; code: string; nameEn: string; nameFr: string; kind: string; status: string; allowed: string[] };
const BLANK: Form = { id: null, code: "", nameEn: "", nameFr: "", kind: "gate", status: "operational", allowed: [] };

function Checkpoints() {
  const { lang } = useLang();
  const [data, setData] = useState<Data | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = () => listCheckpoints().then(setData).catch((e: Error) => setError(e.message));
  useEffect(() => { load(); }, []);
  const cats = data?.categories ?? [];
  const catName = (slug: string) => {
    const c = cats.find((x) => x.slug === slug);
    return c ? tx(lang, c.nameEn, c.nameFr) : slug;
  };
  const kindName = (k: string) => {
    const o = GATE_KINDS.find((x) => x.id === k);
    return o ? tx(lang, o.en, o.fr) : k;
  };
  const statusName = (s: string) => {
    const o = GATE_STATUSES.find((x) => x.id === s);
    return o ? tx(lang, o.en, o.fr) : s;
  };
  const edit = (g: Gate) => {
    setMsg(""); setError("");
    setForm({ id: g.id, code: g.code, nameEn: g.nameEn, nameFr: g.nameFr, kind: g.kind, status: g.status, allowed: g.allowed });
    setTimeout(() => document.getElementById("gate-form")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setBusy(true); setError(""); setMsg("");
    try {
      const res = await saveCheckpoint({ data: { id: form.id, code: form.code, nameEn: form.nameEn, nameFr: form.nameFr || undefined, kind: form.kind, status: form.status, allowed: form.allowed } });
      if (!res.ok) { setError(res.error); return; }
      const warn = res.staffAffected ? tx(lang, ` ${res.staffAffected} staff linked here keep their link, but their scans will be refused until it is operational again.`, ` ${res.staffAffected} agent(s) rattaché(s) gardent leur poste, mais leurs scans seront refusés tant qu'il n'est pas remis en service.`) : "";
      setMsg(tx(lang, res.created ? "Created. It now shows on cards and agent screens." : "Saved. Cards and agent screens use the new details (within a minute on other servers).", res.created ? "Créé. Il apparaît sur les cartes et les écrans des agents." : "Enregistré. Les cartes et écrans des agents utilisent les nouvelles données (sous une minute sur les autres serveurs).") + warn);
      setForm(null);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function toggle(g: Gate) {
    const live = isGateLive(g.status);
    if (live && !window.confirm(tx(lang, `Deactivate ${g.nameEn}? Cards stop listing it and agents assigned there are refused until it is reactivated.`, `Désactiver ${g.nameFr} ? Les cartes ne l'affichent plus et les agents affectés sont refusés jusqu'à la réactivation.`))) return;
    setError(""); setMsg("");
    const res = await setCheckpointStatus({ data: { id: g.id, status: live ? "inactive" : "operational" } }).catch((e: Error) => ({ ok: false as const, error: e.message }));
    if (!res.ok) { setError(res.error); return; }
    setMsg(live
      ? tx(lang, `${g.code} deactivated.`, `${g.code} désactivé.`) + (res.staffAffected ? tx(lang, ` ${res.staffAffected} staff are linked to it and keep the link. Reassign them from Staff if needed.`, ` ${res.staffAffected} agent(s) y sont rattaché(s) et gardent le lien. Réaffectez-les depuis Personnel si besoin.`) : "")
      : tx(lang, `${g.code} is operational again.`, `${g.code} est de nouveau en service.`));
    await load();
  }
  const canEdit = data?.canEdit ?? false;
  const set = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f));
  const input = "mt-1 w-full rounded-md border border-line bg-card px-3 py-3";

  return (
    <div className="p-4" data-testid="gates-admin">
      <h1 className="font-display text-2xl font-bold text-navy">{tx(lang, "Gates and checkpoints", "Portes et postes")}</h1>
      <p className="mt-2 text-sm text-muted">
        {tx(lang,
          "Every gate or checkpoint listed here as operational is printed on the access cards and used by the agent screens. Add or change one and no code change is needed. Nothing is deleted: deactivate instead, so scan history stays.",
          "Chaque porte ou poste en service listé ici figure sur les cartes d'accès et sert aux écrans des agents. Ajoutez ou modifiez-en un sans changer le code. Rien n'est supprimé : désactivez, l'historique des scans reste.")}
      </p>
      {error ? <p className="mt-2 text-sm text-danger" role="alert" data-testid="gates-error">{error}</p> : null}
      {msg ? <p className="mt-2 text-sm text-success" data-testid="gates-msg">{msg}</p> : null}
      {data && !canEdit ? <p className="mt-2 rounded-md bg-card p-3 text-sm" data-testid="gates-readonly">{tx(lang, "You can view the list. Adding or changing gates needs an administrator.", "Vous pouvez consulter la liste. Ajouter ou modifier des portes demande un administrateur.")}</p> : null}

      <ul className="mt-4 space-y-2 text-sm" data-testid="gates-list">
        {data?.checkpoints.map((g) => {
          const live = isGateLive(g.status);
          return (
            <li key={g.id} data-testid={`gate-${g.code}`} className={`rounded-md bg-card p-3 ${live ? "" : "opacity-75"}`}>
              <div className="flex items-start gap-3">
                <span className="grid h-11 min-w-11 place-items-center rounded-md bg-navy px-2 font-display text-lg font-bold text-card">{g.code}</span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-navy">{tx(lang, g.nameEn, g.nameFr)}</p>
                  <p className="text-xs text-muted">{kindName(g.kind)} · <span data-testid={`gate-status-${g.code}`} className={live ? "font-semibold text-success" : "font-semibold text-danger"}>{statusName(g.status)}</span> · {tx(lang, `${g.staffCount} staff linked`, `${g.staffCount} agent(s) rattaché(s)`)}</p>
                </div>
              </div>
              <p className="mt-2 text-xs text-muted">{tx(lang, "Accepts: ", "Accepte : ")}{g.allowed.length ? g.allowed.map(catName).join(" · ") : tx(lang, "nothing", "rien")}</p>
              {canEdit ? (
                <div className="mt-2 flex gap-2">
                  <button type="button" data-testid={`gate-edit-${g.code}`} className="rounded-md border border-line px-3 py-2 text-sm font-semibold text-navy" onClick={() => edit(g)}>{tx(lang, "Edit", "Modifier")}</button>
                  <button type="button" data-testid={`gate-toggle-${g.code}`} className={`rounded-md border px-3 py-2 text-sm font-semibold ${live ? "border-danger text-danger" : "border-line text-navy"}`} onClick={() => toggle(g)}>{live ? tx(lang, "Deactivate", "Désactiver") : tx(lang, "Reactivate", "Réactiver")}</button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      {canEdit && !form ? (
        <button type="button" data-testid="gate-add" className="mt-4 w-full rounded-md bg-navy py-3 font-semibold text-card" onClick={() => { setMsg(""); setError(""); setForm({ ...BLANK, allowed: cats.map((c) => c.slug) }); setTimeout(() => document.getElementById("gate-form")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50); }}>
          {tx(lang, "Add a gate or checkpoint", "Ajouter une porte ou un poste")}
        </button>
      ) : null}

      {canEdit && form ? (
        <form id="gate-form" className="mt-4 space-y-3 rounded-md bg-card p-4" onSubmit={submit} data-testid="gate-form">
          <h2 className="font-display text-lg font-bold text-navy">{form.id ? tx(lang, "Edit", "Modifier") : tx(lang, "New gate or checkpoint", "Nouvelle porte ou nouveau poste")}</h2>
          <label className="block text-sm">{tx(lang, "Code (short, unique), for example A0", "Code (court, unique), par exemple A0")}
            <input data-testid="gate-code" className={input} value={form.code} maxLength={20} onChange={(e) => set({ code: e.target.value })} />
          </label>
          <label className="block text-sm">{tx(lang, "Name, English", "Nom, anglais")}
            <input data-testid="gate-name-en" className={input} value={form.nameEn} maxLength={60} onChange={(e) => set({ nameEn: e.target.value })} />
          </label>
          <label className="block text-sm">{tx(lang, "Name, French (optional, English is used if empty)", "Nom, français (facultatif, l'anglais sinon)")}
            <input data-testid="gate-name-fr" className={input} value={form.nameFr} maxLength={60} onChange={(e) => set({ nameFr: e.target.value })} />
          </label>
          <ListOrOther label={tx(lang, "Kind", "Type")} value={form.kind} onChange={(v) => set({ kind: v })} lang={lang} testId="gate-kind"
            options={GATE_KINDS.map((k) => ({ id: k.id, en: k.en, fr: k.fr }))} />
          <ListOrOther label={tx(lang, "Status", "Statut")} value={form.status} onChange={(v) => set({ status: v })} lang={lang} testId="gate-status"
            options={GATE_STATUSES.map((k) => ({ id: k.id, en: k.en, fr: k.fr }))} />
          <p className="-mt-1 text-xs text-muted">{tx(lang, "Only “Operational” accepts entries and shows on cards. Any other status, including a written one, does not.", "Seul « En service » accepte les entrées et figure sur les cartes. Tout autre statut, même saisi, ne le fait pas.")}</p>
          <fieldset className="text-sm">
            <legend>{tx(lang, "Access categories allowed here", "Catégories d'accès autorisées ici")}</legend>
            <div className="mt-1 grid gap-2">
              {cats.map((c) => (
                <label key={c.slug} className="flex min-h-11 items-center gap-3 rounded-md border border-line px-3">
                  <input type="checkbox" data-testid={`gate-cat-${c.slug}`} className="h-5 w-5" checked={form.allowed.includes(c.slug)}
                    onChange={(e) => set({ allowed: e.target.checked ? [...form.allowed, c.slug] : form.allowed.filter((s) => s !== c.slug) })} />
                  {tx(lang, c.nameEn, c.nameFr)}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex gap-2">
            <button type="submit" data-testid="gate-save" disabled={busy} className="flex-1 rounded-md bg-navy py-3 font-semibold text-card disabled:opacity-60">{busy ? tx(lang, "Saving…", "Enregistrement…") : tx(lang, "Save", "Enregistrer")}</button>
            <button type="button" className="rounded-md border border-line px-4 py-3 font-semibold text-navy" onClick={() => setForm(null)}>{tx(lang, "Cancel", "Annuler")}</button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
