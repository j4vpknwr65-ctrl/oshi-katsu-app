// 推し活管理アプリ（ベータ版） GitHub Pages版 service worker
const CACHE = "oshi-katsu-v34";
const CACHE_PREFIX = "oshi-katsu-";
const SHELL = ["./", "./index.html", "./about.html", "./privacy.html", "./terms.html", "./invite.html", "./invite-og.svg",
  "./manifest.webmanifest", "./icon.svg",
  "./assets/app.css", "./assets/app.js", "./assets/gcal.js", "./assets/img-rewrite.js", "./assets/onboarding.js", "./assets/ux-fixes.js", "./assets/features.js", "./assets/analytics.js", "./assets/login-venue.js", "./assets/venues-data.json"];

self.addEventListener("install", (e) => {
  // Cache each shell file individually so one failure (e.g. a file that
  // is temporarily missing) does not abort the whole precache/install.
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.allSettled(SHELL.map((url) => c.add(url))))
      // v34緊急: skipWaitingしない。起動中の画面を新SWへ切り替えて
      // キャッシュを消すとiOS PWAでクラッシュ再読み込みの要因になるため、
      // 新版は次回起動時に自然に反映させる（fetchはネットワーク優先）。
  );
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      // Only delete this app's own old caches; other apps sharing the
      // same origin keep theirs.
      .then((keys) => Promise.all(
        keys.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE)
          .map((k) => caches.delete(k))
      ))
      // clients.claimもしない（同上）
  );
});

function cacheIfOk(request, res) {
  // Never cache error responses (404/500 etc.) or partial content.
  if (res && res.ok && res.status === 200) {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(request, copy)).catch(() => {});
  }
  return res;
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  // 画像データファイルは大きいのでキャッシュ優先、他はネットワーク優先で更新を拾う
  if (/assets-img-\d+\.js$/.test(url.pathname)) {
    e.respondWith(
      caches.match(e.request).then((hit) =>
        hit || fetch(e.request).then((res) => cacheIfOk(e.request, res))
      )
      // On failure, let the plain network error surface; do not serve
      // index.html in place of a script.
    );
    return;
  }
  e.respondWith(
    fetch(e.request)
      .then((res) => cacheIfOk(e.request, res))
      .catch((err) => {
        // Offline fallback to the app shell is only for page
        // navigations. Assets (JS/CSS/images) never get index.html:
        // they get their cached copy if one exists, otherwise the
        // plain network error.
        if (e.request.mode === "navigate") {
          return caches.match(e.request)
            .then((hit) => hit || caches.match("./index.html"))
            .then((hit) => hit || Promise.reject(err));
        }
        return caches.match(e.request).then((hit) => {
          if (hit) return hit;
          throw err;
        });
      })
  );
});
