// GitHub Pages版: カード画像は assets-img-*.js に base64 で埋め込まれている。
// アプリが "assets/pose/xxx.webp" 等の相対パスで画像を参照するため、
// 表示直前に data URI へ差し替える（バイナリをリポジトリに置けない制約への対応）。
(function () {
  var MAP = window.__OSHI_IMG__ || {};
  function resolve(src) {
    if (!src || typeof src !== "string") return null;
    var key = src.replace(/^\.?\//, "").split(/[?#]/)[0];
    if (MAP[key]) return MAP[key];
    var i = key.indexOf("assets/");
    if (i > 0 && MAP[key.slice(i)]) return MAP[key.slice(i)];
    return null;
  }
  function fixImg(img) {
    var uri = resolve(img.getAttribute("src"));
    if (uri && img.getAttribute("src") !== uri) img.setAttribute("src", uri);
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
        set: function (v) { desc.set.call(this, resolve(v) || v); },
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
