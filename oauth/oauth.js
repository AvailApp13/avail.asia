// Страница подключения помощника avail.asia/oauth/?authorization_id=…
// (коннектор Avail для Claude и ChatGPT; docs/claude/mcp_spike.md, U8).
//
// Порядок:
//  1) страница внутри чужого сайта (iframe) — кнопок не показываем, только
//     «Откройте отдельно» (защита от подложенных кликов);
//  2) authorization_id из адреса; нет или мусор — «Ссылка неполная»;
//  3) вход: ЧИТАЕМ сессию веб-версии Avail на этом сайте
//     (localStorage['sb-paikboidnrgthyxpwdrk-auth-token']), никогда не
//     обновляем и не пишем её. Нет входа / анонимный / устарел — «Войдите»:
//     кнопка открывает /app/ в ОТДЕЛЬНОМ окне (window.open, имя avail_login,
//     ссылку окна на нас обнуляем — как rel=noopener) и держит ссылку на него.
//     Вход замечаем по storage, возвращению на вкладку/в окно (focus,
//     visibilitychange) и лёгкому опросу раз в секунду, пока ждём; тогда
//     сразу показываем согласие. Окно входа (его открыли мы) закрываем НЕ по
//     первому появлению входа, а когда приложение в нём закончило своё после
//     входа: отмена удаления аккаунта (cancel_account_deletion, 0080) и
//     «Завершите профиль» (Р5-2) — экран окна (адрес после #, окно того же
//     сайта) дошёл до профиля / главной и постоял там SETTLE шагов опроса
//     (владелец 21.12.2026: человек оставался во вкладке приложения и думал,
//     что подключение готово). Не дошёл — окно не трогаем (как раньше).
//     После нашего закрытия кнопки согласия ARM_MS не отвечают (подложенный
//     двойной клик). Окно не дали / закрыли / браузер отвязал — как раньше
//     (обычная вкладка) + жёлтая подсказка «вернитесь сюда».
//     «Вход устарел» → «Открыть Avail» (/app/): приложение само обновляет вход. Не
//     вышло (владелец 21.12.2026: вход демо-аккаунта отозвали — окно стояло на главной,
//     страница ждала вечно): вход пропал / гостевой — сразу; тот же вход, который сервер
//     не принял, а по часам он живой (приложение такой не обновляет), — когда приложение
//     в окне запущено STALL шагов (вкладка — STALL_TAB); истёкший по часам приложение
//     обновляет само (не вышло — стирает, это «вход пропал»), поэтому его ждём долго,
//     STALL_OLD шагов, — обычное «Войдите» + «прежний вход больше не действует»,
//     окно — один раз на экран входа (не на Google / Apple / LINE, не с экрана входа и
//     не с заставки «/»: она сама уводит на главную и стёрла бы вход — ждём главную);
//     обновило всё-таки позже (тот же session_id) — окно закрываем и с экрана входа;
//  4) GET /auth/v1/oauth/authorizations/{id}: ответ только {redirect_url} —
//     согласие уже было (Supabase одобрил сам, код уже в адресе). САМИ НЕ
//     уходим (иначе чужая ссылка «подключи» молча отдаёт код тому, кто её
//     прислал): экран «Продолжить к Claude как <почта>?» — кнопки
//     «Продолжить» / «Это не я». Имя — только по адресу возврата из списка
//     Avail (KNOWN_HOSTS, https); незнакомый адрес — «Продолжить» нет.
//     «Это не я» — ничего не отправляем, ссылка на «Подключённые помощники»
//     в приложении (там «Отключить»); иначе
//  4а) клиент сверяется с белым списком Avail: RPC mcp_client_public(client.id)
//     (0277, ключ anon) → {name, source, active} только для разрешённых и
//     включённых; нет в списке / выключен — экран «Это приложение нельзя
//     подключить», кнопки «Разрешить» нет, только «Отказать»;
//     экран: кто просит, что сможет / чего не сможет, аккаунт, «Разрешить» / «Отказать»;
//  5) POST …/{id}/consent {action:"approve"|"deny"} → {redirect_url} →
//     location.replace. Адрес возврата проверяем: только https (или
//     http на localhost) и тот же источник, что redirect_uri из шага 4.
// Имя клиента при регистрации задаёт сам клиент, поэтому показываем имя из
// белого списка Avail (mcp_clients, вносит владелец), а не из регистрации.
// Клиент из списка с source 'other' (тестовый) — с предупреждением.
// Логотип клиента не грузим (чужой адрес, CSP img-src 'self').
// Все тексты — через textContent (никакого innerHTML).
(function () {
  "use strict";

  var API = "https://paikboidnrgthyxpwdrk.supabase.co/auth/v1/oauth/authorizations/";
  // Белый список клиентов (0277): только имя/источник разрешённых и включённых.
  var CLIENT_RPC = "https://paikboidnrgthyxpwdrk.supabase.co/rest/v1/rpc/mcp_client_public";
  // Публичный ключ anon — тот же, что в приложении, на /i/ и /consent/
  // (lib/core/supabase/supabase_config.dart). Секретом не является.
  var ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBhaWtib2lkbnJndGh5eHB3ZHJrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODA0OTM2NDksImV4cCI6MjA5NjA2OTY0OX0.4RcHFtSg1lxytBEk4HrWaN_dtmshcTfVWd2VVf8LaO4";
  // Ключ, под которым supabase_flutter (веб-версия /app/) хранит вход.
  var SESSION_KEY = "sb-paikboidnrgthyxpwdrk-auth-token";
  var LANGS = ["ru", "en", "th", "zh", "vi", "id", "ms", "km"];
  // У Supabase authorization_id — 32 буквы/цифры; берём с запасом.
  var ID_RE = /^[A-Za-z0-9_-]{8,128}$/;
  // Источники из белого списка, которые называем по имени (Claude/ChatGPT).
  var KNOWN_SOURCES = ["claude", "chatgpt"];
  var CLIENT_ID_MAX = 200;
  // Почта-заглушка входа через LINE (line-auth) — показываем «аккаунт LINE».
  var LINE_MAIL = /^line\.[^@\s]+@users\.avail\.asia$/i;
  var SCREENS = ["loading", "framed", "nolink", "signin", "ask", "blocked", "again", "notme", "back", "closed", "error"];
  // Куда помощники из белого списка возвращают код (только https). Нужен для пути «согласие
  // уже было»: Supabase не отдаёт там client_id, поэтому имя берём только отсюда.
  var KNOWN_HOSTS = { "claude.ai": "Claude", "chatgpt.com": "ChatGPT", "chat.openai.com": "ChatGPT" };
  var TIMEOUT_MS = 15000;
  // Вход, который истекает меньше чем через 30 с, считаем устаревшим.
  var SKEW_MS = 30000;
  var NAME_MAX = 60;
  // Окно входа: своё имя (повторное «Войти» не плодит окна), размер — как у окон входа Google.
  var LOGIN_WIN = "avail_login";
  var LOGIN_W = 480;
  var LOGIN_H = 760;
  // Опрос входа, пока ждём: раз в секунду, не дольше 10 минут (столько живёт запрос).
  var POLL_MS = 1000;
  var POLL_MAX = 600;
  // Экраны приложения в окне входа (адрес после #, lib/routes/router/router.dart).
  // Вход ещё идёт — окно не трогаем:
  var LOGIN_ROUTES = ["/home/profile/login", "/home/profile/registration", "/otp", "/welcome"];
  var PROFILE_ROUTE = "/completeProfile";
  // Куда приложение ведёт после входа с полным профилем (navigateAfterLogin / …Root).
  var DONE_ROUTES = ["/home/profile", "/home/profile/person"];
  // Сколько шагов опроса экран должен не меняться, прежде чем закрыть окно (отмена
  // удаления аккаунта уходит до перехода на профиль — даём ей завершиться).
  var SETTLE = 3;
  // После нашего закрытия окна кнопки согласия не отвечают столько мс.
  var ARM_MS = 800;
  // «Открыть Avail» при устаревшем входе: сколько шагов опроса приложение в окне уже
  // запущено (экран после # — не заставка), а вход всё тот, что сервер не принял (по
  // часам живой — приложение его не обновит), — тогда обновить вход нельзя.
  // Вкладку (окно не дали) не видно — ждём дольше.
  var STALL = 5;
  var STALL_TAB = 10;
  // Вход истёк по часам: его обновляет само приложение (при сбое сети повторяет до 10 с,
  // потом раз в 10 с; отказ сервера — стирает вход, это ловим сразу). Ждём долго — только
  // страховка, чтобы страница не ждала вечно (и в окне, и во вкладке).
  var STALL_OLD = 30;
  var LOGIN_URL = "/app/#/home/profile/login";
  var T = self.AVAIL_OAUTH_T || {};

  // ---------- мелочи ----------
  var el = function (id) { return document.getElementById(id); };
  var txt = function (id, s) { var e = el(id); e.textContent = s == null ? "" : String(s); return e; };
  var show = function (id, on) { el(id).hidden = !on; };

  function sget(store, k) {
    try { return store ? store.getItem(k) : null; } catch (e) { return null; }
  }
  function sset(store, k, v) {
    try { if (store) store.setItem(k, v); } catch (e) { /* приватное окно */ }
  }
  var LS = null;
  try { LS = localStorage; } catch (e) { LS = null; }

  function okLang(l) { return LANGS.indexOf(l) >= 0; }
  function twoLetters(x) {
    var l = String(x || "").slice(0, 2).toLowerCase();
    return l === "in" ? "id" : l;
  }
  // ?lang= → выбор на сайте (avail.lang) → язык браузера → английский.
  function pickLang(q) {
    var l = twoLetters(q);
    if (okLang(l)) return l;
    l = sget(LS, "avail.lang");
    if (okLang(l)) return l;
    var nav = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || ""];
    for (var i = 0; i < nav.length; i++) {
      l = twoLetters(nav[i]);
      if (okLang(l)) return l;
    }
    return "en";
  }

  function b64json(part) {
    try {
      var s = part.replace(/-/g, "+").replace(/_/g, "/");
      while (s.length % 4) s += "=";
      var j = JSON.parse(decodeURIComponent(escape(atob(s))));
      return j && typeof j === "object" ? j : null;
    } catch (e) {
      return null;
    }
  }

  // Вход веб-версии: только чтение. → null (нет входа) или
  // {token, anon, expired}.
  function readSession() {
    var raw = sget(LS, SESSION_KEY);
    if (!raw) return null;
    var j;
    try { j = JSON.parse(raw); } catch (e) { return null; }
    if (j && typeof j === "object" && j.currentSession && typeof j.currentSession === "object") j = j.currentSession;
    if (!j || typeof j !== "object" || typeof j.access_token !== "string") return null;
    var parts = j.access_token.split(".");
    if (parts.length !== 3) return null;
    var claims = b64json(parts[1]) || {};
    var exp = typeof j.expires_at === "number" ? j.expires_at : typeof claims.exp === "number" ? claims.exp : 0;
    var user = j.user && typeof j.user === "object" ? j.user : {};
    var uid = typeof user.id === "string" ? user.id : typeof claims.sub === "string" ? claims.sub : "";
    var mail = typeof user.email === "string" ? user.email.trim() : "";
    return {
      token: j.access_token,
      // Номер входа: при обновлении токена тот же, у нового входа — другой.
      sid: typeof claims.session_id === "string" ? claims.session_id : "",
      email: mail,
      // Токен самого помощника (есть client_id) сюда не годится.
      anon: user.is_anonymous === true || claims.is_anonymous === true || !uid || claims.client_id != null,
      expired: !exp || exp * 1000 <= Date.now() + SKEW_MS,
    };
  }

  // Адрес → URL или null.
  function parse(u) {
    try { return new URL(String(u || "")); } catch (e) { return null; }
  }
  function loopback(h) { return h === "localhost" || h === "127.0.0.1" || h === "[::1]"; }
  // Куда можно вернуть человека: https или http на своём компьютере;
  // если известен redirect_uri — тот же источник (схема, хост, порт).
  function safeBack(u, expect) {
    var p = parse(u);
    if (!p) return "";
    if (p.protocol !== "https:" && !(p.protocol === "http:" && loopback(p.hostname))) return "";
    if (p.username || p.password) return "";
    if (expect) {
      var e = parse(expect);
      if (!e || e.origin !== p.origin) return "";
    }
    return p.href;
  }

  // Имя клиента — чужой текст: без управляющих символов, коротко.
  function cleanName(s) {
    var n = String(typeof s === "string" ? s : "").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim();
    return n.length > NAME_MAX ? n.slice(0, NAME_MAX - 1) + "…" : n;
  }

  // ---------- состояние ----------
  var params;
  try {
    params = new URLSearchParams(location.search || "");
  } catch (e) {
    params = { get: function () { return null; } };
  }
  var rawId = String(params.get("authorization_id") || "");
  var authId = ID_RE.test(rawId) ? rawId : "";
  var L = pickLang(params.get("lang"));
  var framed = false;
  try { framed = window.top !== window.self; } catch (e) { framed = true; }
  var cur = "loading";
  var view = { kind: "loading" }; // что сейчас на экране (для смены языка)
  var usedToken = null; // с каким входом спрашивали сервер (тот же вход повторно не шлём)
  var busy = false;
  // Окно входа, которое открыла эта страница, и что с ним:
  // "" — не открывали; "open" — открыто, ждём; "tab" — окно не дали, вход
  // открылся обычной вкладкой; "lost" — окно закрыли или браузер отвязал его.
  var pop = null;
  var popState = "";
  // Вход появился, а окно входа ещё открыто: ждём, пока приложение в нём закончит.
  var after = false;
  // Окно открыто ради обновления устаревшего входа (/app/) и в нём не было ни экрана
  // входа, ни чужого сайта (Google, Apple, LINE) — значит, это не новый вход.
  var popRefresh = false;
  var popProfile = false; // в окне был «Завершите профиль»
  var popAt = null; // экран окна на прошлом шаге опроса
  var popSame = 0; // сколько шагов подряд он не менялся
  var popMoved = false; // окно этой попытки уже переводили на экран входа (не чаще раза)
  var popWant = false; // окно надо перевести на вход, но оно ещё на заставке — переведём следующим шагом
  var stall = 0; // шагов подряд: приложение запущено, а вход всё негодный (при «Вход устарел»)
  var oldSid = ""; // session_id входа, который страница сочла негодным (relogin)
  var popLate = false; // годный вход — это тот же oldSid, приложение обновило его позже: окну доделывать нечего
  var polling = false;
  var polls = 0;
  var armed = true; // false — кнопки согласия ещё не отвечают (сразу после закрытия окна)

  function t(k) {
    var d = T[L] || T.en || {};
    var v = d[k];
    if (v == null && T.en) v = T.en[k];
    return v == null ? "" : String(v);
  }
  function who() { return view.line ? t("account_line") : view.email || ""; }

  function screen(name) {
    cur = name;
    for (var i = 0; i < SCREENS.length; i++) show("s_" + SCREENS[i], SCREENS[i] === name);
  }

  // Все тексты текущего языка + то, что пришло с сервера.
  function paint() {
    var i;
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
    txt("nolink_home", t("home"));
    txt("signin_title", t("signin_title"));
    var waiting = popState === "open";
    txt("signin_btn", waiting ? t("signin_show") : view.expired ? t("open_btn") : t("signin_btn"));
    el("signin_btn").href = loginUrl();
    // Окно не дали (вкладка) или потеряли — без обещания «закроется само».
    var plain = popState === "tab" || popState === "lost";
    txt("signin_text", t((view.expired ? "signin_expired" : "signin_text") + (plain ? "_tab" : "")));
    txt("signin_hint", t("signin_hint"));
    show("signin_hint", !popState);
    txt("signin_wait", t("signin_wait"));
    show("signin_wait", waiting);
    // «Прежний вход закончился» (relogin) — важнее подсказки про вкладку, но не про закрытое окно.
    var note = popState === "lost" ? "signin_back" : view.again ? "signin_again" : popState === "tab" ? "signin_tab" : "";
    txt("signin_note", note ? t(note) : "");
    show("signin_note", !!note);
    txt("ask_title", t("title"));
    txt("intro_a", t("intro_a"));
    txt("client", view.client || t("unknown_app"));
    txt("intro_b", t("intro_b"));
    txt("unverified", t("unverified"));
    show("unverified", cur === "ask" && !view.known);
    txt("can_title", t("can_title"));
    for (i = 1; i <= 6; i++) txt("can" + i, t("can" + i));
    txt("no_title", t("no_title"));
    for (i = 1; i <= 4; i++) txt("no" + i, t("no" + i));
    var acc = who();
    txt("account", acc ? t("account").replace("{who}", acc) : "");
    show("account", !!acc);
    txt("again_title", t("again_title"));
    txt("again_text", view.known ? t("again_text").replace("{client}", view.client || "") : "");
    show("again_text", !!view.known);
    txt("again_unknown", view.known ? "" : t("again_unknown").replace("{host}", view.host || ""));
    show("again_unknown", cur === "again" && !view.known);
    txt("again_account", acc ? t("account").replace("{who}", acc) : "");
    show("again_account", !!acc);
    txt("again_dest", view.known && view.host ? t("dest").replace("{host}", view.host) : "");
    show("again_dest", !!(view.known && view.host));
    txt("again_go", t("again_go"));
    show("again_go", cur === "again" && !!view.known);
    txt("again_no", t("again_no"));
    el("again_go").disabled = !armed;
    el("again_no").disabled = !armed;
    txt("notme_title", t("notme_title"));
    txt("notme_text", t("notme_text"));
    txt("notme_btn", t("notme_btn"));
    txt("dest", view.host ? t("dest").replace("{host}", view.host) : "");
    show("dest", !!view.host);
    // Claude/ChatGPT называем только для известных клиентов
    txt("manage", view.known ? t("manage") : t("manage_other"));
    txt("privacy_a", t("privacy_a"));
    txt("privacy_link", t("privacy_link"));
    txt("privacy_b", t("privacy_b"));
    txt("allow", busy && view.action === "approve" ? t("sending") : t("allow"));
    txt("deny", busy && view.action === "deny" ? t("sending") : t("deny"));
    el("allow").disabled = busy || !armed;
    el("deny").disabled = busy || !armed;
    txt("ask_msg", view.msg && cur === "ask" ? t(view.msg) : "");
    show("ask_msg", cur === "ask" && !!view.msg);
    txt("other_acc", t("other_acc"));
    txt("blocked_title", t("blocked_title"));
    txt("blocked_text", t("blocked_text"));
    txt("blocked_deny", busy && view.action === "deny" ? t("sending") : t("deny"));
    el("blocked_deny").disabled = busy || !armed;
    txt("blocked_home", t("home"));
    txt("back_title", view.denied ? t("back_no") : t("back_ok"));
    txt("back_text", t("back_text"));
    txt("back_btn", t("back_btn"));
    var ck = view.kind === "off" ? "off" : view.kind === "used" ? "used" : "expired";
    txt("closed_title", t(ck + "_title"));
    txt("closed_text", t(ck + "_text"));
    txt("closed_home", t("home"));
    txt("error_title", t("error_title"));
    txt("error_text", t(cur === "error" ? view.msg || "net" : "net"));
    txt("retry", t("retry"));
    show("retry", view.msg !== "bad_redirect");
    txt("terms", t("terms"));
    txt("privacy", t("privacy"));
  }

  function go(name, v) {
    view = v || { kind: name };
    screen(name);
    paint();
  }

  // ---------- сервер ----------
  // → Promise<{status, json}>; сеть упала / нет ответа → reject.
  function call(method, path, body, token, url) {
    var ctl = null, timer = null;
    try { ctl = typeof AbortController !== "undefined" ? new AbortController() : null; } catch (e) { ctl = null; }
    var init = {
      method: method,
      headers: { "apikey": ANON, "Authorization": "Bearer " + token },
      cache: "no-store",
      credentials: "omit",
    };
    if (body) {
      init.headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    if (ctl) {
      init.signal = ctl.signal;
      timer = setTimeout(function () { try { ctl.abort(); } catch (e) { /* ничего */ } }, TIMEOUT_MS);
    }
    return fetch(url || API + encodeURIComponent(authId) + path, init).then(function (r) {
      if (timer) clearTimeout(timer);
      return r.text().then(function (s) {
        var j = null;
        try { j = JSON.parse(s); } catch (e) { j = null; }
        return { status: r.status, json: j };
      });
    }, function (e) {
      if (timer) clearTimeout(timer);
      throw e;
    });
  }

  // usedToken не сбрасываем: тот же вход, который сервер уже не принял (401),
  // опрос и возвращение на вкладку повторно не отправляют — ждём новый вход.
  function signin(expired) {
    // Сервер не принял вход, а окно входа ещё открыто — снова ждём входа в нём.
    if (after) {
      after = false;
      if (popOpen()) { popState = "open"; polls = 0; }
    }
    go("signin", { kind: "signin", expired: !!expired });
    if (popState) poll();
  }

  // ---------- окно входа ----------
  function loginUrl() { return view.expired ? "/app/" : LOGIN_URL; }

  function popOpen() {
    try { return !!pop && !pop.closed; } catch (e) { return false; }
  }

  // Окно — по центру текущего (на телефоне браузер всё равно откроет вкладку).
  function features() {
    var x = 0, y = 0;
    try {
      x = Math.max(0, Math.round((window.screenX || 0) + ((window.outerWidth || LOGIN_W) - LOGIN_W) / 2));
      y = Math.max(0, Math.round((window.screenY || 0) + ((window.outerHeight || LOGIN_H) - LOGIN_H) / 2));
    } catch (e) { x = 0; y = 0; }
    return "popup=yes,width=" + LOGIN_W + ",height=" + LOGIN_H + ",left=" + x + ",top=" + y;
  }

  function stopLink(ev) {
    try { if (ev && typeof ev.preventDefault === "function") ev.preventDefault(); } catch (e) { /* ничего */ }
  }

  // «Войти» / «Открыть Avail»: вход — в отдельном окне, ссылку на него держим.
  function openLogin(ev) {
    if (cur !== "signin") return;
    // Ctrl/⌘/Shift/Alt — человек сам выбрал вкладку: ссылка как обычно, подсказка «вернитесь сюда».
    if (ev && (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey || (typeof ev.button === "number" && ev.button !== 0))) {
      if (!popOpen()) { pop = null; popState = "tab"; fresh(); paint(); poll(); }
      return;
    }
    // Окно уже открыто — показываем его, а не открываем второе (и не сбиваем начатый вход).
    if (popOpen()) {
      stopLink(ev);
      try { pop.focus(); } catch (e) { /* ничего */ }
      return;
    }
    var w = null;
    try { w = window.open(loginUrl(), LOGIN_WIN, features()); } catch (e) { w = null; }
    var dead = true;
    try { dead = !w || w.closed === true; } catch (e) { dead = true; }
    if (dead) {
      // Браузер окно не дал — ссылка (target=_blank, rel=noopener) откроет вкладку, как раньше.
      pop = null;
      popState = "tab";
      fresh();
      paint();
      poll();
      return;
    }
    stopLink(ev);
    // Как rel="noopener": страницы входа (Google, Apple, LINE) не получают ссылку на эту страницу.
    try { w.opener = null; } catch (e) { /* ничего */ }
    pop = w;
    popState = "open";
    popRefresh = !!view.expired;
    popProfile = false;
    popAt = null;
    popSame = 0;
    fresh();
    paint();
    poll();
  }

  // Новая попытка входа (окно или вкладка): счёт «вход не обновился» с нуля, окно ещё не
  // переводили; «прежний вход закончился» своё сказало — дальше обычные подсказки.
  function fresh() {
    polls = 0;
    stall = 0;
    popMoved = false;
    popWant = false;
    popLate = false;
    view.again = false;
  }

  // Окно закрыли сами (или браузер отвязал его от страницы): пока ждали входа — вместо
  // «Ждём» жёлтая подсказка; после входа — просто больше не следим за окном.
  function watch() {
    if (!pop || popOpen()) return;
    pop = null;
    after = false;
    if (popState !== "open") return;
    popState = "lost";
    if (cur === "signin") paint();
  }

  // Экран приложения в окне входа ("/home/profile/person" и т. п.):
  // null — окно на чужом сайте (Google, Apple, LINE) или адрес не прочитать;
  // "" — окно ещё пустое или не в приложении (about:blank, /line/).
  function popRoute() {
    try {
      var l = pop.location;
      var path = String(l.pathname || "");
      var h = String(l.hash || "");
      if (path !== "/app" && path.indexOf("/app/") !== 0) return "";
      var r = h.indexOf("#/") === 0 ? h.slice(1) : path.slice(4);
      return r.split("?")[0].replace(/\/+$/, "") || "/";
    } catch (e) {
      return null;
    }
  }

  // Шаг опроса: где сейчас окно входа и сколько шагов оно там.
  function see() {
    if (!popOpen()) return;
    var r = popRoute();
    if (r === null || LOGIN_ROUTES.indexOf(r) >= 0) popRefresh = false; // настоящий вход
    if (r === PROFILE_ROUTE) popProfile = true;
    if (r !== null && r === popAt) popSame++;
    else { popAt = r; popSame = 0; }
  }

  // Приложение в окне закончило своё после входа: профиль (полный профиль), главная после
  // «Завершите профиль» (сохранили или пропустили), главная после обновления входа —
  // и экран не менялся SETTLE шагов. Иначе окно не трогаем.
  function popDone() {
    var r = popAt;
    if (!r || popSame < SETTLE) return false;
    if (DONE_ROUTES.indexOf(r) >= 0) return true;
    if (r === PROFILE_ROUTE) return false;
    var home = r === "/home" || r.indexOf("/home/") === 0;
    // Вход страница сочла негодным (окно, может быть, перевели на вход), а приложение потом
    // всё-таки обновило тот же вход (session_id тот же): это не новый вход — окну на главной
    // или на экране входа доделывать нечего (иначе оно так и висело бы на форме входа).
    if (popLate && (r === "/home/profile/login" || (home && LOGIN_ROUTES.indexOf(r) < 0))) return true;
    if (LOGIN_ROUTES.indexOf(r) >= 0) return false;
    return home && (popProfile || popRefresh);
  }

  function tidy() {
    if (after && popOpen() && popDone()) closeLogin();
  }

  // Приложение в окне уже запущено: в адресе настоящий экран после #. Пока грузится — просто
  // /app/ (или /app/?code=… — обмен кода входа Google), а «#/» — это заставка (SplashRoute,
  // path '/'): вход приложение обновляет в фоне после запуска, заставка потом сама уводит на
  // главную. Ни то, ни другое «запущено» не считаем.
  function popApp() {
    var r = popRoute();
    if (!r || r === "/") return false;
    try { return String(pop.location.hash || "").indexOf("#/") === 0; } catch (e) { return false; }
  }

  // «Вход устарел», а обновить его не вышло (вход пропал, гостевой или тот же негодный):
  // обычное «Войдите» с пометкой «прежний вход больше не действует»; окно входа этой
  // попытки — один раз на экран входа (movePop). Вход страница по-прежнему не трогает.
  function relogin() {
    if (cur !== "signin" || !view.expired) return;
    var s = readSession();
    stall = 0;
    popRefresh = false; // дальше нужен настоящий вход: главная — ещё не конец
    oldSid = s && !s.anon ? s.sid : "";
    if (popState === "open" && popOpen() && !popMoved) popWant = true;
    go("signin", { kind: "signin", expired: false, again: true });
    movePop();
  }

  // Перевод окна входа на экран входа — один раз за попытку и только с настоящего экрана
  // приложения. Окно ещё на заставке / грузится («/», в т. ч. /app/?code=… до обмена кода) —
  // ждём: заставка сама уведёт на главную (replace HomeRoute) и стёрла бы экран входа, а
  // перезагрузка /app/?code=… потеряла бы вход Google; переведём на следующем шаге опроса,
  // когда там будет главная. Окно на входе, на «Завершите профиль», на чужом сайте (Google,
  // Apple, LINE) или пустое — не трогаем и больше не ждём (человек входит сам).
  function movePop() {
    if (!popWant) return;
    if (popMoved || cur !== "signin" || popState !== "open" || !popOpen()) { popWant = false; return; }
    var r = popRoute();
    if (r === "/") return;
    popWant = false;
    if (!r || r === PROFILE_ROUTE || LOGIN_ROUTES.indexOf(r) >= 0) return;
    popMoved = true;
    try { pop.location.replace(LOGIN_URL); } catch (e) { /* не перешло — войдёт сам */ }
  }

  // Шаг опроса при «Вход устарел». Тот же вход, который сервер не принял, а по часам он
  // живой, приложение не обновит: запущено STALL шагов подряд (в окне — настоящий экран
  // после #; вкладку не видно — STALL_TAB) — «Войдите». Истёкший по часам приложение
  // обновляет само (новый вход → recheck; отказ → вход стёрт → relogin сразу), поэтому
  // здесь только страховка: STALL_OLD шагов.
  function stalled() {
    if (cur !== "signin" || !view.expired) { stall = 0; return; }
    var s = readSession();
    if (!s || s.anon) return relogin();
    var refused = !s.expired && s.token === usedToken;
    if (!s.expired && !refused) { stall = 0; return; } // годный — его возьмёт recheck
    var need = popState === "open" ? (popOpen() && popApp() ? (refused ? STALL : STALL_OLD) : 0)
      : popState === "tab" ? (refused ? STALL_TAB : STALL_OLD) : 0;
    if (!need) { stall = 0; return; }
    if (++stall >= need) relogin();
  }

  // Приложение в окне закончило: окно входа, которое открыла эта страница, закрываем,
  // возвращаем фокус сюда; кнопки согласия ARM_MS не отвечают — клик, начатый в окне,
  // не должен попасть в «Разрешить» под ним.
  function closeLogin() {
    var w = pop;
    pop = null;
    popState = "";
    after = false;
    if (!w) return;
    try { if (!w.closed) w.close(); } catch (e) { /* не закрылось — останется */ }
    try { window.focus(); } catch (e) { /* браузер решает сам */ }
    armed = false;
    paint();
    setTimeout(function () { armed = true; paint(); }, ARM_MS);
  }

  // Опрос нужен, пока ждём входа или пока окно входа ещё открыто после входа.
  function watching() { return cur === "signin" ? !!popState : after && !!pop; }

  // Лёгкий опрос (storage приходит не всегда: другое окно, сон вкладки; экран окна
  // событий не шлёт): раз в секунду, не дольше POLL_MAX шагов.
  function poll() {
    if (polling) return;
    polling = true;
    setTimeout(function () {
      polling = false;
      if (!watching()) return;
      watch();
      see();
      check();
      stalled();
      movePop(); // после check: пришёл годный вход — переводить окно уже не нужно
      if (watching() && ++polls < POLL_MAX) poll();
    }, POLL_MS);
  }

  function check() {
    watch();
    recheck();
    tidy();
  }

  // Вернуть человека к помощнику (Claude / ChatGPT).
  function back(url, expect, denied) {
    var u = safeBack(url, expect);
    if (!u) return go("error", { kind: "error", msg: "bad_redirect" });
    go("back", { kind: "back", denied: !!denied });
    el("back_btn").href = u;
    try { location.replace(u); } catch (e) { /* остаётся кнопка «Продолжить» */ }
  }

  // Номер текущей загрузки: ответ старой (повтор, возврат на вкладку) экран не меняет.
  var loadGen = 0;
  function stale(gen) { return gen !== loadGen || cur !== "loading"; }

  // Согласие уже давали — Supabase одобрил сам и отдал адрес с кодом. Сами не уходим:
  // человек видит, к кому и каким аккаунтом, и жмёт «Продолжить» (или «Это не я»).
  function again(url, s) {
    var u = safeBack(url, null);
    if (!u) return go("error", { kind: "error", msg: "bad_redirect" });
    var p = parse(u);
    var host = p.hostname;
    var name = p.protocol === "https:" && Object.prototype.hasOwnProperty.call(KNOWN_HOSTS, host) ? KNOWN_HOSTS[host] : "";
    var mail = s && s.email ? s.email : "";
    go("again", {
      kind: "again",
      url: name ? u : "",
      client: name,
      known: !!name,
      host: host,
      email: LINE_MAIL.test(mail) ? "" : mail,
      line: LINE_MAIL.test(mail),
    });
  }

  function againGo() {
    if (!armed || cur !== "again" || !view.known || !view.url) return;
    var u = view.url;
    go("back", { kind: "back", denied: false });
    el("back_btn").href = u;
    try { location.replace(u); } catch (e) { /* остаётся кнопка «Продолжить» */ }
  }

  function notMe() {
    if (!armed || cur !== "again") return;
    // Адрес с кодом забываем; отключить помощника — в приложении (Настройки → Подключённые помощники).
    go("notme", { kind: "notme" });
  }

  // Ответ GET с деталями → экран.
  function details(j, gen, s) {
    if (typeof j.redirect_url === "string" && j.authorization_id == null) return again(j.redirect_url, s);
    if (typeof j.authorization_id !== "string") return failed("get", "net");
    var ru = parse(j.redirect_uri);
    var host = ru && (ru.protocol === "https:" || ru.protocol === "http:") ? ru.hostname : "";
    var c = j.client && typeof j.client === "object" ? j.client : {};
    var cid = typeof c.id === "string" ? c.id : "";
    var email = j.user && typeof j.user.email === "string" ? j.user.email.trim() : "";
    var base = {
      host: host,
      redirectUri: typeof j.redirect_uri === "string" ? j.redirect_uri : "",
      email: LINE_MAIL.test(email) ? "" : email,
      line: LINE_MAIL.test(email),
    };
    var blocked = function () { go("blocked", extend({ kind: "blocked" }, base)); };
    if (!cid || cid.length > CLIENT_ID_MAX) return blocked();
    // Белый список Avail (0277). Сбой — «Не получилось» (не пускаем вслепую).
    call("POST", "", { p_client_id: cid }, ANON, CLIENT_RPC).then(function (r) {
      if (stale(gen)) return;
      var k = r.json;
      if (r.status === 200 && k && typeof k === "object" && !Array.isArray(k) && k.active === true) {
        var src = typeof k.source === "string" ? k.source : "other";
        var known = KNOWN_SOURCES.indexOf(src) >= 0;
        return go("ask", extend({
          kind: "ask",
          client: cleanName(k.name) || (known ? (src === "claude" ? "Claude" : "ChatGPT") : ""),
          known: known,
        }, base));
      }
      if (r.status === 200) return blocked();
      failed("get", r.status === 429 ? "busy" : "net");
    }, function () {
      if (!stale(gen)) failed("get", "net");
    });
  }

  function extend(a, b) {
    for (var k in b) if (Object.prototype.hasOwnProperty.call(b, k)) a[k] = b[k];
    return a;
  }

  // Отказ сервера (формат Supabase Auth: {code, error_code, msg}).
  // where: "get" | "approve" | "deny".
  function refusal(res, where) {
    var st = res.status, j = res.json && typeof res.json === "object" ? res.json : {};
    var code = String(j.error_code || ""), msg = String(j.msg || j.message || "");
    if (st === 401 || st === 403 || code === "bad_jwt" || code === "session_not_found") return signin(true);
    if (st === 404) {
      if (code === "feature_disabled") return go("closed", { kind: "off" });
      // Нет запроса, истекли 10 минут или он уже привязан к другому аккаунту.
      return go("closed", { kind: "expired" });
    }
    if (st === 400) {
      // Неверный Origin — сайт не в настройках Auth (Site URL / Redirect URLs).
      if (/origin/i.test(msg)) return go("closed", { kind: "off" });
      return go("closed", { kind: "used" });
    }
    if (st === 429) return failed(where, "busy");
    return failed(where, "net");
  }

  // Сбой: при загрузке — экран «Не получилось», при нажатии кнопки —
  // сообщение под кнопками (экран остаётся).
  function failed(where, msg) {
    if (where !== "get" && cur === "ask") {
      view.msg = msg;
      view.action = null;
      return paint();
    }
    go("error", { kind: "error", msg: msg });
  }

  function load() {
    var gen = ++loadGen;
    busy = false;
    if (framed) return go("framed", { kind: "framed" });
    if (!authId) return go("nolink", { kind: "nolink" });
    var s = readSession();
    if (!s || s.anon) return signin(false);
    if (s.expired) return signin(true);
    usedToken = s.token;
    go("loading", { kind: "loading" });
    call("GET", "", null, s.token).then(function (r) {
      if (stale(gen)) return;
      if (r.status === 200 && r.json && typeof r.json === "object" && !Array.isArray(r.json)) return details(r.json, gen, s);
      if (r.status === 200) return failed("get", "net");
      refusal(r, "get");
    }, function () {
      if (!stale(gen)) failed("get", "net");
    });
  }

  // «Разрешить» / «Отказать» тем же входом.
  function act(action) {
    // С экрана «нельзя подключить» — только отказ.
    if (busy || !armed || !(cur === "ask" || (cur === "blocked" && action === "deny"))) return;
    var s = readSession();
    if (!s || s.anon) return signin(false);
    if (s.expired) return signin(true);
    busy = true;
    view.msg = null;
    view.action = action;
    paint();
    var expect = view.redirectUri;
    call("POST", "/consent", { action: action }, s.token).then(function (r) {
      busy = false;
      var j = r.json;
      if (r.status === 200 && j && typeof j.redirect_url === "string") return back(j.redirect_url, expect, action === "deny");
      if (r.status === 200) return failed(action, "net");
      refusal(r, action);
    }, function () {
      busy = false;
      failed(action, "net");
    });
  }

  // Вход появился или сменился в другом окне/вкладке → сразу продолжаем сами. Окно входа
  // НЕ закрываем: приложение в нём после входа ещё отменяет удаление аккаунта и просит
  // «Завершите профиль» — закроем, когда закончит (tidy), а не закончит — не тронем.
  function recheck() {
    if (cur !== "signin") return;
    var s = readSession();
    // Ждали обновления устаревшего входа, а приложение вышло (вход отозван) — «Войдите».
    if (!s || s.anon) return relogin();
    if (s.expired) return;
    if (s.token === usedToken) return;
    popLate = !!oldSid && s.sid === oldSid;
    after = popOpen();
    popState = "";
    polls = 0;
    load();
    if (after) poll();
  }

  function start() {
    var sel = el("lang");
    sel.addEventListener("change", function () {
      if (!okLang(sel.value)) return;
      L = sel.value;
      sset(LS, "avail.lang", L);
      paint();
    });
    el("allow").addEventListener("click", function () { act("approve"); });
    el("deny").addEventListener("click", function () { act("deny"); });
    el("blocked_deny").addEventListener("click", function () { act("deny"); });
    el("again_go").addEventListener("click", againGo);
    el("again_no").addEventListener("click", notMe);
    el("retry").addEventListener("click", function () { load(); });
    try { el("framed_btn").href = location.href || "/oauth/"; } catch (e) { /* остаётся /oauth/ */ }
    el("signin_btn").addEventListener("click", openLogin);
    window.addEventListener("storage", function (e) {
      if (!e || e.key == null || e.key === SESSION_KEY) recheck();
    });
    // Окно входа — отдельное окно: вкладка не прячется, поэтому слушаем и focus.
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState !== "hidden") check();
    });
    load();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
