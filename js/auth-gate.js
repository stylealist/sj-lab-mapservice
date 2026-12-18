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
    document.addEventListener("DOMContentLoaded", function () { sendVisit(current.accessToken); });
  } else {
    sendVisit(current.accessToken);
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
})();
