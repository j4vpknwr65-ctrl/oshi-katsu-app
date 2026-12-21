/* 初回チェックリスト: 推し登録 → チェキ登録 → 予定登録 → バックアップ保存。
   ホーム画面の上部に進捗カードを表示し、全部終わるか閉じたら二度と出さない。
   データは端末内（IndexedDB "oshi-katsu-local" / "store-v1"）を読むだけ。 */
(function () {
  "use strict";
  var LS_DISMISSED = "oshi-checklist-dismissed";
  var LS_BACKUP = "oshi-backup-saved-at";
  var card = null;
  var rendering = false;

  function dismissed() {
    try { return localStorage.getItem(LS_DISMISSED) === "1"; } catch (e) { return true; }
  }
  function backupSaved() {
    try { return !!localStorage.getItem(LS_BACKUP); } catch (e) { return false; }
  }

  // バックアップ保存ボタンを押したら記録する（共有／ダウンロード両対応）
  document.addEventListener("click", function (e) {
    var t = e.target;
    var btn = t && t.closest ? t.closest("button") : null;
    if (!btn) return;
    var label = (btn.textContent || "") + " " + (btn.getAttribute("aria-label") || "");
    if (/バックアップを共有して|バックアップファイルをダウンロード/.test(label)) {
      try { localStorage.setItem(LS_BACKUP, new Date().toISOString()); } catch (err) {}
      setTimeout(render, 600);
    }
  }, true);

  function loadStore() {
    return new Promise(function (resolve) {
      try {
        var req = indexedDB.open("oshi-katsu-local", 1);
        req.onupgradeneeded = function () { req.result.createObjectStore("kv"); };
        req.onerror = function () { resolve(null); };
        req.onsuccess = function () {
          try {
            var get = req.result.transaction("kv", "readonly")
              .objectStore("kv").get("store-v1");
            get.onsuccess = function () { resolve(get.result || null); };
            get.onerror = function () { resolve(null); };
          } catch (e) { resolve(null); }
        };
      } catch (e) { resolve(null); }
    });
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
    if (dismissed()) { if (card) { card.remove(); card = null; } return; }
    var main = document.querySelector("main");
    if (!main || !onHome()) {
      if (card && !document.contains(card)) card = null;
      if (card) { card.remove(); card = null; }
      return;
    }
    rendering = true;
    loadStore().then(function (store) {
      rendering = false;
      if (dismissed() || !document.contains(main) || !onHome()) return;
      var steps = [
        { label: "推しを登録する", done: !!(store && (store.oshi || []).length) },
        { label: "チェキを登録する", done: !!(store && (store.media || []).some(function (m) { return m.kind === "cheki"; })) },
        { label: "予定を登録する", done: !!(store && (store.plans || []).length) },
        { label: "設定からバックアップを保存する", done: backupSaved() }
      ];
      var doneCount = steps.filter(function (s) { return s.done; }).length;
      if (doneCount === steps.length) {
        try { localStorage.setItem(LS_DISMISSED, "1"); } catch (e) {}
        if (card) { card.remove(); card = null; }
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
        try { localStorage.setItem(LS_DISMISSED, "1"); } catch (e) {}
        if (card) { card.remove(); card = null; }
      });
      head.appendChild(close);
      card.appendChild(head);
      var list = el("ul", "list-style:none;margin:10px 0 0;padding:0;display:grid;gap:7px");
      steps.forEach(function (s) {
        var li = el("li",
          "display:flex;align-items:center;gap:9px;font-size:14px;font-weight:800;" +
          (s.done ? "color:var(--dim);text-decoration:line-through" : "color:var(--text)"));
        li.appendChild(el("span",
          "flex:none;width:22px;height:22px;border-radius:50%;display:flex;align-items:center;" +
          "justify-content:center;font-size:13px;color:#fff;background:" +
          (s.done ? "var(--accent)" : "var(--border)"), s.done ? "✓" : ""));
        li.appendChild(document.createTextNode(s.label));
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
