/**
 * Managed gates and checkpoints.
 *
 * Pure rules plus SQL helpers that take a `sql` tagged-template client, so the same code runs
 * in the app (Neon or PGLite) and in tests. Nothing here imports server-only modules.
 *
 * A gate or checkpoint is never deleted (scan history refers to it). It is deactivated instead.
 * Only status "operational" accepts entries and appears on cards. Any other status
 * ("closed", "inactive", or a write-in) does not.
 */

export const GATE_KINDS = [
  { id: "gate", en: "Gate", fr: "Porte" },
  { id: "checkpoint", en: "Checkpoint", fr: "Poste de contrôle" },
] as const;

export const GATE_STATUSES = [
  { id: "operational", en: "Operational", fr: "En service" },
  { id: "closed", en: "Closed for now", fr: "Fermé pour le moment" },
  { id: "inactive", en: "Deactivated", fr: "Désactivé" },
] as const;

type Sql = {
  <T = Record<string, unknown>>(strings: TemplateStringsArray, ...values: unknown[]): Promise<T[]>;
};

export type GateRow = {
  id: string;
  code: string;
  nameEn: string;
  nameFr: string;
  kind: string;
  status: string;
  sort: number;
  allowed: string[];
  staffCount: number;
};

export type GateInput = {
  id?: string | null;
  code?: unknown;
  nameEn?: unknown;
  nameFr?: unknown;
  kind?: unknown;
  status?: unknown;
  allowed?: unknown;
};

export type GateClean = {
  code: string;
  nameEn: string;
  nameFr: string;
  kind: string;
  status: string;
  allowed: string[];
};

export function isGateLive(status: unknown): boolean {
  return String(status ?? "").trim().toLowerCase() === "operational";
}

function text(v: unknown, max: number): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

/** Checks and cleans a gate form. `validSlugs` are the access categories that exist. */
export function normaliseGate(input: GateInput, validSlugs: string[]): { ok: true; value: GateClean } | { ok: false; error: string } {
  const code = text(input.code, 20).toUpperCase();
  if (!code) return { ok: false, error: "Enter a code, for example A0." };
  if (!/^[A-Z0-9][A-Z0-9 ._-]*$/.test(code)) return { ok: false, error: "The code may use letters, digits, space, dot, dash and underscore only." };
  const nameEn = text(input.nameEn, 60);
  if (!nameEn) return { ok: false, error: "Enter the English name." };
  const nameFr = text(input.nameFr, 60) || nameEn;
  const kind = text(input.kind, 30).toLowerCase() || "gate";
  const status = text(input.status, 30).toLowerCase() || "operational";
  const raw = Array.isArray(input.allowed) ? input.allowed.map(String) : [];
  const unknown = raw.filter((s) => !validSlugs.includes(s));
  if (unknown.length) return { ok: false, error: `Unknown access category: ${unknown[0]}.` };
  const allowed = validSlugs.filter((s) => raw.includes(s));
  if (isGateLive(status) && allowed.length === 0) return { ok: false, error: "Choose at least one access category, or set the status to deactivated." };
  return { ok: true, value: { code, nameEn, nameFr, kind, status, allowed } };
}

function arr(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String);
  if (typeof v === "string") {
    try {
      const p = JSON.parse(v);
      return Array.isArray(p) ? p.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

export async function categorySlugs(sql: Sql): Promise<{ slug: string; nameEn: string; nameFr: string }[]> {
  const rows = await sql`select slug, name_en, name_fr from tariff_categories order by sort`;
  return rows.map((r: any) => ({ slug: String(r.slug), nameEn: String(r.name_en), nameFr: String(r.name_fr) }));
}

export async function listGates(sql: Sql): Promise<GateRow[]> {
  const rows = await sql`
    select c.*, (select count(*) from staff_profiles s where s.checkpoint_id = c.id and s.active) as staff_count
    from checkpoints c order by c.sort, c.code`;
  return rows.map((r: any) => ({
    id: String(r.id),
    code: String(r.code),
    nameEn: String(r.name_en),
    nameFr: String(r.name_fr),
    kind: String(r.kind ?? "gate"),
    status: String(r.status),
    sort: Number(r.sort ?? 1000),
    allowed: arr(r.allowed),
    staffCount: Number(r.staff_count ?? 0),
  }));
}

function idFor(code: string): string {
  return `cp_${code.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "")}`;
}

export type SaveResult = { ok: true; id: string; created: boolean; staffAffected: number } | { ok: false; error: string };

/** Creates a gate (no id) or updates one (with id). Staff links are never changed here. */
export async function saveGate(sql: Sql, input: GateInput): Promise<SaveResult> {
  const cats = (await categorySlugs(sql)).map((c) => c.slug);
  const v = normaliseGate(input, cats);
  if (!v.ok) return v;
  const g = v.value;
  const clash = await sql`select id from checkpoints where code = ${g.code}`;
  const allowedJson = JSON.stringify(g.allowed);
  if (input.id) {
    const id = String(input.id);
    const cur = await sql`select id from checkpoints where id = ${id}`;
    if (!cur.length) return { ok: false, error: "That gate or checkpoint no longer exists." };
    if (clash.some((r: any) => String(r.id) !== id)) return { ok: false, error: `The code ${g.code} is already used.` };
    await sql`update checkpoints set code = ${g.code}, name_en = ${g.nameEn}, name_fr = ${g.nameFr}, kind = ${g.kind},
      status = ${g.status}, allowed = ${allowedJson}::jsonb, synthetic = false, updated_at = now() where id = ${id}`;
    const n = await sql`select count(*) as n from staff_profiles where checkpoint_id = ${id} and active`;
    return { ok: true, id, created: false, staffAffected: isGateLive(g.status) ? 0 : Number((n[0] as any)?.n ?? 0) };
  }
  if (clash.length) return { ok: false, error: `The code ${g.code} is already used.` };
  const id = idFor(g.code);
  if ((await sql`select id from checkpoints where id = ${id}`).length) return { ok: false, error: `The code ${g.code} is already used.` };
  await sql`insert into checkpoints (id, code, name_en, name_fr, kind, status, allowed, synthetic, sort)
    values (${id}, ${g.code}, ${g.nameEn}, ${g.nameFr}, ${g.kind}, ${g.status}, ${allowedJson}::jsonb, false, 1000)`;
  return { ok: true, id, created: true, staffAffected: 0 };
}

/** Deactivate or reactivate. Staff linked to the gate keep their link and are reported. */
export async function setGateStatus(sql: Sql, id: string, status: "operational" | "inactive"): Promise<SaveResult> {
  const cur = await sql`select id, allowed from checkpoints where id = ${id}`;
  if (!cur.length) return { ok: false, error: "That gate or checkpoint no longer exists." };
  if (status === "operational" && arr((cur[0] as any).allowed).length === 0) return { ok: false, error: "Choose at least one access category before reactivating." };
  await sql`update checkpoints set status = ${status}, updated_at = now() where id = ${id}`;
  const n = await sql`select count(*) as n from staff_profiles where checkpoint_id = ${id} and active`;
  return { ok: true, id, created: false, staffAffected: status === "inactive" ? Number((n[0] as any)?.n ?? 0) : 0 };
}

/** Gates shown on cards, per access category, in the managed order. Only operational gates count. */
export function zonesFromRows(rows: GateRow[] | { status: string; allowed: string[]; nameEn: string; nameFr: string }[]) {
  const en: Record<string, string[]> = {};
  const fr: Record<string, string[]> = {};
  for (const r of rows) {
    if (!isGateLive(r.status)) continue;
    for (const slug of r.allowed) {
      (en[slug] ??= []).push(r.nameEn);
      (fr[slug] ??= []).push(r.nameFr);
    }
  }
  return { en, fr };
}
