// GitHub Pages版: カード画像は assets-img-*.js に base64 で埋め込まれている。
// 初回表示を軽くするため、画像データ（合計約7.4MB、11ファイルに細分化）は最初に読み込まず、
// ポーズ画像が実際に表示されるときに必要なファイルだけ遅延読み込みする。
(function () {
  var INDEX = {"assets/pose/pose-solo-ago-heart.webp":11,"assets/pose/pose-solo-angel-wings.webp":11,"assets/pose/pose-solo-angel.webp":12,"assets/pose/pose-solo-archery.webp":11,"assets/pose/pose-solo-arms-crossed.webp":14,"assets/pose/pose-solo-ballet.webp":12,"assets/pose/pose-solo-bear-ears.webp":12,"assets/pose/pose-solo-big-heart.webp":11,"assets/pose/pose-solo-bon-odori.webp":11,"assets/pose/pose-solo-bow.webp":13,"assets/pose/pose-solo-bunny.webp":11,"assets/pose/pose-solo-burikko.webp":13,"assets/pose/pose-solo-cheek-heart.webp":14,"assets/pose/pose-solo-cheek-poke.webp":12,"assets/pose/pose-solo-cheek-rest.webp":12,"assets/pose/pose-solo-cheek-squish.webp":12,"assets/pose/pose-solo-cheer.webp":11,"assets/pose/pose-solo-chin-finger.webp":14,"assets/pose/pose-solo-circle-pose.webp":14,"assets/pose/pose-solo-closed-eye-smile.webp":11,"assets/pose/pose-solo-cross-pose.webp":13,"assets/pose/pose-solo-crouch-peace.webp":11,"assets/pose/pose-solo-dance-point.webp":13,"assets/pose/pose-solo-detective.webp":12,"assets/pose/pose-solo-devil.webp":12,"assets/pose/pose-solo-dog-ears.webp":11,"assets/pose/pose-solo-double-cheek-rest.webp":11,"assets/pose/pose-solo-double-finger-gun.webp":13,"assets/pose/pose-solo-double-good.webp":11,"assets/pose/pose-solo-double-guts.webp":12,"assets/pose/pose-solo-double-peace.webp":11,"assets/pose/pose-solo-double-point.webp":14,"assets/pose/pose-solo-double-wave.webp":14,"assets/pose/pose-solo-exodia-larm.webp":11,"assets/pose/pose-solo-exodia-lfoot.webp":12,"assets/pose/pose-solo-exodia-rarm.webp":13,"assets/pose/pose-solo-exodia-rleg.webp":14,"assets/pose/pose-solo-exodia.webp":14,"assets/pose/pose-solo-fake-cry.webp":12,"assets/pose/pose-solo-figure-skate.webp":11,"assets/pose/pose-solo-finger-gun.webp":12,"assets/pose/pose-solo-finger-heart.webp":11,"assets/pose/pose-solo-flower-pose.webp":13,"assets/pose/pose-solo-fox-ears.webp":14,"assets/pose/pose-solo-gal-peace.webp":14,"assets/pose/pose-solo-gao.webp":13,"assets/pose/pose-solo-goddess.webp":13,"assets/pose/pose-solo-good.webp":12,"assets/pose/pose-solo-guts.webp":13,"assets/pose/pose-solo-hand-on-chest.webp":14,"assets/pose/pose-solo-hand-on-hip.webp":12,"assets/pose/pose-solo-hands-on-hips.webp":13,"assets/pose/pose-solo-head-tilt.webp":14,"assets/pose/pose-solo-heart.webp":12,"assets/pose/pose-solo-henshin.webp":11,"assets/pose/pose-solo-hero-landing.webp":11,"assets/pose/pose-solo-idol-finish.webp":14,"assets/pose/pose-solo-kiss-face.webp":13,"assets/pose/pose-solo-kiss.webp":14,"assets/pose/pose-solo-kogao-peace.webp":14,"assets/pose/pose-solo-live-hype.webp":14,"assets/pose/pose-solo-look-back.webp":13,"assets/pose/pose-solo-magical-girl.webp":12,"assets/pose/pose-solo-moekyun.webp":14,"assets/pose/pose-solo-moon-magic.webp":14,"assets/pose/pose-solo-mushiba.webp":12,"assets/pose/pose-solo-ninja.webp":13,"assets/pose/pose-solo-nyan.webp":12,"assets/pose/pose-solo-ok-eye.webp":12,"assets/pose/pose-solo-one-bunny-ear.webp":14,"assets/pose/pose-solo-one-cat-ear.webp":12,"assets/pose/pose-solo-one-cheek-puff.webp":14,"assets/pose/pose-solo-one-leg-kick.webp":14,"assets/pose/pose-solo-onegai.webp":13,"assets/pose/pose-solo-open-arms.webp":13,"assets/pose/pose-solo-peace.webp":13,"assets/pose/pose-solo-point-camera.webp":13,"assets/pose/pose-solo-princess.webp":12,"assets/pose/pose-solo-puku.webp":13,"assets/pose/pose-solo-rainbow-finale.webp":11,"assets/pose/pose-solo-ribbon-pose.webp":14,"assets/pose/pose-solo-running.webp":12,"assets/pose/pose-solo-salute.webp":11,"assets/pose/pose-solo-shakiin.webp":12,"assets/pose/pose-solo-side-glance.webp":11,"assets/pose/pose-solo-side-peace.webp":11,"assets/pose/pose-solo-side-stretch.webp":13,"assets/pose/pose-solo-sitting-peace.webp":13,"assets/pose/pose-solo-sleepy-yawn.webp":11,"assets/pose/pose-solo-star-pose.webp":13,"assets/pose/pose-solo-stardust-catch.webp":14,"assets/pose/pose-solo-stretch.webp":24,"assets/pose/pose-solo-summon.webp":22,"assets/pose/pose-solo-surprised.webp":21,"assets/pose/pose-solo-tiptoe.webp":23,"assets/pose/pose-solo-tongue-out.webp":23,"assets/pose/pose-solo-upturned-eyes.webp":24,"assets/pose/pose-solo-victory-v.webp":24,"assets/pose/pose-solo-wan.webp":21,"assets/pose/pose-solo-wave.webp":22,"assets/pose/pose-two-aan.webp":23,"assets/pose/pose-two-air-fist-bump.webp":23,"assets/pose/pose-two-air-guitar.webp":23,"assets/pose/pose-two-air-hands.webp":24,"assets/pose/pose-two-air-high-five.webp":24,"assets/pose/pose-two-angel-devil.webp":23,"assets/pose/pose-two-angel-star.webp":21,"assets/pose/pose-two-archery.webp":21,"assets/pose/pose-two-arms-crossed.webp":22,"assets/pose/pose-two-back.webp":23,"assets/pose/pose-two-ballet.webp":23,"assets/pose/pose-two-bear-ears.webp":23,"assets/pose/pose-two-big-heart.webp":21,"assets/pose/pose-two-bon-odori.webp":24,"assets/pose/pose-two-bow.webp":23,"assets/pose/pose-two-cheek-heart.webp":21,"assets/pose/pose-two-cheek-rest.webp":22,"assets/pose/pose-two-circle-pose.webp":21,"assets/pose/pose-two-closed-eye-smile.webp":23,"assets/pose/pose-two-cross-pose.webp":21,"assets/pose/pose-two-crouch-good.webp":23,"assets/pose/pose-two-dance-point.webp":24,"assets/pose/pose-two-dj.webp":22,"assets/pose/pose-two-dog-ears.webp":22,"assets/pose/pose-two-double-finger-gun.webp":24,"assets/pose/pose-two-double-good.webp":23,"assets/pose/pose-two-double-point.webp":21,"assets/pose/pose-two-double-wave.webp":22,"assets/pose/pose-two-exodia.webp":22,"assets/pose/pose-two-fake-cry.webp":23,"assets/pose/pose-two-figure-skate.webp":24,"assets/pose/pose-two-finger-gun.webp":23,"assets/pose/pose-two-finger-heart.webp":23,"assets/pose/pose-two-fire-ice.webp":23,"assets/pose/pose-two-flower-pose.webp":21,"assets/pose/pose-two-fox-ears.webp":21,"assets/pose/pose-two-fusion.webp":24,"assets/pose/pose-two-goddess-prayer.webp":22,"assets/pose/pose-two-guts.webp":22,"assets/pose/pose-two-haai.webp":21,"assets/pose/pose-two-half-heart.webp":22,"assets/pose/pose-two-hand-on-chest.webp":22,"assets/pose/pose-two-hands-on-hips.webp":24,"assets/pose/pose-two-head-tilt.webp":23,"assets/pose/pose-two-henshin.webp":24,"assets/pose/pose-two-hero-landing.webp":22,"assets/pose/pose-two-hyokkori.webp":21,"assets/pose/pose-two-idol-finish.webp":24,"assets/pose/pose-two-janken-paper.webp":24,"assets/pose/pose-two-janken-rock.webp":24,"assets/pose/pose-two-janken-scissors.webp":24,"assets/pose/pose-two-janken.webp":24,"assets/pose/pose-two-jump.webp":24,"assets/pose/pose-two-kabedon.webp":22,"assets/pose/pose-two-kataomoi.webp":21,"assets/pose/pose-two-kiss-face.webp":22,"assets/pose/pose-two-live-hype.webp":23,"assets/pose/pose-two-look-back.webp":21,"assets/pose/pose-two-look-up.webp":21,"assets/pose/pose-two-magical-duo.webp":24,"assets/pose/pose-two-mirror-pose.webp":21,"assets/pose/pose-two-mitsumeai.webp":24,"assets/pose/pose-two-moon-magic.webp":23,"assets/pose/pose-two-naisho.webp":23,"assets/pose/pose-two-ninja.webp":21,"assets/pose/pose-two-nyan.webp":21,"assets/pose/pose-two-ok-eye.webp":23,"assets/pose/pose-two-one-bunny-ear.webp":21,"assets/pose/pose-two-one-cat-ear.webp":22,"assets/pose/pose-two-one-cheek-puff.webp":22,"assets/pose/pose-two-one-leg-kick.webp":24,"assets/pose/pose-two-open-arms.webp":23,"assets/pose/pose-two-opposite-direction.webp":21,"assets/pose/pose-two-ore-neko.webp":22,"assets/pose/pose-two-osoroi.webp":21,"assets/pose/pose-two-oyasumi.webp":22,"assets/pose/pose-two-peace.webp":22,"assets/pose/pose-two-point-camera.webp":24,"assets/pose/pose-two-princess-knight.webp":22,"assets/pose/pose-two-rainbow-finale.webp":21,"assets/pose/pose-two-ruda.webp":24,"assets/pose/pose-two-running.webp":22,"assets/pose/pose-two-same-direction.webp":22,"assets/pose/pose-two-selfie.webp":23,"assets/pose/pose-two-shagami.webp":31,"assets/pose/pose-two-side-stretch.webp":32,"assets/pose/pose-two-sitting-good.webp":33,"assets/pose/pose-two-sleepy-yawn.webp":31,"assets/pose/pose-two-star-pose.webp":33,"assets/pose/pose-two-stardust-catch.webp":33,"assets/pose/pose-two-stretch.webp":33,"assets/pose/pose-two-summon.webp":32,"assets/pose/pose-two-surprised.webp":31,"assets/pose/pose-two-suwari.webp":31,"assets/pose/pose-two-tenori.webp":32,"assets/pose/pose-two-tiptoe.webp":31,"assets/pose/pose-two-tongue-out.webp":32,"assets/pose/pose-two-tsuno.webp":31,"assets/pose/pose-two-victory-v.webp":32,"assets/pose/pose-two-wave.webp":31,"assets/panel-door-gwa5avpy.webp":33,"assets/panel-finale-39v0nf1c.webp":33,"assets/panel-lr-yjwc66ef.webp":32,"assets/panel-peek-k0t1v78g.webp":32,"assets/panel-sr-rsxpyfv2.webp":33,"assets/panel-staff-3nqwbd0q.webp":32,"assets/panel-ur-zy4kwexk.webp":31,"assets/panel-venue-63c0m1a3.webp":31,"assets/char-full.png":31};
  var PLACEHOLDER = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
  var loading = {};   // chunk -> [callbacks]
  var loaded = {};
  var desired = typeof WeakMap !== "undefined" ? new WeakMap() : null;
  function setDesired(img, key) { if (desired) desired.set(img, key); }
  function getDesired(img) { return desired ? desired.get(img) : null; }

  function map() { return window.__OSHI_IMG__ || {}; }
  function keyOf(src) {
    if (!src || typeof src !== "string") return null;
    var key = src.replace(/^\.?\//, "").split(/[?#]/)[0];
    if (INDEX[key] || map()[key]) return key;
    var i = key.indexOf("assets/");
    if (i > 0) {
      var k2 = key.slice(i);
      if (INDEX[k2] || map()[k2]) return k2;
    }
    return null;
  }
  function loadChunk(n, done) {
    if (loaded[n]) { done(true); return; }
    if (loading[n]) { loading[n].push(done); return; }
    loading[n] = [done];
    var attempts = 0;
    (function attempt() {
      attempts++;
      var s = document.createElement("script");
      s.src = "assets-img-" + n + ".js";
      s.onload = function () {
        loaded[n] = true;
        var cbs = loading[n] || []; loading[n] = null;
        cbs.forEach(function (cb) { cb(true); });
      };
      s.onerror = function () {
        if (s.parentNode) s.parentNode.removeChild(s);
        // 一時的な通信失敗で画像が永久に表示されなくならないよう、
        // 少し待って数回だけ自動で再試行する。最終的に失敗しても
        // 「読み込み済み」にはせず、次に画像が表示されたときに再試行できる。
        if (attempts < 3) {
          setTimeout(attempt, 1500 * attempts);
          return;
        }
        var cbs = loading[n] || []; loading[n] = null;
        cbs.forEach(function (cb) { cb(false); });
      };
      document.head.appendChild(s);
    })();
  }
  // 画像が必要になったら、その画像が入っているファイルだけ読み込んで差し替える
  function ensure(img, key) {
    setDesired(img, key);
    var uri = map()[key];
    if (uri) { if (img.getAttribute("src") !== uri) img.setAttribute("src", uri); return; }
    var n = INDEX[key];
    if (!n) return;
    if (img.getAttribute("src") !== PLACEHOLDER) img.setAttribute("src", PLACEHOLDER);
    loadChunk(n, function () {
      var u = map()[key];
      // 読み込み中に別の画像へ差し替わっていたら上書きしない。
      // プレースホルダーのままかどうかだけでは、差し替え先も
      // 読み込み中の場合に古い画像が勝ってしまうため、希望キーで判定する。
      if (u && getDesired(img) === key &&
          img.getAttribute("src") === PLACEHOLDER) img.setAttribute("src", u);
    });
  }
  function fixImg(img) {
    // v34緊急: 画像デコードの同時実行を抑えて起動時メモリを下げる
    try {
      if (!img.getAttribute("loading")) img.setAttribute("loading", "lazy");
      if (!img.getAttribute("decoding")) img.setAttribute("decoding", "async");
    } catch (e) {}
    var key = keyOf(img.getAttribute("src"));
    if (key) ensure(img, key);
  }
  function scan(root) {
    if (!root || !root.querySelectorAll) return;
    var imgs = root.querySelectorAll("img");
    for (var i = 0; i < imgs.length; i++) fixImg(imgs[i]);
  }
  // src セッター自体を横取りして、404 リクエストが出る前に差し替える
  try {
    var proto = HTMLImageElement.prototype;
    var desc = Object.getOwnPropertyDescriptor(proto, "src");
    if (desc && desc.set && desc.get) {
      Object.defineProperty(proto, "src", {
        configurable: true,
        enumerable: desc.enumerable,
        get: function () { return desc.get.call(this); },
        set: function (v) {
          var key = keyOf(v);
          if (!key) { setDesired(this, null); desc.set.call(this, v); return; }
          setDesired(this, key);
          var uri = map()[key];
          if (uri) { desc.set.call(this, uri); return; }
          desc.set.call(this, PLACEHOLDER);
          var img = this;
          loadChunk(INDEX[key], function () {
            var u = map()[key];
            if (u && getDesired(img) === key &&
                img.getAttribute("src") === PLACEHOLDER) img.setAttribute("src", u);
          });
        },
      });
    }
  } catch (e) { /* observer fallback below */ }
  var mo = new MutationObserver(function (records) {
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      if (r.type === "attributes" && r.target.tagName === "IMG") fixImg(r.target);
      for (var j = 0; j < r.addedNodes.length; j++) {
        var n = r.addedNodes[j];
        if (n.tagName === "IMG") fixImg(n);
        scan(n);
      }
    }
  });
  function start() {
    scan(document);
    mo.observe(document.documentElement, {
      childList: true, subtree: true, attributes: true, attributeFilter: ["src"],
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
