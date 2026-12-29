/* 追加機能オーバーレイ（本体 assets/app.js は原則編集しない）。
   - シェア画像生成（推して○日／月・年のチェキ枚数／ガチャ結果／おみくじ結果）
     Canvasで端末内完結。画像にフッター文言は入れない。
     入るのは推しの名前・日数・枚数・結果など、ユーザーが選んだものだけ。
   - チケット当落・入金期限・申込締切の管理（予定タブ＋ホームの近い期限）
     データは localStorage "oshi-ticket-deadlines-v1" に保存し、
     バックアップv3にも含める（本体側の書き出し／復元に小さな継ぎ足しあり）。
   - バックアップ自動リマインド（ホーム、閉じたら7日間出さない）と
     設定画面の復元ガイド。
   Reactが管理するノードは移動しない（隠す・付け足すだけ）。
   MutationObserver は差分チェック付きで、同じ状態では何も書かない
   （入力中のフォームを描き直して消さないため）。 */
(function () {
  "use strict";

  var LS_DEADLINES = "oshi-ticket-deadlines-v1";
  var LS_BACKUP_META = "oshi-cheki-backup-meta";
  var LS_SNOOZE = "oshi-backup-reminder-snooze-until";
  var DEADLINE_TYPES = [
    { id: "apply", label: "申込締切", color: "#2b9fd8" },
    { id: "result", label: "当落発表", color: "#8b7cf6" },
    { id: "payment", label: "入金期限", color: "#d92b4f" }
  ];

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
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
  // 日本時間の今日（YYYY-MM-DD）。本体の Wo() と同じ基準。
  function todayJst() {
    return new Date(Date.now() + 32400000).toISOString().slice(0, 10);
  }
  function dateDiffDays(from, to) {
    var a = Date.parse(from + "T00:00:00Z");
    var b = Date.parse(to + "T00:00:00Z");
    if (isNaN(a) || isNaN(b)) return null;
    return Math.round((b - a) / 86400000);
  }
  function fmtDate(d) {
    var p = String(d || "").split("-");
    if (p.length !== 3) return d || "";
    var dt = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
    var w = ["日", "月", "火", "水", "木", "金", "土"][dt.getUTCDay()];
    return (+p[1]) + "/" + (+p[2]) + "（" + w + "）";
  }

  /* ---------- データ読み込み（IndexedDBを読むだけ） ---------- */
  // v34緊急: 画面変化のたびに全状態（チェキ画像込み）を読み直すと
  // iOS PWAでメモリ逼迫→クラッシュ再読み込みになるため、読み込み結果を
  // キャッシュし、store-v1への書き込みを検知したときだけ読み直す。
  var storeCache = null, storeCacheAt = 0;
  try {
    var proto = window.IDBObjectStore && IDBObjectStore.prototype;
    if (proto && proto.put && !proto.__oshiFeaturesPutPatched) {
      var origPut = proto.put;
      proto.put = function () {
        if (arguments[1] === "store-v1") { storeCache = null; }
        return origPut.apply(this, arguments);
      };
      proto.__oshiFeaturesPutPatched = true;
    }
  } catch (e) {}
  function loadStore() {
    if (storeCache && Date.now() - storeCacheAt < 30000) return storeCache;
    storeCacheAt = Date.now();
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

  /* ---------- チケット期限データ ---------- */
  function loadDeadlines() {
    try {
      var v = JSON.parse(lsGet(LS_DEADLINES) || "[]");
      if (!Array.isArray(v)) return [];
      return v.filter(function (d) {
        return d && typeof d.title === "string" && d.title &&
          /^\d{4}-\d{2}-\d{2}$/.test(d.date || "");
      });
    } catch (e) { return []; }
  }
  function saveDeadlines(list) { lsSet(LS_DEADLINES, JSON.stringify(list)); }
  function typeOf(id) {
    for (var i = 0; i < DEADLINE_TYPES.length; i++) {
      if (DEADLINE_TYPES[i].id === id) return DEADLINE_TYPES[i];
    }
    return DEADLINE_TYPES[0];
  }
  function sortDeadlines(list) {
    return list.slice().sort(function (a, b) {
      if (!!a.done !== !!b.done) return a.done ? 1 : -1;
      var ka = a.date + "T" + (a.time || "23:59");
      var kb = b.date + "T" + (b.time || "23:59");
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
  }
  function daysLeft(d, today) { return dateDiffDays(today || todayJst(), d.date); }
  function leftLabel(d, today) {
    var n = daysLeft(d, today);
    if (n === null) return "";
    if (d.done) return "完了";
    if (n < 0) return "期限切れ（" + (-n) + "日前）";
    if (n === 0) return "今日まで！";
    if (n === 1) return "明日まで";
    return "あと" + n + "日";
  }

  /* ---------- シェア画像（Canvas） ---------- */
  function wrapText(ctx, text, maxWidth) {
    var lines = [];
    var cur = "";
    String(text || "").split("").forEach(function (ch) {
      if (ch === "\n") { lines.push(cur); cur = ""; return; }
      if (ctx.measureText(cur + ch).width > maxWidth && cur) {
        lines.push(cur); cur = ch;
      } else { cur += ch; }
    });
    if (cur) lines.push(cur);
    return lines;
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  // 文字が maxWidth に収まるまでフォントを縮める。それでも収まらなければ
  // 末尾を「…」で省略して返す（フォントは ctx に設定済み）。
  function fitText(ctx, text, maxWidth, weight, startSize, minSize) {
    var size = startSize;
    var s = String(text || "");
    ctx.font = weight + " " + size + "px sans-serif";
    while (ctx.measureText(s).width > maxWidth && size > minSize) {
      size -= 2;
      ctx.font = weight + " " + size + "px sans-serif";
    }
    if (ctx.measureText(s).width > maxWidth) {
      while (s.length > 1 && ctx.measureText(s + "…").width > maxWidth) {
        s = s.slice(0, -1);
      }
      s += "…";
    }
    return s;
  }
  // 画像を枠いっぱいに切り取って描く（object-fit: cover 相当）。
  function imageSize(img) {
    return {
      w: (img && (img.naturalWidth || img.width)) || 1,
      h: (img && (img.naturalHeight || img.height)) || 1
    };
  }
  function drawCover(ctx, img, x, y, w, h) {
    var size = imageSize(img);
    var scale = Math.max(w / size.w, h / size.h);
    var sw = w / scale, sh = h / scale;
    var sx = (size.w - sw) / 2, sy = (size.h - sh) / 2;
    ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  }
  // 端末内の画像（data:／blob:）だけを読み込む。外部URLは使わない
  // （外部送信なし・Canvas汚染なし）。失敗したら null。
  function loadShareImage(src) {
    return new Promise(function (resolve) {
      if (!src || !/^(data:|blob:)/.test(src)) { resolve(null); return; }
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { resolve(null); };
      img.src = src;
    });
  }
  // 全数コラージュ用。原寸画像を同時に保持せず、1枚ずつ読み込んで
  // 小さなCanvasへ縮小してから次へ進む（134枚でもメモリを抑える）。
  function loadShareThumbnail(src, maxSize) {
    return loadShareImage(src).then(function (img) {
      if (!img) return null;
      var size = imageSize(img);
      var scale = Math.min(1, maxSize / Math.max(size.w, size.h));
      var canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(size.w * scale));
      canvas.height = Math.max(1, Math.round(size.h * scale));
      var ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      try { img.src = ""; } catch (e) {}
      return canvas;
    });
  }
  function loadCollageThumbnails(urls) {
    var maxSize = urls.length > 60 ? 128 : urls.length > 20 ? 160 : 240;
    var out = [];
    var chain = Promise.resolve();
    urls.forEach(function (src) {
      chain = chain.then(function () {
        return loadShareThumbnail(src, maxSize).then(function (thumb) {
          out.push(thumb);
        });
      });
    });
    return chain.then(function () { return out; });
  }
  // チェキ風の白フチフレームで1枚描く（中心 cx,cy・幅 w・回転 rot）。
  // 横向きチェキは横長のフレームにして、左右が切り取られないようにする。
  function drawChekiFrame(ctx, img, cx, cy, w, rot, logo) {
    var size = imageSize(img);
    var landscape = img && size.w > size.h * 1.02;
    var h = landscape ? w * 0.78 : w * 1.24, pad = Math.max(2, w * 0.07);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot || 0);
    ctx.shadowColor = "rgba(58,20,50,0.35)";
    ctx.shadowBlur = w < 110 ? 6 : 24;
    ctx.shadowOffsetY = w < 110 ? 3 : 10;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    if (img) {
      drawCover(ctx, img, -w / 2 + pad, -h / 2 + pad,
        Math.max(1, w - pad * 2), Math.max(1, h - pad * 3.4));
    } else {
      // 読み込めなかった1枚も、枚数どおり枠として残す。
      ctx.fillStyle = "#f7e8f0";
      ctx.fillRect(-w / 2 + pad, -h / 2 + pad,
        Math.max(1, w - pad * 2), Math.max(1, h - pad * 3.4));
    }
    // 各チェキの白フチ下部（写真には被らない余白）に、小さく薄い
    // ロゴ刻印を入れる。大きいチェキではアイコン＋「チェキポケ」文字、
    // 小さいチェキ（134枚等）ではアイコンだけを点のように入れて
    // フレームを汚さない。
    var bottomH = pad * 2.4;
    var stampY = h / 2 - bottomH / 2;
    var iconSize = Math.min(bottomH * 0.76, w * 0.14);
    if (iconSize >= 4) {
      ctx.save();
      var showText = w >= 110;
      var fontSize = Math.max(9, Math.min(bottomH * 0.52, w * 0.085));
      ctx.font = "800 " + fontSize + "px sans-serif";
      var textW = showText ? ctx.measureText("チェキポケ").width : 0;
      var gap = showText ? iconSize * 0.28 : 0;
      var totalW = (logo ? iconSize + gap : 0) + textW;
      var sx = w / 2 - pad * 0.7 - totalW;
      if (logo) {
        ctx.globalAlpha = 0.5;
        ctx.save();
        roundRect(ctx, sx, stampY - iconSize / 2, iconSize, iconSize,
          iconSize * 0.28);
        ctx.clip();
        ctx.drawImage(logo, sx, stampY - iconSize / 2, iconSize, iconSize);
        ctx.restore();
        ctx.globalAlpha = 1;
        sx += iconSize + gap;
      }
      if (showText) {
        ctx.fillStyle = "rgba(194,24,91,0.55)";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText("チェキポケ", sx, stampY + fontSize * 0.04);
        ctx.textBaseline = "alphabetic";
        ctx.textAlign = "center";
      }
      ctx.restore();
    }
    ctx.restore();
    return h;
  }

  // チェキポケのロゴ（icon.svg＝ポケット切り出し）。シェア画像生成時に
  // 1回だけ読み込んでキャッシュする（起動時には読まない）。
  var shareLogoPromise = null;
  function loadShareLogo() {
    if (!shareLogoPromise) {
      // loadShareImageはdata:/blob:専用のため、同一オリジンのicon.svgは
      // 直接読み込む。
      shareLogoPromise = new Promise(function (resolve) {
        var img = new Image();
        img.onload = function () { resolve(img); };
        img.onerror = function () { resolve(null); };
        img.src = "icon.svg";
      }).then(function (img) {
        // SVGがCanvasを汚染する環境ではtoBlobが失敗するため、
        // 小さなCanvasで試し描きして使えるか確認する。
        if (!img) return null;
        try {
          var t = document.createElement("canvas");
          t.width = 8; t.height = 8;
          var tc = t.getContext("2d");
          tc.drawImage(img, 0, 0, 8, 8);
          tc.getImageData(0, 0, 1, 1);
          return img;
        } catch (e) { return null; }
      });
    }
    return shareLogoPromise;
  }
  // ロゴバッジを右下に描く（白い丸みピル＋ポケットロゴ＋「チェキポケ」）。
  // タイトル・枚数は中央〜上部にあるため邪魔しない。フッター文言は入れない。
  function drawLogoBadge(ctx, W, H, logo) {
    var bw = 348, bh = 104, bx = W - bw - 36, by = H - bh - 36;
    ctx.save();
    ctx.shadowColor = "rgba(58,20,50,0.35)";
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = "rgba(255,255,255,0.97)";
    roundRect(ctx, bx, by, bw, bh, 52);
    ctx.fill();
    ctx.restore();
    if (logo) {
      ctx.save();
      roundRect(ctx, bx + 12, by + 12, bh - 24, bh - 24, 24);
      ctx.clip();
      // icon.svgは正方形viewBoxのみで固有サイズがないため、全面を描く。
      ctx.drawImage(logo, bx + 12, by + 12, bh - 24, bh - 24);
      ctx.restore();
    }
    ctx.fillStyle = "#c2185b";
    ctx.font = "900 42px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("チェキポケ", bx + bh + 4, by + bh / 2 + 15);
    ctx.textAlign = "center";
  }

  // 乱雑タイプ：グリッドの行列には並べず、画像のフレーム（外枠）に
  // 沿ってチェキを散らす。外側の輪から内側へ、位置・角度・大きさを
  // ばらつかせて置き、中央カード（タイトル・枚数）は最後に描いて
  // 読めるようにする。全数入る大きさを自動で選ぶ。
  function scatterSeeded(i, salt) {
    var x = Math.sin((i + 1) * 127.1 + salt * 311.7) * 43758.5453;
    return x - Math.floor(x);
  }
  function drawScatterShare(canvas, ctx, W, H, spec, collage, color, logo) {
    var n = collage.length;
    // 中央カード（タイトル・枚数）
    var cardW = n <= 20 ? 660 : 620, cardH = n <= 8 ? 540 : 500;
    var cardX = (W - cardW) / 2, cardY = (H - cardH) / 2;
    // フレームに沿った輪（外側→内側）の候補点を集める。
    function collect(w) {
      var pts = [];
      var step = w * 0.88;
      for (var layer = 0; layer < 40; layer++) {
        var x0 = w * 0.58 + layer * step, x1 = W - w * 0.58 - layer * step;
        var y0 = w * 0.72 + layer * step, y1 = H - w * 0.72 - layer * step;
        if (x1 - x0 < w * 0.4 || y1 - y0 < w * 0.4) break;
        var rw = x1 - x0, rh = y1 - y0, per = 2 * (rw + rh);
        var count = Math.max(4, Math.floor(per / (w * 1.0)));
        var phase = scatterSeeded(layer, 7) * per;
        for (var j = 0; j < count; j++) {
          var d = (phase + per * j / count) % per;
          var x, y, tx, ty; // 位置と接線方向
          if (d < rw) { x = x0 + d; y = y0; tx = 1; ty = 0; }
          else if (d < rw + rh) { x = x1; y = y0 + (d - rw); tx = 0; ty = 1; }
          else if (d < 2 * rw + rh) { x = x1 - (d - rw - rh); y = y1; tx = -1; ty = 0; }
          else { x = x0; y = y1 - (d - 2 * rw - rh); tx = 0; ty = -1; }
          var idx = layer * 1000 + j;
          var along = (scatterSeeded(idx, 1) - 0.5) * 2 * w * 0.16;
          var perp = (scatterSeeded(idx, 2) - 0.5) * 2 * w * 0.14;
          x += tx * along - ty * perp;
          y += ty * along + tx * perp;
          // 中央カードに中心が入り込む点は使わない（文字を隠さない）。
          var ex = w * 0.34;
          if (x > cardX - ex && x < cardX + cardW + ex &&
              y > cardY - ex && y < cardY + cardH + ex) continue;
          x = Math.max(w * 0.44, Math.min(W - w * 0.44, x));
          y = Math.max(w * 0.58, Math.min(H - w * 0.58, y));
          pts.push({ x: x, y: y, layer: layer });
        }
      }
      return pts;
    }
    // 全数入る最大のチェキ幅を選ぶ。
    var maxW = n <= 2 ? 300 : n <= 8 ? 245 : n <= 20 ? 215 :
      n <= 60 ? 145 : 112;
    var frameW = 36, points = [];
    for (var w = maxW; w >= 36; w -= 2) {
      points = collect(w);
      if (points.length >= n) { frameW = w; break; }
      frameW = w;
    }
    // 候補全体から均等に拾い、外枠から内側までまんべんなく散らす。
    var chosen = [];
    for (var i = 0; i < n; i++) {
      chosen.push(points[Math.floor(i * points.length / n)]);
    }
    // 中央カードと文字を先に描き、チェキはカードの縁に少し重ねて
    // 散らす（カード裏に隠れるチェキを作らない。中心はカード外に
    // 置くので文字は読める）。
    ctx.save();
    ctx.shadowColor = "rgba(58,20,50,0.30)";
    ctx.shadowBlur = 36;
    ctx.shadowOffsetY = 12;
    ctx.fillStyle = "rgba(255,255,255,0.97)";
    roundRect(ctx, cardX, cardY, cardW, cardH, 48);
    ctx.fill();
    ctx.restore();
    ctx.textAlign = "center";
    ctx.fillStyle = "#c2185b";
    ctx.font = "800 38px sans-serif";
    ctx.fillText(spec.kicker || "チェキポケ", W / 2, cardY + 118);
    ctx.fillStyle = "#3a2438";
    ctx.font = "900 50px sans-serif";
    var titleLines = wrapText(ctx, spec.title || spec.name || "",
      cardW - 70).slice(0, 2);
    titleLines.forEach(function (line, i) {
      ctx.fillText(line, W / 2, cardY + 192 + i * 66);
    });
    var bigY = cardY + 192 + titleLines.length * 66 + 118;
    ctx.fillStyle = color;
    var big = fitText(ctx, String(spec.big || ""), cardW - 80, "900", 118, 60);
    ctx.fillText(big, W / 2, bigY);
    if (spec.sub) {
      ctx.fillStyle = "#7d5a70";
      ctx.font = "800 38px sans-serif";
      wrapText(ctx, spec.sub, cardW - 90).slice(0, 2).forEach(function (line, i) {
        ctx.fillText(line, W / 2, bigY + 66 + i * 50);
      });
    }
    var maxRot = n > 60 ? 0.24 : 0.36;
    chosen.forEach(function (pt, i) {
      if (!pt) return;
      var size = frameW * (0.90 + scatterSeeded(i, 4) * 0.20);
      var rot = (scatterSeeded(i, 3) - 0.5) * 2 * maxRot;
      drawChekiFrame(ctx, collage[i], pt.x, pt.y, Math.max(18, size), rot, logo);
    });
    return canvas;
  }
  // spec: {kicker, title, name, group, big, sub, color, photo, collage}
  // photo は推しの写真1枚、collage は期間内チェキの配列（どちらも data URL）。
  // images は読み込み済み {photo: Image|null, collage: [Image]}。
  function drawShareImage(spec, images) {
    images = images || {};
    var rawCollage = images.collage || [];
    var layout = spec.layout === "scatter" ? "scatter" : "grid";
    // 整列は枚数が少なくてもグリッド用に縦長にする。乱雑は8枚以下なら
    // 従来どおり周りにちりばめる正方形、9枚以上は縦長に全数散らす。
    var tall = rawCollage.length > 8 ||
      (layout === "grid" && rawCollage.length > 0);
    var W = 1080, H = tall ? 1350 : 1080;
    var canvas = document.createElement("canvas");
    canvas.width = W; canvas.height = H;
    var ctx = canvas.getContext("2d");
    var color = /^#[0-9a-fA-F]{6}$/.test(spec.color || "") ? spec.color : "#ff4d8d";
    var grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, color);
    grad.addColorStop(0.6, "#ff4d8d");
    grad.addColorStop(1, "#8b7cf6");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    // 飾りの丸
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = "#ffffff";
    [[120, 140, 150], [960, 220, 190], [880, 900, 130], [150, 930, 100],
     [540, 90, 60]].forEach(function (c) {
      ctx.beginPath(); ctx.arc(c[0], c[1], c[2], 0, Math.PI * 2); ctx.fill();
    });
    ctx.globalAlpha = 1;
    var collage = rawCollage;
    if (layout === "scatter" && collage.length) {
      drawScatterShare(canvas, ctx, W, H, spec, collage, color, images.logo);
      drawLogoBadge(ctx, W, H, images.logo);
      return canvas;
    }
    var hasPhoto = !!images.photo;
    // 中央カード（写真ありのときは少し大きくする）
    var gridMode = tall;
    var cardY = gridMode ? 54 : hasPhoto ? 170 : 230;
    var cardH = gridMode ? H - 108 : hasPhoto ? 740 : 620;
    ctx.fillStyle = "rgba(255,255,255,0.96)";
    roundRect(ctx, 90, cardY, W - 180, cardH, 48);
    ctx.fill();
    ctx.textAlign = "center";
    ctx.fillStyle = "#c2185b";
    ctx.font = "800 " + (gridMode ? 36 : 40) + "px sans-serif";
    ctx.fillText(spec.kicker || "チェキポケ", W / 2,
      cardY + (gridMode ? 62 : 78));

    var cursorY = cardY + (gridMode ? 88 : 118); // 次の要素の上端
    if (hasPhoto) {
      // 推しの写真（角丸・推しカラーの枠）
      var pw = 250, ph = 250, px = (W - pw) / 2, py = cursorY;
      ctx.save();
      roundRect(ctx, px, py, pw, ph, 40);
      ctx.clip();
      drawCover(ctx, images.photo, px, py, pw, ph);
      ctx.restore();
      ctx.strokeStyle = color;
      ctx.lineWidth = 8;
      roundRect(ctx, px, py, pw, ph, 40);
      ctx.stroke();
      cursorY = py + ph + 22;
    }

    if (spec.name) {
      // 名前とグループ名は行を分ける。長いグループ名は文字を縮めて収める。
      ctx.fillStyle = "#3a2438";
      var nameText = fitText(ctx, spec.name, W - 280, "900",
        hasPhoto ? 56 : 62, 34);
      cursorY += hasPhoto ? 52 : 66;
      ctx.fillText(nameText, W / 2, cursorY);
      if (spec.group) {
        ctx.fillStyle = "#7d5a70";
        var groupText = fitText(ctx, "（" + spec.group + "）", W - 280,
          "800", 40, 26);
        cursorY += 54;
        ctx.fillText(groupText, W / 2, cursorY);
      }
      cursorY += 30;
    } else {
      ctx.fillStyle = "#3a2438";
      ctx.font = "900 " + (gridMode ? 50 : 58) + "px sans-serif";
      var titleLines = wrapText(ctx, spec.title || "", W - 300).slice(0, 2);
      titleLines.forEach(function (line, i) {
        ctx.fillText(line, W / 2,
          cursorY + (gridMode ? 42 : 48) + i * (gridMode ? 60 : 72));
      });
      cursorY += (gridMode ? 42 : 48) +
        titleLines.length * (gridMode ? 60 : 72);
    }

    var bigY = cursorY + (gridMode ? 92 : hasPhoto ? 118 : 130);
    ctx.fillStyle = color;
    var big = fitText(ctx, String(spec.big || ""), W - 260, "900",
      gridMode ? 104 : hasPhoto ? 132 : 150, 60);
    ctx.fillText(big, W / 2, bigY);
    if (spec.sub) {
      ctx.fillStyle = "#7d5a70";
      ctx.font = "800 " + (gridMode ? 36 : 42) + "px sans-serif";
      wrapText(ctx, spec.sub, W - 300).slice(0, 2).forEach(function (line, i) {
        ctx.fillText(line, W / 2,
          bigY + (gridMode ? 58 : 72) + i * (gridMode ? 46 : 56));
      });
    }

    if (collage.length && gridMode) {
      // 期間内の全チェキを入れる。整列はグリッド、乱雑は少し傾けて
      // ずらしながら散らす。どちらも枚数に応じて列数を決め、
      // 134枚でも全枚数が1枚の画像に入るようにする。
      var gridX = 92, gridW = W - 184;
      var gridY = bigY + (spec.sub ? 92 : 48);
      var gridH = cardY + cardH - 42 - gridY;
      var bestCols = 1, bestScore = -1;
      for (var cols = 1; cols <= collage.length; cols++) {
        var rowsTry = Math.ceil(collage.length / cols);
        var cellWTry = gridW / cols, cellHTry = gridH / rowsTry;
        // 縦チェキ（幅:高さ≒0.8）が大きく入る列数を選ぶ。
        var score = Math.min(cellWTry / 0.8, cellHTry);
        if (score > bestScore) { bestScore = score; bestCols = cols; }
      }
      var rows = Math.ceil(collage.length / bestCols);
      var cellW = gridW / bestCols, cellH = gridH / rows;
      // 乱雑配置用の決定的な疑似乱数（毎回同じ散らばり方になる）。
      var seeded = function (i, salt) {
        var x = Math.sin((i + 1) * 127.1 + salt * 311.7) * 43758.5453;
        return x - Math.floor(x);
      };
      collage.forEach(function (img, i) {
        var col = i % bestCols, row = Math.floor(i / bestCols);
        var size = imageSize(img);
        var landscape = img && size.w > size.h * 1.02;
        var frameW, cx = gridX + cellW * (col + 0.5);
        var cy = gridY + cellH * (row + 0.5), rot = 0;
        if (layout === "scatter") {
          // 少し大きめにして重なりを作り、位置と傾きをずらす。
          // 重なりは少しだけにして、どのチェキも完全には隠れない。
          frameW = landscape
            ? Math.min(cellW * 1.06, cellH * 1.24)
            : Math.min(cellW * 1.02, cellH * 0.82);
          var jitter = collage.length > 60 ? 0.10 : 0.16;
          cx += (seeded(i, 1) - 0.5) * 2 * cellW * jitter;
          cy += (seeded(i, 2) - 0.5) * 2 * cellH * jitter;
          var maxRot = collage.length > 60 ? 0.10 : 0.16;
          rot = (seeded(i, 3) - 0.5) * 2 * maxRot;
          // カードからはみ出さないよう中心を寄せる。
          cx = Math.max(gridX + frameW * 0.42,
            Math.min(gridX + gridW - frameW * 0.42, cx));
          cy = Math.max(gridY + frameW * 0.52,
            Math.min(gridY + gridH - frameW * 0.52, cy));
        } else {
          frameW = landscape
            ? Math.min(cellW * 0.94, cellH * 1.12)
            : Math.min(cellW * 0.90, cellH * 0.72);
        }
        drawChekiFrame(ctx, img, cx, cy, Math.max(18, frameW), rot, images.logo);
      });
    } else if (collage.length) {
      // 乱雑タイプ・8枚以下はフレームの周りにちりばめる（全枚数表示）。
      var spots = collage.length <= 2
        ? [[195, 708, 235, -0.10], [885, 708, 235, 0.10]]
        : [
          [125, 232, 195, -0.14], [955, 232, 195, 0.12],
          [126, 798, 190, 0.12], [954, 798, 190, -0.12],
          [112, 545, 182, 0.10], [968, 545, 182, -0.10],
          [540, 160, 168, -0.05], [308, 160, 158, 0.08]
        ];
      collage.forEach(function (img, i) {
        var s = spots[i];
        if (s) drawChekiFrame(ctx, img, s[0], s[1], s[2], s[3], images.logo);
      });
    }
    drawLogoBadge(ctx, W, H, images.logo);
    return canvas;
  }

  var shareModal = null;
  var shareObjectUrl = null;
  function closeShareModal() {
    if (shareModal) { shareModal.remove(); shareModal = null; }
    if (shareObjectUrl) {
      try { URL.revokeObjectURL(shareObjectUrl); } catch (e) {}
      shareObjectUrl = null;
    }
  }
  function openShareModal(spec, filename) {
    closeShareModal();
    // 全数生成は少し時間がかかるため、先に生成中表示を出す。
    shareModal = el("div",
      "position:fixed;inset:0;z-index:80;background:rgba(0,0,0,.6);" +
      "display:flex;align-items:center;justify-content:center;padding:20px;" +
      "box-sizing:border-box");
    shareModal.setAttribute("role", "dialog");
    shareModal.setAttribute("aria-modal", "true");
    shareModal.setAttribute("aria-label", "シェア画像を作成中");
    shareModal.appendChild(el("div",
      "background:var(--surface,#fff);border-radius:24px;padding:28px 24px;" +
      "width:100%;max-width:320px;box-sizing:border-box;text-align:center;" +
      "font-size:15px;font-weight:900",
      "シェア画像を作成中…"));
    document.body.appendChild(shareModal);
    // 推しの写真は1枚、期間内チェキは全数を1枚ずつ縮小しながら読む。
    return loadShareImage(spec.photo).then(function (photo) {
      return loadCollageThumbnails(spec.collage || []).then(function (collage) {
        return loadShareLogo().then(function (logo) {
          closeShareModal();
          return openShareModalWith(spec, filename, {
            photo: photo,
            collage: collage,
            logo: logo
          });
        });
      });
    }).catch(function () {
      closeShareModal();
    });
  }
  function openShareModalWith(spec, filename, images) {
    var canvas = drawShareImage(spec, images);
    // v42: 保存ボタンの無反応対策。
    // 旧実装は保存=aタグdownload+巨大dataURLで、iOS PWAではdownload属性が
    // 無視されて無反応に見えた。共有もタップ後に非同期でtoBlobしてから
    // navigator.shareを呼ぶため、iOSのユーザー操作判定を失って失敗し、
    // エラーを握りつぶしていた。
    // 対策：モーダル表示時に先にBlob/File/URLを用意し、タップ時は同期的に
    // 発火する。失敗時は無反応にせず理由と長押し保存の案内を表示する。
    // v44: 保存と共有の役割を分離。保存＝カメラロール保存（iOSは長押し
    // 保存モード、PC等はダウンロード）、共有＝Instagram等への共有シート。
    // どちらも同じ共有シートになる状態を解消した。
    var blob = null, file = null, objectUrl = null, ready = false;
    shareModal = el("div",
      "position:fixed;inset:0;z-index:80;background:rgba(0,0,0,.6);" +
      "display:flex;align-items:center;justify-content:center;padding:20px;" +
      "box-sizing:border-box");
    shareModal.setAttribute("role", "dialog");
    shareModal.setAttribute("aria-modal", "true");
    shareModal.setAttribute("aria-label", "シェア画像");
    var box = el("div",
      "background:var(--surface,#fff);border-radius:24px;padding:16px;" +
      "width:100%;max-width:380px;max-height:92dvh;overflow-y:auto;" +
      "box-sizing:border-box;text-align:center");
    box.appendChild(el("h2", "font-size:16px;font-weight:900;margin:0 0 10px",
      "シェア画像ができました"));
    var img = el("img",
      "width:100%;border-radius:16px;display:block;" +
      "-webkit-touch-callout:default;user-select:auto;-webkit-user-select:auto");
    img.alt = "シェア画像プレビュー（長押しでも保存できます）";
    box.appendChild(img);
    var isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    var guide = el("p",
      "margin:10px 0 0;font-size:12px;font-weight:700;line-height:1.7;color:var(--dim)",
      isIOS
        ? "「カメラロールに保存」は写真へ保存する案内を開きます。「共有する」はInstagramなどへ送る共有シートを開きます。"
        : "「画像を保存する」でダウンロード、「共有する」でInstagramなどへ送れます。");
    box.appendChild(guide);
    // カメラロール保存モード（iOS）：Webアプリからは直接カメラロールへ
    // 無言保存できないため、長押し保存を主導線として案内する。
    // 共有シートとは別の画面にし、役割を分ける。
    var saveGuide = el("div",
      "display:none;margin-top:12px;background:var(--surface-alt,#f7e8f0);" +
      "border-radius:16px;padding:14px;text-align:left");
    saveGuide.appendChild(el("p",
      "margin:0;font-size:14px;font-weight:900;line-height:1.7",
      "上の画像を長押しして「写真に追加」を選んでください"));
    saveGuide.appendChild(el("p",
      "margin:6px 0 0;font-size:12px;font-weight:700;line-height:1.7;color:var(--dim)",
      "Webアプリからは直接カメラロールへ保存できないため、この長押しが最短の保存方法です。"));
    box.appendChild(saveGuide);
    var status = el("p",
      "margin:8px 0 0;font-size:12px;font-weight:800;line-height:1.7;" +
      "color:var(--accent-deep,#c2185b);min-height:18px", "");
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    function setStatus(text) { status.textContent = text || ""; }
    function canShareFile() {
      try {
        return !!(file && navigator.share && navigator.canShare &&
          navigator.canShare({ files: [file] }));
      } catch (e) { return false; }
    }
    function showLongPressGuide() {
      setStatus("自動保存ができませんでした。上の画像を長押しして" +
        (isIOS ? "「写真に追加」" : "「画像を保存」") + "を選んでください。");
      img.scrollIntoView({ block: "center" });
    }
    function downloadObjectUrl() {
      if (!objectUrl) { showLongPressGuide(); return; }
      var a = document.createElement("a");
      a.href = objectUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setStatus("ダウンロードを開始しました。保存されない場合は画像を長押しして保存してください。");
    }
    // 共有：Instagramなどへ送る共有シート専用。
    // タップと同期的（await/toBlobを挟まない）に呼ぶこと。iOS Safari/PWAは
    // 非同期を挟むと共有シートを開く権限（transient activation）を失う。
    function shareNow() {
      if (!ready) { setStatus("画像を準備中です。少し待ってからもう一度押してください。"); return; }
      if (canShareFile()) {
        setStatus("共有シートを開いています…");
        navigator.share({ files: [file], title: "チェキポケ" })
          .then(function () { setStatus(""); })
          .catch(function (err) {
            if (err && err.name === "AbortError") { setStatus(""); return; }
            showLongPressGuide();
          });
      } else {
        showLongPressGuide();
      }
    }
    // 保存：カメラロール（写真）への保存専用。共有シートは開かない。
    // iOSは長押し保存モードへ切り替え、PC等はダウンロードする。
    function saveNow() {
      if (!ready) { setStatus("画像を準備中です。少し待ってからもう一度押してください。"); return; }
      if (!isIOS) { downloadObjectUrl(); return; }
      guide.style.display = "none";
      shareBtn.style.display = "none";
      saveBtn.style.display = "none";
      saveGuide.style.display = "block";
      backBtn.style.display = "block";
      img.style.outline = "4px solid var(--accent,#ff4d8d)";
      img.style.outlineOffset = "4px";
      setStatus("");
      img.scrollIntoView({ block: "center" });
    }
    function exitSaveMode() {
      guide.style.display = "";
      shareBtn.style.display = "";
      saveBtn.style.display = "";
      saveGuide.style.display = "none";
      backBtn.style.display = "none";
      img.style.outline = "";
      img.style.outlineOffset = "";
      setStatus("");
    }
    var shareBtn = el("button",
      "margin-top:12px;width:100%;border:0;cursor:pointer;border-radius:999px;" +
      "background:var(--accent,#ff4d8d);color:#fff;padding:12px;" +
      "font-weight:800;font-size:15px;min-height:48px", "共有する");
    shareBtn.type = "button";
    shareBtn.disabled = true;
    shareBtn.addEventListener("click", function () { shareNow(); });
    box.appendChild(shareBtn);
    var saveBtn = el("button",
      "margin-top:8px;width:100%;border:0;cursor:pointer;border-radius:999px;" +
      "background:var(--surface-alt,#f7e8f0);color:var(--accent-deep,#c2185b);" +
      "padding:12px;font-weight:800;font-size:15px;min-height:48px",
      isIOS ? "カメラロールに保存" : "画像を保存する");
    saveBtn.type = "button";
    saveBtn.disabled = true;
    saveBtn.addEventListener("click", function () { saveNow(); });
    box.appendChild(saveBtn);
    var backBtn = el("button",
      "display:none;margin-top:8px;width:100%;border:0;cursor:pointer;" +
      "border-radius:999px;background:var(--surface-alt,#f7e8f0);" +
      "color:var(--accent-deep,#c2185b);padding:12px;font-weight:800;" +
      "font-size:15px;min-height:48px", "戻る");
    backBtn.type = "button";
    backBtn.addEventListener("click", exitSaveMode);
    box.appendChild(backBtn);
    box.appendChild(status);
    var closeBtn = el("button",
      "margin-top:8px;width:100%;border:0;cursor:pointer;border-radius:999px;" +
      "background:transparent;color:var(--dim);padding:10px;" +
      "font-weight:800;font-size:14px;min-height:44px", "閉じる");
    closeBtn.type = "button";
    closeBtn.addEventListener("click", closeShareModal);
    box.appendChild(closeBtn);
    shareModal.appendChild(box);
    shareModal.addEventListener("click", function (e) {
      if (e.target === shareModal) closeShareModal();
    });
    document.body.appendChild(shareModal);
    // 表示直後にBlob化しておく（タップ時に非同期処理を挟まないため）。
    // dataURLは作らない（134枚画像で巨大になりメモリを圧迫するため）。
    setStatus("保存用の画像を準備中…");
    canvas.toBlob(function (b) {
      if (!b) {
        setStatus("画像の準備に失敗しました。もう一度作成し直してください。");
        return;
      }
      blob = b;
      try { file = new File([blob], filename, { type: "image/png" }); }
      catch (e) { file = null; }
      objectUrl = URL.createObjectURL(blob);
      shareObjectUrl = objectUrl;
      img.src = objectUrl;
      ready = true;
      shareBtn.disabled = false;
      saveBtn.disabled = false;
      setStatus("");
    }, "image/png");
  }

  function mainOshi(store) {
    if (!store || !Array.isArray(store.oshi) || !store.oshi.length) return null;
    return store.oshi.filter(function (o) { return o.isMain; })[0] || store.oshi[0];
  }
  function oshiDays(oshi, today) {
    var diff = dateDiffDays(oshi.startDate, today || todayJst());
    if (diff === null) return null;
    return diff + (oshi.zeroDayStart === false ? 1 : 0);
  }
  // prefix は "YYYY-MM"（月）か "YYYY"（年）。
  function periodCheki(store, prefix) {
    return (store && store.media || []).filter(function (m) {
      return m.kind === "cheki" &&
        String(m.takenDate || "").slice(0, prefix.length) === prefix;
    }).sort(function (a, b) {
      var d = String(b.takenDate || "").localeCompare(String(a.takenDate || ""));
      return d || (b.id || 0) - (a.id || 0);
    });
  }
  function monthCheki(store, today) {
    return periodCheki(store, (today || todayJst()).slice(0, 7));
  }
  function monthChekiCount(store, today) {
    return monthCheki(store, today).length;
  }
  // 期間内チェキの画像URLを全数返す（古い順）。
  // 画像URLが無い・読めない分も枚数どおり枠を出すため null で残す。
  function periodChekiImages(store, prefix) {
    return periodCheki(store, prefix).slice().reverse().map(function (m) {
      return m.url && /^(data:|blob:)/.test(m.url) ? m.url : null;
    });
  }
  // チェキが登録されている月・年の一覧（新しい順、当月・当年を含む）。
  // 戻り値: {months: [{ym, count}], years: [{y, count}]}
  function chekiPeriods(store, today) {
    today = today || todayJst();
    var monthMap = {}, yearMap = {};
    monthMap[today.slice(0, 7)] = 0;
    yearMap[today.slice(0, 4)] = 0;
    (store && store.media || []).forEach(function (m) {
      if (m.kind !== "cheki") return;
      var d = String(m.takenDate || "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
      monthMap[d.slice(0, 7)] = (monthMap[d.slice(0, 7)] || 0) + 1;
      yearMap[d.slice(0, 4)] = (yearMap[d.slice(0, 4)] || 0) + 1;
    });
    function toList(map, key) {
      return Object.keys(map).sort().reverse().map(function (k) {
        var o = { count: map[k] }; o[key] = k; return o;
      });
    }
    return { months: toList(monthMap, "ym"), years: toList(yearMap, "y") };
  }

  /* ---------- バックアップリマインド判定 ---------- */
  function backupMeta() {
    try {
      var v = JSON.parse(lsGet(LS_BACKUP_META) || "null");
      return v && typeof v === "object" ? v : null;
    } catch (e) { return null; }
  }
  // 戻り値: null（出さない）か {message}
  function reminderState(store, today) {
    today = today || todayJst();
    var snooze = lsGet(LS_SNOOZE);
    if (snooze && snooze > today) return null;
    if (!store) return null;
    var chekiTotal = Math.floor((store.userExp || 0) / 10);
    var mediaCount = (store.media || []).length;
    var hasData = mediaCount > 0 || (store.oshi || []).length > 0 ||
      (store.plans || []).length > 0 || (store.todos || []).length > 0 ||
      loadDeadlines().length > 0;
    if (!hasData) return null;
    var meta = backupMeta();
    if (!meta || !meta.date) {
      // 初回チェックリストの案内と重ならないよう、チェキ3枚以上で催促する
      if (mediaCount >= 3) {
        return { message: "まだバックアップを保存していません。スマホを替えたりブラウザのデータを消したりすると、チェキも予定も消えてしまいます。" };
      }
      return null;
    }
    var unbacked = Math.max(0, chekiTotal - (meta.chekiCount || 0));
    var since = dateDiffDays(meta.date, today);
    if (unbacked >= 5) {
      return { message: "前回のバックアップからチェキが" + unbacked + "枚分増えています。そろそろバックアップを保存しておくと安心です。" };
    }
    if (since !== null && since >= 14 && (unbacked > 0 || mediaCount > 0)) {
      return { message: "前回のバックアップから" + since + "日たっています。予定や期限も含めて、バックアップを保存しておきましょう。" };
    }
    return null;
  }

  /* ---------- ホームのカード群 ---------- */
  var CARD_CSS = "margin-top:16px;border-radius:24px;background:var(--surface);" +
    "padding:16px;box-shadow:0 1px 3px rgba(58,36,56,.08)";
  function insertHomeCard(main, card) {
    var checklist = document.getElementById("oshi-checklist");
    var anchor = checklist && checklist.parentNode === main
      ? checklist.nextSibling : main.firstChild;
    // 既存の自前カードの後ろに並べる（順序を安定させる）
    var siblings = main.querySelectorAll("[data-features-card]");
    if (siblings.length) {
      var last = siblings[siblings.length - 1];
      if (last !== card) anchor = last.nextSibling;
    }
    if (card.parentNode !== main || card.nextSibling !== anchor) {
      main.insertBefore(card, anchor);
    }
  }
  function removeCard(id) {
    var n = document.getElementById(id);
    if (n) n.remove();
  }

  var selectedShareMonth = null;
  var selectedShareYear = null;
  // 配置タイプ（整列／乱雑）。再描画でも戻らないよう保持し、端末にも残す。
  var selectedShareLayout = "grid";
  try {
    if (localStorage.getItem("oshi-share-layout") === "scatter") {
      selectedShareLayout = "scatter";
    }
  } catch (e) {}
  // iOS PWAでネイティブselectのピッカーが開かない／すぐ閉じる問題を避けるため、
  // タップで開く自前の選択UI（ボタン＋一覧）を使う。
  function periodPicker(options, selectedValue, ariaLabel, onSelect) {
    var wrap = el("div", "flex:1;min-width:0;position:relative");
    var current = options.filter(function (o) {
      return o.value === selectedValue;
    })[0] || options[0];
    var button = el("button",
      "width:100%;border:2px solid var(--border,#f3d7e4);cursor:pointer;" +
      "border-radius:999px;background:var(--surface,#fff);" +
      "color:var(--text,#3a2438);padding:11px 38px 11px 14px;font-weight:800;" +
      "font-size:14px;min-height:48px;text-align:left;position:relative;" +
      "white-space:nowrap;overflow:hidden;text-overflow:ellipsis",
      current ? current.label : "");
    button.type = "button";
    button.dataset.value = current ? current.value : "";
    button.setAttribute("aria-label", ariaLabel);
    button.setAttribute("aria-haspopup", "listbox");
    button.setAttribute("aria-expanded", "false");
    var arrow = el("span",
      "position:absolute;right:14px;top:50%;transform:translateY(-50%);" +
      "pointer-events:none;font-size:12px;color:var(--dim,#7d5a70)", "▼");
    button.appendChild(arrow);
    var list = el("div",
      "display:none;margin-top:8px;border:2px solid var(--border,#f3d7e4);" +
      "border-radius:18px;background:var(--surface,#fff);padding:6px;" +
      "max-height:240px;overflow-y:auto;box-sizing:border-box;" +
      "box-shadow:0 10px 28px rgba(58,36,56,.16)");
    list.setAttribute("role", "listbox");
    list.setAttribute("aria-label", ariaLabel);
    options.forEach(function (option) {
      var item = el("button",
        "display:block;width:100%;border:0;cursor:pointer;border-radius:12px;" +
        "padding:11px 12px;font-weight:800;font-size:14px;min-height:44px;" +
        "text-align:left;background:" +
        (current && option.value === current.value
          ? "var(--surface-alt,#f7e8f0)" : "transparent") +
        ";color:var(--text,#3a2438)", option.label);
      item.type = "button";
      item.dataset.value = option.value;
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected",
        current && option.value === current.value ? "true" : "false");
      item.addEventListener("click", function () {
        button.dataset.value = option.value;
        button.childNodes[0].nodeValue = option.label;
        list.style.display = "none";
        button.setAttribute("aria-expanded", "false");
        onSelect(option.value);
      });
      list.appendChild(item);
    });
    button.addEventListener("click", function () {
      var open = list.style.display !== "none";
      // もう一方の期間一覧は閉じる。
      var card = document.getElementById("features-share");
      if (card) {
        card.querySelectorAll("[data-period-list]").forEach(function (n) {
          if (n !== list) n.style.display = "none";
        });
        card.querySelectorAll("[data-period-button]").forEach(function (n) {
          if (n !== button) n.setAttribute("aria-expanded", "false");
        });
      }
      list.style.display = open ? "none" : "block";
      button.setAttribute("aria-expanded", open ? "false" : "true");
    });
    button.dataset.periodButton = "1";
    list.dataset.periodList = "1";
    wrap.appendChild(button);
    wrap.appendChild(list);
    return { wrap: wrap, button: button };
  }

  function renderHome(store) {
    var main = document.querySelector("main");
    if (!main || currentTab() !== "ホーム") {
      removeCard("features-reminder");
      removeCard("features-upcoming");
      removeCard("features-share");
      return;
    }
    var today = todayJst();

    /* バックアップリマインド */
    var rem = reminderState(store, today);
    if (!rem) {
      removeCard("features-reminder");
    } else {
      var sig = rem.message;
      var card = document.getElementById("features-reminder");
      if (!card || card.dataset.sig !== sig) {
        if (card) card.remove();
        card = el("section", CARD_CSS + ";border:2px solid #f5b301");
        card.id = "features-reminder";
        card.dataset.featuresCard = "1";
        card.dataset.sig = sig;
        card.setAttribute("aria-label", "バックアップのおすすめ");
        card.appendChild(el("h2", "font-size:15px;font-weight:900;margin:0",
          "バックアップのおすすめ"));
        card.appendChild(el("p",
          "margin:6px 0 0;font-size:13px;font-weight:700;line-height:1.7;color:var(--dim)",
          rem.message));
        var row = el("div", "display:flex;gap:8px;margin-top:12px");
        var go = el("button",
          "flex:1;border:0;cursor:pointer;border-radius:999px;" +
          "background:var(--accent);color:#fff;padding:11px;font-weight:800;" +
          "font-size:14px;min-height:48px", "設定でバックアップする");
        go.type = "button";
        go.addEventListener("click", function () { goTab("設定"); });
        var later = el("button",
          "border:0;cursor:pointer;border-radius:999px;" +
          "background:var(--surface-alt);color:var(--dim);padding:11px 16px;" +
          "font-weight:800;font-size:14px;min-height:48px", "あとで");
        later.type = "button";
        later.setAttribute("aria-label", "バックアップのおすすめを7日間出さない");
        later.addEventListener("click", function () {
          var until = new Date(Date.parse(today + "T00:00:00Z") + 7 * 86400000)
            .toISOString().slice(0, 10);
          lsSet(LS_SNOOZE, until);
          removeCard("features-reminder");
        });
        row.appendChild(go); row.appendChild(later);
        card.appendChild(row);
      }
      insertHomeCard(main, card);
    }

    /* 近いチケット期限 */
    var upcoming = sortDeadlines(loadDeadlines()).filter(function (d) {
      if (d.done) return false;
      var n = daysLeft(d, today);
      return n !== null && n <= 7;
    }).slice(0, 3);
    if (!upcoming.length) {
      removeCard("features-upcoming");
    } else {
      var usig = JSON.stringify(upcoming) + today;
      var ucard = document.getElementById("features-upcoming");
      if (!ucard || ucard.dataset.sig !== usig) {
        if (ucard) ucard.remove();
        ucard = el("section", CARD_CSS);
        ucard.id = "features-upcoming";
        ucard.dataset.featuresCard = "1";
        ucard.dataset.sig = usig;
        ucard.setAttribute("aria-label", "近いチケット期限");
        ucard.appendChild(el("h2", "font-size:15px;font-weight:900;margin:0",
          "近いチケット期限"));
        var ul = el("ul", "list-style:none;margin:10px 0 0;padding:0;display:grid;gap:8px");
        upcoming.forEach(function (d) {
          var li = el("li",
            "display:flex;align-items:center;gap:8px;font-size:14px;font-weight:800");
          var t = typeOf(d.type);
          var badge = el("span",
            "flex:none;background:" + t.color + ";color:#fff;border-radius:999px;" +
            "padding:2px 9px;font-size:12px;font-weight:900", t.label);
          li.appendChild(badge);
          li.appendChild(el("span", "flex:1;min-width:0", d.title));
          var n = daysLeft(d, today);
          li.appendChild(el("span",
            "flex:none;font-size:13px;font-weight:900;color:" +
            (n <= 1 ? "#d92b4f" : "var(--accent-deep)"),
            fmtDate(d.date) + "・" + leftLabel(d, today)));
          ul.appendChild(li);
        });
        ucard.appendChild(ul);
        var more = el("button",
          "margin-top:12px;width:100%;border:0;cursor:pointer;border-radius:999px;" +
          "background:var(--surface-alt);color:var(--accent-deep);padding:11px;" +
          "font-weight:800;font-size:14px;min-height:48px",
          "期限を管理する（予定タブへ）");
        more.type = "button";
        more.addEventListener("click", function () { goTab("予定"); });
        ucard.appendChild(more);
      }
      insertHomeCard(main, ucard);
    }

    /* シェア画像 */
    var oshi = mainOshi(store);
    if (!oshi) {
      removeCard("features-share");
      return;
    }
    var days = oshiDays(oshi, today);
    var periods = chekiPeriods(store, today);
    var ssig = [oshi.id, oshi.name, oshi.groupName || "", days,
      today, (oshi.iconUrl || "").length,
      periods.months.map(function (m) { return m.ym + ":" + m.count; }).join(","),
      periods.years.map(function (y) { return y.y + ":" + y.count; }).join(",")
    ].join("|");
    var scard = document.getElementById("features-share");
    if (!scard || scard.dataset.sig !== ssig) {
      if (scard) scard.remove();
      scard = el("section", CARD_CSS);
      scard.id = "features-share";
      scard.dataset.featuresCard = "1";
      scard.dataset.sig = ssig;
      scard.setAttribute("aria-label", "シェア画像を作る");
      scard.appendChild(el("h2", "font-size:15px;font-weight:900;margin:0",
        "シェア画像を作る"));
      scard.appendChild(el("p",
        "margin:6px 0 0;font-size:13px;font-weight:700;line-height:1.7;color:var(--dim)",
        "XやLINEに貼れる画像をこの端末で作ります。月や年を選んで、その期間のチェキも入れられます。"));
      var srow = el("div", "display:grid;gap:8px;margin-top:12px");
      var daysBtn = el("button",
        "border:0;cursor:pointer;border-radius:999px;background:var(--accent);" +
        "color:#fff;padding:12px;font-weight:800;font-size:14px;min-height:48px",
        oshi.name + "を推して" + days + "日目の画像");
      daysBtn.type = "button";
      daysBtn.addEventListener("click", function () {
        openShareModal({
          kicker: "推して何日？",
          name: oshi.name + "を推して",
          group: oshi.groupName || "",
          photo: oshi.iconUrl || null,
          big: days + (oshi.daysUnit || "日目"),
          sub: "これからも応援しています",
          color: oshi.color
        }, "oshi-days.png");
      });
      srow.appendChild(daysBtn);
      // 配置タイプ選択（整列／乱雑）。月・年どちらの生成にも効く。
      var layoutRow = el("div",
        "display:flex;gap:8px;align-items:center");
      layoutRow.appendChild(el("span",
        "flex:none;font-size:13px;font-weight:800;color:var(--dim)",
        "配置"));
      var layoutBtns = {};
      [["grid", "整列"], ["scatter", "乱雑"]].forEach(function (pair) {
        var lb = el("button", "", pair[1]);
        lb.type = "button";
        lb.dataset.layout = pair[0];
        lb.setAttribute("aria-label",
          "チェキの配置を" + pair[1] + "にする");
        lb.addEventListener("click", function () {
          selectedShareLayout = pair[0];
          try {
            localStorage.setItem("oshi-share-layout", pair[0]);
          } catch (e) {}
          paintLayoutBtns();
        });
        layoutBtns[pair[0]] = lb;
        layoutRow.appendChild(lb);
      });
      var paintLayoutBtns = function () {
        Object.keys(layoutBtns).forEach(function (key) {
          var on = key === selectedShareLayout;
          layoutBtns[key].setAttribute("aria-pressed", on ? "true" : "false");
          layoutBtns[key].style.cssText =
            "flex:1;border:0;cursor:pointer;border-radius:999px;padding:11px;" +
            "font-weight:800;font-size:14px;min-height:48px;" +
            (on
              ? "background:var(--accent);color:#fff"
              : "background:var(--surface-alt);color:var(--accent-deep)");
        });
      };
      paintLayoutBtns();
      srow.appendChild(layoutRow);
      // 月・年を選んで、その期間のチェキ枚数画像を作る。
      var periodBtnCss = "flex:none;border:0;cursor:pointer;border-radius:999px;" +
        "background:var(--surface-alt);color:var(--accent-deep);padding:12px 18px;" +
        "font-weight:800;font-size:14px;min-height:48px;align-self:flex-start";
      // 月選択（当月が初期値。過去の月も選べる）
      var monthRow = el("div", "display:flex;gap:8px;align-items:flex-start");
      if (!periods.months.some(function (m) {
        return m.ym === selectedShareMonth;
      })) selectedShareMonth = today.slice(0, 7);
      var monthPicker = periodPicker(periods.months.map(function (m) {
        var ym = m.ym.split("-");
        return {
          value: m.ym,
          label: ym[0] + "年" + (+ym[1]) + "月（" + m.count + "枚）" +
            (m.ym === today.slice(0, 7) ? "・今月" : "")
        };
      }), selectedShareMonth, "チェキ画像の月を選ぶ", function (value) {
        selectedShareMonth = value;
      });
      var monthSelect = monthPicker.button;
      var monthBtn = el("button", periodBtnCss, "月の画像");
      monthBtn.type = "button";
      monthBtn.setAttribute("aria-label", "選んだ月のチェキ画像を作る");
      monthBtn.addEventListener("click", function () {
        var ym = monthSelect.dataset.value;
        var parts = ym.split("-");
        var isCurrent = ym === today.slice(0, 7);
        openShareModal({
          kicker: isCurrent ? "今月のチェキ" : "あの月のチェキ",
          title: parts[0] + "年" + (+parts[1]) + "月のチェキは",
          big: periodCheki(store, ym).length + "枚",
          sub: oshi.name + "との思い出",
          collage: periodChekiImages(store, ym),
          layout: selectedShareLayout,
          color: oshi.color
        }, "oshi-cheki-" + ym + ".png");
      });
      monthRow.appendChild(monthPicker.wrap);
      monthRow.appendChild(monthBtn);
      srow.appendChild(monthRow);
      // 年選択（当年が初期値。過去の年も選べる）
      var yearRow = el("div", "display:flex;gap:8px;align-items:flex-start");
      if (!periods.years.some(function (y) {
        return y.y === selectedShareYear;
      })) selectedShareYear = today.slice(0, 4);
      var yearPicker = periodPicker(periods.years.map(function (y) {
        return {
          value: y.y,
          label: y.y + "年（" + y.count + "枚）" +
            (y.y === today.slice(0, 4) ? "・今年" : "")
        };
      }), selectedShareYear, "チェキ画像の年を選ぶ", function (value) {
        selectedShareYear = value;
      });
      var yearSelect = yearPicker.button;
      var yearBtn = el("button", periodBtnCss, "年の画像");
      yearBtn.type = "button";
      yearBtn.setAttribute("aria-label", "選んだ年のチェキ画像を作る");
      yearBtn.addEventListener("click", function () {
        var y = yearSelect.dataset.value;
        var isCurrent = y === today.slice(0, 4);
        openShareModal({
          kicker: isCurrent ? "今年のチェキ" : "あの年のチェキ",
          title: y + "年のチェキは",
          big: periodCheki(store, y).length + "枚",
          sub: oshi.name + "との思い出",
          collage: periodChekiImages(store, y),
          layout: selectedShareLayout,
          color: oshi.color
        }, "oshi-cheki-" + y + ".png");
      });
      yearRow.appendChild(yearPicker.wrap);
      yearRow.appendChild(yearBtn);
      srow.appendChild(yearRow);
      scard.appendChild(srow);
    }
    insertHomeCard(main, scard);
  }

  /* ---------- 予定タブ：配置変更 ----------
     上から カレンダー → メンバー → 直近の予定（選択日の予定）→
     これからのチケット・予定 → チケットの期限 の順にする。
     Reactが管理するノードは移動せず、親をflex columnにして
     orderだけを付ける（再描画でノードが差し替わっても付け直す）。 */
  function scheduleContainer() {
    var cal = document.querySelector('main section[aria-label="カレンダー"]');
    return cal ? cal.parentNode : null;
  }
  function headingChild(container, pred) {
    var kids = container.children;
    for (var i = 0; i < kids.length; i++) {
      var h = kids[i].querySelector(":scope > h2");
      if (h && pred((h.textContent || "").trim())) return kids[i];
    }
    return null;
  }
  function setOrder(node, order) {
    if (node && node.style.order !== String(order)) {
      node.style.order = String(order);
    }
  }
  function renderScheduleLayout() {
    if (currentTab() !== "予定") return;
    var container = scheduleContainer();
    if (!container) return;
    if (container.style.display !== "flex") {
      container.style.display = "flex";
      container.style.flexDirection = "column";
    }
    var cal = container.querySelector(':scope > section[aria-label="カレンダー"]');
    setOrder(cal, 10);
    if (cal && cal.style.marginTop !== "0px") cal.style.marginTop = "0px";
    // メンバー（推し登録があるときだけ出る）
    var memberList = container.querySelector(
      ':scope > div[aria-label="メンバー一覧"]');
    if (memberList) {
      setOrder(memberList.previousElementSibling, 20);
      setOrder(memberList, 21);
    }
    // 直近の予定（選択日の予定の見出しと中身）
    var dayHead = headingChild(container, function (t) {
      return /の予定$/.test(t) && t.indexOf("これから") !== 0;
    });
    if (dayHead) {
      setOrder(dayHead, 30);
      setOrder(dayHead.nextElementSibling, 31);
    }
    // これからのチケット・予定（見出しラッパーと中身、過去分も続ける）
    var upcoming = headingChild(container, function (t) {
      return t === "これからのチケット・予定";
    });
    if (!upcoming) {
      var wrap = container.querySelector(":scope > div.scroll-mt-4");
      if (wrap && /これからのチケット・予定/.test(wrap.textContent || "")) {
        upcoming = wrap;
      }
    }
    if (upcoming) {
      setOrder(upcoming, 40);
      var node = upcoming.nextElementSibling;
      var order = 41;
      while (node && order <= 44) {
        var h = node.querySelector(":scope > h2");
        var isTodo = h && (h.textContent || "").trim() === "やること";
        if (isTodo || node.id === "features-deadlines") break;
        setOrder(node, order++);
        // 過去の予定の見出しの次（中身）まで含めて止める
        if (h && /^過去の予定/.test((h.textContent || "").trim())) {
          setOrder(node.nextElementSibling, order);
          break;
        }
        if (order > 42) break;
        node = node.nextElementSibling;
      }
    }
    // チケットの期限（このオーバーレイのカード）
    setOrder(document.getElementById("features-deadlines"), 50);
    // 登録ボタンが下に移ったので、空表示の案内文も合わせる
    var ps = container.querySelectorAll(":scope > p");
    for (var j = 0; j < ps.length; j++) {
      if ((ps[j].textContent || "").indexOf("上のボタンからチケットや予定") !== -1) {
        ps[j].textContent = ps[j].textContent.replace(
          "上のボタンから", "下のボタンから");
      }
    }
    // 残り（登録ボタン・同期・やること等）は元の順序のまま後ろへ
    var kids = container.children;
    for (var i = 0; i < kids.length; i++) {
      if (!kids[i].style.order) kids[i].style.order = String(60 + i);
    }
  }

  /* ---------- 予定タブ：チケット期限カード ---------- */
  var deadlineFormOpen = false;
  function renderDeadlines(store) {
    var main = document.querySelector("main");
    if (!main || currentTab() !== "予定") {
      removeCard("features-deadlines");
      return;
    }
    var today = todayJst();
    var list = sortDeadlines(loadDeadlines());
    var oshiList = (store && store.oshi) || [];
    var sig = JSON.stringify(list) + "|" +
      oshiList.map(function (o) { return o.id + ":" + o.name; }).join(",") +
      "|" + today;
    var card = document.getElementById("features-deadlines");
    if (card && card.dataset.sig === sig && card.parentNode) return;
    // 入力中は描き直さない（入力内容が消えるため）。保存・削除の直後は
    // フォーカスがボタン側にあるので、ここで止まることはない。
    if (card && card.contains(document.activeElement) &&
        /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) {
      return;
    }
    if (card) card.remove();
    card = el("section", CARD_CSS);
    card.id = "features-deadlines";
    card.dataset.featuresCard = "1";
    card.dataset.sig = sig;
    card.setAttribute("aria-label", "チケットの期限管理");
    card.appendChild(el("h2", "font-size:16px;font-weight:900;margin:0",
      "チケットの期限（申込・当落・入金）"));
    card.appendChild(el("p",
      "margin:6px 0 0;font-size:13px;font-weight:700;line-height:1.7;color:var(--dim)",
      "申込締切・当落発表・入金期限を近い順に表示します。7日以内の期限はホームにも出ます。"));

    if (!list.length) {
      card.appendChild(el("p",
        "margin:12px 0 0;font-size:14px;font-weight:800;color:var(--dim)",
        "まだ期限が登録されていません。下の「期限を追加する」ボタンから追加できます。"));
    } else {
      var ul = el("ul", "list-style:none;margin:12px 0 0;padding:0;display:grid;gap:10px");
      list.forEach(function (d) {
        var t = typeOf(d.type);
        var n = daysLeft(d, today);
        var urgent = !d.done && n !== null && n <= 3;
        var li = el("li",
          "border:2px solid " + (urgent ? "#d92b4f" : "var(--border)") +
          ";border-radius:18px;padding:10px 12px;" +
          (d.done ? "opacity:.55" : ""));
        var head = el("div", "display:flex;align-items:center;gap:8px;flex-wrap:wrap");
        head.appendChild(el("span",
          "background:" + t.color + ";color:#fff;border-radius:999px;" +
          "padding:2px 9px;font-size:12px;font-weight:900", t.label));
        head.appendChild(el("span",
          "flex:1;min-width:0;font-size:15px;font-weight:900;" +
          (d.done ? "text-decoration:line-through" : ""), d.title));
        head.appendChild(el("span",
          "font-size:13px;font-weight:900;color:" +
          (urgent ? "#d92b4f" : "var(--accent-deep)"), leftLabel(d, today)));
        li.appendChild(head);
        var oshi = oshiList.filter(function (o) { return o.id === d.oshiId; })[0];
        var meta = fmtDate(d.date) + (d.time ? " " + d.time + "まで" : "") +
          (oshi ? "・" + oshi.name : "") + (d.memo ? "・" + d.memo : "");
        li.appendChild(el("p",
          "margin:4px 0 0;font-size:13px;font-weight:700;color:var(--dim)", meta));
        var actions = el("div", "display:flex;gap:8px;margin-top:8px");
        var doneBtn = el("button",
          "flex:1;border:0;cursor:pointer;border-radius:999px;" +
          "background:var(--surface-alt);color:var(--accent-deep);padding:9px;" +
          "font-weight:800;font-size:13px;min-height:44px",
          d.done ? "未完了に戻す" : "完了にする");
        doneBtn.type = "button";
        doneBtn.setAttribute("aria-label",
          d.title + "の" + t.label + (d.done ? "を未完了に戻す" : "を完了にする"));
        doneBtn.addEventListener("click", function () {
          var all = loadDeadlines();
          all.forEach(function (x) { if (x.id === d.id) x.done = !x.done; });
          saveDeadlines(all);
          schedule(true);
        });
        var delBtn = el("button",
          "border:0;cursor:pointer;border-radius:999px;background:transparent;" +
          "color:#d92b4f;padding:9px 14px;font-weight:800;font-size:13px;" +
          "min-height:44px", "削除");
        delBtn.type = "button";
        delBtn.setAttribute("aria-label", d.title + "の" + t.label + "を削除");
        delBtn.addEventListener("click", function () {
          if (!window.confirm("「" + d.title + "」の" + t.label + "を削除しますか？")) return;
          saveDeadlines(loadDeadlines().filter(function (x) { return x.id !== d.id; }));
          schedule(true);
        });
        actions.appendChild(doneBtn);
        actions.appendChild(delBtn);
        li.appendChild(actions);
        ul.appendChild(li);
      });
      card.appendChild(ul);
    }

    /* 追加フォーム（タップしたら出現する） */
    var toggleBtn = el("button",
      "margin-top:14px;width:100%;border:0;cursor:pointer;border-radius:999px;" +
      "background:var(--accent);color:#fff;padding:12px;font-weight:800;" +
      "font-size:15px;min-height:48px",
      deadlineFormOpen ? "入力を閉じる" : "＋ 期限を追加する");
    toggleBtn.type = "button";
    toggleBtn.setAttribute("aria-label", "チケット期限の入力画面を開閉する");
    toggleBtn.setAttribute("aria-expanded", deadlineFormOpen ? "true" : "false");
    card.appendChild(toggleBtn);
    var form = el("div",
      "margin-top:16px;border-top:2px dashed var(--border);padding-top:14px;" +
      (deadlineFormOpen ? "" : "display:none"));
    form.id = "features-deadline-form";
    toggleBtn.setAttribute("aria-controls", form.id);
    toggleBtn.addEventListener("click", function () {
      deadlineFormOpen = !deadlineFormOpen;
      form.style.display = deadlineFormOpen ? "" : "none";
      toggleBtn.textContent = deadlineFormOpen ? "入力を閉じる" : "＋ 期限を追加する";
      toggleBtn.setAttribute("aria-expanded",
        deadlineFormOpen ? "true" : "false");
      if (deadlineFormOpen) {
        var first = form.querySelector("input");
        if (first) first.focus();
      } else if (form.contains(document.activeElement)) {
        // 隠れた入力欄にフォーカスが残ると再描画が止まるため外す
        document.activeElement.blur();
      }
    });
    form.appendChild(el("h3", "font-size:14px;font-weight:900;margin:0", "期限を追加"));
    var inputCss = "width:100%;box-sizing:border-box;margin-top:8px;border:2px solid " +
      "var(--border);border-radius:14px;padding:11px;font-size:16px;" +
      "font-weight:700;background:var(--surface);color:var(--text);min-height:48px";
    var titleInput = el("input", inputCss);
    titleInput.type = "text";
    titleInput.placeholder = "イベント名（例：○○ワンマン）";
    titleInput.setAttribute("aria-label", "期限のイベント名");
    form.appendChild(titleInput);
    var typeSelect = el("select", inputCss);
    typeSelect.setAttribute("aria-label", "期限の種類");
    DEADLINE_TYPES.forEach(function (t) {
      var opt = el("option", "", t.label);
      opt.value = t.id;
      typeSelect.appendChild(opt);
    });
    form.appendChild(typeSelect);
    var dateRow = el("div", "display:flex;gap:8px");
    var dateInput = el("input", inputCss + ";flex:1");
    dateInput.type = "date";
    dateInput.value = today;
    dateInput.setAttribute("aria-label", "期限の日付");
    var timeInput = el("input", inputCss + ";flex:0 0 38%");
    timeInput.type = "time";
    timeInput.setAttribute("aria-label", "期限の時刻（任意）");
    dateRow.appendChild(dateInput);
    dateRow.appendChild(timeInput);
    form.appendChild(dateRow);
    var oshiSelect = null;
    if (oshiList.length) {
      oshiSelect = el("select", inputCss);
      oshiSelect.setAttribute("aria-label", "期限の推し（任意）");
      var none = el("option", "", "推しを選ぶ（任意）");
      none.value = "";
      oshiSelect.appendChild(none);
      oshiList.forEach(function (o) {
        var opt = el("option", "", o.name);
        opt.value = String(o.id);
        oshiSelect.appendChild(opt);
      });
      form.appendChild(oshiSelect);
    }
    var memoInput = el("input", inputCss);
    memoInput.type = "text";
    memoInput.placeholder = "メモ（任意・例：コンビニ払い）";
    memoInput.setAttribute("aria-label", "期限のメモ（任意）");
    form.appendChild(memoInput);
    var err = el("p",
      "display:none;margin:8px 0 0;font-size:13px;font-weight:800;color:#d92b4f");
    err.setAttribute("role", "alert");
    form.appendChild(err);
    var addBtn = el("button",
      "margin-top:12px;width:100%;border:0;cursor:pointer;border-radius:999px;" +
      "background:var(--accent);color:#fff;padding:12px;font-weight:800;" +
      "font-size:15px;min-height:48px", "期限を追加する");
    addBtn.type = "button";
    addBtn.addEventListener("click", function () {
      var title = titleInput.value.trim();
      var date = dateInput.value;
      if (!title) {
        err.textContent = "イベント名を入れてください。";
        err.style.display = "block";
        titleInput.focus();
        return;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
          dateDiffDays(date, date) !== 0) {
        err.textContent = "日付を正しく入れてください。";
        err.style.display = "block";
        dateInput.focus();
        return;
      }
      var all = loadDeadlines();
      all.push({
        id: "td-" + Date.now().toString(36) + "-" +
          Math.random().toString(36).slice(2, 8),
        title: title,
        type: typeSelect.value,
        date: date,
        time: timeInput.value || "",
        oshiId: oshiSelect && oshiSelect.value ? Number(oshiSelect.value) : null,
        memo: memoInput.value.trim(),
        done: false
      });
      saveDeadlines(all);
      deadlineFormOpen = false;
      if (document.activeElement) document.activeElement.blur();
      schedule(true);
    });
    form.appendChild(addBtn);
    card.appendChild(form);
    // 配置は renderScheduleLayout の order で決まるので、予定画面の
    // コンテナの中に入れる（見つからなければ従来どおり main の先頭）。
    var container = scheduleContainer();
    if (container) container.appendChild(card);
    else main.insertBefore(card, main.firstChild);
  }

  /* ---------- 設定：復元ガイド ---------- */
  function renderRestoreGuide() {
    if (currentTab() !== "設定") return;
    var section = document.querySelector(
      'section[aria-label="データのバックアップ"],' +
      'section[aria-label="チェキのバックアップ"]');
    if (!section) return;
    if (document.getElementById("features-restore-guide")) return;
    var guide = el("div",
      "margin-top:12px;border:2px dashed var(--border);border-radius:18px;padding:12px");
    guide.id = "features-restore-guide";
    guide.appendChild(el("h3", "font-size:14px;font-weight:900;margin:0",
      "機種変更・別の端末への復元のしかた"));
    guide.appendChild(el("ol",
      "margin:8px 0 0;padding-left:20px;font-size:13px;font-weight:700;" +
      "line-height:1.8;color:var(--dim)"));
    var ol = guide.lastChild;
    ["古い端末で「クラウド／端末に保存」からバックアップを保存する",
     "新しい端末でこのアプリを開き、推しを登録する前に下のボタンから復元する",
     "保存したバックアップファイルを選ぶと、チェキ・推し・予定・チケット期限・ポイントが合体します（今のデータは消えません）"
    ].forEach(function (text) {
      ol.appendChild(el("li", "", text));
    });
    var btn = el("button",
      "margin-top:10px;width:100%;border:0;cursor:pointer;border-radius:999px;" +
      "background:var(--surface-alt);color:var(--accent-deep);padding:11px;" +
      "font-weight:800;font-size:14px;min-height:48px",
      "バックアップファイルから復元する");
    btn.type = "button";
    btn.addEventListener("click", function () {
      // 本体の復元ボタンは「その他の方法」の中に隠れていることがあるので、
      // まず開いてから本体のボタンを押す。
      var toggle = section.querySelector("[data-ux-backup-toggle]");
      var restore = section.querySelector(
        'button[aria-label="バックアップファイルから復元する"]');
      if (toggle && restore && restore.style.display === "none") {
        toggle.click();
        restore = section.querySelector(
          'button[aria-label="バックアップファイルから復元する"]');
      }
      if (restore) restore.click();
    });
    guide.appendChild(btn);
    section.appendChild(guide);
  }

  /* ---------- ガチャ／おみくじ結果へのシェアボタン ---------- */
  function addResultShareButton(anchorBtn, specFn, label) {
    if (!anchorBtn || anchorBtn.dataset.featuresShare === "1") return;
    anchorBtn.dataset.featuresShare = "1";
    var btn = el("button",
      "display:block;margin:12px auto 0;border:0;cursor:pointer;" +
      "border-radius:999px;background:var(--accent,#ff4d8d);color:#fff;" +
      "padding:11px 22px;font-weight:800;font-size:14px;min-height:48px",
      label || "結果をシェア画像にする");
    btn.type = "button";
    btn.setAttribute("data-features-share-btn", "1");
    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      var spec = specFn();
      if (spec) openShareModal(spec.spec, spec.filename);
    });
    anchorBtn.parentNode.insertBefore(btn, anchorBtn);
  }
  function renderResultShare() {
    // おみくじ結果ダイアログ
    var dialog = document.querySelector(
      '[role="dialog"][aria-label="チェキおみくじの結果"]');
    if (dialog) {
      var close = dialog.querySelector(
        'button[aria-label="おみくじの結果を閉じる"]');
      if (close) {
        addResultShareButton(close, function () {
          var text = dialog.textContent || "";
          var rank = (text.match(/(大吉|中吉|小吉|末吉|吉|凶)/) || [])[1] || "おみくじ";
          var num = (text.match(/第(\d+)番/) || [])[1];
          return {
            spec: {
              kicker: "推し活みくじ" + (num ? " 第" + num + "番" : ""),
              title: "今日の推し活運は",
              big: rank,
              sub: "推しとの時間が輝きますように",
              color: "#d6455b"
            },
            filename: "oshi-omikuji.png"
          };
        });
      }
    }
    // ガチャ演出の結果（閉じるボタンの近くに結果タイトルがある）
    ["ガチャの結果を閉じる", "10連の結果を閉じる"].forEach(function (label) {
      var btns = document.querySelectorAll(
        'button[aria-label="' + label + '"]');
      btns.forEach(function (closeBtn) {
        addResultShareButton(closeBtn, function () {
          // 結果タイトルは閉じるボタンと同じ親要素の中にある。
          var scope = closeBtn.parentNode || closeBtn;
          if (!scope.querySelector("p") && scope.parentNode) {
            scope = scope.parentNode;
          }
          var text = (scope.textContent || "").replace(/\s+/g, " ").trim();
          var is10 = label.indexOf("10連") === 0;
          var title = is10 ? "10連ガチャの結果" : "ガチャの結果";
          var big = "";
          var mNew = text.match(/NEW\s*(\d+)\s*種/);
          if (is10 && mNew) big = "NEW " + mNew[1] + "種";
          if (!big) {
            // 結果タイトルらしい行（レアリティ＋名前）を拾う
            var pTexts = Array.prototype.map.call(
              scope.querySelectorAll("p"),
              function (p) { return p.textContent || ""; });
            var lines = (pTexts.length ? pTexts.join("\n")
              : (scope.innerText || text)).split("\n")
              .map(function (s) { return s.trim(); })
              .filter(function (s) {
                return s && s.length <= 40 &&
                  !/閉じる|すでに持ってた|pt戻りました|ドーン|キラーン|結果をシェア/.test(s);
              });
            big = lines.filter(function (s) {
              return /(LR|UR|SR|SSR|R|C|N)/.test(s) || s.length >= 3;
            })[0] || "ガチャ結果";
          }
          return {
            spec: {
              kicker: "ポーズガチャ",
              title: title,
              big: big,
              sub: "特典会で使ってみよう",
              color: "#8b7cf6"
            },
            filename: "oshi-gacha.png"
          };
        });
      });
    });
  }

  /* ---------- エグゾディアパーツ獲得状況 ---------- */
  // ソロポーズガチャの5パーツ（本体・右腕・左腕・右脚・左脚）。
  // 所持状況は本体データ（owned）に保存され、バックアップにも含まれる。
  var EXODIA_PARTS = [
    { id: "pose-solo-exodia-rarm", label: "右腕", left: "0%", top: "0%" },
    { id: "pose-solo-exodia", label: "本体", left: "31.25%", top: "2.34%" },
    { id: "pose-solo-exodia-larm", label: "左腕", left: "62.5%", top: "0%" },
    { id: "pose-solo-exodia-rleg", label: "右脚", left: "0%", top: "43.75%" },
    { id: "pose-solo-exodia-lfoot", label: "左脚", left: "62.5%", top: "43.75%" }
  ];
  var LS_EXODIA_SEEN = "oshi-exodia-seen-count";
  var lastStore = null;

  function exodiaOwned(store) {
    var owned = {};
    ((store && store.owned) || []).forEach(function (o) {
      if (o && o.itemId) owned[o.itemId] = o.count || 1;
    });
    return EXODIA_PARTS.map(function (p) {
      return { id: p.id, label: p.label, left: p.left, top: p.top,
        count: owned[p.id] || 0 };
    });
  }
  function exodiaCount(store) {
    return exodiaOwned(store).filter(function (p) { return p.count > 0; }).length;
  }

  function openExodiaModal(store) {
    var existing = document.getElementById("oshi-exodia-modal");
    if (existing) existing.remove();
    var parts = exodiaOwned(store);
    var count = parts.filter(function (p) { return p.count > 0; }).length;
    var complete = count >= 5;
    var overlay = el("div",
      "position:fixed;inset:0;z-index:80;display:flex;align-items:center;" +
      "justify-content:center;background:rgba(10,4,24,.72);padding:16px;box-sizing:border-box;overflow-y:auto");
    overlay.id = "oshi-exodia-modal";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "エグゾディアパーツ獲得状況");
    var card = el("div",
      "width:100%;max-width:440px;border-radius:24px;background:var(--surface,#fff);" +
      "padding:20px 18px;text-align:center;box-shadow:0 18px 50px rgba(0,0,0,.4);box-sizing:border-box;" +
      (complete ? "border:3px solid #f5b301" : ""));
    card.appendChild(el("h2",
      "margin:0;font-size:20px;font-weight:900;color:var(--text,#2b1630)",
      complete ? "🎉 エグゾディア完成！" : "エグゾディアパーツ獲得状況"));
    card.appendChild(el("p",
      "margin:6px 0 0;font-size:14px;font-weight:800;color:var(--dim,#7d5a70)",
      complete
        ? "5パーツすべてそろいました！封印が解けて全身が現れたよ！"
        : "所持 " + count + " / 5 パーツ。5枚そろうと全身が完成するよ"));
    var stage = el("div",
      "position:relative;margin:14px auto 0;width:100%;max-width:384px;aspect-ratio:9/8;" +
      "overflow:hidden;border-radius:16px;box-sizing:border-box;" +
      "background:radial-gradient(120% 100% at 50% 40%, #3b1163 0%, #1c0f2e 70%)" +
      (complete ? ";box-shadow:0 0 0 3px #f5b301,0 0 34px rgba(245,179,1,.75)" : ""));
    stage.setAttribute("role", "img");
    stage.setAttribute("aria-label",
      "エグゾディア5パーツの配置（所持" + count + "枚）");
    if (complete) {
      for (var i = 0; i < 36; i++) {
        var conf = el("span",
          "position:absolute;top:0;width:7px;height:7px;border-radius:2px;" +
          "left:" + ((i * 37) % 100) + "%;background:" +
          ["#ff5c8a", "#ffb26b", "#ffe66d", "#8be28b", "#4fc3ff", "#c39bff"][i % 6] +
          ";animation-delay:" + ((i * 13) % 24) / 10 + "s");
        conf.className = "gacha-confetti";
        conf.setAttribute("aria-hidden", "true");
        stage.appendChild(conf);
      }
    }
    parts.forEach(function (p) {
      var slot = el("span",
        "position:absolute;display:block;width:37.5%;aspect-ratio:3/4;overflow:hidden;" +
        "border-radius:6px;left:" + p.left + ";top:" + p.top + ";" +
        (p.count > 0
          ? "box-shadow:0 0 0 2px rgba(255,255,255,.35)"
          : "box-shadow:0 0 0 1px rgba(255,255,255,.25)"));
      if (p.count > 0) {
        var img = document.createElement("img");
        img.alt = "エグゾディア・" + p.label;
        img.draggable = false;
        img.style.cssText = "display:block;width:100%;height:100%;object-fit:cover";
        img.src = "assets/pose/" + p.id + ".webp";
        slot.appendChild(img);
      } else {
        slot.appendChild(el("span",
          "display:flex;width:100%;height:100%;align-items:center;justify-content:center;" +
          "background:rgba(42,24,69,.92);font-size:34px;font-weight:900;color:rgba(255,255,255,.4)",
          "？"));
      }
      slot.appendChild(el("span",
        "position:absolute;left:4px;bottom:4px;border-radius:999px;padding:1px 8px;" +
        "font-size:11px;font-weight:900;color:#fff;background:rgba(0,0,0,.62)",
        p.label + (p.count > 1 ? " ×" + p.count : "")));
      stage.appendChild(slot);
    });
    card.appendChild(stage);
    card.appendChild(el("p",
      "margin:12px 0 0;font-size:13px;font-weight:700;line-height:1.7;color:var(--dim,#7d5a70)",
      complete
        ? "おめでとう！図鑑のカード詳細でも完成イメージが見られます。"
        : "パーツはソロポーズガチャで引けます。ダブった分はポイント還元されます。"));
    var btn = el("button",
      "margin-top:16px;width:100%;border:0;cursor:pointer;border-radius:999px;" +
      "background:var(--accent,#ff4d8d);color:#fff;padding:13px;font-weight:800;" +
      "font-size:15px;min-height:48px", complete ? "やったー！" : "閉じる");
    btn.type = "button";
    btn.setAttribute("aria-label", "エグゾディアパーツ獲得状況を閉じる");
    btn.addEventListener("click", function () { overlay.remove(); });
    card.appendChild(btn);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
  }

  function renderExodia(store) {
    if (!store) return;
    var count = exodiaCount(store);
    // ガチャ画面に後から開ける導線を置く
    var main = document.querySelector("main");
    var entry = document.getElementById("oshi-exodia-entry");
    if (main && currentTab() === "ガチャ") {
      var label = "🧩 エグゾディアパーツ獲得状況（" + count + " / 5）";
      if (!entry) {
        entry = el("button",
          "display:block;width:100%;margin:0 0 14px;border:2px solid #8b7cf6;cursor:pointer;" +
          "border-radius:16px;background:linear-gradient(135deg,#3b1163,#6d28d9);color:#fff;" +
          "padding:13px;font-weight:900;font-size:15px;min-height:52px;box-sizing:border-box",
          label);
        entry.id = "oshi-exodia-entry";
        entry.type = "button";
        entry.setAttribute("aria-label", "エグゾディアパーツ獲得状況を開く");
        entry.addEventListener("click", function () {
          openExodiaModal(lastStore || store);
        });
        main.insertBefore(entry, main.firstChild);
      } else if (entry.textContent !== label) {
        entry.textContent = label;
      }
    } else if (entry) {
      entry.remove();
    }
    // 新しくパーツを獲得したら状況画面を出す（ガチャ結果を閉じたあと）
    var seenRaw = lsGet(LS_EXODIA_SEEN);
    if (seenRaw === null) { lsSet(LS_EXODIA_SEEN, String(count)); return; }
    var seen = parseInt(seenRaw, 10);
    if (isNaN(seen)) seen = count;
    if (count < seen) { lsSet(LS_EXODIA_SEEN, String(count)); return; }
    if (count > seen) {
      var busy = document.querySelector('[role="dialog"][aria-label$="の演出"]') ||
        document.querySelector('[role="dialog"][aria-label="ベータ版の案内"]') ||
        document.getElementById("oshi-invite-bonus-modal") ||
        document.getElementById("oshi-exodia-modal");
      if (busy) return; // 結果画面などが閉じたら次の描画で出す
      lsSet(LS_EXODIA_SEEN, String(count));
      openExodiaModal(store);
    }
  }

  /* ---------- 招待特典ボーナスのお知らせ ---------- */
  // 本体が招待券経由（?from=invite）の初回に500ptを付与し、
  // localStorage "oshi-invite-bonus-notice" を立てる。ベータ案内を
  // 閉じたあとに表示して、読み飛ばされないようにする。
  function renderInviteBonus() {
    if (lsGet("oshi-invite-bonus-notice") !== "1") return;
    if (document.getElementById("oshi-invite-bonus-modal")) return;
    if (document.querySelector('[role="dialog"][aria-label="ベータ版の案内"]')) return;
    if (!document.querySelector('nav[aria-label="メインメニュー"]')) return;
    var overlay = el("div",
      "position:fixed;inset:0;z-index:80;display:flex;align-items:center;" +
      "justify-content:center;background:rgba(0,0,0,.55);padding:20px;box-sizing:border-box");
    overlay.id = "oshi-invite-bonus-modal";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "招待特典のお知らせ");
    var card = el("div",
      "width:100%;max-width:360px;border-radius:24px;background:var(--surface,#fff);" +
      "padding:24px 20px;text-align:center;box-shadow:0 18px 50px rgba(0,0,0,.3);box-sizing:border-box");
    card.appendChild(el("div", "font-size:40px;line-height:1", "🎁"));
    card.appendChild(el("h2",
      "margin:10px 0 0;font-size:19px;font-weight:900;color:var(--text,#2b1630)",
      "招待特典として500ptをプレゼントしました"));
    card.appendChild(el("p",
      "margin:10px 0 0;font-size:14px;font-weight:700;line-height:1.8;color:var(--dim,#7d5a70)",
      "ガチャ10連1回分のポイントです。ガチャ画面から使ってみてください。"));
    var btn = el("button",
      "margin-top:18px;width:100%;border:0;cursor:pointer;border-radius:999px;" +
      "background:var(--accent,#ff4d8d);color:#fff;padding:13px;font-weight:800;" +
      "font-size:15px;min-height:48px", "ありがとう！");
    btn.type = "button";
    btn.setAttribute("aria-label", "招待特典のお知らせを閉じる");
    btn.addEventListener("click", function () {
      try { localStorage.removeItem("oshi-invite-bonus-notice"); } catch (e) {}
      overlay.remove();
    });
    card.appendChild(btn);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
  }

  /* ---------- 全体レンダリング ---------- */
  var rendering = false;
  var pendingForce = false;
  function render(force) {
    if (rendering) { pendingForce = pendingForce || !!force; return; }
    rendering = true;
    loadStore().then(function (store) {
      rendering = false;
      lastStore = store;
      try {
        renderHome(store);
        renderDeadlines(store);
        renderScheduleLayout();
        renderRestoreGuide();
        renderResultShare();
        renderInviteBonus();
        renderExodia(store);
      } catch (e) { /* オーバーレイの失敗で本体を止めない */ }
      if (pendingForce) { pendingForce = false; render(true); }
    }).catch(function () { rendering = false; });
  }
  var timer = null;
  function schedule(force) {
    if (force) { render(true); return; }
    if (timer) return;
    timer = setTimeout(function () { timer = null; render(false); }, 250);
  }
  var observer = new MutationObserver(function () { schedule(false); });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { render(false); });
  } else {
    render(false);
  }

  // 検証用に最小限の内部関数を公開する（個人データは含まない）。
  window.__oshiFeatures = {
    drawShareImage: drawShareImage,
    loadDeadlines: loadDeadlines,
    sortDeadlines: sortDeadlines,
    leftLabel: leftLabel,
    reminderState: reminderState,
    oshiDays: oshiDays,
    monthChekiCount: monthChekiCount,
    periodCheki: periodCheki,
    periodChekiImages: periodChekiImages,
    chekiPeriods: chekiPeriods,
    loadShareImage: loadShareImage,
    openShareModal: openShareModal,
    todayJst: todayJst
  };
})();
