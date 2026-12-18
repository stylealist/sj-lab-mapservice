# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 프로젝트 개요

VWorld 지도 API와 OpenLayers를 사용하는 순수 정적 웹 프론트엔드(SPA)입니다. 빌드 도구, 패키지 매니저, 번들러가 전혀 없습니다 (`package.json` 없음). OpenLayers(`js/utils/openlayers/ol.js`)와 `hls.js`도 npm이 아니라 저장소에 직접 벤더링되어 있습니다.

## 실행 / 개발 명령

빌드·린트·테스트 스크립트가 없습니다. 로컬 정적 서버로 띄우고 브라우저에서 바로 확인하는 것이 유일한 개발 루프입니다 (ES 모듈 `import`를 쓰므로 `file://`로 열면 CORS 오류가 납니다):

```bash
python -m http.server 4000
# 또는
npx serve . -l 4000
```

브라우저 콘솔에서 즉시 확인 가능한 디버그 진입점 (`js/modules/map/map.js`가 전역에 노출):

```javascript
window.mapInstance   // OpenLayers Map 인스턴스
window.mapTools.flyTo([127.0, 37.5], 15)
window.MapEventManager.debugHandlers()
```

## 아키텍처

### SSO 로그인 게이트 (2026-09-22 추가)

`js/auth-gate.js`가 `index.html`의 `<head>` 맨 위, 다른 모든 스크립트·CSS보다 먼저 로드된다(로그인 안 된 화면이 잠깐이라도 그려지지 않게 하기 위함). `localStorage`(`sjLabAuthToken`)에 유효한 토큰이 없으면 `sj-lab-authserver`의 공유 로그인 페이지(`/auth/login.html?redirect_uri=...`)로 즉시 리다이렉트하고, 로그인 서버가 돌려보낼 때 URL 해시(`#auth_token=...`)에 실려 오는 토큰을 저장한다. 전역 `window.SjLabAuth`(`getToken`/`getUsername`/`logout`)를 다른 모듈에서도 쓸 수 있다. 헤더 오른쪽에는 **허브로 돌아가는 링크**(`#hubLink`, `.hub-link`)도 있다 — 운영은 같은 오리진의 루트(`/`), 로컬은 허브 dev 서버(`http://localhost:3000`)로 `index.html` 하단 인라인 스크립트가 분기한다(`sj-lab-hub`의 `resolveFeaturePath()`와 짝이므로 한쪽을 바꾸면 다른 쪽도 확인할 것). **`.nav-btn` 클래스를 붙이지 말 것**(`ui.js`가 `.nav-btn` 전부를 페이지 전환 버튼으로 바인딩함). 헤더 오른쪽의 `.user-box`(네비 탭 `.nav`와 분리된 영역)에 "👤 아이디님" 형태의 접속자 표시(`#currentUser` 안의 `#currentUserName`, `SjLabAuth.getUsername()`, 아이디가 없으면 `hidden` 유지)와 로그아웃 버튼(`#logoutBtn`, `.logout-btn`)이 있다 — 로그아웃 버튼을 `.nav-btn`으로 만들지 말 것(`ui.js`가 `.nav-btn` 전부를 페이지 전환 버튼으로 바인딩함). 이 게이트는 화면 접근만 막는 **UX 게이트**이며, 백엔드 API(mapservice-rest 등)는 이 토큰 검증을 강제하지 않는다.

`sj-lab-hub`에도 로직이 동일한 게이트가 있다(그쪽은 webpack 빌드라 인라인 스크립트로 넣음). 한쪽을 고치면 다른 쪽도 함께 고쳐야 한다. 자세한 SSO 흐름(로그인 페이지, 세션 쿠키, 토큰 발급)은 `sj-lab-authserver`의 `CLAUDE.md` 참고.

### 모듈 통합 방식 — window 전역 객체가 진짜 API 경계

번들러가 없고 `index.html`의 `onclick="toggleRoadviewBtn()"` 같은 인라인 핸들러가 다수 존재하기 때문에, ES 모듈 간 실제 통합 지점은 `import`가 아니라 **`window` 전역 객체**입니다. `js/modules/map/map.js`는 각 하위 모듈(`map-core`, `map-events`, `map-layers`, `map-tools`, `map-measure`, `map-roadview`, `map-wfs`, `map-wms`)을 import한 뒤 그 함수 대부분을 `window.*`에 재할당하는 "배럴/브리지" 파일입니다. 새 지도 기능을 추가해 인라인 HTML이나 다른 모듈에서 호출해야 한다면, 반드시 이 패턴을 따라 `map.js`에서 `window`에 등록해야 합니다.

`js/app.js`가 최상위 초기화 순서를 담당합니다: `initializeMapWithModules()` → `initializeNavigation()` → `initializeLayerPanel()` → `initializeHeaderToggle()` → (1초 뒤 `setTimeout`) `initializeAreaSelector()`. `window.appInitialized` / `window.mapModulesInitialized` / `window.mapInitializationInProgress` 플래그로 중복 초기화를 막고 있으므로, 초기화 로직을 건드릴 때는 이 가드들을 유지해야 합니다.

## 반드시 지킬 것

- 인라인 HTML(`onclick=...`)이나 다른 모듈에서 호출해야 하는 새 함수는 `js/modules/map/map.js`에서 `window.*`에 등록할 것. 등록을 빠뜨리면 모듈 안에서만 동작하고 인라인 핸들러에서는 `ReferenceError`가 남.
- `window.appInitialized` / `window.mapModulesInitialized` / `window.mapInitializationInProgress` 가드를 제거·우회하지 말 것 — `DOMContentLoaded`가 중복 발생하거나 모듈이 재호출되면 이벤트 리스너·레이어가 중복 등록됨.
- 존재하지 않는 빌드/린트/테스트 명령을 만들어내지 말 것. 변경 검증은 정적 서버를 4000 포트(`python -m http.server 4000`)로 띄운 뒤 브라우저에서 직접 확인 — 게이트웨이 CORS가 `localhost:4000`만 허용하므로 다른 포트에서는 API 호출이 막힘.
- `index.html`이 참조하는 CSS/JS 파일을 수정하면 **그 참조의 `?v=YYYYMMDD` 쿼리를 올릴 것**. 로컬(Python http.server)·운영(nginx) 모두 `Cache-Control` 없이 `Last-Modified`만 내려줘서, 브라우저가 오래된 파일을 재검증 없이 계속 쓴다(2026-09-22 헤더 로그아웃 버튼이 옛 `header.css`로 깨져 보인 원인).
- 함수, 변수의 이름은 카멜 형식으로 명명 할것
- 코드 추가 및 수정중에 CLAUDE.md 혹은 README.md에 추가되어야 할 내용인경우 코드 변경후에 바로 추가
- 답변을 해줄 때 한글로 답변 할것

## 참고

역할별 상세 내용은 아래 파일에 분리되어 있습니다. 관련 작업 시 해당 파일을 먼저 확인하세요.

- @docs/map-architecture.md — 지도 모듈(`js/modules/map/`) 파일별 역할, WFS/WMS 설정, 팝업 페이지 연결
- @docs/ui-conventions.md — SPA 페이지 전환, 레이어 패널 탭 구조, CSS 구성
- @docs/external-services.md — VWorld/자사 백엔드/GeoServer/카카오맵 등 외부 연동 목록

## README 유지 규칙

- **이 저장소에 기능·API·화면·실행 방법·설정(환경변수/시크릿)·배포 방식이 추가되거나 바뀌면, 같은 작업에서 `README.md`도 함께 갱신할 것.** 코드만 고치고 README를 그대로 두지 말 것.
- 갱신 대상 예: 새 엔드포인트·화면·모듈, 빌드/실행 명령 변경, 포트·의존 서비스 변경, 환경변수·Secret 추가, 배포 절차 변경, 해결한 이슈·새로 생긴 한계.
- **README는 면접관·처음 보는 사람이 읽는 문서**다(이 프로젝트는 포트폴리오). 사용자·리뷰어 관점의 설명(무엇을·왜·어떻게 확인하는지)은 README에, 에이전트/내부 작업 규칙은 이 문서(CLAUDE.md)에 둔다.
- 문구가 실제 코드와 어긋나지 않는지 확인하고, 구현되지 않은 기능을 적지 말 것. 한계·미구현 항목은 숨기지 말고 "현재 한계"에 적는다.

## 통합 허브

저장소를 넘나드는 작업(프론트엔드 + 백엔드 + 게이트웨이)의 총괄 기준 저장소는 `C:\developer\workspace\sj-lab`입니다. MCP(GitHub/DB), 로컬 비밀값, Bash 가드 훅, DB 분석 문서, 로컬 포트·라우팅·CORS 구성은 그 저장소에서 관리하므로 이 저장소에는 MCP 서버가 연결되지 않습니다. 로컬 개발 시 API는 API Gateway(`localhost:8100`)를 거치며, 프론트엔드는 게이트웨이 CORS 허용 origin인 `http://localhost:4000`에서 서빙해야 API 호출이 됩니다.

## 모바일 + 웹 둘 다 (2026-12-03 사용자 지정)

**앞으로 이 저장소에 만드는 모든 화면은 휴대폰과 데스크톱 양쪽에서 쓸 수 있어야 합니다.**
"나중에 반응형을 입힌다" 로 미루지 말 것 — 뒤에 붙이면 이미 자리를 잡은 요소들이 서로
밀어내 고칠 곳이 훨씬 많아집니다.

### 폰 보정은 `css/layouts/mobile.css` 한 곳에 모읍니다

이 사이트는 CSS 가 역할별로 나뉘어 있고(header · layer-panel · map-legend · intro-modal …)
각 파일에 `@media` 가 조금씩 들어 있었습니다. 그런데 **폰에서 실제로 쓸 수 있느냐**는 그
파일들을 따로 봐서는 알 수 없습니다 — 왼쪽 패널 · 범례 · 머리말 · 소개 창이 **같은 390px
안에서 서로 자리를 다투기** 때문입니다.

- 새 폰 보정은 그 파일에 넣고, **`index.html` 에서 맨 마지막에 읽습니다**(기존 `@media` 를
  덮어써야 하므로). 고치면 `?v=` 쿼리를 올릴 것(이 문서의 캐시 규칙).
- **좁은 화면의 경계는 760px** 입니다. sj-lab 프론트 **네 곳이 모두 같은 값**을 씁니다
  (허브 · 부동산 · API 센터는 `src/useIsPhone.js`). 한 곳만 다르면 "어디서는 폰 모양인데
  어디서는 아니다" 가 되어 설명할 수 없습니다. JS 에서 볼 때도 같은 값을 씁니다
  (`ui.js` 의 패널 초기 접힘, `map-legend.js` 의 범례 초기 접힘).

### 이 사이트에서 특히 조심할 것

- **머리말 높이를 바꾸지 말 것.** `js/modules/ui.js` 가 머리말 높이를 읽어 지도 높이를
  계산합니다(`calc(100vh + ${headerHeight}px)`). 폰에서 머리말을 두 줄로 바꿔 보았다가
  안쪽 칸이 `height: 100%` 로 60px 에 묶여 있어 **둘째 줄이 지도 위에 겹쳐 찍혔습니다**
  (2026-12-03 실제 발생). 지금은 **한 줄에 둔 채 옆으로 밉니다**.
- **가로로 미는 상자 안의 것들은 `flex-shrink: 0`** 이어야 합니다. 줄어들게 두면 글자가
  서로 겹쳐 찍힙니다.
- **가로 스크롤 막대는 머리말 아래 선에서 띄웁니다**(2026-12-03). 막대는 스크롤 상자
  (`.header-content`)의 **아래 끝**에 그려지므로 상자 자신에 여백을 줘도 따라 내려옵니다 —
  **머리말의 아래 안쪽 여백**(`.header { padding-bottom }`)을 늘려 상자를 띄웁니다.
  머리말이 높아지는 것은 괜찮습니다. `ui.js` 가 `header.offsetHeight` 를 읽으므로 **바뀐
  높이가 그대로 반영**됩니다 — 하지 말아야 할 것은 안쪽 칸을 고정 높이에 **가둔 채** 내용을
  늘리는 쪽입니다.
- **왼쪽 패널은 폰에서 화면을 덮는 창**입니다(옆칸이 아닙니다). 폭을 260px 로 두면 390px
  화면에서 지도가 130px 밖에 남지 않아 둘 다 못 씁니다. **접은 채로 열고**(`ui.js`),
  손잡이는 펼쳤을 때 패널 안쪽 · 접었을 때 바깥쪽에 둡니다.
- **범례도 폰에서는 접은 채로 시작**합니다(`map-legend.js`). 펼치면 화면의 1/3 을 먹는데
  폰에서 처음 보고 싶은 것은 지도입니다. 한 번 펼치면 그 선택을 기억합니다.
- **범례 자리는 큰 화면과 폰이 다릅니다**(2026-12-03). 어느 쪽이든 **가리는 것이 없어야**
  한다는 한 가지 기준으로 정했습니다.
  - **큰 화면: 오른쪽 아래**(`right: 76px`). 종전 `left: 348px` 은 왼쪽 패널을 피한 값인데
    **패널을 펼치면 범례가 그 아래로 깔려 가렸습니다.** 오른쪽 끝(20px)에 두었더니 이번에는
    **세로 컨트롤 줄**(화면 오른쪽 끝에서 20~64px, 실측)을 가려서 그 왼쪽에 세웁니다.
  - **폰: 왼쪽 아래**. 화면이 390px 이라 오른쪽에 두면 범례(212px)가 컨트롤 줄(x 326~370)을
    덮습니다. 왼쪽에 두면 패널과 겹치지만, 폰에서 패널은 **화면 전체를 덮는 창**이라 펼쳤을 때
    가려지는 것이 자연스럽습니다.
  - **옮긴 자리는 기억하지만 왼쪽 패널 뒤로는 못 갑니다**(2026-12-03). 범례를 왼쪽에 놓아 둔
    상태에서 패널을 펼치면 **그 뒤로 숨어 보이지 않았습니다**(사용자 지적). `clampLegendPosition`
    이 패널이 펼쳐져 있으면 **그 오른쪽부터**를 최소 위치로 잡습니다. 단 패널이 화면 대부분을
    덮을 때(폰)는 밀어 둘 자리가 없으므로 피하지 않습니다.
    - 패널을 접거나 펼치면 설 수 있는 자리가 달라지므로 `ui.js` 의 토글이
      **`window.repositionMapLegend()`** 를 부릅니다(애니메이션이 끝난 뒤 — 중간에 재면 패널
      폭이 중간값입니다). 이 저장소의 `window.*` 경계 규칙을 따른 호출입니다.
  - **처음에는 접혀 있습니다**(모든 화면). 펼치면 큰 화면에서도 세로 380px 을 먹습니다.
    한 번 펼치면 그 선택을 기억하므로 기본값은 처음 오는 사람에게만 적용됩니다.
  - 고칠 때는 **컨트롤 줄·패널과 범례의 `getBoundingClientRect()` 를 재서** 겹치지 않는지 확인할 것.
- 한글은 **`word-break: keep-all`** 로 단어 단위로 끊습니다("보기" 가 "보 / 기" 로 쪼개짐).

### 확인 방법

헤드리스 브라우저로 **360 · 390 · 430 · 768 · 1500** 다섯 폭에서 재고, 폰과 데스크톱
화면을 캡처해 눈으로 봅니다.

1. **가로로 넘치지 않을 것** — `document.documentElement.scrollWidth` 가 `clientWidth` 보다
   크면 브라우저가 화면 전체를 축소해 글자가 읽히지 않습니다.
2. **무엇도 화면 밖에 숨지 않을 것** — `getBoundingClientRect().right` 가 화면 폭 안에
   있어야 합니다(일부러 가로로 미는 상자 안은 예외).
3. **소개 창을 닫고** 재야 합니다 — 처음 열면 소개 창이 화면을 덮어 뒤가 보이지 않습니다.
4. **데스크톱이 그대로일 것**, 콘솔 오류 0건.

## 접속 기록 (2026-12-18)

로그인 확인 코드가 사이트를 열 때 한 번 `sj-lab-admin` 의 `POST /admin/visits` 로 알린다(관리자 페이지 "접속 현황" 탭).
보내는 것은 사이트 이름(`site`) · 주소 경로 · 폰 여부뿐이고, 결과와 상관없이 화면에는 영향이 없다.

- **같은 코드가 다섯 사이트(허브 · 지도 · 임장 노트 · API 센터 · 관리자)에 있다.** 보내는 `site` 값과 로컬 주소만 다르다 — 한쪽을 고치면 나머지도 고칠 것.
- **`DOMContentLoaded` 뒤에 보낸다.** 이 코드는 `<meta name="viewport">` 보다 먼저 돌아, 그 시점에는 폰도 폭을 980px 로 봐서 폰 여부가 늘 거짓이었다(2026-12-18 실측).
- 경로에는 쿼리 · 해시를 싣지 않는다(해시에 출입증이 실려 오는 순간이 있다). 서버도 한 번 더 잘라 낸다.
- `js/auth-gate.js` 를 고치면 `index.html` 의 `?v=` 를 올릴 것(지금 `20261218`).
- **아이디 옆에 "관리자 / 일반계정" 을 붙인다**(2026-12-18 사용자 요청). 로그인 확인 코드의 `SjLabAuth.isOrgAdmin()` 이
  출입증(JWT) 안의 `qfc_org_admin` 을 **서명 확인 없이 읽기만** 한다 — 화면 표시에만 쓰고 권한 판단에 쓰지 말 것(권한은 서버가 정한다).
  관리자 페이지만 `/admin/me` 의 `is_admin` 으로 정한다. 로그인 서버 배포 전에 받은 출입증에는 그 값이 없어 "일반계정" 으로 보인다(다시 로그인하면 맞춰진다).
  모양(관리자 = 남색, 일반계정 = 밝은 청록)은 다섯 사이트가 같다. 일반계정은 처음에 회청색이었는데 헤더 바탕에 묻혀 안 보여(같은 날 사용자 지적) 청록(`#ccfbf1` 글자 · `rgba(94, 234, 212, 0.6)` 테두리)으로 바꿨다.
