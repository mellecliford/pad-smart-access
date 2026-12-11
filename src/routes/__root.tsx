import { QueryClientProvider } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import { getQueryClient } from "@/lib/query-client";
import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { NotFoundPage } from "@/components/pad/not-found";
import { AuthProvider } from "@/lib/auth/provider";
import { PreviewHostBridge } from "@/components/preview-host-bridge";
import { LangProvider, langFromAcceptLanguage, type Lang } from "@/components/pad/lang";
import { PwaCache } from "@/components/pad/pwa";
import appCss from "../styles.css?url";

function cookieLang(cookie: string | null | undefined): Lang | undefined {
  const m = cookie?.match(/(?:^|;\s*)pad-lang=(en|fr)(?:;|$)/);
  return m?.[1] as Lang | undefined;
}

const readRequestLang = createServerFn({ method: "GET" }).handler(async () => {
  const { getRequest } = await import("@tanstack/react-start/server");
  const req = getRequest();
  const saved = cookieLang(req?.headers.get("cookie"));
  const lang = saved ?? langFromAcceptLanguage(req?.headers.get("accept-language"));
  return { lang };
});

export const Route = createRootRoute({
  notFoundComponent: NotFoundPage,
  beforeLoad: async () => {
    if (typeof window !== "undefined") return {};
    return readRequestLang();
  },
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "PAD Smart Access" },
      { name: "description", content: "Pay. Scan. Access. Digital access tickets for the Port of Douala." },
      { name: "theme-color", content: "#0A2844" },
    ],
    links: [
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: "/__grok/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/__grok/icon-180.png" },
    ],
  }),
  component: RootDoc,
});

function RootDoc() {
  const ctx = Route.useRouteContext();
  return (
    <html lang={ctx.lang ?? "fr"} suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <PreviewHostBridge />
        <PwaCache />
        <AuthProvider>
          <QueryClientProvider client={getQueryClient()}>
            <LangRoot>
              <Outlet />
            </LangRoot>
          </QueryClientProvider>
        </AuthProvider>
        <Scripts />
      </body>
    </html>
  );
}


function LangRoot({ children }: { children: import("react").ReactNode }) {
  const ctx = Route.useRouteContext();
  return <LangProvider initial={ctx.lang}>{children}</LangProvider>;
}
