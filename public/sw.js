const SHELL = "pad-shell-v4";
// Only public pages are kept for offline use, stored by path (no query string). Staff/admin pages are never cached.
const OFFLINE_PAGES = ["/", "/buy", "/tariffs", "/access", "/how", "/help", "/retrieve", "/recover", "/verify", "/conditions", "/legal", "/contact"];
const PRECACHE = ["/brand/pad-logo.png", "/brand/dps-shield.png", "/brand/mtn.svg", "/brand/orange-money.svg", "/brand/quay.jpg"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== SHELL).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/_server")) return;

  if (
    url.pathname.startsWith("/assets/") ||
    url.pathname.startsWith("/brand/") ||
    url.pathname.endsWith(".woff2") ||
    url.pathname.endsWith(".svg")
  ) {
    event.respondWith(cacheFirst(req));
    return;
  }

  if (req.mode === "navigate") event.respondWith(networkFirst(req));
});

async function cacheFirst(req) {
  const hit = await caches.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) {
    const copy = res.clone();
    caches.open(SHELL).then((cache) => cache.put(req, copy)).catch(() => undefined);
  }
  return res;
}

async function networkFirst(req) {
  const url = new URL(req.url);
  const key = new Request(url.origin + url.pathname);
  const cacheable = OFFLINE_PAGES.includes(url.pathname);
  try {
    const res = await fetch(req);
    // Never store redirects (e.g. a sign-in bounce) or another path's page under this path.
    if (cacheable && res.ok && !res.redirected && res.type === "basic") {
      const copy = res.clone();
      caches.open(SHELL).then((cache) => cache.put(key, copy)).catch(() => undefined);
    }
    return res;
  } catch {
    // Offline: the same page if we have it, otherwise an offline notice that retries THIS address.
    // Never fall back to "/" (that made a refresh look like the app "went back").
    return (cacheable && (await caches.match(key))) || offlinePage(url);
  }
}

function offlinePage(url) {
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Offline · PAD Smart Access</title>
<body style="font-family:system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;background:#f4f7fb;color:#0b2545">
<main style="max-width:26rem;padding:1.5rem;text-align:center">
<h1 style="font-size:1.3rem">No connection · Pas de connexion</h1>
<p>Your form is saved on this device and comes back when the page loads.<br>Votre formulaire est conservé sur cet appareil.</p>
<button onclick="location.reload()" style="padding:.8rem 1.4rem;border:0;border-radius:.5rem;background:#0b2545;color:#fff;font-weight:600">Retry · Réessayer</button>
</main></body></html>`;
  return new Response(html, { status: 503, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
