/* アプリ側UX改善のオーバーレイ。
   本体（assets/app.js）は編集せず、DOM操作とCSS注入だけで以下を行う。
   - ホーム画面追加バナー（初回のみ・ホーム画面起動時は出さない）
   - バックアップ欄の整理（見出し変更／おすすめ表示／その他の方法の折りたたみ）
   - 設定最下部にチェックリスト再表示・バージョン・不具合報告の導線
   - チェキ登録フォームの詳細項目の折りたたみ
   - コントラスト・最小文字サイズ・タップ領域の底上げ
   - 入力途中モーダルの×確認／エラートーストの保持表示
   - 「記念日の通知」文言を実態（アプリ内表示）に合わせる
   - ガチャ／おみくじの連打で複数回分引かれるのを防ぐ（2秒ロック）
   - 別タブでデータが更新されたら再読み込みを促す（後勝ち上書き防止）
   - LINE／X／TikTok等のアプリ内ブラウザで開いたら警告する
   - 読み込みに失敗して固まったら案内を出す
   - 横向きチェキ・写真・動画を横枠で大きく表示する（一覧は2カラム分、
     詳細・プレビューは枠を横長に広げる。登録済みデータにも効く表示側修正）
   Reactが管理するノードは移動しない（隠す・付け足すだけ）ことで、
   再描画や画面遷移で壊れないようにしている。
   MutationObserver は差分チェック付きで、同じ状態では何も書かない。 */
(function () {
  "use strict";

  var VERSION = "2026.12.29";
  var LS_BANNER_DISMISSED = "oshi-homescreen-banner-dismissed";
  var LS_CHECKLIST_DISMISSED = "oshi-checklist-dismissed";
  var LS_CHECKLIST_RESHOW = "oshi-checklist-reshow";

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function lsRemove(k) { try { localStorage.removeItem(k); } catch (e) {} }

  function el(tag, css, text) {
    var n = document.createElement(tag);
    if (css) n.style.cssText = css;
    if (text != null) n.textContent = text;
    return n;
  }
  function currentTab() {
    var cur = document.querySelector(
      'nav[aria-label="メインメニュー"] button[aria-current="page"]');
    return cur ? cur.getAttribute("aria-label") : null;
  }
  function goTab(label) {
    var btn = document.querySelector(
      'nav[aria-label="メインメニュー"] button[aria-label="' + label + '"]');
    if (btn) btn.click();
  }

  /* ---------- 6. コントラスト・文字サイズ・タップ領域 ---------- */
  function injectCss() {
    if (document.getElementById("ux-fixes-css")) return;
    var style = document.createElement("style");
    style.id = "ux-fixes-css";
    style.textContent = [
      // 補助文字色を濃く（--dim: #9a7b8f→#7d5a70 で白地比 約3.6→5.7、
      // --accent-deep: #e0336f→#c2185b で約4.2→5.7）。
      ":root{--dim:#7d5a70;--accent-deep:#c2185b}",
      // 8〜11px の文字を 12px 以上に。
      ".text-\\[8px\\],.text-\\[9px\\],.text-\\[10px\\],.text-\\[11px\\]" +
        "{font-size:12px!important;line-height:1.45}",
      // 主要ボタンのタップ領域 44px 以上（スイッチは形が崩れるので除く）。
      'main button:not([role="switch"]),[role="dialog"] button:not([role="switch"])' +
        "{min-height:44px}",
      'button[aria-label="閉じる"]{min-width:44px;min-height:44px}',
      'nav[aria-label="メインメニュー"] button{min-height:52px}',
      "main summary{min-height:44px;display:flex;align-items:center;cursor:pointer}",
      'main input:not([type="checkbox"]):not([type="radio"]):not([type="file"]),' +
        "main select,main textarea{min-height:44px}",
      "button:focus-visible,a:focus-visible,input:focus-visible," +
        "select:focus-visible,textarea:focus-visible,summary:focus-visible" +
        "{outline:3px solid var(--accent-deep);outline-offset:2px}"
    ].join("\n");
    document.head.appendChild(style);
  }

  /* ---------- 2. ホーム画面追加バナー ---------- */
  var installPromptEvent = null;
  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    installPromptEvent = e;
    schedule();
  });

  function isStandalone() {
    try {
      return (window.matchMedia &&
        window.matchMedia("(display-mode: standalone)").matches) ||
        window.navigator.standalone === true;
    } catch (e) { return false; }
  }
  function platform() {
    var ua = navigator.userAgent || "";
    if (/iPhone|iPad|iPod/.test(ua) ||
        (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
    if (/Android/.test(ua)) return "android";
    return null;
  }

  function renderBanner() {
    var existing = document.getElementById("ux-homescreen-banner");
    var main = document.querySelector("main");
    var show = !!main && currentTab() === "ホーム" &&
      !isStandalone() && !!platform() &&
      lsGet(LS_BANNER_DISMISSED) !== "1";
    if (!show) {
      if (existing) existing.remove();
      return;
    }
    if (existing && main.contains(existing)) {
      // チェックリストの下に置く（順序が合っていれば何もしない）。
      var card = document.getElementById("oshi-checklist");
      if (card && card.parentNode === main &&
          (existing.compareDocumentPosition(card) &
            Node.DOCUMENT_POSITION_FOLLOWING)) {
        main.insertBefore(existing, card.nextSibling);
      }
      return;
    }
    if (existing) existing.remove();

    var banner = el("section",
      "margin-top:16px;border-radius:24px;background:var(--surface);padding:16px;" +
      "box-shadow:0 1px 3px rgba(58,36,56,.08);border:2px solid var(--border)");
    banner.id = "ux-homescreen-banner";
    banner.setAttribute("aria-label", "ホーム画面への追加の案内");
    var head = el("div",
      "display:flex;align-items:center;justify-content:space-between;gap:8px");
    head.appendChild(el("h2", "font-size:15px;font-weight:900;margin:0",
      "ホーム画面に追加すると便利です"));
    var close = el("button",
      "border:0;cursor:pointer;background:var(--surface-alt);color:var(--dim);" +
      "border-radius:999px;padding:5px 12px;font-weight:800;font-size:12px;" +
      "min-height:44px", "閉じる");
    close.type = "button";
    close.setAttribute("aria-label", "ホーム画面追加の案内を閉じる");
    close.addEventListener("click", function () {
      lsSet(LS_BANNER_DISMISSED, "1");
      banner.remove();
    });
    head.appendChild(close);
    banner.appendChild(head);
    var steps = platform() === "ios"
      ? "Safariの共有ボタン（□に↑のマーク）をタップして、「ホーム画面に追加」を選ぶと、アプリのように開けます。データも消えにくくなります。"
      : "Chromeのメニュー（右上の「︙」）から「ホーム画面に追加」を選ぶと、アプリのように開けます。データも消えにくくなります。";
    banner.appendChild(el("p",
      "margin:8px 0 0;font-size:13px;font-weight:700;line-height:1.7;color:var(--dim)",
      steps));
    if (installPromptEvent) {
      var add = el("button",
        "margin-top:10px;width:100%;border:0;cursor:pointer;border-radius:999px;" +
        "background:var(--accent);color:#fff;padding:10px;font-weight:800;" +
        "font-size:14px;min-height:44px", "ホーム画面に追加する");
      add.type = "button";
      add.addEventListener("click", function () {
        var ev = installPromptEvent;
        installPromptEvent = null;
        if (!ev) return;
        ev.prompt();
        if (ev.userChoice) {
          ev.userChoice.then(function (choice) {
            if (choice && choice.outcome === "accepted") {
              lsSet(LS_BANNER_DISMISSED, "1");
              banner.remove();
            }
          }).catch(function () {});
        }
      });
      banner.appendChild(add);
    }
    var checklist = document.getElementById("oshi-checklist");
    if (checklist && checklist.parentNode === main) {
      main.insertBefore(banner, checklist.nextSibling);
    } else {
      main.insertBefore(banner, main.firstChild);
    }
  }

  /* ---------- 3. バックアップ欄の整理 ---------- */
  function renderBackup() {
    var section = document.querySelector(
      'section[aria-label="チェキのバックアップ"],' +
      'section[aria-label="データのバックアップ"]');
    if (!section) return;
    if (section.getAttribute("aria-label") !== "データのバックアップ") {
      section.setAttribute("aria-label", "データのバックアップ");
    }
    var h2 = section.querySelector("h2");
    if (h2 && h2.textContent !== "データのバックアップ") {
      h2.textContent = "データのバックアップ";
    }
    var share = section.querySelector(
      'button[aria-label="バックアップを共有してクラウドや端末に保存する"]');
    var download = section.querySelector(
      'button[aria-label="バックアップファイルをダウンロードする"]');
    var restore = section.querySelector(
      'button[aria-label="バックアップファイルから復元する"]');
    if (!share || !download || !restore) return;

    // 推奨ボタンに「おすすめ」表示を付ける。
    if (!share.querySelector("[data-ux-badge]")) {
      var badge = el("span",
        "flex:none;background:#fff;color:var(--accent-deep);border-radius:999px;" +
        "padding:1px 8px;font-size:12px;font-weight:900", "おすすめ");
      badge.setAttribute("data-ux-badge", "1");
      share.appendChild(badge);
    }
    var wrap = share.parentNode;
    if (!wrap) return;

    var open = section.dataset.uxBackupOpen === "1";
    var toggle = wrap.querySelector("[data-ux-backup-toggle]");
    if (!toggle) {
      toggle = el("button",
        "border:0;cursor:pointer;background:transparent;color:var(--accent-deep);" +
        "font-weight:800;font-size:13px;padding:6px;min-height:44px;width:100%");
      toggle.type = "button";
      toggle.setAttribute("data-ux-backup-toggle", "1");
      toggle.addEventListener("click", function () {
        section.dataset.uxBackupOpen =
          section.dataset.uxBackupOpen === "1" ? "" : "1";
        schedule();
      });
      wrap.insertBefore(toggle, download);
    }
    var label = open
      ? "その他の方法を隠す"
      : "その他の方法（ファイルに保存・ファイルから復元）";
    if (toggle.textContent !== label) toggle.textContent = label;
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
    // ボタン自体は移動せず、表示・非表示だけ切り替える
    // （React管理ノードを動かすと画面遷移時の後始末で壊れるおそれがあるため）。
    var display = open ? "" : "none";
    if (download.style.display !== display) download.style.display = display;
    if (restore.style.display !== display) restore.style.display = display;
  }

  /* ---------- 設定画面のホーム画面設定ボタン ---------- */
  function homeScreenMode() {
    if (isStandalone()) return "standalone";
    if (installPromptEvent) return "prompt";
    return platform() || "other";
  }
  function renderHomeScreenSetting() {
    if (currentTab() !== "設定") return;
    var main = document.querySelector("main");
    if (!main) return;
    var h1 = null;
    var h1s = main.querySelectorAll("h1");
    for (var i = 0; i < h1s.length; i++) {
      if (h1s[i].textContent.trim() === "設定") { h1 = h1s[i]; break; }
    }
    if (!h1 || !h1.parentNode) return;
    var container = h1.parentNode;
    var mode = homeScreenMode();
    var existing = document.getElementById("ux-homescreen-setting");
    if (existing && existing.parentNode === container &&
        existing.dataset.mode === mode) return;
    if (existing) existing.remove();

    var section = el("section",
      "margin-top:16px;border-radius:24px;background:var(--surface);padding:16px;" +
      "box-shadow:0 1px 3px rgba(58,36,56,.08)");
    section.id = "ux-homescreen-setting";
    section.dataset.mode = mode;
    section.setAttribute("aria-label", "ホーム画面への設定");
    section.appendChild(el("h2",
      "font-size:16px;font-weight:900;margin:0", "ホーム画面への設定"));
    section.appendChild(el("p",
      "margin:8px 0 0;font-size:13px;font-weight:700;line-height:1.7;color:var(--dim)",
      "ホーム画面にアイコンを置くと、アプリのようにすぐ開けます。"));

    var button = el("button",
      "margin-top:12px;width:100%;border:0;cursor:pointer;border-radius:999px;" +
      "background:var(--accent);color:#fff;padding:10px;font-weight:800;" +
      "font-size:14px;min-height:44px",
      mode === "standalone" ? "ホーム画面に設定済みです" : "ホーム画面に設定する");
    button.type = "button";
    button.setAttribute("aria-expanded", mode === "standalone" ? "true" : "false");
    section.appendChild(button);

    var guide = el("div",
      "display:" + (mode === "standalone" ? "block" : "none") +
      ";margin-top:12px;border-radius:16px;background:var(--surface-alt);" +
      "padding:12px;font-size:13px;font-weight:700;line-height:1.8;color:var(--dim)");
    guide.setAttribute("role", "status");
    var lines;
    if (mode === "standalone") {
      lines = [
        "今はホーム画面のアイコンから開いています。設定は完了しています。",
        "今あるアイコンは消さないでください。消すと、このアイコン側のデータが見えなくなることがあります。"
      ];
    } else if (mode === "prompt") {
      lines = [
        "ボタンを押すと、ホーム画面への追加を確認する画面が出ます。",
        "「インストール」または「追加」を選んでください。"
      ];
    } else if (mode === "ios") {
      lines = [
        "iPhoneでは、アプリから直接ホーム画面へ追加できません。次の手順で追加してください。",
        "1. Safari下部の共有ボタン（□に↑のマーク）をタップ",
        "2. メニューを下へスクロールして「ホーム画面に追加」をタップ",
        "3. 右上の「追加」をタップ"
      ];
    } else if (mode === "android") {
      lines = [
        "1. Chrome右上のメニュー（︙）をタップ",
        "2. 「ホーム画面に追加」または「アプリをインストール」をタップ",
        "3. 「追加」または「インストール」をタップ"
      ];
    } else {
      lines = [
        "お使いのブラウザのメニューから「ホーム画面に追加」または「アプリをインストール」を選んでください。"
      ];
    }
    lines.push(
      "データは端末・ブラウザ・アイコンごとに分かれて保存されます。" +
      "新しいアイコン側でチェキが見えない場合は、元のアイコンを消さずに、" +
      "元の側でバックアップを保存して、新しい側で復元してください。");
    lines.forEach(function (line) {
      guide.appendChild(el("p", "margin:0", line));
    });
    section.appendChild(guide);

    button.addEventListener("click", function () {
      if (mode === "prompt" && installPromptEvent) {
        var ev = installPromptEvent;
        installPromptEvent = null;
        guide.style.display = "block";
        button.setAttribute("aria-expanded", "true");
        try { ev.prompt(); } catch (e) {}
        if (ev.userChoice) {
          ev.userChoice.then(function (choice) {
            if (choice && choice.outcome === "accepted") {
              button.textContent = "ホーム画面に設定しました";
            }
          }).catch(function () {});
        }
        return;
      }
      var open = guide.style.display !== "none";
      guide.style.display = open ? "none" : "block";
      button.setAttribute("aria-expanded", open ? "false" : "true");
    });

    var extra = document.getElementById("ux-settings-extra");
    if (extra && extra.parentNode === container) {
      container.insertBefore(section, extra);
    } else {
      container.appendChild(section);
    }
  }

  /* ---------- 1(後半)・4. 設定最下部の追加欄 ---------- */
  function renderSettingsExtra() {
    if (currentTab() !== "設定") return;
    var main = document.querySelector("main");
    if (!main) return;
    var h1 = null;
    var h1s = main.querySelectorAll("h1");
    for (var i = 0; i < h1s.length; i++) {
      if (h1s[i].textContent.trim() === "設定") { h1 = h1s[i]; break; }
    }
    if (!h1 || !h1.parentNode) return;
    var container = h1.parentNode;

    var existing = document.getElementById("ux-settings-extra");
    if (existing) {
      if (existing.parentNode === container &&
          container.lastElementChild !== existing) {
        container.appendChild(existing);
      }
      return;
    }

    var section = el("section",
      "margin-top:16px;border-radius:24px;background:var(--surface);padding:16px;" +
      "box-shadow:0 1px 3px rgba(58,36,56,.08)");
    section.id = "ux-settings-extra";
    section.setAttribute("aria-label", "その他");
    section.appendChild(el("h2",
      "font-size:16px;font-weight:900;margin:0", "その他"));

    var reshow = el("button",
      "margin-top:12px;width:100%;border:0;cursor:pointer;border-radius:999px;" +
      "background:var(--surface-alt);color:var(--accent-deep);padding:10px;" +
      "font-weight:800;font-size:14px;min-height:44px",
      "はじめのチェックリストを再表示");
    reshow.type = "button";
    reshow.addEventListener("click", function () {
      lsRemove(LS_CHECKLIST_DISMISSED);
      lsSet(LS_CHECKLIST_RESHOW, "1");
      goTab("ホーム");
    });
    section.appendChild(reshow);

    var report = el("button",
      "margin-top:8px;width:100%;border:0;cursor:pointer;border-radius:999px;" +
      "background:var(--surface-alt);color:var(--accent-deep);padding:10px;" +
      "font-weight:800;font-size:14px;min-height:44px",
      "不具合を報告する");
    report.type = "button";
    report.setAttribute("aria-expanded", "false");
    var guide = el("p",
      "display:none;margin:10px 0 0;font-size:13px;font-weight:700;" +
      "line-height:1.7;color:var(--dim)",
      "不具合を見つけたら、招待してくれた方へ、画面のスクリーンショットと" +
      "バージョン（" + VERSION + " ベータ）を添えて送ってください。" +
      "どんな操作をしたときに起きたかも書くと、直しやすくなります。");
    report.addEventListener("click", function () {
      var open = guide.style.display !== "none";
      guide.style.display = open ? "none" : "block";
      report.setAttribute("aria-expanded", open ? "false" : "true");
    });
    section.appendChild(report);
    section.appendChild(guide);

    section.appendChild(el("p",
      "margin:14px 0 0;font-size:12px;font-weight:700;color:var(--dim);" +
      "text-align:center",
      "バージョン " + VERSION + "（ベータ版）"));
    container.appendChild(section);
  }

  /* ---------- 5. チェキ登録フォームの詳細折りたたみ ---------- */
  var ADVANCED_MARKERS = [
    "自動トリミング", "色をキレイにする", "の予定から選ぶ",
    "イベント名（任意）", "会場（任意）", "メモ（任意）"
  ];
  function isAdvancedBlock(block) {
    var text = block.textContent || "";
    for (var i = 0; i < ADVANCED_MARKERS.length; i++) {
      if (text.indexOf(ADVANCED_MARKERS[i]) !== -1) return true;
    }
    return false;
  }
  function chekiFormNeedsOpen(container) {
    // 既に入力・変更されている項目があるときは最初から開いておく
    // （入れた内容が隠れて見えない、を防ぐ）。
    var inputs = container.querySelectorAll("input, textarea");
    for (var i = 0; i < inputs.length; i++) {
      var t = inputs[i].type;
      if (t === "file" || t === "date" || t === "checkbox") continue;
      if (inputs[i].value) return true;
    }
    var switches = container.querySelectorAll('[role="switch"]');
    for (var j = 0; j < switches.length; j++) {
      if (switches[j].getAttribute("aria-checked") === "false") return true;
    }
    var styles = container.querySelectorAll(
      'button[aria-label^="補正スタイルを"]');
    for (var k = 0; k < styles.length; k++) {
      var label = styles[k].getAttribute("aria-label") || "";
      if (label.indexOf("ナチュラル") === -1 &&
          (styles[k].className || "").indexOf("bg-[var(--accent)]") !== -1) {
        return true;
      }
    }
    return false;
  }
  function renderChekiFold() {
    var headings = document.querySelectorAll("h2");
    var sheet = null;
    for (var i = 0; i < headings.length; i++) {
      if (headings[i].textContent.trim() === "チェキ・写真・動画を登録") {
        sheet = headings[i].parentNode && headings[i].parentNode.parentNode;
        break;
      }
    }
    if (!sheet) return;
    var container = null;
    for (var c = 0; c < sheet.children.length; c++) {
      if ((sheet.children[c].className || "").indexOf("space-y-4") !== -1) {
        container = sheet.children[c];
        break;
      }
    }
    if (!container) return;

    if (!container.dataset.uxFold) {
      container.dataset.uxFold = chekiFormNeedsOpen(container) ? "open" : "closed";
    }
    var open = container.dataset.uxFold === "open";

    var blocks = [];
    var firstAdvanced = null;
    for (var b = 0; b < container.children.length; b++) {
      var block = container.children[b];
      if (block.hasAttribute("data-ux-fold-toggle")) continue;
      if (isAdvancedBlock(block)) {
        blocks.push(block);
        if (!firstAdvanced) firstAdvanced = block;
      }
    }
    if (!blocks.length) return;

    var toggle = container.querySelector("[data-ux-fold-toggle]");
    if (!toggle) {
      toggle = el("button",
        "width:100%;border:2px solid var(--border);cursor:pointer;" +
        "background:var(--surface);color:var(--accent-deep);border-radius:16px;" +
        "padding:10px;font-weight:800;font-size:13px;min-height:44px");
      toggle.type = "button";
      toggle.setAttribute("data-ux-fold-toggle", "1");
      toggle.addEventListener("click", function () {
        container.dataset.uxFold =
          container.dataset.uxFold === "open" ? "closed" : "open";
        schedule();
      });
      container.insertBefore(toggle, firstAdvanced);
    }
    var label = open
      ? "詳細設定を隠す"
      : "詳細設定を表示する（自動トリミング・色補正・イベント名など）";
    if (toggle.textContent !== label) toggle.textContent = label;
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
    var display = open ? "" : "none";
    blocks.forEach(function (block) {
      if (block.style.display !== display) block.style.display = display;
    });
  }

  /* ---------- 10. 記念日の通知 → アプリ内表示の文言 ---------- */
  var TEXT_REPLACEMENTS = {
    "記念日の通知": "記念日のお知らせ表示",
    "通知タイミング": "お知らせタイミング",
    "通知時間": "表示する時間"
  };
  var NOTE_OLD = "設定した通知時間以降にホームへ「記念日のお知らせ」として表示されます";
  var NOTE_NEW = "設定した時間以降にアプリを開くと、ホームに「記念日のお知らせ」として表示されます（プッシュ通知はされません）";
  function renderAnniversaryText() {
    // 推し編集フォーム内だけにある文言なので、無ければすぐ終わる。
    if (!document.querySelector('button[aria-label="記念日の通知"],' +
        'button[aria-label="記念日のお知らせ表示"],' +
        '#notify-timing, #notify-time')) return;
    var walker = document.createTreeWalker(
      document.body, NodeFilter.SHOW_TEXT, null);
    var node;
    while ((node = walker.nextNode())) {
      var text = node.nodeValue;
      if (!text) continue;
      var trimmed = text.trim();
      if (Object.prototype.hasOwnProperty.call(TEXT_REPLACEMENTS, trimmed)) {
        node.nodeValue = text.replace(trimmed, TEXT_REPLACEMENTS[trimmed]);
      } else if (text.indexOf(NOTE_OLD) !== -1) {
        node.nodeValue = text.replace(NOTE_OLD, NOTE_NEW)
          .replace("通知タイミング", "お知らせタイミング");
      }
    }
    var ariaMap = {
      "記念日の通知": "記念日のお知らせ表示",
      "通知タイミング": "お知らせタイミング",
      "通知時間": "表示する時間"
    };
    Object.keys(ariaMap).forEach(function (from) {
      var nodes = document.querySelectorAll('[aria-label="' + from + '"]');
      for (var i = 0; i < nodes.length; i++) {
        nodes[i].setAttribute("aria-label", ariaMap[from]);
      }
    });
  }

  /* ---------- 7. エラートーストの保持 ---------- */
  var ERROR_RE = /失敗|エラー|できませんでした|中止しました|大きすぎます|ではありません|読み取れませんでした|Unexpected|JSON/;
  var keptToastText = null;
  function renderKeptToast() {
    var toasts = document.querySelectorAll('div[role="status"]');
    for (var i = 0; i < toasts.length; i++) {
      var t = toasts[i];
      if (t.id === "ux-kept-toast") continue;
      if ((t.className || "").indexOf("fixed") === -1) continue;
      var text = (t.textContent || "").trim();
      if (!text || !ERROR_RE.test(text)) continue;
      if (text === keptToastText &&
          document.getElementById("ux-kept-toast")) continue;
      keptToastText = text;
      var old = document.getElementById("ux-kept-toast");
      if (old) old.remove();
      var box = el("div",
        "position:fixed;left:16px;right:16px;bottom:112px;z-index:65;" +
        "margin:0 auto;max-width:560px;background:var(--text);color:var(--bg);" +
        "border-radius:20px;padding:12px 14px;display:flex;gap:10px;" +
        "align-items:flex-start;box-shadow:0 8px 24px rgba(58,36,56,.3)");
      box.id = "ux-kept-toast";
      box.setAttribute("role", "alert");
      box.appendChild(el("p",
        "flex:1;margin:0;font-size:13px;font-weight:700;line-height:1.6", text));
      var close = el("button",
        "flex:none;border:0;cursor:pointer;background:rgba(255,255,255,.18);" +
        "color:var(--bg);border-radius:999px;padding:6px 12px;font-weight:800;" +
        "font-size:12px;min-height:44px", "閉じる");
      close.type = "button";
      close.setAttribute("aria-label", "エラーのお知らせを閉じる");
      close.addEventListener("click", function () {
        keptToastText = null;
        box.remove();
      });
      box.appendChild(close);
      document.body.appendChild(box);
    }
  }

  /* ---------- 7. 入力途中モーダルの×確認 ---------- */
  var dirtyOverlays = typeof WeakSet !== "undefined" ? new WeakSet() : null;
  function overlayOf(node) {
    var n = node;
    while (n && n !== document.body) {
      if (n.classList && n.classList.contains("fixed") &&
          n.classList.contains("inset-0")) return n;
      n = n.parentNode;
    }
    return null;
  }
  function markDirty(target) {
    if (!dirtyOverlays || !target || !target.closest) return;
    if (target.closest("[data-ux-fold-toggle],[data-ux-backup-toggle]")) return;
    var overlay = overlayOf(target);
    if (overlay) dirtyOverlays.add(overlay);
  }
  document.addEventListener("input", function (e) { markDirty(e.target); }, true);
  document.addEventListener("change", function (e) { markDirty(e.target); }, true);
  document.addEventListener("click", function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var btn = t.closest("button");
    if (!btn) return;
    // スイッチ・選択ボタンの切り替えも「入力の変更」として数える。
    if (btn.getAttribute("role") === "switch" ||
        btn.hasAttribute("aria-pressed")) {
      markDirty(btn);
      return;
    }
    if (btn.getAttribute("aria-label") !== "閉じる") return;
    var overlay = overlayOf(btn);
    if (!overlay || !dirtyOverlays || !dirtyOverlays.has(overlay)) return;
    var ok = window.confirm(
      "入力途中の内容があります。閉じると、入力した内容は保存されません。" +
      "閉じてもいいですか？");
    if (!ok) {
      e.preventDefault();
      e.stopPropagation();
    } else {
      dirtyOverlays.delete(overlay);
    }
  }, true);

  /* ---------- 8. ガチャ／おみくじの連打ロック ---------- */
  // 同じタイミングで複数回タップされると、画面が切り替わる前に
  // 抽選が複数回走ってポイントが複数回分引かれてしまうため、
  // 抽選ボタンの連続クリックを2秒間だけ無効にする。
  // 演出を見て結果を閉じてから回す通常の操作は2秒以上空く。
  var PULL_RE = /^(50ptで1回|500ptで10連|無料で1回回す|ベータ版特典で無料で回す|ベータ版特典で引き直す|おみくじを引く)/;
  var lastPullAt = 0;
  document.addEventListener("click", function (e) {
    var t = e.target;
    var btn = t && t.closest ? t.closest("button") : null;
    if (!btn || btn.disabled) return;
    var label = (btn.textContent || "").trim();
    if (!PULL_RE.test(label)) return;
    var now = Date.now();
    if (now - lastPullAt < 2000) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    lastPullAt = now;
  }, true);

  /* ---------- 9. 別タブ更新の警告（後勝ち上書き防止） ---------- */
  // データは画面ごとにメモリへ読み込んで丸ごと保存するため、
  // 2つのタブで同時に使うと後から保存した方で上書きされてしまう。
  // 保存（IndexedDBへの書き込み）を検知して他タブへ知らせ、
  // 受け取ったタブでは再読み込みを促す。
  var LS_STORE_UPDATED = "oshi-store-updated-at";
  var dismissedSignal = null;
  try {
    var idbProto = window.IDBObjectStore && IDBObjectStore.prototype;
    if (idbProto && idbProto.put && !idbProto.__oshiPutPatched) {
      var origPut = idbProto.put;
      idbProto.put = function () {
        var req = origPut.apply(this, arguments);
        try {
          if (arguments[1] === "store-v1") {
            localStorage.setItem(LS_STORE_UPDATED,
              Date.now() + ":" + Math.random().toString(36).slice(2));
          }
        } catch (e) {}
        return req;
      };
      idbProto.__oshiPutPatched = true;
    }
  } catch (e) {}
  window.addEventListener("storage", function (e) {
    if (e.key !== LS_STORE_UPDATED || !e.newValue) return;
    if (e.newValue === dismissedSignal) return;
    showTabWarning(e.newValue);
  });
  function showTabWarning(signal) {
    var old = document.getElementById("ux-tab-warning");
    if (old) old.remove();
    var box = el("div",
      "position:fixed;left:16px;right:16px;top:calc(env(safe-area-inset-top,0px) + 12px);" +
      "z-index:80;margin:0 auto;max-width:560px;background:#fffbeb;color:#92400e;" +
      "border:2px solid #f59e0b;border-radius:20px;padding:12px 14px;" +
      "box-shadow:0 8px 24px rgba(58,36,56,.25)");
    box.id = "ux-tab-warning";
    box.setAttribute("role", "alert");
    box.appendChild(el("p",
      "margin:0;font-size:13px;font-weight:800;line-height:1.7",
      "別のタブ／画面でデータが更新されました。この画面のまま登録すると、" +
      "そちらの更新が上書きされてしまうことがあります。再読み込みしてください。"));
    var row = el("div", "display:flex;gap:8px;margin-top:10px");
    var reload = el("button",
      "flex:1;border:0;cursor:pointer;border-radius:999px;background:var(--accent);" +
      "color:#fff;padding:10px;font-weight:800;font-size:14px;min-height:44px",
      "再読み込みする");
    reload.type = "button";
    reload.addEventListener("click", function () { location.reload(); });
    var close = el("button",
      "flex:none;border:0;cursor:pointer;border-radius:999px;background:var(--surface-alt);" +
      "color:var(--dim);padding:10px 16px;font-weight:800;font-size:14px;min-height:44px",
      "閉じる");
    close.type = "button";
    close.setAttribute("aria-label", "別タブ更新のお知らせを閉じる");
    close.addEventListener("click", function () {
      dismissedSignal = signal;
      box.remove();
    });
    row.appendChild(reload);
    row.appendChild(close);
    box.appendChild(row);
    document.body.appendChild(box);
  }

  /* ---------- 11. アプリ内ブラウザ警告 ---------- */
  // 招待券を経由せずアプリURLを直接LINE／X／TikTok等で開いた場合も、
  // 保存場所が分かれてデータが消えたように見える事故を防ぐ。
  var INAPP_RE = /Line\/|Twitter|FBAN|FBAV|Instagram|MicroMessenger|TikTok|musical_ly|BytedanceWebview|Discord|Slack\/|GSA\//i;
  function renderInAppWarning() {
    if (!INAPP_RE.test(navigator.userAgent || "") || isStandalone()) return;
    if (document.getElementById("ux-inapp-warning")) return;
    try {
      if (sessionStorage.getItem("oshi-inapp-warning-dismissed") === "1") return;
    } catch (e) {}
    if (!document.body) return;
    var box = el("div",
      "position:fixed;left:16px;right:16px;bottom:calc(env(safe-area-inset-bottom,0px) + 84px);" +
      "z-index:80;margin:0 auto;max-width:560px;background:#fef2f2;color:#991b1b;" +
      "border:2px solid #dc2626;border-radius:20px;padding:12px 14px;" +
      "box-shadow:0 8px 24px rgba(58,36,56,.25)");
    box.id = "ux-inapp-warning";
    box.setAttribute("role", "alert");
    box.appendChild(el("p",
      "margin:0;font-size:13px;font-weight:800;line-height:1.7",
      "⚠ いまLINE／Xなどのアプリ内ブラウザで開いています。このまま登録すると、" +
      "後でSafariやChromeで開いたときにデータが消えたように見えてしまいます。" +
      "登録を始める前に、Safari／Chromeで開き直してください。"));
    var row = el("div", "display:flex;gap:8px;margin-top:10px");
    var copy = el("button",
      "flex:1;border:0;cursor:pointer;border-radius:999px;background:#dc2626;" +
      "color:#fff;padding:10px;font-weight:800;font-size:14px;min-height:44px",
      "アプリのURLをコピー");
    copy.type = "button";
    var status = el("p",
      "display:none;margin:8px 0 0;font-size:12px;font-weight:700;line-height:1.6;word-break:break-all");
    copy.addEventListener("click", function () {
      var url = location.origin + location.pathname;
      function fallback() {
        status.style.display = "block";
        status.textContent = "コピーできませんでした。下のURLを長押しでコピーして、Safari／Chromeに貼り付けてください：" + url;
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(function () {
          status.style.display = "block";
          status.textContent = "コピーしました！Safari／Chromeに貼り付けて開いてください。";
        }, fallback);
      } else {
        fallback();
      }
    });
    var close = el("button",
      "flex:none;border:0;cursor:pointer;border-radius:999px;background:var(--surface-alt);" +
      "color:var(--dim);padding:10px 16px;font-weight:800;font-size:14px;min-height:44px",
      "閉じる");
    close.type = "button";
    close.setAttribute("aria-label", "アプリ内ブラウザの警告を閉じる");
    close.addEventListener("click", function () {
      try { sessionStorage.setItem("oshi-inapp-warning-dismissed", "1"); } catch (e) {}
      box.remove();
    });
    row.appendChild(copy);
    row.appendChild(close);
    box.appendChild(row);
    box.appendChild(status);
    document.body.appendChild(box);
  }

  /* ---------- 12. 読み込み失敗時の案内 ---------- */
  // 保存データが壊れている等で読み込みに失敗すると、アプリ本体は
  // 上書きを防ぐため停止するが、画面は「読み込み中…」のままになる。
  // 10秒たっても起動しなければ、状況と対処を案内する。
  var bootAt = Date.now();
  function renderLoadFailure() {
    var nav = document.querySelector('nav[aria-label="メインメニュー"]');
    var existing = document.getElementById("ux-load-failure");
    if (nav) {
      if (existing) existing.remove();
      return;
    }
    if (existing || !document.body || Date.now() - bootAt < 10000) return;
    var box = el("div",
      "position:fixed;left:16px;right:16px;bottom:calc(env(safe-area-inset-bottom,0px) + 24px);" +
      "z-index:80;margin:0 auto;max-width:480px;background:#fffbeb;color:#92400e;" +
      "border:2px solid #f59e0b;border-radius:20px;padding:14px 16px;text-align:left;" +
      "box-shadow:0 8px 24px rgba(58,36,56,.25)");
    box.id = "ux-load-failure";
    box.setAttribute("role", "alert");
    box.appendChild(el("p",
      "margin:0;font-size:14px;font-weight:800;line-height:1.8",
      "読み込みに時間がかかっています。通信環境を確認して再読み込みしてください。" +
      "何度も表示される場合は、保存データが読み取れていない可能性があります" +
      "（データが消えたわけではありません）。ブラウザのデータを消さずに、" +
      "招待してくれた方へこの画面のスクリーンショットを送ってください。"));
    var reload = el("button",
      "margin-top:12px;width:100%;border:0;cursor:pointer;border-radius:999px;" +
      "background:var(--accent);color:#fff;padding:12px;font-weight:800;" +
      "font-size:15px;min-height:44px", "再読み込みする");
    reload.type = "button";
    reload.addEventListener("click", function () { location.reload(); });
    box.appendChild(reload);
    document.body.appendChild(box);
  }
  // MutationObserver が止まっていても気づけるよう、定期的にも確認する。
  setInterval(function () {
    try { renderLoadFailure(); } catch (e) {}
    try { renderInAppWarning(); } catch (e) {}
    try { renderLandscapeCheki(); } catch (e) {}
  }, 3000);

  /* ---------- 13. 横向きチェキ・写真・動画の横枠表示 ---------- */
  // 本体はチェキを縦枠（54/86）・写真を3/4の枠に contain 表示するため、
  // 横向き画像は上下に大きな余白ができて小さく見える。画像の実寸を見て
  // 横向きのものだけ枠を横長にする。一覧グリッドでは2カラム分を占める
  // 横長カードにし、詳細モーダル・プレビューでは枠自体を広げる。
  // 縦向き・正方形は従来どおり（何もしない）。表示側だけの修正なので
  // 登録済みの横チェキにもそのまま効く。
  function clearLandscape(media) {
    var a = media.__landscapeApplied;
    if (!a) return;
    a.forEach(function (pair) { pair[0].style[pair[1]] = ""; });
    media.__landscapeApplied = null;
  }
  function setLandscape(media, pairs) {
    clearLandscape(media);
    pairs.forEach(function (pair) { pair[0].style[pair[1]] = pair[2]; });
    media.__landscapeApplied = pairs.map(function (pair) {
      return [pair[0], pair[1]];
    });
  }
  function hasClass(node, name) {
    return !!(node && node.classList && node.classList.contains(name));
  }
  function isGrid(node) {
    return hasClass(node, "grid");
  }
  function fixLandscapeMedia(media) {
    var w = media.naturalWidth || media.videoWidth || 0;
    var h = media.naturalHeight || media.videoHeight || 0;
    if (!w || !h) {
      // まだ読み込めていない。読み込めたら再スキャンする（1回だけ登録）。
      if (!media.__landscapeWait) {
        media.__landscapeWait = true;
        var retry = function () { schedule(); };
        media.addEventListener("load", retry);
        media.addEventListener("loadedmetadata", retry);
      }
      return;
    }
    var ratio = w / h;
    if (ratio <= 1.02) { clearLandscape(media); return; }
    var aspect = ratio.toFixed(3) + " / 1";
    var parent = media.parentElement;
    var btn = media.closest ? media.closest("button") : null;

    // 一覧グリッドのカード（画像は縦枠spanの中）：
    // 横向きは2カラム分の横長カードにする。少しだけ横長のものは
    // 1カラムのまま枠の比率だけ合わせて余白を消す。
    if (parent && parent.tagName === "SPAN" &&
        (hasClass(parent, "aspect-[54/86]") || hasClass(parent, "aspect-[3/4]")) &&
        btn && isGrid(btn.parentElement)) {
      var pairs = [[parent, "aspectRatio", aspect]];
      if (ratio > 1.15) {
        pairs.push([btn, "gridColumn", "span 2"]);
        pairs.push([btn, "alignSelf", "start"]);
        // 横長カードで空いたマスに次のカードを詰める（同じ日の並び内のみ）。
        btn.parentElement.style.gridAutoFlow = "dense";
      }
      setLandscape(media, pairs);
      return;
    }

    // 画像自体に縦枠が付いているもの（contain表示のみ。coverのアイコン等は除く）。
    var framed = hasClass(media, "aspect-[54/86]") ||
      (hasClass(media, "aspect-[3/4]") && hasClass(media, "object-contain"));
    if (!framed) { clearLandscape(media); return; }

    // 詳細モーダル：枠の最大幅を広げて横長に表示する。
    var alt = media.getAttribute("alt") || "";
    if ((alt === "チェキの表面" || alt === "チェキの裏面") && parent) {
      setLandscape(media, [
        [parent, "maxWidth", "100%"],
        [media, "aspectRatio", aspect]
      ]);
      return;
    }
    // グリッド内の選択ボタン（フレーム一括適用・登録候補など）：2カラム分。
    if (btn && isGrid(btn.parentElement) && ratio > 1.15) {
      btn.parentElement.style.gridAutoFlow = "dense";
      setLandscape(media, [
        [btn, "gridColumn", "span 2"],
        [btn, "alignSelf", "start"],
        [media, "aspectRatio", aspect]
      ]);
      return;
    }
    // 小さいプレビュー枠（おみくじ・フレーム設定・話したいこと等）：
    // 枠自体を横に広げる。
    var holder = null;
    var node = parent;
    for (var i = 0; i < 3 && node; i++) {
      if (hasClass(node, "w-20") || hasClass(node, "w-24")) { holder = node; break; }
      node = node.parentElement;
    }
    if (holder) {
      setLandscape(media, [
        [holder, "width", hasClass(holder, "w-20") ? "150px" : "170px"],
        [media, "aspectRatio", aspect]
      ]);
      return;
    }
    // それ以外は枠の比率だけ合わせて余白を消す。
    setLandscape(media, [[media, "aspectRatio", aspect]]);
  }
  function renderLandscapeCheki() {
    var list = document.querySelectorAll("img, video");
    for (var i = 0; i < list.length; i++) {
      try { fixLandscapeMedia(list[i]); } catch (e) {}
    }
  }

  /* ---------- 全体スキャン（差分チェック付き） ---------- */
  var timer = null;
  function scan() {
    timer = null;
    try { injectCss(); } catch (e) {}
    try { renderBanner(); } catch (e) {}
    try { renderBackup(); } catch (e) {}
    try { renderHomeScreenSetting(); } catch (e) {}
    try { renderSettingsExtra(); } catch (e) {}
    try { renderChekiFold(); } catch (e) {}
    try { renderAnniversaryText(); } catch (e) {}
    try { renderKeptToast(); } catch (e) {}
    try { renderInAppWarning(); } catch (e) {}
    try { renderLoadFailure(); } catch (e) {}
    try { renderLandscapeCheki(); } catch (e) {}
  }
  function schedule() {
    if (timer) return;
    timer = setTimeout(scan, 150);
  }
  var observer = new MutationObserver(schedule);
  observer.observe(document.documentElement,
    { childList: true, subtree: true });
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", scan);
  } else {
    scan();
  }
})();
