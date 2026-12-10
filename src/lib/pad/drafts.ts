import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Per-form draft autosave (sessionStorage: survives a refresh, cleared when the
 * tab closes). Sensitive fields listed in `exclude` (full ID number, photo,
 * secrets, MFA codes, PINs) are never written.
 */
const PREFIX = "pad:draft:v1:";
const MAX_AGE_MS = 12 * 3600_000;

function store(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export function readDraft<T>(key: string): Partial<T> | null {
  const s = store();
  if (!s) return null;
  try {
    const raw = s.getItem(PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt: number; data: Partial<T> };
    if (!parsed?.data || Date.now() - Number(parsed.savedAt) > MAX_AGE_MS) {
      s.removeItem(PREFIX + key);
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

export function clearDraft(key: string) {
  store()?.removeItem(PREFIX + key);
}

export function useDraft<T extends Record<string, unknown>>(
  key: string,
  value: T,
  apply: (draft: Partial<T>) => void,
  opts: { exclude?: (keyof T)[]; isEmpty?: (v: T) => boolean; delayMs?: number; enabled?: boolean } = {},
) {
  const [ready, setReady] = useState(true); // Form may render immediately; restore is non-blocking.
  const [restored, setRestored] = useState(false);
  const skipNext = useRef(false);
  const enabled = opts.enabled ?? true;

  // Restore once, after mount (no SSR/hydration mismatch).
  useEffect(() => {
    if (enabled) {
      const draft = readDraft<T>(key);
      if (draft && Object.keys(draft).length) {
        skipNext.current = true;
        apply(draft);
        setRestored(true);
      }
    }
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Debounced save.
  useEffect(() => {
    if (!ready || !enabled) return;
    if (skipNext.current) {
      skipNext.current = false;
      return;
    }
    const t = window.setTimeout(() => {
      const s = store();
      if (!s) return;
      if (opts.isEmpty?.(value)) {
        s.removeItem(PREFIX + key);
        return;
      }
      const data: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value)) {
        if (opts.exclude?.includes(k as keyof T)) continue;
        data[k] = v;
      }
      try {
        s.setItem(PREFIX + key, JSON.stringify({ savedAt: Date.now(), data }));
      } catch {
        /* storage full or blocked: drafts are best effort */
      }
    }, opts.delayMs ?? 400);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, enabled, key, JSON.stringify(value)]);

  const clear = useCallback(() => {
    clearDraft(key);
    setRestored(false);
  }, [key]);

  return { ready, restored, clear, dismiss: () => setRestored(false) };
}
