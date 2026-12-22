// SSO 로그인 게이트. 이 페이지의 다른 어떤 스크립트보다도 먼저(문서 head 최상단) 로드되어야
// 인증 안 된 상태의 화면이 잠깐이라도 그려지지 않는다.
//
// 다루는 것: 로컬에 토큰이 있는지 확인 -> 없으면 로그인 서버로 이동 -> 로그인 서버가 다시
// 이 페이지로 돌려보낼 때 URL 해시(#auth_token=...)에 실려 오는 토큰을 저장.
//
// 이 게이트는 화면 접근을 막는 용도(UX 게이트)이며, 백엔드 API(mapservice-rest 등)는
// 이 토큰 검증을 강제하지 않는다(2026-09-22 기준, sj-lab-authserver CLAUDE.md 참고).
(function () {
  "use strict";

  var STORAGE_KEY = "sjLabAuthToken";
  var LOGIN_PATH = "/auth/login.html";

  function getAuthBaseUrl() {
    var hostname = window.location.hostname;
    if (hostname === "localhost" || hostname === "127.0.0.1") {
      return "http://localhost:8100";
    }
    return "https://api.sj-lab.co.kr";
  }

  function readStoredToken() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      var data = JSON.parse(raw);
      if (!data || !data.accessToken || !data.expiresAt) return null;
      if (Date.now() >= data.expiresAt) return null;
      return data;
    } catch (e) {
      return null;
    }
  }

  function storeToken(accessToken, expiresInSeconds, username) {
    var data = {
      accessToken: accessToken,
      username: username || "",
      expiresAt: Date.now() + Math.max(0, (Number(expiresInSeconds) || 0) * 1000)
    };
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) {
      // 저장 실패해도 이번 페이지 로드는 메모리상 값으로 계속 진행
    }
    return data;
  }

  function clearStoredToken() {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch (e) { /* no-op */ }
  }

  function redirectToLogin(isLogout) {
    var redirectUri = window.location.href.split("#")[0];
    var loginUrl = getAuthBaseUrl() + LOGIN_PATH + "?redirect_uri=" + encodeURIComponent(redirectUri);
    // logout=1 이면 로그인 페이지가 세션 쿠키까지 지운다(안 그러면 곧바로 재로그인됨)
    if (isLogout) loginUrl += "&logout=1";
    window.location.replace(loginUrl);
  }

  // 로그인 서버에서 돌아온 경우 — 해시에서 토큰을 꺼내 저장하고 주소창에서 지운다.
  function consumeFragmentToken() {
    var hash = window.location.hash;
    if (!hash || hash.indexOf("auth_token=") === -1) return null;
    var fragmentParams = new URLSearchParams(hash.replace(/^#/, ""));
    var token = fragmentParams.get("auth_token");
    if (!token) return null;
    var data = storeToken(token, fragmentParams.get("auth_expires"), fragmentParams.get("auth_username"));
    var cleanUrl = window.location.pathname + window.location.search;
    window.history.replaceState(null, "", cleanUrl);
    return data;
  }

  window.SjLabAuth = {
    getToken: function () {
      var data = readStoredToken();
      return data ? data.accessToken : null;
    },
    getUsername: function () {
      var data = readStoredToken();
      return data ? data.username : null;
    },
    // 헤더의 "관리자 / 일반계정" 표시용(2026-12-18). 출입증 안의 qfc_org_admin 을 읽기만 한다 —
    // 서명을 확인하지 않으므로 화면 표시에만 쓰고 권한 판단에 쓰지 말 것(권한은 서버가 정한다).
    isOrgAdmin: function () {
      var data = readStoredToken();
      if (!data || !data.accessToken) return false;
      try {
        var part = data.accessToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
        while (part.length % 4) part += "=";
        return JSON.parse(atob(part)).qfc_org_admin === true;
      } catch (e) {
        return false;
      }
    },
    logout: function () {
      clearStoredToken();
      redirectToLogin(true);
    },
    getAuthBaseUrl: getAuthBaseUrl
  };

  var current = consumeFragmentToken() || readStoredToken();
  if (!current) {
    redirectToLogin();
  } else if (document.readyState === "loading") {
    // 이 코드는 <meta name="viewport"> 보다 먼저 돈다. 그 시점에는 폰도 폭을 980px 로 봐서
    // 폰 여부가 늘 거짓이 된다(2026-12-18 확인) — 문서를 다 읽은 뒤에 보낸다.
    document.addEventListener("DOMContentLoaded", function () { sendVisit(current.accessToken); loadNotices(); });
  } else {
    sendVisit(current.accessToken);
    loadNotices();
  }

  /*
    접속 기록(2026-12-18): 사이트를 열 때 한 번 sj-lab-admin 의 POST /admin/visits 로 알린다.
    관리자 페이지 "접속 현황" 탭이 이 기록으로 열람 수 · 방문자 수 · 폰 비율을 보여 준다.
    보내는 것은 사이트 이름 · 주소 경로(쿼리 · 해시 없음) · 폰 여부뿐이고, 계정은 출입증으로
    서버가 확인해 아이디와 IP 를 함께 남긴다(관리자만 본다). 실패해도 화면에는 영향이 없다.
    같은 코드가 다섯 사이트(허브 · 지도 · 임장 노트 · API 센터 · 관리자)에 있고 보내는 site 값과
    로컬 주소만 다르다 — 한쪽을 고치면 나머지도 고칠 것.
  */
  function sendVisit(accessToken) {
    try {
      var hostname = window.location.hostname;
      var isLocal = hostname === "localhost" || hostname === "127.0.0.1";
      var visitUrl = isLocal ? "http://localhost:8100/admin/visits" : "https://api.sj-lab.co.kr/admin/visits";
      var isMobile = window.matchMedia ? window.matchMedia("(max-width: 760px)").matches : false;
      fetch(visitUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + accessToken },
        body: JSON.stringify({ site: "map", path: window.location.pathname, mobile: isMobile })
      }).catch(function () { /* 기록 실패는 무시 */ });
    } catch (e) { /* 오래된 브라우저 등 — 무시 */ }
  }

  /*
    공지(2026-12-22): 관리자 페이지 "공지" 탭에서 띄운 안내를 화면 위쪽, 헤더 바로 아래에 보여 준다(2026-12-23 아래쪽에서 옮김).
    sj-lab-admin 의 GET /admin/notices/active?site=... 를 로그인 없이 부른다(서버가 30초 담아 둔다).
    닫으면 "번호:고친 시각" 을 브라우저에 기억해 다시 띄우지 않는다. 관리자가 글을 고치면 다시 뜬다.
    글은 textContent 로만 넣는다(HTML 로 넣지 않는다). 링크는 http · https 만 단다.
    화면의 창(z-index 1000 이상)보다 아래(900)에 둬 창의 버튼을 가리지 않는다.
    자리는 첫 번째 header 바로 아래이고, 지도 화면에서는 옆 패널 · 지도 버튼을 피해 지도가 보이는 구간 가운데에 둔다.
    같은 코드가 다섯 사이트(허브 · 지도 · 임장 노트 · API 센터 · 관리자)에 있고 site 값과
    로컬 주소만 다르다 — 한쪽을 고치면 나머지도 고칠 것.
  */
  function loadNotices() {
    try {
      var hostname = window.location.hostname;
      var isLocal = hostname === "localhost" || hostname === "127.0.0.1";
      var noticeUrl = (isLocal ? "http://localhost:8100/admin/notices/active" : "https://api.sj-lab.co.kr/admin/notices/active") + "?site=map";
      fetch(noticeUrl)
        .then(function (res) { return res.ok ? res.json() : null; })
        .then(function (data) { if (data && data.items && data.items.length) showNotices(data.items); })
        .catch(function () { /* 공지를 못 받아도 화면은 그대로 */ });
    } catch (e) { /* 오래된 브라우저 등 — 무시 */ }
  }

  function readDismissedNotices() {
    try {
      var saved = JSON.parse(localStorage.getItem("sjLabNoticeDismissed") || "[]");
      return Array.isArray(saved) ? saved : [];
    } catch (e) {
      return [];
    }
  }

  function showNotices(items) {
    var dismissed = readDismissedNotices();
    var visible = [];
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (item && item.message && dismissed.indexOf(item.notice_id + ":" + item.version) < 0) visible.push(item);
    }
    if (!visible.length || document.getElementById("sjLabNotices")) return;
    var tones = { INFO: ["안내", "#60a5fa"], WARN: ["점검", "#fbbf24"], CRITICAL: ["긴급", "#f87171"] };
    var box = document.createElement("div");
    box.id = "sjLabNotices";
    box.setAttribute("style", "position:fixed;left:50%;top:12px;transform:translateX(-50%);"
      + "width:min(960px, calc(100% - 24px));"
      + "z-index:900;display:flex;flex-direction:column;gap:8px;pointer-events:none;");
    visible.forEach(function (notice) {
      var tone = tones[notice.level] || tones.INFO;
      var row = document.createElement("div");
      row.setAttribute("role", notice.level === "CRITICAL" ? "alert" : "status");
      row.setAttribute("style", "pointer-events:auto;display:flex;align-items:flex-start;gap:10px;"
        + "padding:12px 10px 12px 16px;border-radius:12px;box-sizing:border-box;"
        + "background:rgba(15,27,51,0.97);border:1px solid rgba(148,163,184,0.28);border-left:4px solid " + tone[1] + ";"
        + "box-shadow:0 10px 30px rgba(2,6,23,0.45);color:#e2e8f0;font-size:15px;line-height:1.6;");
      var tag = document.createElement("span");
      tag.textContent = tone[0];
      tag.setAttribute("style", "flex:0 0 auto;margin-top:1px;padding:1px 8px;border-radius:999px;"
        + "font-size:13px;font-weight:700;color:#0b1424;background:" + tone[1] + ";");
      var text = document.createElement("span");
      text.setAttribute("style", "flex:1 1 auto;min-width:0;overflow-wrap:anywhere;word-break:keep-all;");
      text.textContent = notice.message;
      if (notice.link_url && /^https?:\/\//i.test(notice.link_url)) {
        var link = document.createElement("a");
        link.href = notice.link_url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = "자세히";
        link.setAttribute("style", "margin-left:8px;color:#93c5fd;text-decoration:underline;white-space:nowrap;");
        text.appendChild(link);
      }
      var close = document.createElement("button");
      close.type = "button";
      close.textContent = "×";
      close.setAttribute("aria-label", "공지 닫기");
      close.setAttribute("style", "flex:0 0 auto;width:28px;height:28px;margin:-3px 0;padding:0;border:0;"
        + "border-radius:8px;background:transparent;color:#94a3b8;font-size:20px;line-height:28px;cursor:pointer;");
      close.onclick = function () {
        var list = readDismissedNotices();
        list.push(notice.notice_id + ":" + notice.version);
        try { localStorage.setItem("sjLabNoticeDismissed", JSON.stringify(list.slice(-30))); } catch (e) { /* 무시 */ }
        if (row.parentNode) row.parentNode.removeChild(row);
        if (!box.children.length && box.parentNode) box.parentNode.removeChild(box);
      };
      row.appendChild(tag);
      row.appendChild(text);
      row.appendChild(close);
      box.appendChild(row);
    });
    document.body.appendChild(box);
    placeNotices(box, true);
    var placeQueued = 0;
    var queuePlace = function (force) {
      if (placeQueued) { if (force) placeQueued = 2; return; }
      placeQueued = force ? 2 : 1;
      requestAnimationFrame(function () { var f = placeQueued === 2; placeQueued = 0; if (box.parentNode) placeNotices(box, f); });
    };
    // 다시 재는 데 수십 ms 가 들어(지도 화면) 창 크기를 바꾸는 동안은 멈췄을 때 한 번만 잰다.
    var settleTimer = 0;
    var placeWhenSettled = function () { clearTimeout(settleTimer); settleTimer = setTimeout(function () { queuePlace(true); }, 150); };
    window.addEventListener("resize", placeWhenSettled);
    window.addEventListener("scroll", function () { queuePlace(false); }, true);
    // 옆 패널을 접고 펴면 지도가 보이는 구간이 바뀐다(움직임이 끝날 때 다시 잰다).
    document.addEventListener("transitionend", function (e) { if (e.target && e.target.offsetWidth > 200) placeWhenSettled(); }, true);
    // 헤더 · 지도 버튼은 화면이 그려지면서 자리를 잡는다(폰 헤더는 두 줄) — 처음 몇 초 동안 몇 번 더 잰다.
    [300, 1000, 2500, 5000].forEach(function (ms) { setTimeout(function () { queuePlace(true); }, ms); });
  }

  // 공지 상자 자리: 맨 위 header 바로 아래. 지도 화면(.ol-viewport)이면 옆 패널 · 지도 버튼 · 지도 위 검색창을
  // 가리지 않게 지도가 보이는 넓은 구간 가운데에 두고, 그런 구간이 없으면 12px 씩 160px 까지 내려 본다.
  // 폰(760px 미만)은 화면이 좁아 피할 자리가 없어 폭 전체에 둔다(× 로 닫을 수 있다).
  function placeNotices(box, force) {
    var vw = document.documentElement.clientWidth;
    var top = 12, left = 0, right = vw;
    var header = document.querySelector("header");
    if (header) {
      var r = header.getBoundingClientRect();
      if (r.width > 0 && r.bottom > 0) { top = r.bottom + 10; left = r.left; right = r.right; }
    }
    var key = Math.round(top) + ":" + Math.round(left) + ":" + Math.round(right) + ":" + vw;
    if (!force && box.getAttribute("data-place") === key) return;
    box.setAttribute("data-place", key);
    var map = vw >= 760 ? document.querySelector(".ol-viewport") : null;
    if (map) {
      var m = map.getBoundingClientRect();
      var h = box.offsetHeight || 60;
      var x0 = Math.max(left, m.left) + 2, x1 = Math.min(right, m.right) - 2;
      var found = null;
      var ys = [];
      for (var dy = 4; dy < h - 4; dy += 24) ys.push(dy);
      ys.push(h - 4);
      var enough = Math.min(968, (x1 - x0) * 0.95); // 960px 상자가 들어가면 더 넓을 필요가 없다 — 그때는 위쪽을 고른다
      // 1차: 160px 안에서 가장 넓은 구간을 고른다(600px, 좁으면 지도 폭의 80% 이상일 때만). 2차: 240px 안에서 300px 이상.
      var passes = [[160, Math.min(600, (x1 - x0) * 0.8)], [240, 300]];
      box.style.visibility = "hidden";
      for (var p = 0; p < passes.length && !found && x1 > x0; p++) {
        var pick = null;
        for (var y = top; y <= top + passes[p][0]; y += 12) {
          var best = null, runStart = -1;
          for (var x = x0; x <= x1 + 16; x += 16) {
            var clear = x <= x1 && mapClearAt(map, x, y, ys);
            if (clear && runStart < 0) runStart = x;
            if (!clear && runStart >= 0) {
              if (!best || x - 16 - runStart > best[1] - best[0]) best = [runStart, x - 16];
              runStart = -1;
            }
          }
          if (best && (!pick || Math.min(984, best[1] - best[0]) > Math.min(984, pick[2] - pick[1]))) pick = [y, best[0], best[1]];
          if (pick && Math.min(984, pick[2] - pick[1]) >= enough) break;
        }
        if (pick && pick[2] - pick[1] >= passes[p][1]) found = pick;
      }
      box.style.visibility = "";
      if (found) { top = found[0]; left = found[1]; right = found[2]; }
    }
    var span = right - left;
    box.style.top = Math.round(top) + "px";
    box.style.left = Math.round(left + span / 2) + "px";
    box.style.width = "min(960px, " + Math.max(0, Math.round(span - 24)) + "px)";
  }

  // 세로로 20px 마다 잰 점이 모두 지도 바탕이면 true. 지도 위 버튼(.ol-control)은 지도가 아닌 것으로 본다.
  function mapClearAt(map, x, y, ys) {
    for (var i = 0; i < ys.length; i++) {
      var el = document.elementFromPoint(x, y + ys[i]);
      if (!el || !map.contains(el) || (el.closest && el.closest(".ol-control"))) return false;
    }
    return true;
  }
})();
