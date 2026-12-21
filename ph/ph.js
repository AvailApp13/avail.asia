// Страница «Добавить фото» avail.asia/ph/?k=<токен> (коннектор MCP, задание U9).
//
// Порядок:
//  0) страница внутри чужого сайта (iframe) — ничего не загружаем, только «Откройте
//     отдельно» (защита от подложенных кликов; заголовков на GitHub Pages нет, а
//     frame-ancestors в meta-CSP браузеры не исполняют — поэтому проверка в скрипте);
//  1) токен из ?k= (64 hex); нет или испорчен — «Ссылка неполная». Сразу после чтения
//     токен убирается из адреса (history.replaceState → /ph/) и хранится только в
//     sessionStorage этой вкладки (переживает перезагрузку, например после выбора фото
//     на телефоне); ссылка закрыта или «Готово» — стираем;
//  2) mcp-photos {action:"info"} → черновики (название, сколько фото, свободные места);
//     ссылка израсходована / истекла / не найдена — экран «Ссылка больше не работает»;
//  3) «Выбрать фото» у черновика → файлы с телефона (большие — уменьшаем до 2048 px JPEG,
//     если браузер умеет) → {action:"sign"} → PUT каждого файла по подписанному адресу →
//     {action:"attach"} (сервер проверяет, что это картинки, и дописывает в черновик);
//  4) «Готово» → {action:"done"}: ссылка израсходована, просим вернуться в чат.
// Все тексты — через textContent (никакого innerHTML); токен никуда, кроме функции, не уходит
// (не в истории браузера, не в localStorage, не в cookie).
(function () {
  "use strict";

  var FN = "https://paikboidnrgthyxpwdrk.supabase.co/functions/v1/mcp-photos";
  var LANGS = ["ru", "en", "th", "zh", "vi", "id", "ms", "km"];
  var LOCALE = { ru: "ru-RU", en: "en-GB", th: "th-TH", zh: "zh-CN", vi: "vi-VN", id: "id-ID", ms: "ms-MY", km: "km-KH" };
  var SCREENS = ["loading", "framed", "nolink", "closed", "error", "main", "done"];
  var KEY = "avail.ph.k";
  var TOKEN_RE = /^[0-9a-f]{64}$/;
  var EXT_TYPE = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", heic: "image/heic", heif: "image/heif" };
  // Уменьшаем фото тяжелее 1,5 МБ (как приложение: сервер хранит до 10 МБ).
  var SHRINK_FROM = 1500000;
  var MAX_SIDE = 2048;
  var T = self.AVAIL_PH_T || {};

  var el = function (id) { return document.getElementById(id); };
  var txt = function (e, s) { e.textContent = s == null ? "" : String(s); return e; };
  var show = function (id, on) { el(id).hidden = !on; };

  var S = {
    k: "",
    lang: "en",
    screen: "loading",
    closed: "invalid",
    info: null,
    drafts: [],
    added: 0,
    busy: 0,
  };

  // ---------- язык ----------
  function pickLang() {
    var m = /[?&]lang=([a-z]{2})/.exec(location.search || "");
    if (m && LANGS.indexOf(m[1]) >= 0) return m[1];
    var list = (navigator.languages && navigator.languages.length) ? navigator.languages : [navigator.language || ""];
    for (var i = 0; i < list.length; i++) {
      var c = String(list[i] || "").slice(0, 2).toLowerCase();
      if (LANGS.indexOf(c) >= 0) return c;
    }
    return "en";
  }
  function t(key, vars) {
    var s = (T[S.lang] && T[S.lang][key]) || (T.en && T.en[key]) || "";
    if (vars) {
      for (var v in vars) s = s.split("{" + v + "}").join(String(vars[v]));
    }
    return s;
  }

  function fmtTime(iso) {
    try {
      var d = new Date(iso);
      if (isNaN(d.getTime())) return "";
      return d.toLocaleString(LOCALE[S.lang], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    } catch (e) {
      return "";
    }
  }

  // ---------- экраны ----------
  function go(screen) {
    S.screen = screen;
    for (var i = 0; i < SCREENS.length; i++) show("s_" + SCREENS[i], SCREENS[i] === screen);
    render();
  }

  function render() {
    document.documentElement.lang = S.lang;
    document.title = t("doc_title");
    txt(el("lang_label"), t("lang"));
    el("lang").value = S.lang;
    txt(el("loading_text"), t("loading"));
    txt(el("framed_title"), t("framed_title"));
    txt(el("framed_text"), t("framed_text"));
    txt(el("framed_btn"), t("framed_btn"));
    txt(el("nolink_title"), t("nolink_title"));
    txt(el("nolink_text"), t("nolink_text"));
    txt(el("closed_title"), t("closed_title"));
    txt(el("closed_text"), t("closed_" + S.closed));
    txt(el("closed_hint"), t("closed_hint"));
    txt(el("error_title"), t("error_title"));
    txt(el("error_text"), t("error_text"));
    txt(el("retry_btn"), t("retry"));
    txt(el("done_title"), t("done_title"));
    txt(el("done_text"), t("done_text"));
    txt(el("footer"), t("footer"));
    txt(el("done_btn"), t("done_btn"));
    el("done_btn").disabled = S.added === 0 || S.busy > 0;
    if (S.info) {
      txt(el("main_title"), t("main_title"));
      txt(el("main_hint"), t("main_hint", { max: S.info.max_photos, time: fmtTime(S.info.expires_at) }));
      txt(el("no_drafts"), t("no_drafts"));
      show("no_drafts", S.drafts.length === 0);
      for (var i = 0; i < S.drafts.length; i++) renderCard(S.drafts[i]);
    }
    var st = el("main_status");
    if (st.textContent === "") st.hidden = true;
  }

  // ---------- связь с функцией ----------
  function api(body) {
    body.k = S.k;
    return fetch(FN, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then(function (r) {
      return r.json().then(function (j) {
        return j && typeof j === "object" ? j : { ok: false, error: "server" };
      }, function () {
        return { ok: false, error: "server" };
      });
    });
  }

  /** Ссылка закрыта (одноразовая / срок / нет такой) → экран «больше не работает». */
  function closedBy(j) {
    var e = j && j.error;
    if (e === "used" || e === "expired" || e === "invalid") {
      S.closed = e;
      forget();
      go("closed");
      return true;
    }
    return false;
  }

  function load() {
    go("loading");
    api({ action: "info" }).then(function (j) {
      if (j.ok !== true) {
        if (!closedBy(j)) go("error");
        return;
      }
      S.info = { max_photos: j.max_photos || 10, max_bytes: j.max_bytes || 10485760, expires_at: j.expires_at };
      S.drafts = (Array.isArray(j.drafts) ? j.drafts : []).map(function (d) {
        return { id: String(d.id), name: String(d.name || ""), photos: Number(d.photos) || 0, free: Number(d.free) || 0, ui: null, msg: null };
      });
      var box = el("drafts");
      while (box.firstChild) box.removeChild(box.firstChild);
      for (var i = 0; i < S.drafts.length; i++) buildCard(S.drafts[i], box);
      go("main");
    }, function () {
      go("error");
    });
  }

  // ---------- карточка черновика ----------
  function make(tag, cls) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    return e;
  }

  function buildCard(d, box) {
    var card = make("div", "card");
    card.setAttribute("data-id", d.id);
    var h = make("h2");
    var count = make("p", "muted");
    var input = make("input", "file");
    input.setAttribute("type", "file");
    input.setAttribute("accept", "image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif");
    input.setAttribute("multiple", "");
    var btn = make("button", "btn btn-secondary");
    btn.setAttribute("type", "button");
    var status = make("p", "status");
    status.hidden = true;
    card.appendChild(h);
    card.appendChild(count);
    card.appendChild(input);
    card.appendChild(btn);
    card.appendChild(status);
    box.appendChild(card);
    d.ui = { card: card, h: h, count: count, input: input, btn: btn, status: status };
    btn.addEventListener("click", function () { if (!btn.disabled) input.click(); });
    input.addEventListener("change", function () {
      var files = input.files ? Array.prototype.slice.call(input.files) : [];
      input.value = "";
      if (files.length) upload(d, files);
    });
  }

  function renderCard(d) {
    var u = d.ui;
    if (!u) return;
    var max = S.info.max_photos;
    txt(u.h, d.name || t("untitled"));
    txt(u.count, t("count", { n: d.photos, max: max }));
    var full = d.free <= 0;
    txt(u.btn, d.busy ? t("uploading", d.busy) : full ? t("full", { max: max }) : t("add"));
    u.btn.disabled = full || !!d.busy;
    if (d.msg) {
      u.status.hidden = false;
      u.status.className = "status " + (d.msg.bad ? "bad" : "ok");
      txt(u.status, d.msg.lines.map(function (l) { return t(l[0], l[1]); }).join(" "));
    } else {
      u.status.hidden = true;
    }
  }

  // ---------- загрузка ----------
  function typeOf(f) {
    var ty = String(f.type || "").toLowerCase();
    if (ty) return ty === "image/jpg" ? "image/jpeg" : ty;
    var m = /\.([a-z0-9]+)$/i.exec(String(f.name || ""));
    return (m && EXT_TYPE[m[1].toLowerCase()]) || "";
  }

  /** Большое фото → JPEG до 2048 px (если браузер умеет); любой сбой — исходный файл. */
  function shrink(f) {
    var cib = self.createImageBitmap;
    if (typeof cib !== "function" || !(f.size > SHRINK_FROM)) return Promise.resolve(f);
    return cib(f).then(function (bmp) {
      var s = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
      var c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(bmp.width * s));
      c.height = Math.max(1, Math.round(bmp.height * s));
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      return new Promise(function (res) {
        c.toBlob(function (b) { res(b && b.size > 0 && b.size < f.size ? b : f); }, "image/jpeg", 0.85);
      });
    }).catch(function () { return f; });
  }

  function put(u, blob) {
    return fetch(u.url, {
      method: "PUT",
      headers: { "Content-Type": u.type, "x-upsert": "false" },
      body: blob,
    }).then(function (r) { return !!r.ok; }, function () { return false; });
  }

  function upload(d, files) {
    if (d.busy || d.free <= 0) return;
    var lines = [];
    var extra = files.length - d.free;
    if (extra > 0) {
      files = files.slice(0, d.free);
      lines.push(["too_many", { n: extra }]);
    }
    d.busy = { i: 1, n: files.length };
    d.msg = null;
    S.busy++;
    render();
    var blobs = [];
    var skipped = 0;
    var finish = function (bad) {
      if (skipped > 0) lines.push(["skipped", { n: skipped, mb: Math.round(S.info.max_bytes / 1048576) }]);
      if (bad) lines.push(["failed"]);
      d.busy = 0;
      S.busy--;
      d.msg = lines.length ? { bad: bad || skipped > 0, lines: lines } : null;
      render();
    };
    Promise.all(files.map(shrink)).then(function (bs) {
      blobs = bs;
      var meta = bs.map(function (b, i) { return { type: typeOf(b.type ? b : files[i]), size: b.size }; });
      return api({ action: "sign", advert: d.id, files: meta });
    }).then(function (j) {
      if (j.ok !== true) {
        if (closedBy(j)) return null;
        if (j.error === "full") { d.free = 0; finish(false); return null; }
        finish(true);
        return null;
      }
      skipped += (j.refused || []).filter(function (r) { return r.reason !== "full"; }).length;
      var ups = Array.isArray(j.uploads) ? j.uploads : [];
      var done = [];
      var chain = Promise.resolve();
      ups.forEach(function (u, n) {
        chain = chain.then(function () {
          d.busy = { i: n + 1, n: ups.length };
          renderCard(d);
          return put(u, blobs[u.i]).then(function (ok) { if (ok) done.push(u.path); });
        });
      });
      return chain.then(function () {
        if (done.length === 0) { finish(ups.length > 0); return null; }
        return api({ action: "attach", advert: d.id, paths: done }).then(function (a) {
          if (a.ok !== true) {
            if (!closedBy(a)) finish(true);
            return;
          }
          var added = Number(a.added) || 0;
          if (typeof a.photos === "number") d.photos = a.photos; else d.photos += added;
          d.free = Math.max(0, S.info.max_photos - d.photos);
          S.added += added;
          skipped += (a.rejected || []).length;
          if (added > 0) lines.unshift(["added", { n: added }]);
          finish(done.length < ups.length);
        });
      });
    }).catch(function () {
      finish(true);
    });
  }

  // ---------- «Готово» ----------
  function done() {
    if (S.added === 0 || S.busy > 0) return;
    var b = el("done_btn");
    b.disabled = true;
    api({ action: "done" }).then(function (j) {
      if (j.ok === true || j.error === "used") { forget(); go("done"); return; }
      if (closedBy(j)) return;
      txt(el("main_status"), t("failed"));
      show("main_status", true);
      render();
    }, function () {
      txt(el("main_status"), t("failed"));
      show("main_status", true);
      render();
    });
  }

  // ---------- токен: только вкладка, не адрес ----------
  function store() {
    try { return typeof sessionStorage !== "undefined" ? sessionStorage : null; } catch (e) { return null; }
  }
  function remember(k) {
    try { var st = store(); if (st) st.setItem(KEY, k); } catch (e) { /* приватное окно */ }
  }
  function recall() {
    try { var st = store(); return st ? String(st.getItem(KEY) || "") : ""; } catch (e) { return ""; }
  }
  function forget() {
    try { var st = store(); if (st) st.removeItem(KEY); } catch (e) { /* ничего */ }
  }
  // Убрать ?k= из адреса и истории (язык оставляем).
  function hideToken() {
    try {
      if (typeof history === "undefined" || !history.replaceState) return;
      var m = /[?&]lang=([a-z]{2})/.exec(location.search || "");
      history.replaceState(null, "", "/ph/" + (m && LANGS.indexOf(m[1]) >= 0 ? "?lang=" + m[1] : ""));
    } catch (e) { /* адрес останется — страница всё равно работает */ }
  }
  function framed() {
    try { return typeof window !== "undefined" && window.top !== window.self; } catch (e) { return true; }
  }

  // ---------- старт ----------
  function start() {
    S.lang = pickLang();
    el("lang").addEventListener("change", function (e) {
      var v = e.currentTarget.value;
      if (LANGS.indexOf(v) >= 0) { S.lang = v; render(); }
    });
    el("retry_btn").addEventListener("click", load);
    el("done_btn").addEventListener("click", done);
    if (framed()) {
      // Внутри чужого сайта токен не трогаем и ничего не грузим.
      try { el("framed_btn").href = location.href || "/ph/"; } catch (e) { /* останется /ph/ */ }
      go("framed");
      return;
    }
    var m = /[?&]k=([^&#]*)/.exec(location.search || "");
    var k = "";
    try { k = m ? decodeURIComponent(m[1]).trim().toLowerCase() : ""; } catch (e) { k = ""; }
    if (m) {
      hideToken();
      if (TOKEN_RE.test(k)) remember(k);
      else forget();
    } else {
      // Перезагрузка вкладки: токен уже убран из адреса.
      k = recall();
    }
    if (!TOKEN_RE.test(k)) { go("nolink"); return; }
    S.k = k;
    load();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
