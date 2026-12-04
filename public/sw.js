// Jekaplay offline files. This keeps the app itself on the laptop, so it opens with no internet at all.
// Orders and slips do not depend on this file for their data: those are kept by the app (see offline.js).

const APP = 'jekaplay-app-v1';
const FONTS = 'jekaplay-fonts-v1';
// Small files that are not part of the build output but are always needed.
const STATIC = ['/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/jekaplay-wordmark-green.png', '/jekaplay-wordmark-black.png'];

let refreshing = null;

// Downloads the current app (the page, its scripts, styles and fonts) and keeps it. The saved page is swapped
// for the new one only after everything it needs has been saved, so an app that was saved is never left half-updated.
function refreshShell() {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 25000);
    try {
      const cache = await caches.open(APP);
      const page = await fetch('/index.html', { cache: 'no-store', signal: ctrl.signal });
      if (!page.ok) throw new Error('page ' + page.status);
      const html = await page.clone().text();
      const keep = new Set(STATIC);
      for (const m of html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) keep.add(m[1]);

      // Fonts and pictures named inside the stylesheets are needed too.
      for (const u of [...keep]) {
        if (!u.endsWith('.css')) continue;
        let r = await cache.match(u);
        if (!r) {
          r = await fetch(u, { signal: ctrl.signal });
          if (!r.ok) throw new Error(u + ' ' + r.status);
          await cache.put(u, r.clone());
        }
        const css = await r.text();
        for (const m of css.matchAll(/url\(\s*["']?(\/assets\/[^)"'\s]+)/g)) keep.add(m[1]);
      }

      await Promise.all(
        [...keep].map(async (u) => {
          if (await cache.match(u)) return;
          const r = await fetch(u, { signal: ctrl.signal });
          if (!r.ok) throw new Error(u + ' ' + r.status);
          await cache.put(u, r);
        })
      );
      await cache.put('/index.html', page);

      // Remove files from older versions of the app.
      for (const req of await cache.keys()) {
        const p = new URL(req.url).pathname;
        if (p.startsWith('/assets/') && !keep.has(p)) await cache.delete(req);
      }
    } finally {
      clearTimeout(timer);
      refreshing = null;
    }
  })();
  return refreshing;
}

self.addEventListener('install', (e) => {
  // If the laptop has no network during install, install fails and is tried again later. Nothing half-saved.
  e.waitUntil(refreshShell().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k !== APP && k !== FONTS) await caches.delete(k);
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin === location.origin) {
    // Opening the app: use the saved page at once (no waiting on the network), and fetch a newer one in the background.
    if (req.mode === 'navigate') {
      e.respondWith(
        (async () => {
          const cache = await caches.open(APP);
          const saved = await cache.match('/index.html');
          if (saved) {
            e.waitUntil(refreshShell().catch(() => {}));
            return saved;
          }
          return fetch(req);
        })()
      );
      return;
    }
    // Scripts, styles, fonts and pictures: saved copy first.
    e.respondWith(
      (async () => {
        const cache = await caches.open(APP);
        const saved = await cache.match(req);
        if (saved) return saved;
        const r = await fetch(req);
        if (r.ok && (url.pathname.startsWith('/assets/') || /\.(png|webp|jpg|jpeg|svg|ico|woff2?)$/i.test(url.pathname))) cache.put(req, r.clone());
        return r;
      })()
    );
    return;
  }

  // Google Fonts: use the saved copy at once and refresh it quietly, so a slow network never holds up the page.
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(
      (async () => {
        const cache = await caches.open(FONTS);
        const saved = await cache.match(req);
        const fresh = fetch(req)
          .then((r) => {
            if (r.ok || r.type === 'opaque') cache.put(req, r.clone());
            return r;
          })
          .catch(() => null);
        if (saved) {
          e.waitUntil(fresh);
          return saved;
        }
        return (await fresh) || Response.error();
      })()
    );
  }
  // Everything else, such as the Jekaplay server, is left alone and goes straight to the network.
});
