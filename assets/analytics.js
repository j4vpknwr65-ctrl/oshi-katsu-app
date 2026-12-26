// 匿名の利用状況カウント（推し活管理アプリ GitHub版）
// 送信するのは「イベント名＋日付」のカウンタを+1するリクエストだけ。
// 個人情報・推し名・チェキ写真・端末を特定するIDは一切送信しない。
// 集計先: Abacus (https://abacus.jasoncameron.dev) 無料・登録不要のカウンタAPI。
// 確認用グラフ: stats.html（アプリ内からはリンクしていない管理者用ページ）
(function () {
  "use strict";
  var NS = "oshi-katsu-51f96a87b4c6";
  var API = "https://abacus.jasoncameron.dev/hit/" + NS + "/";

  try {
    // 管理者端末（?admin=1 で開いた端末）と Do Not Track は数えない
    if (localStorage.getItem("oshi-admin-entry")) return;
    if (navigator.doNotTrack === "1" || window.doNotTrack === "1") return;
    // ローカル開発時は数えない（?stats_test=1 のときだけテスト用名前空間で数える）
    var isLocal = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
    var testMode = new URLSearchParams(location.search).get("stats_test") === "1";
    if (isLocal && !testMode) return;
    if (testMode) API = "https://abacus.jasoncameron.dev/hit/" + NS + "-test/";

    var today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit"
    }).format(new Date()); // YYYY-MM-DD (JST)

    function hit(key) {
      try {
        fetch(API + key, { mode: "cors", cache: "no-store", keepalive: true })
          .catch(function () {});
      } catch (e) { /* 集計失敗でアプリを止めない */ }
    }
    // 日別キーと累計キーの両方を+1する
    function count(event) {
      hit(event + "--" + today);
      hit("total--" + event);
    }

    var path = location.pathname;
    var isInvite = /invite\.html$/.test(path);

    if (isInvite) {
      // 招待券ページの表示（セッションごとに1回）
      if (!sessionStorage.getItem("oshi-stats-invite")) {
        sessionStorage.setItem("oshi-stats-invite", "1");
        count("invite-view");
      }
      return;
    }

    // アプリ起動（セッションごとに1回）
    if (!sessionStorage.getItem("oshi-stats-open")) {
      sessionStorage.setItem("oshi-stats-open", "1");
      count("open");
      // 曜日別・時間帯別（日本時間、累計のみ）
      var jst = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Tokyo" }));
      hit("open-wd-" + jst.getDay()); // 0=日曜
      hit("open-h-" + String(jst.getHours()).padStart(2, "0"));
      // 招待券経由の起動
      var from = new URLSearchParams(location.search).get("from");
      if (from === "invite" || /invite\.html/.test(document.referrer || "")) {
        count("invite-open");
      }
    }
    // ユニーク端末数の近似：同じ端末では1日1回だけ数える
    if (localStorage.getItem("oshi-stats-last-day") !== today) {
      localStorage.setItem("oshi-stats-last-day", today);
      count("daily-device");
    }
    // 新規端末（この仕組み導入後に初めて開いた端末）
    if (!localStorage.getItem("oshi-stats-seen")) {
      localStorage.setItem("oshi-stats-seen", today);
      count("new-device");
    }

    // 主要アクション：画面の完了トースト文言を検知して回数だけ数える。
    // 文言そのもの（推し名など）は送信しない。
    var seenToasts = new WeakSet();
    var observer = new MutationObserver(function (mutations) {
      for (var i = 0; i < mutations.length; i++) {
        var nodes = mutations[i].addedNodes;
        for (var j = 0; j < nodes.length; j++) {
          var node = nodes[j];
          if (node.nodeType !== 1 || seenToasts.has(node)) continue;
          var text = (node.textContent || "").trim();
          if (!text || text.length > 60) continue;
          var m = text.match(/^(\d+)件登録しました/);
          if (m) {
            seenToasts.add(node);
            count("cheki-add"); // チェキ・写真の登録（1回の登録操作＝1）
            // 登録枚数（平均算出用。1回あたり最大30枚まで数える）
            var n = Math.min(parseInt(m[1], 10) || 0, 30);
            for (var k = 0; k < n; k++) hit("total--cheki-items");
            // 1端末あたり累計枚数の分布：節目に到達した端末数を数える
            var before = parseInt(localStorage.getItem("oshi-stats-cheki-total") || "0", 10);
            var after = before + (parseInt(m[1], 10) || 0);
            localStorage.setItem("oshi-stats-cheki-total", String(after));
            [1, 5, 10, 30, 50, 100, 300, 1000].forEach(function (mile) {
              if (before < mile && after >= mile) hit("cheki-mile-" + mile);
            });
          } else if (/を登録しました$/.test(text)) {
            seenToasts.add(node);
            count("oshi-add"); // 推しの新規登録
          }
        }
      }
    });
    function startObserve() {
      if (document.body) observer.observe(document.body, { childList: true, subtree: true });
    }
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", startObserve);
    } else {
      startObserve();
    }
  } catch (e) { /* 集計は失敗してもアプリに影響させない */ }
})();
