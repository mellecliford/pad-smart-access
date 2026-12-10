import { createContext, useContext, useState, type ReactNode } from "react";
import { langFromAcceptLanguage, langFromTags, type Lang } from "@/lib/pad/lang-detect";

export type { Lang };
export { langFromAcceptLanguage, langFromTags };

const Ctx = createContext<{ lang: Lang; setLang: (l: Lang) => void }>({
  lang: "fr",
  setLang: () => undefined,
});

const COOKIE = "pad-lang";
const STORAGE = "pad-lang";

/** First visit: fr* → French, en* → English, anything else → French. A saved choice always wins. */
function readCookie(source: string | undefined, name: string): string | undefined {
  if (!source) return undefined;
  const m = source.match(new RegExp(`(?:^|;\\s*)${name}=(en|fr)(?:;|$)`));
  return m?.[1];
}

function writeLangCookie(lang: Lang) {
  if (typeof document === "undefined") return;
  document.cookie = `${COOKIE}=${lang}; Path=/; Max-Age=31536000; SameSite=Lax`;
}

export function detectLang(): Lang {
  if (typeof window === "undefined") {
    try {
      // Lazy: avoid pulling the server entry into the client graph.
      const getRequest = (globalThis as { __padGetRequest?: () => Request | undefined }).__padGetRequest;
      const req = getRequest?.();
      const saved = readCookie(req?.headers.get("cookie") ?? undefined, COOKIE);
      if (saved === "en" || saved === "fr") return saved;
      return langFromAcceptLanguage(req?.headers.get("accept-language"));
    } catch {
      return "fr";
    }
  }
  try {
    const saved = window.localStorage.getItem(STORAGE);
    if (saved === "en" || saved === "fr") return saved;
    const cookie = readCookie(document.cookie, COOKIE);
    if (cookie === "en" || cookie === "fr") return cookie;
    const tags = [navigator.language, ...(navigator.languages ?? [])];
    return langFromTags(tags);
  } catch {
    return "fr";
  }
}

export function LangProvider({ children, initial }: { children: ReactNode; initial?: Lang }) {
  const [lang, setLangState] = useState<Lang>(() => initial ?? detectLang());
  const setLang = (l: Lang) => {
    setLangState(l);
    try { window.localStorage.setItem(STORAGE, l); } catch { /* ignore */ }
    writeLangCookie(l);
    if (typeof document !== "undefined") document.documentElement.lang = l;
  };
  return <Ctx.Provider value={{ lang, setLang }}>{children}</Ctx.Provider>;
}

export function useLang() {
  return useContext(Ctx);
}

export function tx(lang: Lang, en: string, fr: string) {
  return lang === "fr" ? fr : en;
}
