/* 初回チェックリスト: 推し登録 → チェキ登録 → 予定登録 → バックアップ保存。
   ホーム画面の上部に進捗カードを表示し、全部終わるか閉じたら二度と出さない。
   データは端末内（IndexedDB "oshi-katsu-local" / "store-v1"）を読むだけ。 */
(function () {
  "use strict";
  var LS_DISMISSED = "oshi-checklist-dismissed";
  var LS_BACKUP = "oshi-backup-saved-at";
  // 設定画面の「はじめのチェックリストを再表示」から戻ってきたとき用。
  // 全部完了済みでも一度だけ表示し、閉じたら消す。
  var LS_RESHOW = "oshi-checklist-reshow";
  var card = null;
  var rendering = false;
  var lastSig = null;

  function dismissed() {
    try { return localStorage.getItem(LS_DISMISSED) === "1"; } catch (e) { return true; }
  }
  function reshow() {
    try { return localStorage.getItem(LS_RESHOW) === "1"; } catch (e) { return false; }
  }
  // チェックリストの項目から該当タブへ移動する（ナビの aria-label で引く）。
  function goTab(label) {
    var btn = document.querySelector(
      'nav[aria-label="メインメニュー"] button[aria-label="' + label + '"]');
    if (btn) btn.click();
  }
  function backupSaved() {
    try {
      // アプリ本体が保存成功時に書く記録（共有キャンセル時は書かれない）と、
      // 旧版チェックリストが書いた記録の両方を見る。
      return !!localStorage.getItem(LS_BACKUP) ||
        !!localStorage.getItem("oshi-cheki-backup-meta");
    } catch (e) { return false; }
  }

  // バックアップ保存ボタンを押したら、少し待って進捗を読み直す。
  // 保存できたかどうかはアプリ本体の記録で判定するので、
  // 共有シートをキャンセルした場合は完了扱いにならない。
  document.addEventListener("click", function (e) {
    var t = e.target;
    var btn = t && t.closest ? t.closest("button") : null;
    if (!btn || btn.disabled) return;
    var label = (btn.textContent || "") + " " + (btn.getAttribute("aria-label") || "");
    if (/バックアップを共有して|バックアップファイルをダウンロード/.test(label)) {
      setTimeout(render, 800);
      setTimeout(render, 2500);
    }
  }, true);

  var storeCache = null;
  try {
    var proto = window.IDBObjectStore && IDBObjectStore.prototype;
    if (proto && proto.put && !proto.__oshiOnboardingPutPatched) {
      var origPut = proto.put;
      proto.put = function () {
        if (arguments[1] === "store-v1") { storeCache = null; }
        return origPut.apply(this, arguments);
      };
      proto.__oshiOnboardingPutPatched = true;
    }
  } catch (e) {}
  function loadStore() {
    if (storeCache) return storeCache;
    storeCache = new Promise(function (resolve) {
      try {
        var req = indexedDB.open("oshi-katsu-local");
        req.onupgradeneeded = function () {
          if (!req.result.objectStoreNames.contains("kv")) {
            req.result.createObjectStore("kv");
          }
        };
        req.onerror = function () { resolve(null); };
        req.onsuccess = function () {
          if (!req.result.objectStoreNames.contains("kv")) {
            // ストア欠けは補修側（app.js等）に任せ、ここでは読めない扱いにする
            req.result.close();
            resolve(null);
            return;
          }
          req.result.onversionchange = function () { req.result.close(); };
          try {
            var get = req.result.transaction("kv", "readonly")
              .objectStore("kv").get("store-v1");
            get.onsuccess = function () { resolve(get.result || null); };
            get.onerror = function () { resolve(null); };
          } catch (e) { resolve(null); }
        };
      } catch (e) { resolve(null); }
    });
    return storeCache;
  }

  function onHome() {
    var cur = document.querySelector('nav[aria-label="メインメニュー"] button[aria-current="page"]');
    return !!cur && (cur.getAttribute("aria-label") === "ホーム");
  }

  function el(tag, css, text) {
    var n = document.createElement(tag);
    if (css) n.style.cssText = css;
    if (text != null) n.textContent = text;
    return n;
  }

  function render() {
    if (rendering) return;
    if (dismissed()) { if (card) { card.remove(); card = null; } lastSig = null; return; }
    var main = document.querySelector("main");
    if (!main || !onHome()) {
      if (card && !document.contains(card)) card = null;
      if (card) { card.remove(); card = null; }
      lastSig = null;
      return;
    }
    rendering = true;
    loadStore().then(function (store) {
      rendering = false;
      if (dismissed() || !document.contains(main) || !onHome()) return;
      var steps = [
        { label: "推しを登録する", tab: "推し", done: !!(store && (store.oshi || []).length) },
        { label: "チェキを登録する", tab: "チェキ", done: !!(store && (store.media || []).some(function (m) { return m.kind === "cheki"; })) },
        { label: "予定を登録する", tab: "予定", done: !!(store && (store.plans || []).length) },
        { label: "設定からバックアップを保存する", tab: "設定", done: backupSaved() }
      ];
      var doneCount = steps.filter(function (s) { return s.done; }).length;
      // 進捗が変わっていなければ描き直さない。描き直すたびに
      // MutationObserver が反応して無限に再描画し続け、
      // 「閉じる」ボタンのフォーカスも消えてしまうため。
      var sig = steps.map(function (s) { return s.done ? "1" : "0"; }).join("") +
        (reshow() ? "r" : "");
      if (sig === lastSig && card && document.contains(card) &&
          main.firstChild === card) {
        return;
      }
      lastSig = sig;
      if (doneCount === steps.length && !reshow()) {
        try { localStorage.setItem(LS_DISMISSED, "1"); } catch (e) {}
        if (card) { card.remove(); card = null; }
        lastSig = null;
        return;
      }
      if (!card || !document.contains(card)) {
        card = el("section",
          "margin-top:16px;border-radius:24px;background:var(--surface);padding:16px;" +
          "box-shadow:0 1px 3px rgba(58,36,56,.08);border:2px solid var(--border)");
        card.setAttribute("aria-label", "はじめのチェックリスト");
        card.id = "oshi-checklist";
      }
      card.innerHTML = "";
      var head = el("div", "display:flex;align-items:center;justify-content:space-between;gap:8px");
      head.appendChild(el("h2", "font-size:15px;font-weight:900;margin:0",
        "はじめのチェックリスト（" + doneCount + "／" + steps.length + "）"));
      var close = el("button",
        "border:0;cursor:pointer;background:var(--surface-alt);color:var(--dim);" +
        "border-radius:999px;padding:5px 12px;font-weight:800;font-size:12px", "閉じる");
      close.type = "button";
      close.setAttribute("aria-label", "チェックリストを閉じる");
      close.addEventListener("click", function () {
        try {
          localStorage.setItem(LS_DISMISSED, "1");
          localStorage.removeItem(LS_RESHOW);
        } catch (e) {}
        if (card) { card.remove(); card = null; }
        lastSig = null;
      });
      head.appendChild(close);
      card.appendChild(head);
      var list = el("ul", "list-style:none;margin:10px 0 0;padding:0;display:grid;gap:7px");
      steps.forEach(function (s) {
        var li = el("li", "list-style:none");
        // 項目全体をボタンにして、タップで該当タブへ移動できるようにする。
        var item = el("button",
          "display:flex;align-items:center;gap:9px;width:100%;min-height:44px;" +
          "border:0;cursor:pointer;background:transparent;text-align:left;" +
          "padding:4px 2px;font-size:14px;font-weight:800;" +
          (s.done ? "color:var(--dim)" : "color:var(--text)"));
        item.type = "button";
        item.setAttribute("aria-label",
          s.label + (s.done ? "（完了済み）" : "") + "：" + s.tab + "画面へ移動");
        item.appendChild(el("span",
          "flex:none;width:22px;height:22px;border-radius:50%;display:flex;align-items:center;" +
          "justify-content:center;font-size:13px;color:#fff;background:" +
          (s.done ? "var(--accent)" : "var(--border)"), s.done ? "✓" : ""));
        var text = el("span",
          "flex:1" + (s.done ? ";text-decoration:line-through" : ""), s.label);
        item.appendChild(text);
        item.appendChild(el("span",
          "flex:none;font-size:16px;font-weight:900;color:var(--dim)", "›"));
        item.addEventListener("click", function () { goTab(s.tab); });
        li.appendChild(item);
        list.appendChild(li);
      });
      card.appendChild(list);
      card.appendChild(el("p",
        "margin:10px 0 0;font-size:12px;font-weight:700;line-height:1.7;color:var(--dim)",
        "データはこの端末の中だけに保存されます。チェキを登録したら、設定画面からバックアップを保存しておくと安心です。"));
      if (main.firstChild !== card) main.insertBefore(card, main.firstChild);
    }).catch(function () { rendering = false; });
  }

  var timer = null;
  var observer = new MutationObserver(function () {
    if (timer) return;
    timer = setTimeout(function () { timer = null; render(); }, 250);
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", render);
  } else {
    render();
  }
})();
