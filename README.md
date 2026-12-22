# SJ 시설물 관리 — 지도 웹 프론트엔드 (sj-lab-mapservice)

`sj-lab-mapservice`는 OpenLayers 기반으로 구축된 순수 정적 싱글 페이지 애플리케이션(SPA)입니다. 현장조사로 수집된 약 2,500건의 시설물 데이터와 공공 지리정보(CCTV, 버스정류장 등)를 웹 지도 및 목록으로 동기화 표출하고, 보수 필요 시설물에 대한 현장 사진/미디어 열람 및 내업(사무실 조치) 기록 관리를 지원합니다.

---

## 1. 서비스 역할 및 핵심 책임

- **공간정보(GIS) 시각화 및 연쇄 필터링**: 시·도 → 시·군·구 → 읍·면·동 3단계 행정구역 연쇄 필터와 시설물 상태(보수 필요/불필요/내업 상태별)에 따른 실시간 공간 렌더링 및 목록 뷰 동기화.
- **대용량 피처 클러스터링 및 가상 분산(Spidering)**: 수천 건의 지점 객체를 축척별 클러스터 배지로 집약하고, 고배율 확대 시 동일/인접 좌표 객체를 원형으로 펼쳐 개별 선택성을 보장.
- **시설물 내업 및 멀티미디어 조치 UI**: 조치 이력 등록, 일정/비용 산정, 현장 전/후 사진 업로드(클라이언트 이미지 리사이징), QFieldCloud 원격 미디어(사진/음성/영상) 스트리밍 팝업, PDF 보고서 생성.
- **현장 확인 보조 도구**: 공공데이터 레이어 6종(편의점·버스정류장·CCTV·약국·병원·관공서, 화면 영역만 조회), 카카오맵 로드뷰 연동, 거리·면적·반경·각도 측정, 지도 캡처 후 Fabric.js 편집기에서 표시·저장.
- **지도 범례**: 지도 왼쪽 아래에 지금 보이는 기호를 설명합니다. **시설물은 켜고 끄는 기능이 없어 항상**(보수 불필요/보수 필요/내업 완료 핀 색, 묶음 배지, 종류 아이콘), 공공데이터 레이어는 **켠 것만** 목록 맨 아래에 나옵니다. 아이콘은 지도에 쓰는 것과 같은 함수에서 가져오므로 아이콘·색을 바꾸면 범례도 함께 바뀝니다. **머리글을 잡아 끌어 원하는 자리로 옮길 수 있고**(지도 밖으로는 나가지 않습니다), 접기 상태와 옮긴 위치는 브라우저에 기억됩니다.
- **소개(About) · 저장소 · 문의(Contact) 화면**: 데이터가 지나가는 길(현장 외업 → 주기적 동기화 → PostGIS → 웹 관제), 주요 지표와 기능 설명, 사용한 기술을 정리해 보여 줍니다. "저장소 · 문의" 탭에는 **개발 변경 로그 페이지**(버전별 작업 기록)와 이 플랫폼을 이루는 **공개 저장소 13곳**, 운영 중인 서비스 8곳(허브 · API 게이트웨이 · Eureka · 로그인 화면 · QFieldCloud · ArgoCD · Jenkins · 쿠버네티스 대시보드) 링크, 이메일을 모아 두었습니다.
- **프로젝트 설명 영상 팝업 & 노출 제어**: 첫 접속 시 **1분 요약 영상**(`videos/intro-summary.mp4`)을 음소거 자동재생하는 팝업을 띄우고, "전체 소개 영상 보기(6분)"를 누르면 같은 플레이어에서 **전체 데모 영상**(`videos/full-demo.mp4`, 소리 포함)으로 전환. 소개 탭의 "프로젝트 소개 영상 보기" 버튼으로 같은 팝업을 다시 열 수 있고, "자세히 보기" 시 소개 탭 즉시 전환, 1일/7일/30일 만료 기반 다시 보지 않기(localStorage) 제어. 영상 규격·교체 방법은 [`videos/README.md`](videos/README.md).
- **SSO 게이트웨이 연동**: 세션 토큰 감지 시 중앙 로그인 서버(`/auth/login.html`)와 연동하여 무중단 사용자 인증을 보장.

---

## 2. 기술 스택

- **코어 기술**: HTML5, CSS3, Modern JavaScript (ES Modules, Vanilla JS) — 빌드 도구·패키지 매니저 없이 동작하는 정적 SPA
- **지도·공간정보**: OpenLayers(벤더링), VWorld 배경지도(일반·위성·하이브리드), GeoJSON/WFS, GeoServer WMS
- **연동 라이브러리**: hls.js(CCTV 스트리밍), 카카오맵 로드뷰 SDK, Fabric.js(지도 캡처 편집), Canvas API(업로드 사진 리사이즈)
- **백엔드**(`mapservice-rest`): Spring Boot 3.3 / Java 17, MyBatis, PostgreSQL 17 + PostGIS 3.4, OpenPDF(보고서), springdoc OpenAPI
- **현장 수집·동기화**: QField 포크 앱(C++·QML) + QGIS, QFieldCloud, GeoPackage, Python 워커(GeoPandas·Shapely·psycopg2·SQLAlchemy)
- **인프라·배포**: Kubernetes(k3s) + Helm + ArgoCD, Jenkins, Docker, NCP 컨테이너 레지스트리, nginx 정적 웹서버(운영 `https://sj-lab.co.kr/map/`), Spring Cloud Gateway + Eureka, JWT 로그인 서버

---

## 3. UI 및 데이터 인터랙션 프로세스

### 3.1 지도 렌더링 및 데이터 흐름

```
[클라이언트 지도 뷰포트]
       │
       ├─ 1. 행정구역 BBOX 이동 ──> [API Gateway :8100] ──> [mapservice-rest]
       │                            (/map/admin-area/bbox)
       ├─ 2. 시설물 GeoJSON 요청 ─> (/map/qfield/facilities)
       │                            (뷰포트 BBOX + 50% 버퍼 프리패칭)
       │
       ▼ 수신 및 렌더링 파이프라인
[OpenLayers MapCanvas]
  ├── Base Layer: VWorld 항공/기본 지도 타일
  ├── Public WFS Layer: CCTV, 버스정류장, 병원, 약국 등 (BBOX 격자 표본)
  └── Custom Facility Layer:
        ├── geometryFunction: 필터링 조건 즉시 적용 (목록과 배지 일치)
        ├── Cluster Source: 거리 기반 핀 집약 및 카운트 배지
        └── Spidering Mechanism: 18 레벨 이상 고배율 시 원형 분산 배치
```

### 3.2 내업 처리 및 미디어 워크플로우
1. 지도 핀 클릭 → 상세 팝업 오픈 → 백엔드 `/map/qfield/facilities/{id}/media`를 통해 QFieldCloud 원격 첨부 파일(사진/음성/영상) 조회.
2. 보수 필요 시설물에 대해 "내업 작성" 탭 활성화 → 처리 상태(`IN_PROGRESS`, `DONE` 등) 및 내역 입력.
3. 조치 전/후 증빙 사진 등록:
   - 브라우저 Canvas API를 통해 최대 1600px, JPEG 품질 0.8로 자동 압축 리사이징.
   - Multipart API 호출로 전송하고 부분 실패 시 사용자 피드백 안내.

---


### 접속 기록 (2026-12-18)

사이트를 열면 로그인 확인 코드가 관리자 서버(`POST /admin/visits`)에 한 번 알립니다. 보내는 것은 사이트 이름 · 주소 경로 · 폰 여부뿐이고, 아이디와 접속한 곳의 IP 는 관리자 서버가 남기고 관리자만 봅니다. 헤더의 아이디 옆에는 "관리자" 또는 "일반계정" 이 붙습니다. 집계는 관리자 페이지의 "접속 현황" 탭에서 봅니다.

### 공지 띠 (2026-12-22)

관리자 페이지에서 올린 공지(서버 점검 안내 등)가 화면 위쪽, 헤더 바로 아래에 뜹니다. 지도 화면에서는 옆 패널과 지도 버튼을 가리지 않는 자리를 찾아 지도 위쪽 가운데에 뜹니다. 로그인 확인 코드가 관리자 서버(`GET /admin/notices/active`)에서 받아 오며, × 로 닫으면 그 브라우저에서는 다시 뜨지 않습니다(관리자가 글을 고치면 다시 뜹니다). 공지를 못 받아도 화면은 그대로입니다.

## 4. 핵심 엔지니어링 구현 상세

### 4.1 클러스터링 배지와 목록 건수의 엄격한 일치 (geometryFunction 필터링)
OpenLayers의 기본 클러스터는 소스 내 모든 피처를 집약하므로, 화면 필터를 스타일 레이어에서만 적용할 경우 클러스터 배지의 숫자와 좌측 목록의 건수가 불일치하는 문제가 발생합니다.
- `ol.source.Cluster`의 `geometryFunction` 내부에서 시설물 보수 필터 및 내업 상태 필터를 직접 평가하여, 탈락한 피처는 `null`을 반환하도록 설계.
- 필터를 통과한 피처만 클러스터링 계산에 참여하여 **배지 수치와 UI 목록 카운트의 100% 동기화**를 달성했습니다.

```javascript
function facilityClusterGeometry(feature) {
  if (!matchesFacilityRepairFilter(feature)) return null;
  if (!matchesFacilityOfficeFilter(feature)) return null;
  return feature.getGeometry();
}
```

### 4.2 초근접/동일 좌표 시설물의 가상 분산(Spidering) 알고리즘
동일 건물에 복수의 시설물이 등록된 경우 최대 배율(Zoom 18 이상)에서도 클러스터가 분리되지 않아 개별 객체 클릭이 불가능한 한계가 존재했습니다.
- 배율 18 이상에서 묶여 있는 피처 그룹을 감지하여 가상 중심점 둘레로 반경 분산(Spidering) 좌표를 동적 생성.
- 클러스터 배지를 숨기고 개별 핀으로 흩뿌려 표시함으로써 고배율 환경에서의 접근성과 조작성을 완벽히 확보했습니다.

### 4.3 Declutter 파이프라인과 레이어 렌더 순서 제어
시설물 핀이 공공데이터 아이콘에 가려지는 현상을 해결하기 위해:
- 단순 `zIndex` 조정 대신 OpenLayers의 Declutter 렌더러 동작 방식을 분석하여, 시설물 심볼 스타일을 `declutterMode: "obstacle"`로 구성.
- 시설물 핀은 화면에 무조건 렌더링되면서 인접한 공공데이터 심볼이 이를 피해 배치되도록 제어하여 현장 시설물의 시인성을 최우선 보장했습니다.

### 4.4 뷰포트 버퍼 프리패칭 (BBOX Caching)
사용자가 지도를 이동할 때마다 API를 과도하게 재호출하지 않도록:
- 현재 뷰포트 기준 가로/세로 50% 확장된 영역을 쿼리하고 응답 바운더리를 캐싱(`wfsFetchState`).
- 확장 영역 내에서의 팬(Pan) 이동 시 네트워크 요청을 건너뛰어 체감 반응 속도를 향상시켰습니다.

---

## 5. 프로젝트 디렉터리 구조

```
sj-lab-mapservice/
├── index.html                  # 단일 페이지 뷰 (지도, 소개, 저장소 · 문의)
├── css/
│   ├── layouts/main.css        # 전체 화면 레이아웃
│   ├── components/header.css   # 상단 헤더, SSO 사용자 정보, 링크
│   ├── components/layer-panel.css # 좌측 시설물 목록 및 내업 패널
│   ├── components/map-legend.css  # 지도 범례(왼쪽 아래) 스타일
│   ├── components/info-pages.css  # 소개 · 저장소 · 문의 화면 전용 반응형 레이아웃/스타일
│   └── components/intro-modal.css # 프로젝트 소개 영상 팝업 모달 스타일
├── videos/                     # 소개 영상 미디어 파일 (mp4) 저장소
└── js/
    ├── auth-gate.js            # 최상단 로드 SSO 인증 게이트 스크립트
    ├── app.js                  # 전체 모듈 라이프사이클 및 초기화 가드
    └── modules/
        ├── intro-modal.js      # 소개 영상 팝업 표시/만료(1·7·30일) 제어 모듈
        ├── ui.js               # 패널 조작, 모달, 페이지 전환 이벤트
        └── map/
            ├── map.js          # 모듈 통합 배럴 및 Window 인터페이스 브리지
            ├── map-core.js     # 지도 인스턴스, VWorld 배경지도 초기화
            ├── map-facility.js # 시설물 피처 렌더링, 클러스터링, 스파이더링
            ├── map-wfs.js      # 공공데이터 레이어 관리
            ├── map-legend.js   # 지도 범례 (시설물 항상 + 켠 레이어만)
            └── map-detail.js   # 상세 팝업, 미디어 재생, 내업 폼 연동
```

---

## 6. 로컬 실행 및 확인

별도의 빌드 과정 없이 정적 웹 서버를 통해 구동합니다. **Range 요청(206 Partial Content)을 지원하는 서버**로 띄워야 소개 영상의 재생 위치를 옮길 수 있습니다:
```bash
# 통합 스택 스크립트(권장) — Eureka·백엔드·게이트웨이까지 함께 기동
powershell -ExecutionPolicy Bypass -File C:\developer\workspace\sj-lab\scripts\local-stack.ps1 start

# 프론트만 띄울 때 (게이트웨이 CORS 허용 포트 4000)
node C:\developer\workspace\sj-lab\scripts\static-server.js . 4000
```
- 브라우저 접속: `http://localhost:4000`
- 인증 상태가 없을 경우 자동으로 `http://localhost:8100/auth/login.html`로 리다이렉트됩니다.
- `python -m http.server 4000` 도 화면은 뜨지만 **Range 요청을 지원하지 않아 동영상 위치 이동(seek)이 되지 않습니다.**
