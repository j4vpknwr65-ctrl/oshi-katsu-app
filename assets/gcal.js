/* Google Calendar linkage for the public version.
   Each visitor links their OWN Google account (read-only) via Google
   Identity Services, or imports an .ics export from their own calendar.
   Events are merged into the same on-device store the app already uses
   (IndexedDB "oshi-katsu-local" / "store-v1"); nothing is sent anywhere
   except Google's own API with the visitor's access token, which is kept
   in memory only and never stored. */
(function () {
  "use strict";

  /* App owner's OAuth Web Client ID (public identifier, not a secret):
     enables one-tap linking for every visitor. No client-ID setting is
     shown in the UI; a value previously saved on this device (if any)
     still overrides it. .ics import lives in a collapsed settings fold. */
  var BUILTIN_CLIENT_ID = "400633002212-rmdoavqm4ges1c5nh0htpsffl7okk8at.apps.googleusercontent.com";
  var LS_CLIENT_ID = "oshi-gcal-client-id";
  var LS_LAST_SYNC = "oshi-gcal-last-sync";
  var LS_ONLY_LIVE = "oshi-gcal-only-live";
  var LS_INCLUDE_PAST = "oshi-gcal-include-past";
  /* Sync window: today through 180 days ahead by default. With the
     "過去のスケジュールも反映する" checkbox on, the window extends
     180 days into the past as well (enough to pull in a season of
     past live appearances in one sync). */
  var PAST_DAYS = 180;
  var FUTURE_DAYS = 180;
  var SCOPE = "https://www.googleapis.com/auth/calendar.readonly";
  var accessToken = null;
  var busy = false;

  function clientId() {
    try {
      return (localStorage.getItem(LS_CLIENT_ID) || "").trim() || BUILTIN_CLIENT_ID;
    } catch (e) {
      return BUILTIN_CLIENT_ID;
    }
  }
  function onlyLive() {
    try {
      return localStorage.getItem(LS_ONLY_LIVE) !== "0";
    } catch (e) {
      return true;
    }
  }
  function includePast() {
    try {
      return localStorage.getItem(LS_INCLUDE_PAST) === "1";
    } catch (e) {
      return false;
    }
  }

  /* ---------- on-device store ---------- */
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
          // ストアが欠けたDB（端末側の不整合）を、データを消さずに補修する
          var v = db.version;
          db.close();
          openDb(v + 1).then(resolve, reject);
        }
      };
      req.onerror = function () { reject(req.error); };
    });
  }
  function loadStore() {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var req = db.transaction("kv", "readonly").objectStore("kv").get("store-v1");
        req.onsuccess = function () { resolve(req.result || null); };
        req.onerror = function () { reject(req.error); };
      });
    });
  }
  function saveStore(store) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction("kv", "readwrite");
        tx.objectStore("kv").put(store, "store-v1");
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }

  /* ---------- date helpers (Asia/Tokyo) ---------- */
  function jstParts(date) {
    var fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hour12: false
    });
    var parts = {};
    fmt.formatToParts(date).forEach(function (p) { parts[p.type] = p.value; });
    var hour = parts.hour === "24" ? "00" : parts.hour;
    return {
      date: parts.year + "-" + parts.month + "-" + parts.day,
      time: hour + ":" + parts.minute
    };
  }
  function todayJst() { return jstParts(new Date()).date; }
  function addDays(dateStr, days) {
    var d = new Date(dateStr + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  }

  /* ---------- event shaping ---------- */
  var LIVE_WORDS = ["ライブ", "公演", "ワンマン", "生誕", "招待", "オフ会", "イベント",
    "フェス", "物販", "チェキ", "撮影会", "握手会", "現場", "対バン", "定期公演",
    "卒業公演", "デビュー", "リリイベ", "リリースイベント", "特典会", "サイン会"];
  /* Work schedules: a title containing 「サンワ」 (e.g. サンワ（半休）,
     サンワ（仕事納め）) is always work, never a live event, no matter
     what the venue/memo says or whether the live-only filter is on.
     Such events are never imported, and copies imported earlier are
     removed on sync or via the bulk-delete button in settings. */
  function isWorkTitle(title) {
    var t = String(title || "").replace(/[\s　]+/g, "");
    return t.indexOf("サンワ") !== -1 || t.indexOf("ｻﾝﾜ") !== -1;
  }
  function isImportedPlan(p) {
    return p.source === "calendar" && p.externalId &&
      (p.externalId.indexOf("gcal:") === 0 ||
        p.externalId.indexOf("ics:") === 0);
  }
  function isLiveEvent(ev, oshiNames) {
    if (isWorkTitle(ev.title)) return false;
    var hay = ev.title + " " + (ev.venue || "") + " " + (ev.memo || "");
    for (var i = 0; i < LIVE_WORDS.length; i++) {
      if (hay.indexOf(LIVE_WORDS[i]) !== -1) return true;
    }
    for (var j = 0; j < oshiNames.length; j++) {
      if (oshiNames[j] && hay.indexOf(oshiNames[j]) !== -1) return true;
    }
    return false;
  }
  function parseOpenStart(memo, fallbackStart) {
    var open = "", start = fallbackStart || "";
    var m = /開場\s*[:：]?\s*(\d{1,2})[:：](\d{2})/.exec(memo || "");
    if (m) open = ("0" + m[1]).slice(-2) + ":" + m[2];
    var s = /開演\s*[:：]?\s*(\d{1,2})[:：](\d{2})/.exec(memo || "");
    if (s) start = ("0" + s[1]).slice(-2) + ":" + s[2];
    return { openTime: open, startTime: start };
  }
  function parsePrice(text) {
    var m = /(?:チケット|前売|当日|料金|代金)?\s*[:：]?\s*[¥￥]?\s*([0-9][0-9,]{2,})\s*円/.exec(text || "");
    if (!m) return null;
    var n = parseInt(m[1].replace(/,/g, ""), 10);
    return isFinite(n) && n > 0 && n <= 10000000 ? n : null;
  }
  function parsePurchased(text) {
    return /(予約済|購入済|受領済|発券済|当選|チケット確保)/.test(text || "");
  }

  /* Merge normalized events into plans. Mirrors the private version:
     hand-typed and hand-edited plans are never overwritten, hidden
     calendar plans stay hidden, duplicates are adopted not doubled. */
  function mergeEvents(store, events, opts) {
    var today = todayJst();
    var oshiNames = [];
    (store.oshi || []).forEach(function (o) {
      if (o.name) oshiNames.push(o.name);
      if (o.groupName) oshiNames.push(o.groupName);
    });
    var hidden = {};
    (store.hiddenCalendarKeys || []).forEach(function (k) { hidden[k] = true; });
    var byExternal = {};
    store.plans.forEach(function (p) { if (p.externalId) byExternal[p.externalId] = p; });

    var added = 0, updated = 0, skipped = 0;
    var seenExternal = {};
    events.forEach(function (ev) {
      if (!ev.title || !ev.date) { skipped++; return; }
      /* Mark as seen before filtering: an event excluded only by the
         "live events only" filter still exists in Google Calendar, so
         pruning below must not treat it (or a copy imported earlier
         with the filter off) as vanished. */
      seenExternal[ev.externalId] = true;
      /* Work schedules (サンワ) are never imported, filter or not,
         so a bulk-deleted work plan cannot come back on re-sync. */
      if (isWorkTitle(ev.title)) { skipped++; return; }
      /* Past events are imported only when the user opted in with the
         "過去のスケジュールも反映する" checkbox. The fetch window
         already excludes them otherwise; this guard also covers .ics
         files that contain old events. Plans imported earlier stay
         either way: pruning below never removes past plans (except
         imported work plans), so unchecking and re-syncing does not
         delete past appearances the user already pulled in. */
      if (!opts.includePast && ev.date < today) { skipped++; return; }
      if (opts.onlyLive && !isLiveEvent(ev, oshiNames)) { skipped++; return; }
      if (hidden[ev.date + "|" + ev.title]) { skipped++; return; }
      var times = parseOpenStart(ev.memo, ev.startTime);
      var oshiId = null;
      (store.oshi || []).forEach(function (o) {
        if (oshiId) return;
        var hay = ev.title + " " + (ev.memo || "");
        if ((o.name && hay.indexOf(o.name) !== -1) ||
            (o.groupName && hay.indexOf(o.groupName) !== -1)) oshiId = o.id;
      });
      var found = byExternal[ev.externalId];
      if (found) {
        if (found.source === "manual" || found.userEdited) { skipped++; return; }
        found.title = ev.title.slice(0, 100);
        found.date = ev.date;
        found.openTime = times.openTime;
        found.startTime = times.startTime;
        found.venue = (ev.venue || "").slice(0, 100);
        found.memo = (ev.memo || "").slice(0, 500);
        if (oshiId) found.oshiId = oshiId;
        var price = parsePrice(ev.memo + " " + ev.title);
        if (price !== null) found.price = price;
        updated++;
        return;
      }
      var twin = null;
      store.plans.forEach(function (p) {
        if (twin) return;
        if (p.source === "manual" && !p.externalId && p.date === ev.date &&
            p.title.replace(/\s+/g, "") === ev.title.replace(/\s+/g, "")) twin = p;
      });
      if (twin) {
        twin.externalId = ev.externalId;
        byExternal[ev.externalId] = twin;
        skipped++;
        return;
      }
      var plan = {
        id: store.nextIds.plan++,
        kind: "ticket",
        oshiId: oshiId,
        title: ev.title.slice(0, 100),
        date: ev.date,
        openTime: times.openTime,
        startTime: times.startTime,
        venue: (ev.venue || "").slice(0, 100),
        price: parsePrice(ev.memo + " " + ev.title),
        seat: "",
        status: "",
        ticketPurchased: parsePurchased(ev.title + " " + (ev.memo || "")),
        memo: (ev.memo || "").slice(0, 500),
        source: "calendar",
        userEdited: false,
        externalId: ev.externalId
      };
      store.plans.push(plan);
      byExternal[ev.externalId] = plan;
      added++;
    });

    var removed = 0;
    {
      store.plans = store.plans.filter(function (p) {
        /* With the live-only filter on, also remove non-live plans
           imported earlier with the filter off (e.g. work events):
           turning the filter back on and re-syncing is how the user
           asks for them to go away. This covers plans imported via
           Google sync and via .ics alike. Hand-typed and hand-edited
           plans, and past plans, are otherwise never removed.
           Exception: imported work plans (サンワ) are always removed,
           past or hand-edited included, because they are work, not
           live events; hand-typed plans (source "manual") still stay.
           Vanished-event pruning still only applies to the syncing
           source, so a partial .ics file cannot delete other plans. */
        var live = isLiveEvent(
          { title: p.title, venue: p.venue, memo: p.memo }, oshiNames);
        var importedAny = isImportedPlan(p) && !p.userEdited &&
          p.date >= today;
        var imported = importedAny &&
          p.externalId.indexOf(opts.prunePrefix || "gcal:") === 0;
        var importedWork = isImportedPlan(p) && isWorkTitle(p.title);
        var excludedByFilter = importedWork ||
          (importedAny && opts.onlyLive && !live);
        var vanish = !!opts.pruneVanished && imported &&
          !seenExternal[p.externalId] && (!opts.onlyLive || live);
        if (excludedByFilter || vanish) {
          removed++;
          /* Only work plans and vanished events stay hidden. A plan
             removed just because the live-only filter is on must come
             back when the filter is turned off and re-synced, so it
             is not added to hiddenCalendarKeys. */
          var key = p.date + "|" + p.title;
          if ((importedWork || vanish) && !hidden[key]) {
            hidden[key] = true;
            store.hiddenCalendarKeys = store.hiddenCalendarKeys || [];
            store.hiddenCalendarKeys.push(key);
          }
        }
        return !(excludedByFilter || vanish);
      });
    }
    store.calendarSync = {
      running: false, state: "done", label: "Googleカレンダー",
      message: added + "件追加・" + updated + "件更新",
      updatedAt: new Date().toISOString()
    };
    return { added: added, updated: updated, removed: removed, skipped: skipped };
  }

  function finishSync(result, tab) {
    try { localStorage.setItem(LS_LAST_SYNC, new Date().toISOString()); } catch (e) {}
    var msg = "Googleカレンダー連携完了：" + result.added + "件追加、" +
      result.updated + "件更新" +
      (result.removed ? "、" + result.removed + "件削除" : "") +
      (result.skipped ? "（対象外" + result.skipped + "件）" : "") +
      "。予定に反映します…";
    setStatus(msg, false);
    try { sessionStorage.setItem("oshi-open-tab", tab || "schedule"); } catch (e) {}
    setTimeout(function () { location.reload(); }, 1100);
  }

  /* ---------- Google OAuth + Calendar API ---------- */
  function loadGis() {
    return new Promise(function (resolve, reject) {
      if (window.google && window.google.accounts && window.google.accounts.oauth2) {
        resolve(); return;
      }
      var s = document.createElement("script");
      s.src = "https://accounts.google.com/gsi/client";
      s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error("Googleのログイン画面を読み込めませんでした。通信環境を確認するか、予定を手入力で登録してください")); };
      document.head.appendChild(s);
    });
  }
  function requestToken() {
    return loadGis().then(function () {
      return new Promise(function (resolve, reject) {
        var client = window.google.accounts.oauth2.initTokenClient({
          client_id: clientId(),
          scope: SCOPE,
          callback: function (resp) {
            if (resp && resp.access_token) {
              accessToken = resp.access_token;
              resolve(resp.access_token);
            } else {
              reject(new Error("Google連携が許可されませんでした。テスト協力者として登録されたアカウントでない場合は連携できません。予定は手入力で登録してください"));
            }
          },
          error_callback: function (err) {
            reject(new Error(
              err && err.type === "popup_closed"
                ? "Googleの許可画面が閉じられました。もう一度お試しください。連携できない場合は、予定を手入力で登録してください"
                : "Googleの許可画面を開けませんでした。ブラウザでポップアップ（小さい画面の表示）を許可するか、予定を手入力で登録してください"
            ));
          }
        });
        client.requestAccessToken({ prompt: accessToken ? "" : "consent" });
      });
    });
  }
  function apiGet(path) {
    return fetch("https://www.googleapis.com/calendar/v3" + path, {
      headers: { Authorization: "Bearer " + accessToken }
    }).then(function (res) {
      if (!res.ok) throw new Error("Googleカレンダーの読み取りに失敗しました（" + res.status + "）。連携できない場合は、予定を手入力で登録してください");
      return res.json();
    });
  }
  function syncWithGoogle(tab) {
    if (busy) return;
    if (!clientId()) {
      setStatus("現在、Googleカレンダー連携は使えません。予定は手入力で登録してください", true);
      return;
    }
    busy = true;
    setStatus("Googleの許可画面を開きます。連携したい自分のアカウントを選んで許可してください…", false);
    var today = todayJst();
    var past = includePast();
    var timeMin = new Date(
      addDays(today, past ? -PAST_DAYS : 0) + "T00:00:00+09:00").toISOString();
    var timeMax = new Date(
      addDays(today, FUTURE_DAYS) + "T23:59:59+09:00").toISOString();
    requestToken()
      .then(function () { return apiGet("/users/me/calendarList?maxResults=250"); })
      .then(function (list) {
        var cals = (list.items || []).filter(function (c) {
          if (c.selected === false) return false;
          if (/holiday@group\.v\.calendar\.google\.com/.test(c.id)) return false;
          if (/addressbook#contacts/.test(c.id)) return false;
          return true;
        });
        setStatus("カレンダーを読み取っています…", false);
        var all = [];
        var chain = Promise.resolve();
        cals.forEach(function (cal) {
          chain = chain.then(function () {
            var pageToken = "";
            function page() {
              var q = "/calendars/" + encodeURIComponent(cal.id) +
                "/events?singleEvents=true&orderBy=startTime&maxResults=250" +
                "&timeMin=" + encodeURIComponent(timeMin) +
                "&timeMax=" + encodeURIComponent(timeMax) +
                (pageToken ? "&pageToken=" + encodeURIComponent(pageToken) : "");
              return apiGet(q).then(function (data) {
                (data.items || []).forEach(function (item) {
                  if (item.status === "cancelled" || !item.summary) return;
                  var start = item.start || {};
                  var date, time = "";
                  if (start.date) {
                    date = start.date;
                  } else if (start.dateTime) {
                    var p = jstParts(new Date(start.dateTime));
                    date = p.date; time = p.time;
                  } else return;
                  all.push({
                    externalId: "gcal:" + cal.id + ":" + item.id + ":" + date,
                    title: item.summary.trim(),
                    date: date,
                    startTime: time,
                    venue: (item.location || "").trim(),
                    memo: (item.description || "").replace(/<[^>]+>/g, " ").trim()
                  });
                });
                pageToken = data.nextPageToken || "";
                if (pageToken) return page();
              });
            }
            return page();
          });
        });
        return chain.then(function () { return all; });
      })
      .then(function (events) {
        return loadStore().then(function (store) {
          if (!store || !Array.isArray(store.plans)) {
            throw new Error("アプリのデータを読み込めませんでした。ホームを開いてからもう一度お試しください");
          }
          var result = mergeEvents(store, events, {
            onlyLive: onlyLive(), includePast: past,
            pruneVanished: true, prunePrefix: "gcal:"
          });
          return saveStore(store).then(function () { finishSync(result, tab); });
        });
      })
      .catch(function (err) {
        var msg = err && err.message ? err.message : "連携に失敗しました";
        if (msg.indexOf("手入力") === -1) {
          msg += "。連携できない場合は、予定を手入力で登録してください";
        }
        setStatus(msg, true);
      })
      .then(function () { busy = false; });
  }

  /* ---------- .ics import (Google Calendar export) ---------- */
  function unescapeIcs(v) {
    return (v || "")
      .replace(/\\n/gi, "\n").replace(/\\,/g, ",")
      .replace(/\\;/g, ";").replace(/\\\\/g, "\\").trim();
  }
  function tzToUtc(y, mo, d, h, mi, s, tz) {
    if (!tz || tz === "Asia/Tokyo") {
      return new Date(Date.UTC(y, mo - 1, d, h - 9, mi, s));
    }
    try {
      var guess = Date.UTC(y, mo - 1, d, h, mi, s);
      var fmt = new Intl.DateTimeFormat("en-US", {
        timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false
      });
      for (var i = 0; i < 2; i++) {
        var parts = {};
        fmt.formatToParts(new Date(guess)).forEach(function (p) { parts[p.type] = p.value; });
        var asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day,
          +(parts.hour === "24" ? 0 : parts.hour), +parts.minute, +parts.second);
        guess += Date.UTC(y, mo - 1, d, h, mi, s) - asUtc;
      }
      return new Date(guess);
    } catch (e) {
      return new Date(Date.UTC(y, mo - 1, d, h - 9, mi, s));
    }
  }
  function parseIcsDate(value, params) {
    var m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?/.exec(value || "");
    if (!m) return null;
    if (!m[4]) return { date: m[1] + "-" + m[2] + "-" + m[3], time: "", utc: null };
    var utc;
    if (m[7] === "Z") {
      utc = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)));
    } else {
      utc = tzToUtc(+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] || 0), params.TZID);
    }
    var p = jstParts(utc);
    return { date: p.date, time: p.time, utc: utc };
  }
  function parseIcs(text) {
    var lines = text.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "").split("\n");
    var events = [], cur = null;
    lines.forEach(function (line) {
      if (line === "BEGIN:VEVENT") { cur = { exdates: {} }; return; }
      if (line === "END:VEVENT") { if (cur) events.push(cur); cur = null; return; }
      if (!cur) return;
      var idx = line.indexOf(":");
      if (idx === -1) return;
      var left = line.slice(0, idx), value = line.slice(idx + 1);
      var segs = left.split(";");
      var name = segs[0].toUpperCase();
      var params = {};
      segs.slice(1).forEach(function (seg) {
        var eq = seg.indexOf("=");
        if (eq > 0) params[seg.slice(0, eq).toUpperCase()] = seg.slice(eq + 1);
      });
      if (name === "SUMMARY") cur.title = unescapeIcs(value);
      else if (name === "LOCATION") cur.venue = unescapeIcs(value);
      else if (name === "DESCRIPTION") cur.memo = unescapeIcs(value);
      else if (name === "UID") cur.uid = value.trim();
      else if (name === "DTSTART") cur.start = parseIcsDate(value.trim(), params);
      else if (name === "RRULE") cur.rrule = value.trim();
      else if (name === "EXDATE") {
        value.split(",").forEach(function (v) {
          var p = parseIcsDate(v.trim(), params);
          if (p) cur.exdates[p.date] = true;
        });
      }
    });
    return events;
  }
  function expandIcs(rawEvents) {
    var today = todayJst();
    /* Same past-window rule as Google sync: past events expand only
       when the checkbox is on, so an .ics full of old events behaves
       the same way as the linked calendar. */
    var from = includePast() ? addDays(today, -PAST_DAYS) : today;
    var to = addDays(today, 365);
    var out = [];
    rawEvents.forEach(function (ev) {
      if (!ev.title || !ev.start) return;
      var base = {
        title: ev.title, venue: ev.venue || "", memo: ev.memo || "",
        startTime: ev.start.time
      };
      function push(dateStr) {
        if (dateStr < from || dateStr > to) return;
        if (ev.exdates[dateStr]) return;
        out.push({
          externalId: "ics:" + (ev.uid || ev.title) + ":" + dateStr,
          title: base.title, date: dateStr, startTime: base.startTime,
          venue: base.venue, memo: base.memo
        });
      }
      if (!ev.rrule) { push(ev.start.date); return; }
      var rule = {};
      ev.rrule.split(";").forEach(function (part) {
        var eq = part.indexOf("=");
        if (eq > 0) rule[part.slice(0, eq)] = part.slice(eq + 1);
      });
      var freq = rule.FREQ || "";
      var interval = Math.max(1, parseInt(rule.INTERVAL || "1", 10) || 1);
      var count = rule.COUNT ? parseInt(rule.COUNT, 10) : 400;
      var until = null;
      if (rule.UNTIL) {
        var up = parseIcsDate(rule.UNTIL, {});
        if (up) until = up.date;
      }
      var byday = rule.BYDAY ? rule.BYDAY.split(",") : null;
      var dayMap = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
      var cur = ev.start.date;
      var made = 0, guard = 0;
      while (made < count && guard++ < 1500) {
        if (until && cur > until) break;
        if (cur > to && freq !== "YEARLY") break;
        if (freq === "WEEKLY" && byday) {
          var weekStart = addDays(cur, -new Date(cur + "T00:00:00Z").getUTCDay());
          var dates = byday.map(function (d) {
            return addDays(weekStart, dayMap[d] != null ? dayMap[d] : 0);
          }).sort();
          for (var i = 0; i < dates.length && made < count; i++) {
            if (dates[i] < ev.start.date) continue;
            if (until && dates[i] > until) continue;
            push(dates[i]); made++;
          }
          cur = addDays(cur, 7 * interval);
        } else {
          push(cur); made++;
          if (freq === "DAILY") cur = addDays(cur, interval);
          else if (freq === "WEEKLY") cur = addDays(cur, 7 * interval);
          else if (freq === "MONTHLY" || freq === "YEARLY") {
            var d1 = new Date(cur + "T00:00:00Z");
            var wantDay = d1.getUTCDate();
            d1.setUTCDate(1);
            if (freq === "MONTHLY") d1.setUTCMonth(d1.getUTCMonth() + interval);
            else d1.setUTCFullYear(d1.getUTCFullYear() + interval);
            var lastDay = new Date(Date.UTC(d1.getUTCFullYear(),
              d1.getUTCMonth() + 1, 0)).getUTCDate();
            d1.setUTCDate(Math.min(wantDay, lastDay));
            cur = d1.toISOString().slice(0, 10);
            if (cur > to) break;
          } else break;
        }
      }
    });
    return out.slice(0, 400);
  }
  function importIcsText(text, tab) {
    var events = expandIcs(parseIcs(text));
    if (!events.length) {
      setStatus("取り込める予定が見つかりませんでした。Googleカレンダーから保存したカレンダーファイル（.ics）か確認してください。うまくいかない場合は、予定を手入力で登録してください。", true);
      return;
    }
    loadStore().then(function (store) {
      if (!store || !Array.isArray(store.plans)) {
        throw new Error("アプリのデータを読み込めませんでした。ホームを開いてからもう一度お試しください");
      }
      var result = mergeEvents(store, events, {
        onlyLive: onlyLive(), includePast: includePast(), pruneVanished: false
      });
      return saveStore(store).then(function () { finishSync(result, tab); });
    }).catch(function (err) {
      setStatus(err && err.message ? err.message : "取り込みに失敗しました", true);
    });
  }

  /* ---------- bulk delete of imported work plans ---------- */
  function workPlansIn(store) {
    return (store.plans || []).filter(function (p) {
      return isImportedPlan(p) && isWorkTitle(p.title);
    });
  }
  function deleteImportedWorkPlans() {
    if (busy) return;
    busy = true;
    loadStore().then(function (store) {
      if (!store || !Array.isArray(store.plans)) {
        throw new Error("アプリのデータを読み込めませんでした。ホームを開いてからもう一度お試しください");
      }
      var targets = workPlansIn(store);
      if (!targets.length) {
        setStatus("取り込み済みの仕事予定はありませんでした。", false);
        return null;
      }
      var ok = window.confirm(
        "取り込み済みの仕事予定を" + targets.length + "件削除しますか？\n" +
        "手入力した予定は消えません。削除後は、もう一度同期しても戻りません。");
      if (!ok) return null;
      var targetIds = {};
      targets.forEach(function (p) { targetIds[p.id] = true; });
      store.hiddenCalendarKeys = store.hiddenCalendarKeys || [];
      targets.forEach(function (p) {
        var key = p.date + "|" + p.title;
        if (store.hiddenCalendarKeys.indexOf(key) === -1) {
          store.hiddenCalendarKeys.push(key);
        }
      });
      store.plans = store.plans.filter(function (p) { return !targetIds[p.id]; });
      return saveStore(store).then(function () {
        setStatus("仕事予定を" + targets.length +
          "件削除しました。予定に反映します…", false);
        try { sessionStorage.setItem("oshi-open-tab", "schedule"); } catch (e) {}
        setTimeout(function () { location.reload(); }, 1100);
      });
    }).catch(function (err) {
      setStatus(err && err.message ? err.message : "削除に失敗しました", true);
    }).then(function () { busy = false; });
  }

  /* ---------- UI ---------- */
  var statusEls = [];
  function setStatus(msg, isError) {
    statusEls = statusEls.filter(function (el) { return document.contains(el); });
    statusEls.forEach(function (el) {
      el.textContent = msg;
      el.style.color = isError ? "#d92d20" : "var(--accent-deep)";
      el.style.display = msg ? "block" : "none";
    });
    if (!statusEls.length && msg) {
      var toast = document.createElement("div");
      toast.textContent = msg;
      toast.setAttribute("role", "status");
      toast.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);" +
        "bottom:calc(7rem + env(safe-area-inset-bottom,0px));z-index:60;max-width:90vw;" +
        "background:var(--text);color:var(--bg);font-weight:700;font-size:14px;" +
        "padding:10px 18px;border-radius:999px;box-shadow:0 8px 24px rgba(0,0,0,.25);text-align:center";
      document.body.appendChild(toast);
      setTimeout(function () { toast.remove(); }, 4200);
    }
  }
  function el(tag, css, text) {
    var node = document.createElement(tag);
    if (css) node.style.cssText = css;
    if (text != null) node.textContent = text;
    return node;
  }
  var BTN_PRIMARY = "display:flex;align-items:center;justify-content:center;gap:6px;" +
    "width:100%;border:0;cursor:pointer;border-radius:999px;padding:12px 16px;" +
    "background:var(--accent);color:#fff;font-weight:800;font-size:15px";
  var BTN_SOFT = "display:flex;align-items:center;justify-content:center;gap:6px;" +
    "width:100%;border:0;cursor:pointer;border-radius:999px;padding:11px 16px;" +
    "background:var(--surface-alt);color:var(--accent-deep);font-weight:800;font-size:14px";

  function filePicker(tab) {
    var input = document.createElement("input");
    input.type = "file";
    input.accept = ".ics,text/calendar";
    input.setAttribute("aria-label", "カレンダーファイル（.ics）を選ぶ");
    input.style.display = "none";
    input.addEventListener("change", function () {
      var file = input.files && input.files[0];
      if (!file) return;
      setStatus("「" + file.name + "」を取り込んでいます…", false);
      file.text().then(function (text) { importIcsText(text, tab); })
        .catch(function () { setStatus("ファイルを読めませんでした。予定は手入力でも登録できます。", true); });
    });
    document.body.appendChild(input);
    input.click();
    setTimeout(function () { input.remove(); }, 60000);
  }

  function renderSettings(host) {
    host.innerHTML = "";
    var card = el("section",
      "margin-top:16px;border-radius:24px;background:var(--surface);padding:16px;" +
      "box-shadow:0 1px 3px rgba(58,36,56,.08)");
    card.setAttribute("aria-label", "Googleカレンダー連携");
    card.appendChild(el("h2", "font-size:16px;font-weight:900;margin:0", "Googleカレンダー連携"));
    card.appendChild(el("p",
      "margin:8px 0 0;padding:10px 12px;border-radius:12px;background:var(--surface-alt);" +
      "font-size:12px;font-weight:800;line-height:1.7;color:var(--text)",
      "※現在ベータ版のため、テスト協力者として登録されたGoogleアカウントだけが連携できます。登録されていないアカウントではエラーになります。その場合は予定を手入力してください"));
    card.appendChild(el("p",
      "margin:8px 0 0;font-size:12px;font-weight:700;line-height:1.6;color:var(--dim)",
      "あなたのGoogleアカウントで許可すると、あなたのカレンダーの現場（ライブ・オフ会など）が予定に入ります。カレンダーを見るだけで、書き換えることはありません。連携した予定はこの端末に保存されます。"));

    var last = "";
    try { last = localStorage.getItem(LS_LAST_SYNC) || ""; } catch (e) {}
    var statusLine = el("p", "margin:8px 0 0;font-size:13px;font-weight:800;color:var(--text)",
      last
        ? "前回連携：" + new Date(last).toLocaleString("ja-JP")
        : clientId()
          ? "まだ連携していません"
          : "現在、Googleカレンダー連携は使えません。予定は手入力で登録してください");
    card.appendChild(statusLine);

    var syncBtn = el("button", BTN_PRIMARY + ";margin-top:12px",
      "Googleアカウントで連携して同期");
    syncBtn.type = "button";
    syncBtn.addEventListener("click", function () { syncWithGoogle("schedule"); });
    card.appendChild(syncBtn);

    var liveLabel = el("label",
      "display:flex;align-items:center;gap:10px;margin-top:12px;font-weight:700;font-size:14px;cursor:pointer");
    var liveCheck = document.createElement("input");
    liveCheck.type = "checkbox";
    liveCheck.checked = onlyLive();
    liveCheck.style.cssText = "width:20px;height:20px;accent-color:#ff4d8d";
    liveCheck.setAttribute("aria-label", "現場らしい予定だけ取り込む");
    liveCheck.addEventListener("change", function () {
      try { localStorage.setItem(LS_ONLY_LIVE, liveCheck.checked ? "1" : "0"); } catch (e) {}
      setStatus(liveCheck.checked
        ? "現場らしい予定だけ取り込む設定にしました。上のボタンでもう一度同期すると、取り込み済みの仕事など現場らしくない今後の予定は消えます（手入力・編集した予定と過去の予定は残ります）。"
        : "チェックを外しました。仕事や日常の予定も含めて取り込みます。上のボタンでもう一度同期すると反映されます。", false);
    });
    liveLabel.appendChild(liveCheck);
    liveLabel.appendChild(document.createTextNode("現場らしい予定だけ取り込む（仕事や日常の予定は除く）"));
    card.appendChild(liveLabel);

    var pastLabel = el("label",
      "display:flex;align-items:flex-start;gap:10px;margin-top:12px;font-weight:700;font-size:14px;cursor:pointer");
    var pastCheck = document.createElement("input");
    pastCheck.type = "checkbox";
    pastCheck.checked = includePast();
    pastCheck.style.cssText =
      "width:20px;height:20px;flex:none;margin-top:1px;accent-color:#ff4d8d";
    pastCheck.setAttribute("aria-label", "過去のスケジュールも反映する");
    pastCheck.addEventListener("change", function () {
      try {
        localStorage.setItem(LS_INCLUDE_PAST, pastCheck.checked ? "1" : "0");
      } catch (e) {}
      setStatus(pastCheck.checked
        ? "過去のスケジュールも反映する設定にしました。上のボタンでもう一度同期すると、過去" +
          PAST_DAYS + "日分の現場の予定も取り込まれます（予定画面の「過去の予定」から見られます）。"
        : "チェックを外しました。次からは今日以降の予定だけ同期します。取り込み済みの過去の予定は消えずに残ります。", false);
    });
    pastLabel.appendChild(pastCheck);
    var pastText = el("span", "line-height:1.5");
    pastText.appendChild(document.createTextNode("過去のスケジュールも反映する"));
    pastText.appendChild(el("span",
      "display:block;font-size:12px;font-weight:700;line-height:1.6;color:var(--dim)",
      "チェックすると過去" + PAST_DAYS +
      "日分の予定も取り込みます。チェックなしは今日以降の予定だけです。"));
    pastLabel.appendChild(pastText);
    card.appendChild(pastLabel);
    // 仕事など現場に関係ない取り込み済み予定がある場合だけ、整理用ボタンを出す
    var workNote = el("p",
      "display:none;margin:8px 0 0;font-size:12px;font-weight:700;line-height:1.6;color:var(--dim)",
      "仕事など現場に関係ない予定が取り込まれているため、下のボタンでまとめて削除できます（手入力した予定は消えません。削除後は同期しても戻りません）。");
    card.appendChild(workNote);
    var workBtn = el("button", BTN_SOFT + ";display:none;margin-top:10px",
      "取り込み済みの仕事予定を一括削除");
    workBtn.type = "button";
    workBtn.addEventListener("click", deleteImportedWorkPlans);
    card.appendChild(workBtn);
    loadStore().then(function (store) {
      if (!store || !Array.isArray(store.plans)) return;
      var n = workPlansIn(store).length;
      if (!n) return;
      workNote.style.display = "block";
      workBtn.style.display = "flex";
      workBtn.textContent = "取り込み済みの仕事予定を一括削除（" + n + "件）";
    }).catch(function () {});

    var icsDetails = el("details", "margin-top:14px");
    var icsSummary = el("summary",
      "cursor:pointer;font-size:13px;font-weight:800;color:var(--accent-deep)",
      "その他の取り込み方法（パソコン向け）");
    icsDetails.appendChild(icsSummary);
    icsDetails.appendChild(el("p",
      "margin:8px 0 0;font-size:12px;font-weight:700;line-height:1.7;color:var(--dim)",
      "パソコンでGoogleカレンダーを開き、「設定」→「インポート／エクスポート」→「エクスポート」で保存したカレンダーファイル（.ics。zipファイルの中に入っています）を取り込む方法です。ふだんは、予定を手入力するか、上の連携を使ってください。"));
    var icsBtn = el("button", BTN_SOFT + ";margin-top:10px",
      "カレンダーファイル（.ics）を選んで取り込む");
    icsBtn.type = "button";
    icsBtn.addEventListener("click", function () { filePicker("schedule"); });
    icsDetails.appendChild(icsBtn);

    var status = el("p", "display:none;margin:10px 0 0;font-size:13px;font-weight:800;line-height:1.6");
    status.setAttribute("role", "status");
    card.appendChild(status);
    statusEls.push(status);
    card.appendChild(icsDetails);

    var links = el("p",
      "margin:14px 0 0;font-size:12px;font-weight:700;line-height:1.9;color:var(--dim)");
    links.innerHTML =
      '<a href="about.html" style="color:var(--accent-deep)">アプリについて</a> ・ ' +
      '<a href="privacy.html" style="color:var(--accent-deep)">プライバシーポリシー</a> ・ ' +
      '<a href="terms.html" style="color:var(--accent-deep)">利用規約</a><br>' +
      '連携をやめたい場合は、<a href="https://myaccount.google.com/permissions" ' +
      'target="_blank" rel="noopener" style="color:var(--accent-deep)">' +
      'Googleアカウントの権限設定</a>から、このアプリへの許可を取り消してください。';
    card.appendChild(links);
    host.appendChild(card);
  }

  function renderSchedule(host) {
    host.innerHTML = "";
    var wrap = el("div", "display:flex;gap:8px;margin-top:8px");
    var syncBtn = el("button",
      "flex:1;border:0;cursor:pointer;border-radius:999px;padding:10px 12px;" +
      "background:var(--surface);color:var(--accent-deep);font-weight:800;font-size:13px;" +
      "box-shadow:0 1px 3px rgba(58,36,56,.08)",
      "Googleカレンダーと同期");
    syncBtn.type = "button";
    syncBtn.addEventListener("click", function () { syncWithGoogle("schedule"); });
    wrap.appendChild(syncBtn);
    host.appendChild(wrap);
    host.appendChild(el("p",
      "margin:6px 0 0;font-size:11px;font-weight:700;line-height:1.6;color:var(--dim);text-align:center",
      "※Googleカレンダー連携は現在、テスト協力者として登録されたアカウントだけが使えます。登録されていない場合は予定を手入力してください。"));
    var status = el("p",
      "display:none;margin:8px 0 0;font-size:13px;font-weight:800;line-height:1.6;text-align:center");
    status.setAttribute("role", "status");
    host.appendChild(status);
    statusEls.push(status);
  }

  function mount() {
    var settings = document.getElementById("gcal-settings");
    if (settings && !settings.dataset.gcalMounted) {
      settings.dataset.gcalMounted = "1";
      renderSettings(settings);
    }
    var schedule = document.getElementById("gcal-schedule");
    if (schedule && !schedule.dataset.gcalMounted) {
      schedule.dataset.gcalMounted = "1";
      renderSchedule(schedule);
    }
  }
  var observer = new MutationObserver(mount);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount);
  } else {
    mount();
  }
})();
