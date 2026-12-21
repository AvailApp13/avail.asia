// Страница подтверждения avail.asia/ok/?k=<токен> (коннектор MCP, SQL 0275).
//
// Порядок:
//  0) страница внутри чужого сайта (iframe) — кнопки нет, только «Откройте отдельно»
//     (защита от подложенных кликов: meta-CSP не умеет frame-ancestors);
//  1) токен из ?k= (32 hex) → сразу убираем из адреса (history.replaceState → /ok/), храним
//     только в sessionStorage вкладки; нет токена — «Ссылка неполная»;
//  2) вход: ЧИТАЕМ сессию веб-версии Avail (localStorage['sb-…-auth-token'], как /oauth/),
//     никогда не пишем и не обновляем её. Нет входа / анонимный / токен помощника (client_id) —
//     «Войдите»: /app/ в новой вкладке, страница продолжает сама (storage / возврат на вкладку);
//  3) POST …/mcp/confirm {action:"peek"} → сводка: что будет сделано, ОДНА кнопка;
//     для публикации ещё rpc mcp_pending_peek (тем же входом человека) → свежие подробности
//     из базы: название, цена, раздел, место, начало описания, число фото и до 3 фото.
//     Без подробностей кнопки нет («Не получилось» и повтор) — вслепую не публикуем;
//  4) кнопка → {action:"confirm"} → итог; ссылка израсходована (одноразовая);
//     снятие нескольких объявлений (0278) — одна ссылка и одна кнопка на весь список, итог по каждому;
//  5) used / expired / cancelled / foreign / invalid / off / changed — экран «Ссылка больше не работает»
//     (changed: черновики поменяли после сводки, база погасила ссылку — нужна новая сводка).
// Все тексты — только через textContent (без разметки). Токен уходит только в функцию.
(function () {
  "use strict";

  var FN = "https://paikboidnrgthyxpwdrk.supabase.co/functions/v1/mcp/confirm";
  // Подробности публикации (0275, только чтение, тем же входом человека).
  var PEEK_RPC = "https://paikboidnrgthyxpwdrk.supabase.co/rest/v1/rpc/mcp_pending_peek";
  // Фото показываем только из хранилища Avail (как коннектор, tools/project.ts).
  var PHOTO_PREFIX = "https://paikboidnrgthyxpwdrk.supabase.co/storage/v1/object/public/advert-photos/";
  // Публичный anon-ключ (как в приложении и на /oauth/), секретом не является.
  var ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBhaWtib2lkbnJndGh5eHB3ZHJrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODA0OTM2NDksImV4cCI6MjA5NjA2OTY0OX0.4RcHFtSg1lxytBEk4HrWaN_dtmshcTfVWd2VVf8LaO4";
  var SESSION_KEY = "sb-paikboidnrgthyxpwdrk-auth-token";
  var KEY = "avail.ok.k";
  var LANGS = ["ru", "en", "th", "zh", "vi", "id", "ms", "km"];
  var SCREENS = ["loading", "framed", "nolink", "signin", "ask", "done", "closed", "error"];
  var CLOSED = ["used", "expired", "cancelled", "foreign", "invalid", "off", "changed"];
  var TOKEN_RE = /^[0-9a-f]{32}$/;
  // Итог снятия по каждому объявлению (0278) → ключ текста; limit / banned / access_blocked и
  // незнакомое — «Не удалось снять».
  var U_LABEL = {
    unpublished: "u_unpublished",
    already_unpublished: "u_already",
    draft: "u_draft",
    rejected: "u_rejected",
    not_found: "u_not_found",
    failed: "u_failed",
  };
  var TIMEOUT_MS = 20000;
  // Подтверждение ждём дольше (снятие до 50 объявлений, публикация до 20 — ревью 21.12). Не дождались —
  // не «ошибка и повтор» (действие могло пройти, ссылка одноразовая), а «проверьте свои объявления».
  var CONFIRM_TIMEOUT_MS = 60000;
  var SKEW_MS = 30000;
  var T = self.AVAIL_OK_T || {};

  var el = function (id) { return document.getElementById(id); };
  var txt = function (id, s) { var e = el(id); e.textContent = s == null ? "" : String(s); return e; };
  var show = function (id, on) { el(id).hidden = !on; };

  function sget(store, k) { try { return store ? store.getItem(k) : null; } catch (e) { return null; } }
  function sset(store, k, v) { try { if (store) store.setItem(k, v); } catch (e) { /* приватное окно */ } }
  function sdel(store, k) { try { if (store) store.removeItem(k); } catch (e) { /* ничего */ } }
  var LS = null, SS = null;
  try { LS = localStorage; } catch (e) { LS = null; }
  try { SS = sessionStorage; } catch (e) { SS = null; }

  function okLang(l) { return LANGS.indexOf(l) >= 0; }
  function two(x) { var l = String(x || "").slice(0, 2).toLowerCase(); return l === "in" ? "id" : l; }
  function pickLang() {
    var m = /[?&]lang=([a-zA-Z]{2})/.exec(location.search || "");
    if (m && okLang(two(m[1]))) return two(m[1]);
    var l = sget(LS, "avail.lang");
    if (okLang(l)) return l;
    var nav = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || ""];
    for (var i = 0; i < nav.length; i++) if (okLang(two(nav[i]))) return two(nav[i]);
    return "en";
  }

  function t(k, vars) {
    var d = T[L] || T.en || {};
    var v = d[k];
    if (v == null && T.en) v = T.en[k];
    v = v == null ? "" : String(v);
    if (vars) for (var n in vars) if (Object.prototype.hasOwnProperty.call(vars, n)) v = v.split("{" + n + "}").join(String(vars[n]));
    return v;
  }

  function b64json(part) {
    try {
      var s = part.replace(/-/g, "+").replace(/_/g, "/");
      while (s.length % 4) s += "=";
      var j = JSON.parse(decodeURIComponent(escape(atob(s))));
      return j && typeof j === "object" ? j : null;
    } catch (e) { return null; }
  }

  // Вход веб-версии: только чтение → null или {token, bad, expired}.
  function readSession() {
    var raw = sget(LS, SESSION_KEY);
    if (!raw) return null;
    var j;
    try { j = JSON.parse(raw); } catch (e) { return null; }
    if (j && typeof j === "object" && j.currentSession && typeof j.currentSession === "object") j = j.currentSession;
    if (!j || typeof j !== "object" || typeof j.access_token !== "string") return null;
    var parts = j.access_token.split(".");
    if (parts.length !== 3) return null;
    var c = b64json(parts[1]) || {};
    var exp = typeof j.expires_at === "number" ? j.expires_at : typeof c.exp === "number" ? c.exp : 0;
    var user = j.user && typeof j.user === "object" ? j.user : {};
    var uid = typeof user.id === "string" ? user.id : typeof c.sub === "string" ? c.sub : "";
    return {
      token: j.access_token,
      // Токен помощника (client_id) и анонимный вход подтвердить не могут.
      bad: user.is_anonymous === true || c.is_anonymous === true || !uid || c.client_id != null,
      expired: !exp || exp * 1000 <= Date.now() + SKEW_MS,
    };
  }

  // ---------- состояние ----------
  var L = pickLang();
  var framed = false;
  try { framed = window.top !== window.self; } catch (e) { framed = true; }
  var K = "";
  var cur = "loading";
  var view = { kind: "loading" };
  var usedToken = null;
  var busy = false;

  function readToken() {
    var m = /[?&]k=([^&#]*)/.exec(location.search || "");
    if (m) {
      var k = "";
      try { k = decodeURIComponent(m[1]).trim().toLowerCase(); } catch (e) { k = ""; }
      // Токен не оставляем в адресе (история браузера, скриншоты).
      try { history.replaceState(null, "", "/ok/"); } catch (e) { /* старый браузер */ }
      if (TOKEN_RE.test(k)) { sset(SS, KEY, k); return k; }
      sdel(SS, KEY);
      return "";
    }
    var s = sget(SS, KEY);
    return s && TOKEN_RE.test(s) ? s : "";
  }

  function screen(name) {
    cur = name;
    for (var i = 0; i < SCREENS.length; i++) show("s_" + SCREENS[i], SCREENS[i] === name);
  }

  function clear(id) { var e = el(id); while (e.firstChild) e.removeChild(e.firstChild); return e; }
  function li(list, main, sub) {
    var item = document.createElement("li");
    var a = document.createElement("span");
    a.textContent = main;
    item.appendChild(a);
    if (sub) {
      var b = document.createElement("span");
      b.className = "sub";
      b.textContent = sub;
      item.appendChild(b);
    }
    list.appendChild(item);
  }
  function money(v, cur) {
    if (typeof v !== "number" || !isFinite(v)) return t("no_price");
    return String(v) + (cur ? " " + cur : "");
  }
  function why(problems) {
    var out = [];
    for (var i = 0; i < (problems || []).length; i++) {
      var s = t("p_" + problems[i]);
      if (s) out.push(s);
    }
    return out.join(", ");
  }
  function title(x) { return x && typeof x.title === "string" && x.title ? x.title : t("untitled"); }
  function str(v) { return typeof v === "string" && v.trim() ? v.trim() : ""; }
  function photoOk(u) {
    return typeof u === "string" && u.indexOf(PHOTO_PREFIX) === 0 && !/[\s"'<>]/.test(u) && u.indexOf("..") < 0;
  }
  function span(parent, cls, text) {
    var e = document.createElement("span");
    e.className = cls;
    e.textContent = text;
    parent.appendChild(e);
    return e;
  }

  // Одно объявление публикации: что именно увидят покупатели (из базы, не из слов помощника).
  function detailItem(list, d, sm) {
    var item = document.createElement("li");
    span(item, "", title(d));
    var price = typeof d.price === "number" ? money(d.price, str(d.currency)) : typeof d.price === "string" && isFinite(Number(d.price)) ? money(Number(d.price), str(d.currency)) : t("no_price");
    var place = [str(d.city), str(d.district)].filter(Boolean).join(", ");
    var line = [price, str(d.category) ? t("section", { s: str(d.category) + (str(d.subcategory) ? " / " + str(d.subcategory) : "") }) : "", place].filter(Boolean);
    span(item, "sub", line.join(" · "));
    // Адрес — свободный текст продавца (его видят покупатели): показываем как есть, текстом.
    var addr = str(d.location);
    if (addr) span(item, "sub", t("address", { s: addr + (d.location_more === true ? "…" : "") }));
    var desc = str(d.description);
    span(item, "sub desc", desc ? "«" + desc + (d.description_more === true ? "…" : "") + "»" : t("no_desc"));
    var n = typeof d.photos_count === "number" ? d.photos_count : 0;
    span(item, "sub", t("photos_n", { n: n }));
    var ph = Array.isArray(d.photos) ? d.photos : [];
    var box = null;
    for (var i = 0, shown = 0; i < ph.length && shown < 3; i++) {
      if (!photoOk(ph[i])) continue;
      shown++;
      if (!box) { box = document.createElement("span"); box.className = "thumbs"; item.appendChild(box); }
      var img = document.createElement("img");
      img.alt = "";
      img.loading = "lazy";
      img.referrerPolicy = "no-referrer";
      img.className = "thumb";
      img.src = ph[i];
      box.appendChild(img);
    }
    if (sm && Array.isArray(sm.problems) && sm.problems.length) span(item, "sub warn", t("stays_draft", { why: why(sm.problems) }));
    list.appendChild(item);
  }

  function paintAsk() {
    var s = view.summary || {}, list = clear("items");
    var i;
    if (view.what === "publish") {
      var items = Array.isArray(s.items) ? s.items : [];
      var n = typeof s.count === "number" ? s.count : items.length;
      txt("ask_title", t("ask_publish", { n: n }));
      var det = Array.isArray(view.details) ? view.details : null;
      // Сводка и подробности идут в одном порядке (id по возрастанию) — причины черновика по номеру.
      if (det) for (i = 0; i < det.length; i++) detailItem(list, det[i] || {}, items.length === det.length ? items[i] : null);
      else for (i = 0; i < items.length; i++) {
        var pr = Array.isArray(items[i].problems) && items[i].problems.length ? t("stays_draft", { why: why(items[i].problems) }) : "";
        li(list, title(items[i]), [items[i].price != null ? money(items[i].price, items[i].currency) : "", pr].filter(Boolean).join(" · "));
      }
      txt("ask_note", t("publish_note"));
      txt("go_btn", busy ? t("sending") : t("btn_publish", { n: n }));
    } else if (view.what === "price") {
      txt("ask_title", t("ask_price"));
      li(list, title(s), t("price_line", { old: money(s.old_price, s.currency), new: money(s.price, s.currency) }));
      txt("ask_note", t("price_note"));
      txt("go_btn", busy ? t("sending") : t("btn_price"));
    } else {
      // Снятие: несколько (0278: summary.count, items[]) — список и число на кнопке;
      // одно (count 1 или старая сводка {title}) — как раньше.
      var un = Array.isArray(s.items) ? s.items : [];
      var cnt = typeof s.count === "number" ? s.count : un.length;
      if (cnt > 1) {
        txt("ask_title", t("ask_unpublish_n", { n: cnt }));
        for (i = 0; i < un.length && i < 50; i++) li(list, title(un[i]), "");
        txt("ask_note", t("unpublish_note_n"));
        txt("go_btn", busy ? t("sending") : t("btn_unpublish_n", { n: cnt }));
      } else {
        txt("ask_title", t("ask_unpublish"));
        li(list, title(str(s.title) ? s : un[0] || s), "");
        txt("ask_note", t("unpublish_note"));
        txt("go_btn", busy ? t("sending") : t("btn_unpublish"));
      }
    }
    txt("ask_lead", view.what === "publish" ? t("details_lead") : t("ask_lead"));
    txt("ask_warn", t("ask_warn"));
    txt("ask_expires", t("expires"));
    el("go_btn").disabled = busy;
    txt("ask_msg", view.msg ? t(view.msg) : "");
    show("ask_msg", !!view.msg);
  }

  function paintDone() {
    var r = view.result || {}, list = clear("done_items"), text = "";
    if (view.what === "publish") {
      var c = r.counts || {};
      var sent = (c.published || 0) + (c.moderation || 0);
      text = t("done_publish", { a: c.published || 0, m: c.moderation || 0, d: c.stayed_draft || 0, f: Math.max(0, (Array.isArray(r.results) ? r.results.length : 0) - sent - (c.stayed_draft || 0)) });
      var res = Array.isArray(r.results) ? r.results : [];
      for (var i = 0; i < res.length; i++) {
        var o = String(res[i].outcome || "failed");
        li(list, title(res[i]), (t("o_" + o) || t("o_failed")) + (o === "stayed_draft" && res[i].reasons ? ": " + why(res[i].reasons) : ""));
      }
      show("done_card", res.length > 0);
    } else if (view.what === "price") {
      text = r.changed === false ? t("done_same") : t("done_price") + (r.status === "moderation" ? " " + t("done_moderation") : "");
      show("done_card", false);
    } else {
      var ur = Array.isArray(r.results) ? r.results : [];
      if (ur.length > 1) {
        // Снятие нескольких: итог числами (только ненулевые части) и строка на каждое объявление.
        // Отклонённое покупатели и так не видят — вместе с «уже снято» и черновиком, не в «не снято».
        var na = 0, ns = 0, nf = 0;
        for (var j = 0; j < ur.length; j++) {
          var uo = String(ur[j] && ur[j].outcome || "failed");
          if (uo === "unpublished") na++;
          else if (uo === "already_unpublished" || uo === "draft" || uo === "rejected") ns++;
          else nf++;
          li(list, title(ur[j]), t(Object.prototype.hasOwnProperty.call(U_LABEL, uo) ? U_LABEL[uo] : "u_failed"));
        }
        var parts = [];
        if (na) parts.push(t("done_un_a", { n: na }));
        if (ns) parts.push(t("done_un_s", { n: ns }));
        if (nf) parts.push(t("done_un_f", { n: nf }));
        text = parts.join(" ");
        show("done_card", true);
      } else {
        text = t("done_unpublish");
        show("done_card", false);
      }
    }
    txt("done_title", t("done_title"));
    txt("done_text", text);
    txt("done_back", t("done_back"));
  }

  function paint() {
    document.documentElement.lang = L;
    document.title = "Avail — " + t("title");
    el("lang").value = L;
    txt("lang_label", t("lang"));
    txt("loading_text", t("loading"));
    txt("framed_title", t("framed_title"));
    txt("framed_text", t("framed_text"));
    txt("framed_btn", t("framed_btn"));
    txt("nolink_title", t("nolink_title"));
    txt("nolink_text", t("nolink_text"));
    txt("signin_title", t("signin_title"));
    txt("signin_text", view.expired ? t("signin_expired") : t("signin_text"));
    txt("signin_btn", view.expired ? t("open_btn") : t("signin_btn"));
    el("signin_btn").href = view.expired ? "/app/" : "/app/#/home/profile/login";
    txt("signin_hint", t("signin_hint"));
    if (cur === "ask") paintAsk();
    if (cur === "done") paintDone();
    var ck = CLOSED.indexOf(view.closed) >= 0 ? view.closed : "invalid";
    txt("closed_title", t("closed_title"));
    txt("closed_text", t("closed_" + ck));
    txt("closed_hint", ck === "off" ? "" : t("closed_hint"));
    txt("error_title", t("error_title"));
    txt("error_text", t(view.msg === "busy" ? "busy" : "net"));
    txt("retry_btn", t("retry"));
    txt("terms", t("terms"));
    txt("privacy", t("privacy"));
  }

  function go(name, v) {
    view = v || { kind: name };
    screen(name);
    paint();
  }

  // ---------- сервер ----------
  function call(action, token) {
    return post(FN, { action: action, k: K }, token, action === "confirm" ? CONFIRM_TIMEOUT_MS : TIMEOUT_MS);
  }

  function post(url, body, token, timeoutMs) {
    var ctl = null, timer = null;
    try { ctl = typeof AbortController !== "undefined" ? new AbortController() : null; } catch (e) { ctl = null; }
    var init = {
      method: "POST",
      headers: { "Content-Type": "application/json", "apikey": ANON, "Authorization": "Bearer " + token },
      body: JSON.stringify(body),
      cache: "no-store",
      credentials: "omit",
    };
    if (ctl) {
      init.signal = ctl.signal;
      timer = setTimeout(function () { try { ctl.abort(); } catch (e) { /* ничего */ } }, timeoutMs || TIMEOUT_MS);
    }
    return fetch(url, init).then(function (r) {
      if (timer) clearTimeout(timer);
      return r.text().then(function (s) {
        var j = null;
        try { j = JSON.parse(s); } catch (e) { j = null; }
        return { status: r.status, json: j && typeof j === "object" ? j : {} };
      });
    }, function (e) {
      if (timer) clearTimeout(timer);
      throw e;
    });
  }

  function signin(expired) {
    usedToken = null;
    go("signin", { kind: "signin", expired: !!expired });
  }

  // Общий разбор отказа. true — обработан.
  function refused(res) {
    var e = String(res.json.error || "");
    if (res.status === 401 || res.status === 403 || e === "signin" || e === "assistant_token") { signin(res.status === 401); return true; }
    if (CLOSED.indexOf(e) >= 0) {
      if (e !== "off") sdel(SS, KEY);
      go("closed", { kind: "closed", closed: e });
      return true;
    }
    return false;
  }

  function session() {
    var s = readSession();
    if (!s || s.bad) { signin(false); return null; }
    if (s.expired) { signin(true); return null; }
    return s;
  }

  function load() {
    busy = false;
    if (framed) return go("framed", { kind: "framed" });
    if (!K) return go("nolink", { kind: "nolink" });
    var s = session();
    if (!s) return;
    usedToken = s.token;
    go("loading", { kind: "loading" });
    call("peek", s.token).then(function (r) {
      var j = r.json;
      if (r.status === 200 && j.ok === true && (j.kind === "publish" || j.kind === "price" || j.kind === "unpublish")) {
        var v = { kind: "ask", what: j.kind, summary: j.summary && typeof j.summary === "object" ? j.summary : {} };
        if (j.kind !== "publish") return go("ask", v);
        return details(s.token, v);
      }
      if (refused(r)) return;
      go("error", { kind: "error", msg: r.status === 503 ? "busy" : "net" });
    }, function () {
      go("error", { kind: "error", msg: "net" });
    });
  }

  // Подробности публикации из базы. Не пришли — кнопки нет (ошибка и повтор).
  function details(token, v) {
    post(PEEK_RPC, { p_token: K }, token).then(function (r) {
      var j = r.json;
      if (r.status === 200 && j.ok === true && j.kind === "publish" && Array.isArray(j.details)) {
        v.details = j.details.slice(0, 20);
        return go("ask", v);
      }
      if (r.status === 200 && j.ok === false && typeof j.error === "string") {
        if (refused({ status: 200, json: { error: j.error } })) return;
      }
      if (r.status === 401 || r.status === 403) return signin(r.status === 401);
      go("error", { kind: "error", msg: r.status === 503 || r.status === 429 ? "busy" : "net" });
    }, function () {
      go("error", { kind: "error", msg: "net" });
    });
  }

  function confirm() {
    if (busy || cur !== "ask") return;
    var s = session();
    if (!s) return;
    busy = true;
    view.msg = null;
    paint();
    call("confirm", s.token).then(function (r) {
      busy = false;
      var j = r.json;
      if (r.status === 200 && j.kind && j.result && typeof j.result === "object" && (j.ok === true || Array.isArray(j.result.results))) {
        sdel(SS, KEY);
        return go("done", { kind: "done", what: view.what, result: j.result });
      }
      if (refused(r)) return;
      if (r.status === 200 && typeof j.error === "string") {
        // Запись уже израсходована: повтор не поможет, нужна новая ссылка.
        sdel(SS, KEY);
        view.msg = "f_" + (["banned", "limit", "access_blocked", "not_found", "rejected"].indexOf(j.error) >= 0 ? j.error : "other");
        el("go_btn").hidden = true;
        return paint();
      }
      view.msg = r.status === 503 ? "busy" : "net";
      paint();
    }, function (e) {
      busy = false;
      if (e && e.name === "AbortError") {
        // Ответа не дождались: действие могло выполниться — повтор не предлагаем, просим проверить.
        sdel(SS, KEY);
        view.msg = "f_slow";
        el("go_btn").hidden = true;
        return paint();
      }
      view.msg = "net";
      paint();
    });
  }

  function recheck() {
    if (cur !== "signin") return;
    var s = readSession();
    if (!s || s.bad || s.expired || s.token === usedToken) return;
    load();
  }

  function start() {
    // В чужой рамке токен не трогаем: кнопка «Открыть» ведёт на ту же ссылку в новой вкладке.
    if (framed) {
      try { el("framed_btn").href = location.href || "/ok/"; } catch (e) { /* остаётся /ok/ */ }
    } else {
      K = readToken();
    }
    var sel = el("lang");
    sel.addEventListener("change", function () {
      if (!okLang(sel.value)) return;
      L = sel.value;
      sset(LS, "avail.lang", L);
      paint();
    });
    el("go_btn").addEventListener("click", confirm);
    el("retry_btn").addEventListener("click", load);
    window.addEventListener("storage", function (e) { if (!e || e.key == null || e.key === SESSION_KEY) recheck(); });
    document.addEventListener("visibilitychange", function () { if (document.visibilityState !== "hidden") recheck(); });
    load();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
