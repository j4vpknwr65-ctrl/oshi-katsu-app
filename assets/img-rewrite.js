// GitHub Pages版: カード画像は assets-img-*.js に base64 で埋め込まれている。
// 初回表示を軽くするため、画像データ（合計約7.4MB）は最初に読み込まず、
// ポーズ画像が実際に表示されるときに必要なファイルだけ遅延読み込みする。
(function () {
  var INDEX = {"assets/pose/pose-solo-ago-heart.webp":1,"assets/pose/pose-solo-angel-wings.webp":1,"assets/pose/pose-solo-angel.webp":1,"assets/pose/pose-solo-archery.webp":1,"assets/pose/pose-solo-arms-crossed.webp":1,"assets/pose/pose-solo-ballet.webp":1,"assets/pose/pose-solo-bear-ears.webp":1,"assets/pose/pose-solo-big-heart.webp":1,"assets/pose/pose-solo-bon-odori.webp":1,"assets/pose/pose-solo-bow.webp":1,"assets/pose/pose-solo-bunny.webp":1,"assets/pose/pose-solo-burikko.webp":1,"assets/pose/pose-solo-cheek-heart.webp":1,"assets/pose/pose-solo-cheek-poke.webp":1,"assets/pose/pose-solo-cheek-rest.webp":1,"assets/pose/pose-solo-cheek-squish.webp":1,"assets/pose/pose-solo-cheer.webp":1,"assets/pose/pose-solo-chin-finger.webp":1,"assets/pose/pose-solo-circle-pose.webp":1,"assets/pose/pose-solo-closed-eye-smile.webp":1,"assets/pose/pose-solo-cross-pose.webp":1,"assets/pose/pose-solo-crouch-peace.webp":1,"assets/pose/pose-solo-dance-point.webp":1,"assets/pose/pose-solo-detective.webp":1,"assets/pose/pose-solo-devil.webp":1,"assets/pose/pose-solo-dog-ears.webp":1,"assets/pose/pose-solo-double-cheek-rest.webp":1,"assets/pose/pose-solo-double-finger-gun.webp":1,"assets/pose/pose-solo-double-good.webp":1,"assets/pose/pose-solo-double-guts.webp":1,"assets/pose/pose-solo-double-peace.webp":1,"assets/pose/pose-solo-double-point.webp":1,"assets/pose/pose-solo-double-wave.webp":1,"assets/pose/pose-solo-exodia-larm.webp":1,"assets/pose/pose-solo-exodia-lfoot.webp":1,"assets/pose/pose-solo-exodia-rarm.webp":1,"assets/pose/pose-solo-exodia-rleg.webp":1,"assets/pose/pose-solo-exodia.webp":1,"assets/pose/pose-solo-fake-cry.webp":1,"assets/pose/pose-solo-figure-skate.webp":1,"assets/pose/pose-solo-finger-gun.webp":1,"assets/pose/pose-solo-finger-heart.webp":1,"assets/pose/pose-solo-flower-pose.webp":1,"assets/pose/pose-solo-fox-ears.webp":1,"assets/pose/pose-solo-gal-peace.webp":1,"assets/pose/pose-solo-gao.webp":1,"assets/pose/pose-solo-goddess.webp":1,"assets/pose/pose-solo-good.webp":1,"assets/pose/pose-solo-guts.webp":1,"assets/pose/pose-solo-hand-on-chest.webp":1,"assets/pose/pose-solo-hand-on-hip.webp":1,"assets/pose/pose-solo-hands-on-hips.webp":1,"assets/pose/pose-solo-head-tilt.webp":1,"assets/pose/pose-solo-heart.webp":1,"assets/pose/pose-solo-henshin.webp":1,"assets/pose/pose-solo-hero-landing.webp":1,"assets/pose/pose-solo-idol-finish.webp":1,"assets/pose/pose-solo-kiss-face.webp":1,"assets/pose/pose-solo-kiss.webp":1,"assets/pose/pose-solo-kogao-peace.webp":1,"assets/pose/pose-solo-live-hype.webp":1,"assets/pose/pose-solo-look-back.webp":1,"assets/pose/pose-solo-magical-girl.webp":1,"assets/pose/pose-solo-moekyun.webp":1,"assets/pose/pose-solo-moon-magic.webp":1,"assets/pose/pose-solo-mushiba.webp":1,"assets/pose/pose-solo-ninja.webp":1,"assets/pose/pose-solo-nyan.webp":1,"assets/pose/pose-solo-ok-eye.webp":1,"assets/pose/pose-solo-one-bunny-ear.webp":1,"assets/pose/pose-solo-one-cat-ear.webp":1,"assets/pose/pose-solo-one-cheek-puff.webp":1,"assets/pose/pose-solo-one-leg-kick.webp":1,"assets/pose/pose-solo-onegai.webp":1,"assets/pose/pose-solo-open-arms.webp":1,"assets/pose/pose-solo-peace.webp":1,"assets/pose/pose-solo-point-camera.webp":1,"assets/pose/pose-solo-princess.webp":1,"assets/pose/pose-solo-puku.webp":1,"assets/pose/pose-solo-rainbow-finale.webp":1,"assets/pose/pose-solo-ribbon-pose.webp":1,"assets/pose/pose-solo-running.webp":1,"assets/pose/pose-solo-salute.webp":1,"assets/pose/pose-solo-shakiin.webp":1,"assets/pose/pose-solo-side-glance.webp":1,"assets/pose/pose-solo-side-peace.webp":1,"assets/pose/pose-solo-side-stretch.webp":1,"assets/pose/pose-solo-sitting-peace.webp":1,"assets/pose/pose-solo-sleepy-yawn.webp":1,"assets/pose/pose-solo-star-pose.webp":1,"assets/pose/pose-solo-stardust-catch.webp":1,"assets/pose/pose-solo-stretch.webp":2,"assets/pose/pose-solo-summon.webp":2,"assets/pose/pose-solo-surprised.webp":2,"assets/pose/pose-solo-tiptoe.webp":2,"assets/pose/pose-solo-tongue-out.webp":2,"assets/pose/pose-solo-upturned-eyes.webp":2,"assets/pose/pose-solo-victory-v.webp":2,"assets/pose/pose-solo-wan.webp":2,"assets/pose/pose-solo-wave.webp":2,"assets/pose/pose-two-aan.webp":2,"assets/pose/pose-two-air-fist-bump.webp":2,"assets/pose/pose-two-air-guitar.webp":2,"assets/pose/pose-two-air-hands.webp":2,"assets/pose/pose-two-air-high-five.webp":2,"assets/pose/pose-two-angel-devil.webp":2,"assets/pose/pose-two-angel-star.webp":2,"assets/pose/pose-two-archery.webp":2,"assets/pose/pose-two-arms-crossed.webp":2,"assets/pose/pose-two-back.webp":2,"assets/pose/pose-two-ballet.webp":2,"assets/pose/pose-two-bear-ears.webp":2,"assets/pose/pose-two-big-heart.webp":2,"assets/pose/pose-two-bon-odori.webp":2,"assets/pose/pose-two-bow.webp":2,"assets/pose/pose-two-cheek-heart.webp":2,"assets/pose/pose-two-cheek-rest.webp":2,"assets/pose/pose-two-circle-pose.webp":2,"assets/pose/pose-two-closed-eye-smile.webp":2,"assets/pose/pose-two-cross-pose.webp":2,"assets/pose/pose-two-crouch-good.webp":2,"assets/pose/pose-two-dance-point.webp":2,"assets/pose/pose-two-dj.webp":2,"assets/pose/pose-two-dog-ears.webp":2,"assets/pose/pose-two-double-finger-gun.webp":2,"assets/pose/pose-two-double-good.webp":2,"assets/pose/pose-two-double-point.webp":2,"assets/pose/pose-two-double-wave.webp":2,"assets/pose/pose-two-exodia.webp":2,"assets/pose/pose-two-fake-cry.webp":2,"assets/pose/pose-two-figure-skate.webp":2,"assets/pose/pose-two-finger-gun.webp":2,"assets/pose/pose-two-finger-heart.webp":2,"assets/pose/pose-two-fire-ice.webp":2,"assets/pose/pose-two-flower-pose.webp":2,"assets/pose/pose-two-fox-ears.webp":2,"assets/pose/pose-two-fusion.webp":2,"assets/pose/pose-two-goddess-prayer.webp":2,"assets/pose/pose-two-guts.webp":2,"assets/pose/pose-two-haai.webp":2,"assets/pose/pose-two-half-heart.webp":2,"assets/pose/pose-two-hand-on-chest.webp":2,"assets/pose/pose-two-hands-on-hips.webp":2,"assets/pose/pose-two-head-tilt.webp":2,"assets/pose/pose-two-henshin.webp":2,"assets/pose/pose-two-hero-landing.webp":2,"assets/pose/pose-two-hyokkori.webp":2,"assets/pose/pose-two-idol-finish.webp":2,"assets/pose/pose-two-janken-paper.webp":2,"assets/pose/pose-two-janken-rock.webp":2,"assets/pose/pose-two-janken-scissors.webp":2,"assets/pose/pose-two-janken.webp":2,"assets/pose/pose-two-jump.webp":2,"assets/pose/pose-two-kabedon.webp":2,"assets/pose/pose-two-kataomoi.webp":2,"assets/pose/pose-two-kiss-face.webp":2,"assets/pose/pose-two-live-hype.webp":2,"assets/pose/pose-two-look-back.webp":2,"assets/pose/pose-two-look-up.webp":2,"assets/pose/pose-two-magical-duo.webp":2,"assets/pose/pose-two-mirror-pose.webp":2,"assets/pose/pose-two-mitsumeai.webp":2,"assets/pose/pose-two-moon-magic.webp":2,"assets/pose/pose-two-naisho.webp":2,"assets/pose/pose-two-ninja.webp":2,"assets/pose/pose-two-nyan.webp":2,"assets/pose/pose-two-ok-eye.webp":2,"assets/pose/pose-two-one-bunny-ear.webp":2,"assets/pose/pose-two-one-cat-ear.webp":2,"assets/pose/pose-two-one-cheek-puff.webp":2,"assets/pose/pose-two-one-leg-kick.webp":2,"assets/pose/pose-two-open-arms.webp":2,"assets/pose/pose-two-opposite-direction.webp":2,"assets/pose/pose-two-ore-neko.webp":2,"assets/pose/pose-two-osoroi.webp":2,"assets/pose/pose-two-oyasumi.webp":2,"assets/pose/pose-two-peace.webp":2,"assets/pose/pose-two-point-camera.webp":2,"assets/pose/pose-two-princess-knight.webp":2,"assets/pose/pose-two-rainbow-finale.webp":2,"assets/pose/pose-two-ruda.webp":2,"assets/pose/pose-two-running.webp":2,"assets/pose/pose-two-same-direction.webp":2,"assets/pose/pose-two-selfie.webp":2,"assets/pose/pose-two-shagami.webp":3,"assets/pose/pose-two-side-stretch.webp":3,"assets/pose/pose-two-sitting-good.webp":3,"assets/pose/pose-two-sleepy-yawn.webp":3,"assets/pose/pose-two-star-pose.webp":3,"assets/pose/pose-two-stardust-catch.webp":3,"assets/pose/pose-two-stretch.webp":3,"assets/pose/pose-two-summon.webp":3,"assets/pose/pose-two-surprised.webp":3,"assets/pose/pose-two-suwari.webp":3,"assets/pose/pose-two-tenori.webp":3,"assets/pose/pose-two-tiptoe.webp":3,"assets/pose/pose-two-tongue-out.webp":3,"assets/pose/pose-two-tsuno.webp":3,"assets/pose/pose-two-victory-v.webp":3,"assets/pose/pose-two-wave.webp":3,"assets/panel-door-gwa5avpy.webp":3,"assets/panel-finale-39v0nf1c.webp":3,"assets/panel-lr-yjwc66ef.webp":3,"assets/panel-peek-k0t1v78g.webp":3,"assets/panel-sr-rsxpyfv2.webp":3,"assets/panel-staff-3nqwbd0q.webp":3,"assets/panel-ur-zy4kwexk.webp":3,"assets/panel-venue-63c0m1a3.webp":3,"assets/char-full.png":3};
  var PLACEHOLDER = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
  var loading = {};   // chunk -> [callbacks]
  var loaded = {};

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
    if (loaded[n]) { done(); return; }
    if (loading[n]) { loading[n].push(done); return; }
    loading[n] = [done];
    var s = document.createElement("script");
    s.src = "assets-img-" + n + ".js";
    s.onload = s.onerror = function () {
      loaded[n] = true;
      var cbs = loading[n] || []; loading[n] = null;
      cbs.forEach(function (cb) { cb(); });
    };
    document.head.appendChild(s);
  }
  // 画像が必要になったら、その画像が入っているファイルだけ読み込んで差し替える
  function ensure(img, key) {
    var uri = map()[key];
    if (uri) { if (img.getAttribute("src") !== uri) img.setAttribute("src", uri); return; }
    var n = INDEX[key];
    if (!n) return;
    if (img.getAttribute("src") !== PLACEHOLDER) img.setAttribute("src", PLACEHOLDER);
    loadChunk(n, function () {
      var u = map()[key];
      // 読み込み中に別の画像へ差し替わっていたら上書きしない
      if (u && img.getAttribute("src") === PLACEHOLDER) img.setAttribute("src", u);
    });
  }
  function fixImg(img) {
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
          if (!key) { desc.set.call(this, v); return; }
          var uri = map()[key];
          if (uri) { desc.set.call(this, uri); return; }
          desc.set.call(this, PLACEHOLDER);
          var img = this;
          loadChunk(INDEX[key], function () {
            var u = map()[key];
            if (u && img.getAttribute("src") === PLACEHOLDER) img.setAttribute("src", u);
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
