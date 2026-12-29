/* 連続ログイン・スタンプ画面＋会場オートコンプリート（オーバーレイ）。
   本体 assets/app.js の自動デイリー付与は無効化済みで、付与はここで
   スタンプを押したときだけ行う。状態は IndexedDB store-v1 の
   loginStamp に保存し、バックアップv3にも含まれる（本体側に継ぎ足し）。
   日付境界は午前5時（5時前は前日扱い）、週は月曜5:00〜翌月曜4:59。
   会場候補は assets/venues-data.json（実在確認済み191件）＋
   過去に登録した会場。自由入力は従来どおり可能。 */
(function () {
  "use strict";
  var POINTS = [10, 30, 50, 70, 90, 120, 200];
  var WD = ["月", "火", "水", "木", "金", "土", "日"];

  /* ---------- 日付（午前5時境界・日本時間） ---------- */
  function boundaryDate(now) {
    // JSTにして5時間引いた日付が「今日」
    return new Date((now || Date.now()) + 32400000 - 18000000)
      .toISOString().slice(0, 10);
  }
  function calendarJst(now) {
    return new Date((now || Date.now()) + 32400000).toISOString().slice(0, 10);
  }
  function shiftDate(d, days) {
    var t = Date.parse(d + "T00:00:00Z") + days * 86400000;
    return new Date(t).toISOString().slice(0, 10);
  }
  function weekKeyOf(d) { // その週の月曜日
    var dow = new Date(d + "T00:00:00Z").getUTCDay(); // 0=日
    return shiftDate(d, -((dow + 6) % 7));
  }
  // 今日スタンプを押したらどうなるか（純粋関数・テスト用に公開）
  function compute(state, today) {
    var wk = weekKeyOf(today);
    var last = state && state.lastDate;
    var consecutive = last === shiftDate(today, -1);
    var total = consecutive ? (Number(state.totalStreak) || 0) + 1 : 1;
    var week;
    if (state && state.weekKey === wk && consecutive) {
      week = Math.min(7, (Number(state.weekStreak) || 0) + 1);
    } else {
      week = 1;
    }
    var pts = POINTS[week - 1];
    var bonus = total % 100 === 0 ? 1000 : 0;
    // 昨日も押していて週だけ切り替わった場合（日曜→月曜など）。
    // 週内は1日目に戻るが通算連続は途切れていないことを表示で伝える。
    var weekReset = !!(consecutive && state && state.weekKey && state.weekKey !== wk);
    return { today: today, weekKey: wk, weekStreak: week,
             totalStreak: total, points: pts, bonus: bonus,
             consecutive: consecutive, weekReset: weekReset };
  }

  /* ---------- IndexedDB ---------- */
  function openDb(version) {
    return new Promise(function (resolve, reject) {
      var req = version ? indexedDB.open("oshi-katsu-local", version)
                        : indexedDB.open("oshi-katsu-local");
      req.onupgradeneeded = function () {
        if (!req.result.objectStoreNames.contains("kv")) {
          req.result.createObjectStore("kv");
        }
      };
      req.onsuccess = function () {
        var db = req.result;
        if (db.objectStoreNames.contains("kv")) {
          db.onversionchange = function () { db.close(); };
          resolve(db);
        } else {
          // ストア欠けの補修はapp.js側で1回だけ行う。ここでは競合を避けて諦める
          db.close();
          reject(new Error("store missing"));
        }
      };
      req.onerror = function () { reject(req.error); };
    });
  }
  var storeCache = null;
  function loadStore() {
    if (storeCache) return storeCache;
    storeCache = openDb().then(function (db) {
      return new Promise(function (resolve) {
        var get = db.transaction("kv", "readonly").objectStore("kv").get("store-v1");
        get.onsuccess = function () { resolve(get.result || null); };
        get.onerror = function () { resolve(null); };
      });
    }).catch(function () { storeCache = null; return null; });
    return storeCache;
  }
  function saveStore(store) {
    storeCache = null;
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction("kv", "readwrite");
        tx.objectStore("kv").put(store, "store-v1");
        tx.oncomplete = resolve;
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }

  /* ---------- スタンプ画面 ---------- */
  var modalOpen = false;
  function el(tag, css, text) {
    var n = document.createElement(tag);
    if (css) n.style.cssText = css;
    if (text != null) n.textContent = text;
    return n;
  }
  function showStamp(store, plan) {
    if (modalOpen) return;
    modalOpen = true;
    var overlay = el("div",
      "position:fixed;inset:0;z-index:120;background:rgba(58,36,56,.55);" +
      "display:flex;align-items:center;justify-content:center;padding:20px;" +
      "font-family:-apple-system,BlinkMacSystemFont,'Hiragino Sans','Noto Sans JP',sans-serif");
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-label", "ログインボーナスのスタンプカード");
    var card = el("div",
      "background:#fffafc;border-radius:28px;padding:24px 20px;width:100%;" +
      "max-width:380px;text-align:center;box-shadow:0 18px 50px rgba(0,0,0,.25);" +
      "color:#3a2438;box-sizing:border-box");
    card.appendChild(el("p", "margin:0;font-size:13px;font-weight:800;color:#ff4d8d",
      "ログインボーナス"));
    card.appendChild(el("h2", "margin:4px 0 2px;font-size:21px;font-weight:900",
      "スタンプカード"));
    // 通算連続を主役に大きく出し、週内スタンプはその下に置く。
    // 「今週1日目」だけが目立つと、昨日も使った人にはリセットされた
    // ように見えてしまうため。
    card.appendChild(el("p", "margin:6px 0 0;font-size:20px;font-weight:900;color:#e0336f;line-height:1.35",
      plan.totalStreak > 1
        ? "通算 " + plan.totalStreak + "日連続！"
        : "今日から連続スタート！"));
    card.appendChild(el("p", "margin:2px 0 0;font-size:14px;font-weight:800;color:#3a2438",
      "今週のスタンプ " + plan.weekStreak + "日目"));
    if (plan.weekReset) {
      card.appendChild(el("p",
        "margin:8px 0 0;padding:9px 12px;border-radius:14px;background:#fff0f5;" +
        "font-size:12px;font-weight:700;color:#7a4a63;line-height:1.6",
        "月曜になったので今週のスタンプは1日目に戻ったよ。" +
        "連続記録は途切れてないよ（通算" + plan.totalStreak + "日連続中）。"));
    }
    card.appendChild(el("p", "margin:6px 0 16px;font-size:11px;font-weight:700;color:#a58aa0;line-height:1.6",
      "今週のスタンプは毎週月曜午前5時にリセット。通算連続は毎日押すと伸びるよ。"));
    var grid = el("div",
      "display:grid;grid-template-columns:repeat(7,1fr);gap:6px;margin-bottom:18px");
    var cells = [];
    for (var i = 0; i < 7; i++) {
      var cell = el("div", "display:flex;flex-direction:column;align-items:center;gap:4px");
      var done = i < plan.weekStreak - 1;
      var isToday = i === plan.weekStreak - 1;
      var circle = el("div",
        "width:100%;aspect-ratio:1;border-radius:50%;display:flex;align-items:center;" +
        "justify-content:center;font-size:17px;font-weight:900;box-sizing:border-box;" +
        (done
          ? "background:#ff4d8d;color:#fff;border:2px solid #ff4d8d"
          : isToday
            ? "background:#fff0f5;color:#ff4d8d;border:2px dashed #ff4d8d"
            : "background:#fff;color:#c9b3c4;border:2px solid #f3dbe6"),
        done ? "✓" : String(i + 1));
      circle.setAttribute("aria-label",
        (i + 1) + "日目 " + POINTS[i] + "pt" + (done ? " 済み" : isToday ? " 今日" : ""));
      cell.appendChild(circle);
      cell.appendChild(el("span",
        "font-size:10px;font-weight:800;color:" + (isToday ? "#e0336f" : "#7a6577"),
        POINTS[i] + "pt"));
      grid.appendChild(cell);
      cells.push(circle);
    }
    card.appendChild(grid);
    if (plan.bonus) {
      card.appendChild(el("p",
        "margin:0 0 12px;font-size:14px;font-weight:900;color:#e0336f",
        "連続" + plan.totalStreak + "日達成！ ボーナス +1000pt"));
    }
    var btn = el("button",
      "width:100%;border:0;cursor:pointer;border-radius:999px;padding:15px;" +
      "background:#ff4d8d;color:#fff;font-size:16px;font-weight:900;" +
      "box-shadow:0 8px 20px rgba(255,77,141,.4)",
      "スタンプを押して +" + (plan.points + plan.bonus) + "pt");
    btn.setAttribute("aria-label", "スタンプを押してポイントを受け取る");
    var msg = el("p", "margin:10px 0 0;font-size:13px;font-weight:800;color:#e0336f;min-height:18px", "");
    card.appendChild(btn);
    card.appendChild(msg);
    overlay.appendChild(card);
    document.body.appendChild(overlay);

    var pressed = false;
    btn.addEventListener("click", function () {
      if (pressed) return;
      pressed = true;
      btn.disabled = true;
      // スタンプが押される演出
      var c = cells[plan.weekStreak - 1];
      c.textContent = "✓";
      c.style.background = "#ff4d8d";
      c.style.color = "#fff";
      c.style.border = "2px solid #ff4d8d";
      c.style.transform = "scale(1.45) rotate(-10deg)";
      c.style.transition = "transform .18s ease-out";
      requestAnimationFrame(function () {
        c.style.transform = "scale(1) rotate(0deg)";
      });
      loadStore().then(function (fresh) {
        var s = fresh || store;
        if (!s || typeof s.points !== "number") throw new Error("no store");
        if (s.loginStamp && s.loginStamp.lastDate === plan.today) {
          msg.textContent = "今日の分は受け取り済みだよ";
          setTimeout(close, 900);
          return;
        }
        s.points += plan.points + plan.bonus;
        s.pointsLedger = Array.isArray(s.pointsLedger) ? s.pointsLedger : [];
        s.pointsLedger.push({ source: "login", amount: plan.points, date: plan.today });
        if (plan.bonus) {
          s.pointsLedger.push({ source: "login100", amount: plan.bonus, date: plan.today });
        }
        s.loginStamp = { lastDate: plan.today, weekKey: plan.weekKey,
          weekStreak: plan.weekStreak, totalStreak: plan.totalStreak };
        s.lastDailyDate = calendarJst();
        return saveStore(s).then(function () {
          msg.textContent = "+" + (plan.points + plan.bonus) + "pt 受け取ったよ！";
          btn.textContent = "受け取り完了";
          setTimeout(close, 1000);
        });
      }).catch(function () {
        pressed = false;
        btn.disabled = false;
        msg.textContent = "うまく保存できなかった。もう一度押してね";
      });
    });
    function close() {
      modalOpen = false;
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
    }
  }

  /* ---------- 500pt進呈（既存ユーザーに各1回だけ） ---------- */
  var BONUSES = [
    { lsKey: "oshi-update-v25-done", flag: "updateBonusV25Claimed", source: "update-v25",
      icon: "🎁", title: "アップデート記念\n500ptプレゼント",
      body: "テスト版の更新にあわせて、いつも使ってくれているみなさんへ500ptを進呈します。ガチャ10連1回分です。",
      aria: "アップデート記念プレゼントのお知らせ", btnAria: "アップデート記念の500ポイントを受け取る" },
    { lsKey: "oshi-apology-v26-done", flag: "apologyBonusV26Claimed", source: "apology-v26",
      icon: "🙏", title: "カード背景の不具合の\nお詫び 500pt",
      body: "ガチャカードの背景が統一されておらず、見づらいカードがありました。ごめんなさい。背景を統一しましたので、お詫びとして500ptを進呈します。",
      aria: "カード背景の不具合のお詫びのお知らせ", btnAria: "お詫びの500ポイントを受け取る" },
    { lsKey: "oshi-apology-v27-done", flag: "apologyBonusV27Claimed", source: "apology-v27",
      icon: "🙏", title: "カード表示の不具合の\nお詫び 500pt",
      body: "ガチャカードの背景や大きさが統一されておらず、見づらいカードがありました。ごめんなさい。透明化からやり直して修正しましたので、お詫びとして500ptを進呈します。",
      aria: "カード表示の不具合のお詫びのお知らせ", btnAria: "お詫びの500ポイントを受け取る" },
    { lsKey: "oshi-apology-v29-done", flag: "apologyBonusV29Claimed", source: "apology-v29",
      icon: "🙏", title: "横向きチェキ表示の不具合の\nお詫び 500pt",
      body: "横向きのチェキが縦の枠の中に小さく表示されてしまっていました。ごめんなさい。横向きは横の枠で大きく表示されるよう修正しましたので、お詫びとして500ptを進呈します。",
      aria: "横向きチェキ表示の不具合のお詫びのお知らせ", btnAria: "お詫びの500ポイントを受け取る" },
    { lsKey: "oshi-apology-v31-done", flag: "apologyBonusV31Claimed", source: "apology-v31",
      icon: "🙏", title: "チェキ登録の不具合の\nお詫び 500pt",
      body: "チェキを保存するときにエラーが出て登録できない場合がありました。ごめんなさい。自動で復旧して保存できるよう修正しましたので、お詫びとして500ptを進呈します。",
      aria: "チェキ登録の不具合のお知らせ", btnAria: "お詫びの500ポイントを受け取る" },
    { lsKey: "oshi-apology-v35-done", flag: "apologyBonusV35Claimed", source: "apology-v35",
      amount: 5000, requirePastTrace: true,
      icon: "🙏", title: "アプリが開けなかった不具合の\nお詫び 5000pt",
      body: "チェキを保存できない不具合に加え、修正の過程でアプリ自体が開けなくなる状態が続いてしまいました。ごめんなさい。開けるよう修正しましたので、お詫びとして5000ptを進呈します。",
      aria: "アプリが開けなかった不具合のお詫びのお知らせ", btnAria: "お詫びの5000ポイントを受け取る" },
  ];
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  // 更新前から使っていた端末か。招待ボーナスだけの新規は対象外。
  function isExistingUser(store) {
    if (!store) return false;
    var arr = function (v) { return Array.isArray(v) && v.length > 0; };
    if (arr(store.oshi) || arr(store.media) || arr(store.plans) ||
        arr(store.todos) || arr(store.talkMemos) || arr(store.owned)) return true;
    if (Number(store.chekiRegisteredTotal) > 0 || Number(store.userExp) > 0) return true;
    if (store.lastDailyDate || store.loginStamp) return true;
    var ledger = Array.isArray(store.pointsLedger) ? store.pointsLedger : [];
    if (ledger.some(function (l) { return l && l.source !== "invite"; })) return true;
    if (!store.inviteBonusClaimed && Number(store.points) !== 0) return true;
    if (lsGet("oshi-ticket-deadlines-v1") || lsGet("oshi-cheki-backup-meta")) return true;
    return false;
  }
  // v35専用：判定を遅らせるため、判定前に登録しただけの新規ユーザーを
  // 既存と誤認しないよう、今日より前の利用痕跡を必須にする。
  function hasPastTrace(store) {
    var today = boundaryDate();
    var past = function (d) { return typeof d === "string" && /^\d{4}-\d{2}-\d{2}/.test(d) && d.slice(0, 10) < today; };
    var oldKeys = ["oshi-update-v25-done", "oshi-apology-v26-done",
      "oshi-apology-v27-done", "oshi-apology-v29-done", "oshi-apology-v31-done"];
    if (oldKeys.some(function (k) { return lsGet(k) === "granted"; })) return true;
    if (lsGet("oshi-ticket-deadlines-v1") || lsGet("oshi-cheki-backup-meta")) return true;
    if (!store) return false;
    if (past(store.lastDailyDate)) return true;
    if (store.loginStamp && past(store.loginStamp.lastDate)) return true;
    var ledger = Array.isArray(store.pointsLedger) ? store.pointsLedger : [];
    if (ledger.some(function (l) { return l && past(l.date); })) return true;
    var media = Array.isArray(store.media) ? store.media : [];
    if (media.some(function (m) { return m && past(m.takenDate); })) return true;
    var plans = Array.isArray(store.plans) ? store.plans : [];
    if (plans.some(function (pl) { return pl && (past(pl.date) || past(pl.startDate)); })) return true;
    return false;
  }
  function showUpdateBonus(cfg, next) {
    if (modalOpen) return;
    modalOpen = true;
    var overlay = el("div",
      "position:fixed;inset:0;z-index:121;background:rgba(58,36,56,.55);" +
      "display:flex;align-items:center;justify-content:center;padding:20px;box-sizing:border-box;" +
      "font-family:-apple-system,BlinkMacSystemFont,'Hiragino Sans','Noto Sans JP',sans-serif");
    overlay.id = "oshi-update-bonus-modal";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", cfg.aria);
    var card = el("div",
      "background:#fffafc;border-radius:28px;padding:26px 20px;width:100%;" +
      "max-width:380px;text-align:center;box-shadow:0 18px 50px rgba(0,0,0,.25);" +
      "color:#3a2438;box-sizing:border-box");
    card.appendChild(el("div", "font-size:44px;line-height:1", cfg.icon));
    card.appendChild(el("h2", "margin:10px 0 0;font-size:20px;font-weight:900;line-height:1.5;white-space:pre-line",
      cfg.title));
    card.appendChild(el("p",
      "margin:10px 0 0;font-size:14px;font-weight:700;line-height:1.8;color:#7a6577",
      cfg.body));
    var btn = el("button",
      "margin-top:18px;width:100%;border:0;cursor:pointer;border-radius:999px;padding:15px;" +
      "background:#ff4d8d;color:#fff;font-size:16px;font-weight:900;min-height:52px;" +
      "box-shadow:0 8px 20px rgba(255,77,141,.4)", (cfg.amount || 500) + "ptを受け取る");
    btn.type = "button";
    btn.setAttribute("aria-label", cfg.btnAria);
    var msg = el("p", "margin:10px 0 0;font-size:13px;font-weight:800;color:#e0336f;min-height:18px", "");
    card.appendChild(btn);
    card.appendChild(msg);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
    var pressed = false;
    btn.addEventListener("click", function () {
      if (pressed) return;
      pressed = true;
      btn.disabled = true;
      loadStore().then(function (s) {
        if (!s || typeof s.points !== "number") throw new Error("no store");
        if (s[cfg.flag] || lsGet(cfg.lsKey)) {
          msg.textContent = "受け取り済みだよ";
          setTimeout(function () { close(); next(); }, 800);
          return;
        }
        s.points += (cfg.amount || 500);
        s.pointsLedger = Array.isArray(s.pointsLedger) ? s.pointsLedger : [];
        s.pointsLedger.push({ source: cfg.source, amount: (cfg.amount || 500), date: boundaryDate() });
        s[cfg.flag] = true;
        return saveStore(s).then(function () {
          lsSet(cfg.lsKey, "granted");
          msg.textContent = "+" + (cfg.amount || 500) + "pt 受け取ったよ！";
          btn.textContent = "受け取り完了";
          setTimeout(function () { close(); next(); }, 1000);
        });
      }).catch(function () {
        pressed = false;
        btn.disabled = false;
        msg.textContent = "うまく保存できなかった。もう一度押してね";
      });
    });
    function close() {
      modalOpen = false;
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
    }
  }
  function maybeShowUpdateBonus(attempt, idx, onlyOne) {
    attempt = attempt || 0;
    idx = idx || 0;
    if (idx >= BONUSES.length) { maybeShowStamp(0); return; }
    var cfg = BONUSES[idx];
    var next = onlyOne ? function () {}
      : function () { maybeShowUpdateBonus(0, idx + 1); };
    if (lsGet(cfg.lsKey)) { next(); return; }
    // ベータ案内・招待特典のお知らせと重ねない
    if (document.querySelector('[role="dialog"][aria-label="ベータ版の案内"]') ||
        document.getElementById("oshi-invite-bonus-modal")) {
      if (attempt < 80) setTimeout(function () { maybeShowUpdateBonus(attempt + 1, idx, onlyOne); }, 700);
      return;
    }
    loadStore().then(function (store) {
      if (!store || typeof store.points !== "number") {
        if (attempt < 10) setTimeout(function () { maybeShowUpdateBonus(attempt + 1, idx, onlyOne); }, 700);
        return;
      }
      if (store[cfg.flag]) {
        lsSet(cfg.lsKey, "granted");
        next();
        return;
      }
      if (!isExistingUser(store) || (cfg.requirePastTrace && !hasPastTrace(store))) {
        // 新規ユーザーは対象外。以後データが増えても付与しないよう記録だけ残す
        lsSet(cfg.lsKey, "new");
        next();
        return;
      }
      showUpdateBonus(cfg, next);
    });
  }

  function maybeShowStamp(attempt) {
    attempt = attempt || 0;
    // 初回のベータ版案内が出ている間は重ねない（閉じたら出す）
    if (document.querySelector('[role="dialog"][aria-label="ベータ版の案内"]')) {
      if (attempt < 80) setTimeout(function () { maybeShowStamp(attempt + 1); }, 700);
      return;
    }
    loadStore().then(function (store) {
      if (!store || typeof store.points !== "number") {
        if (attempt < 10) setTimeout(function () { maybeShowStamp(attempt + 1); }, 700);
        return;
      }
      var today = boundaryDate();
      var st = store.loginStamp;
      if (st && st.lastDate === today) return; // 今日は押済み
      // 旧仕様（自動+10pt）で今日すでに受け取っている場合は二重付与しない。
      // 旧 lastDailyDate は暦日基準。境界日以降なら今日分は済みとみなす。
      if (!st && store.lastDailyDate && store.lastDailyDate >= today) return;
      showStamp(store, compute(st, today));
    });
  }

  /* ---------- 会場オートコンプリート ---------- */
  var venues = null, pastVenues = [];
  function norm(s) {
    return String(s || "").toLowerCase()
      .replace(/[Ａ-Ｚａ-ｚ０-９]/g, function (c) {
        return String.fromCharCode(c.charCodeAt(0) - 0xfee0);
      })
      .replace(/[ァ-ヶ]/g, function (c) {
        return String.fromCharCode(c.charCodeAt(0) - 0x60);
      })
      .replace(/[\s　・\-_／/]/g, "");
  }
  function loadVenues() {
    if (venues) return Promise.resolve(venues);
    return fetch("assets/venues-data.json").then(function (r) {
      return r.ok ? r.json() : [];
    }).catch(function () { return []; }).then(function (list) {
      venues = Array.isArray(list) ? list : [];
      return loadStore().then(function (store) {
        var seen = {};
        pastVenues = [];
        if (store) {
          (store.media || []).concat(store.plans || []).forEach(function (m) {
            var v = m && typeof m.venue === "string" ? m.venue.trim() : "";
            if (v && !seen[v]) { seen[v] = 1; pastVenues.push(v); }
          });
        }
        return venues;
      });
    });
  }
  function searchVenues(q) {
    var nq = norm(q);
    if (!nq) return [];
    var out = [];
    pastVenues.forEach(function (v) {
      if (norm(v).indexOf(nq) >= 0) out.push({ name: v, area: "過去の登録", rank: 0 });
    });
    (venues || []).forEach(function (v) {
      var keys = [v.name, v.area].concat(v.aliases || []);
      var rank = -1;
      for (var i = 0; i < keys.length; i++) {
        var nk = norm(keys[i]);
        if (nk.indexOf(nq) === 0) { rank = 1; break; }
        if (nk.indexOf(nq) > 0 && rank < 0) rank = 2;
      }
      if (rank >= 0 && !out.some(function (o) { return o.name === v.name; })) {
        out.push({ name: v.name, area: v.area, rank: rank });
      }
    });
    out.sort(function (a, b) { return a.rank - b.rank; });
    return out.slice(0, 8);
  }

  var dropdown = null, activeInput = null;
  function hideDropdown() {
    if (dropdown && dropdown.parentNode) dropdown.parentNode.removeChild(dropdown);
    dropdown = null; activeInput = null;
  }
  function showDropdown(input) {
    var results = searchVenues(input.value);
    hideDropdown();
    if (!results.length) return;
    activeInput = input;
    dropdown = el("div",
      "position:fixed;z-index:110;background:#fff;border:1px solid #f3dbe6;" +
      "border-radius:16px;box-shadow:0 12px 32px rgba(58,36,56,.18);overflow:hidden;" +
      "font-family:-apple-system,BlinkMacSystemFont,'Hiragino Sans','Noto Sans JP',sans-serif");
    dropdown.setAttribute("role", "listbox");
    dropdown.setAttribute("aria-label", "会場の候補");
    results.forEach(function (r) {
      var item = el("button",
        "display:flex;justify-content:space-between;align-items:center;gap:10px;" +
        "width:100%;text-align:left;border:0;background:#fff;cursor:pointer;" +
        "padding:12px 14px;font-size:15px;font-weight:700;color:#3a2438;box-sizing:border-box");
      item.type = "button";
      item.setAttribute("role", "option");
      var name = el("span", "min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap", r.name);
      var area = el("span",
        "flex-shrink:0;font-size:11px;font-weight:800;color:#e0336f;background:#fff0f5;" +
        "border-radius:999px;padding:2px 8px", r.area);
      item.appendChild(name); item.appendChild(area);
      item.addEventListener("pointerdown", function (e) {
        e.preventDefault();
        var setter = Object.getOwnPropertyDescriptor(
          window.HTMLInputElement.prototype, "value").set;
        setter.call(input, r.name);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
        hideDropdown();
        input.focus();
      });
      dropdown.appendChild(item);
    });
    document.body.appendChild(dropdown);
    positionDropdown();
  }
  function positionDropdown() {
    if (!dropdown || !activeInput) return;
    var rect = activeInput.getBoundingClientRect();
    dropdown.style.left = rect.left + "px";
    dropdown.style.top = (rect.bottom + 6) + "px";
    dropdown.style.width = rect.width + "px";
  }
  function isVenueInput(t) {
    if (!t || t.tagName !== "INPUT") return false;
    var label = t.getAttribute("aria-label") || "";
    var ph = t.getAttribute("placeholder") || "";
    return label === "会場" || label === "分け先の会場" || ph.indexOf("Galaxy") >= 0;
  }
  document.addEventListener("input", function (e) {
    if (!isVenueInput(e.target)) return;
    var input = e.target;
    loadVenues().then(function () {
      if (document.activeElement === input) showDropdown(input);
    });
  }, true);
  document.addEventListener("focusin", function (e) {
    if (isVenueInput(e.target) && e.target.value) {
      var input = e.target;
      loadVenues().then(function () {
        if (document.activeElement === input) showDropdown(input);
      });
    }
  }, true);
  document.addEventListener("focusout", function (e) {
    if (isVenueInput(e.target)) setTimeout(hideDropdown, 150);
  }, true);
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") hideDropdown();
  }, true);
  window.addEventListener("scroll", positionDropdown, true);
  window.addEventListener("resize", positionDropdown);

  window.__oshiLoginVenue = {
    compute: compute, boundaryDate: boundaryDate, weekKeyOf: weekKeyOf,
    searchVenues: searchVenues, loadVenues: loadVenues, isExistingUser: isExistingUser, hasPastTrace: hasPastTrace,
    showStampForTest: function (state, today) {
      showStamp({ points: 0 }, compute(state, today || boundaryDate()));
    }
  };

  /* v33緊急復旧：起動時のお詫び／スタンプ自動表示を一時停止。
     起動直後に全状態（チェキ画像込み）を読み込む経路を止め、
     v30相当の起動に戻す。判定・付与の仕組み自体は残してあり、
     フラグも触らないため、再開しても二重付与・没収にならない。
     v35：お詫び5000ptだけを軽量に再開する。
     - 受け取り済み／新規対象外の端末はlocalStorageの記録だけで
       判定を終え、全状態を一切読み込まない。
     - 未判定の端末でも、本体と補助スクリプトの起動が落ち着いた
       あと（このファイル自体が遅延読み込み＋さらに5秒後）に
       1回だけ全状態を読んで判定する。自動リロードはしない。
     - 旧500pt（v25〜v31）とスタンプは一時停止のまま。
       旧500pt受領済みの人は合計5500ptになるが、没収・減額はしない。 */
  (function scheduleApologyV35() {
    var cfg = BONUSES[BONUSES.length - 1];
    if (lsGet(cfg.lsKey)) return; // 判定済み：全状態を読まない
    var idx = BONUSES.length - 1;
    function run() {
      if (document.hidden) { setTimeout(run, 3000); return; }
      maybeShowUpdateBonus(0, idx, true);
    }
    setTimeout(function () {
      if (window.requestIdleCallback) {
        window.requestIdleCallback(run, { timeout: 4000 });
      } else {
        run();
      }
    }, 5000);
  })();
})();
