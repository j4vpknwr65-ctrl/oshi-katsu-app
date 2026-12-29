// チェキポケ（ベータ版） GitHub Pages版 service worker
const CACHE = "oshi-katsu-v51";
const CACHE_PREFIX = "oshi-katsu-";
const SHELL = ["./", "./index.html", "./about.html", "./privacy.html", "./terms.html", "./invite.html", "./invite-og.svg",
  "./manifest.webmanifest", "./icon.svg?v=51", "./logo.svg?v=51",
  "./assets/app.css?v=51", "./assets/app.js?v=51", "./assets/gcal.js?v=51", "./assets/img-rewrite.js?v=51", "./assets/onboarding.js?v=51", "./assets/ux-fixes.js?v=51", "./assets/features.js?v=51", "./assets/analytics.js?v=51", "./assets/login-venue.js?v=51", "./assets/venues-data.json?v=51"];

self.addEventListener("install", (e) => {
  // Cache each shell file individually so one failure (e.g. a file that
  // is temporarily missing) does not abort the whole precache/install.
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.allSettled(SHELL.map((url) => c.add(new Request(url, { cache: "reload" })))))
      // v38: skipWaitingのみ行い、clients.claimはしない。
      // 起動中の画面は旧SWの制御のまま切り替わらず、自動リロードもしないため
      // v31〜v34のクラッシュ経路（画面の強制切り替え）にはならない。
      // これで次回起動時に確実に新SWが有効になる。
      .then(() => self.skipWaiting())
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
    // HTTPキャッシュの古いファイルを返さないよう、毎回サーバーへ再検証する。
    // GitHub Pagesの max-age=600 で古いindex/features.jsが返り続け、
    // 更新が実機に反映されない問題（v37）への対策。未変更なら304で済む。
    fetch(e.request.url, { cache: "no-cache", credentials: "same-origin" })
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
