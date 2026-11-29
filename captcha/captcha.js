// Проверка «я не робот» для приложения Avail (безопасность 2.4).
// Параметры адреса: k — ПУБЛИЧНЫЙ ключ сайта Turnstile, lang, action, theme,
// size. Токен уходит приложению: flutter_inappwebview.callHandler(
// 'availCaptcha', {type: 'token', token}); сбой — {type: 'error'}.
// Открыли в обычном браузере (не из приложения) — просто рисуется проверка.
(function () {
  "use strict";
  var API = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  var HANDLER = "availCaptcha";
  var KEY = /^[0-9A-Za-z_-]{10,100}$/;
  var ACTION = /^[A-Za-z0-9_-]{1,32}$/;
  var LANGS = ["ru", "en", "th", "id", "ms", "vi", "zh-cn", "auto"];

  var q;
  try { q = new URLSearchParams(location.search); } catch (e) { q = { get: function () { return null; } }; }
  var key = (q.get("k") || "").trim();
  var action = q.get("action") || "";
  var lang = q.get("lang") || "auto";
  var theme = q.get("theme") === "dark" ? "dark" : q.get("theme") === "light" ? "light" : "auto";
  var size = q.get("size") === "compact" ? "compact" : "normal";
  if (!ACTION.test(action)) action = "";
  if (LANGS.indexOf(lang) < 0) lang = "auto";

  var queue = [];
  var bridgeReady = false;
  var sent = false;

  function bridge() {
    var b = window.flutter_inappwebview;
    return b && typeof b.callHandler === "function" ? b : null;
  }
  function flush() {
    var b = bridge();
    if (!b) return;
    bridgeReady = true;
    while (queue.length) {
      try { b.callHandler(HANDLER, queue.shift()); } catch (e) { /* окно уже закрыли */ }
    }
  }
  function post(msg) {
    if (sent) return;
    if (msg.type === "token" || msg.type === "error") sent = true;
    queue.push(msg);
    if (bridgeReady || bridge()) flush();
  }
  window.addEventListener("flutterInAppWebViewPlatformReady", flush);

  function fail(why) {
    var m = document.getElementById("msg");
    if (m) { m.textContent = "…"; m.hidden = false; }
    post({ type: "error", reason: String(why || "error").slice(0, 40) });
  }

  if (!KEY.test(key)) { fail("bad_key"); return; }

  function render() {
    var t = window.turnstile;
    if (!t || typeof t.render !== "function") { fail("no_turnstile"); return; }
    var opts = {
      sitekey: key,
      theme: theme,
      language: lang,
      size: size,
      callback: function (token) {
        if (typeof token === "string" && token.length > 0 && token.length <= 4096) {
          post({ type: "token", token: token });
        } else {
          fail("bad_token");
        }
      },
      "error-callback": function () { fail("turnstile_error"); },
      "timeout-callback": function () { fail("timeout"); }
    };
    if (action) opts.action = action;
    try { t.render("#w", opts); } catch (e) { fail("render"); }
  }

  var s = document.createElement("script");
  s.src = API;
  s.async = true;
  s.onload = render;
  s.onerror = function () { fail("load"); };
  document.head.appendChild(s);
})();
