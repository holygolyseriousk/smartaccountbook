# 가계자산관리앱 (v36 모듈화 버전)

단일 HTML(`smartview_v36.html`)을 기능별 CSS/JS 모듈과 PWA(웹앱) 기본 구조로 분리한 배포용 패키지입니다.

## 폴더 구조

```
.
├── index.html                    # 메인 HTML 마크업 + 모듈 로드
├── manifest.json                 # PWA 웹앱 매니페스트 (홈 화면 추가 / 앱 설치)
├── sw.js                         # Service Worker (Network-First + 오프라인 폴백)
├── .nojekyll                     # GitHub Pages 정적 파일 서빙용
├── icons/
│   └── icon.svg                  # 앱 아이콘
├── css/
│   ├── 01-base.css               # 테마 변수, 헤더, 하단 내비, 대시보드 카드, 공용 KPI
│   ├── 02-analysis-invest.css    # 소비분석 계층, 투자분석 차트/카드, 자산 상세 모달
│   ├── 03-input-modals.css       # 입력 탭, 폼/버튼, 지출 입력, 공용 모달, 휠 피커
│   ├── 04-modern-theme.css       # One UI/Toss 소프트 라운드 테마, 컴팩트 입력, 모바일 소비분석
│   ├── 05-settings-modals.css    # 설정 허브, 분류/계좌/백업/카드혜택/사용자/필터/실적구간/실적제외
│   └── 06-income-tax-payroll.css # 수지분석 3단 서브탭, 수입분석, 연말정산 게이지, 급여 스캔 UI
└── js/
    ├── 01-state.js               # 저장소 키, 기본 데이터, state 로드/저장, 계좌·카드 자동분류 동기화
    ├── 02-ledger-utils.js        # 증권·할부·가상임대 원장 재계산 엔진, 유틸리티, 시세 동기화
    ├── 03-dashboard.js           # 사용자 복수 필터, 대시보드 렌더링·상세 모달, 원UI 휠 날짜피커
    ├── 04-analysis.js            # 수지분석 (지출 분석 / 수입 분석 / 연말정산 진행률)
    ├── 05-invest.js              # 투자분석 (포트폴리오·3개월 추이, 자산군 카드, 상세 모달)
    ├── 06-input-expense.js       # 입력 탭 스위처, 지출 입력, 할부 휠, 카드 혜택·실적제외 자동계산
    ├── 07-input-income-payroll.js# 수입 입력, 급여명세서 입력기, Gemini API 이미지 스캔
    ├── 08-input-asset-debt.js    # 부채 입력(시작/상환/임대보증금), 자산 입력(취득/매도)
    ├── 09-input-securities.js    # 증권 거래 입력(매수/매도/입출금/배당/티커조회), 일반 입력
    ├── 10-settings-cat-acct.js   # 설정: 3단 분류 관리, 금융사·계좌·카드혜택·실적제외 관리
    ├── 11-settings-user-data.js  # 설정: 사용자 관리, 임대 전환율, Gemini API 키, 데이터 백업/복원
    └── 12-app-init.js            # 하단 내비게이션, renderAll, 초기 부팅 및 Service Worker 등록
```

## 1. 로컬 HTTP 테스트

```bash
# Python 3 내장 서버
python3 -m http.server 8000
# 브라우저에서 http://localhost:8000 접속
```

## 2. GitHub Pages 배포 (HTTPS 테스트 & 모바일 PWA 설치)

1. GitHub에 새 저장소(Repository)를 만들고 이 압축 파일 안의 파일들을 **저장소 최상위(root)**에 업로드(push)합니다.
2. 저장소의 **Settings → Pages → Build and deployment**에서 Source를 `Deploy from a branch`, Branch를 `main` / `/ (root)`로 저장합니다.
3. 1~2분 뒤 `https://<아이디>.github.io/<저장소명>/` 주소로 접속합니다.
4. 모바일 브라우저에서 접속 후 **홈 화면에 추가(iOS Safari)** 또는 **앱 설치(Android Chrome)**를 누르면 앱처럼 전체 화면으로 실행됩니다.

> **참고 (데이터 호환):** 기존 `smartview_v36.html`에서 쓰던 데이터가 있다면 `설정 → 데이터 관리`에서 설정 텍스트와 입력데이터 `.txt`를 백업한 뒤, 새 주소(GitHub Pages)에서 그대로 복원하세요. (브라우저 `localStorage`는 도메인/프로토콜별로 분리됩니다.)
>
> **보안 주의:** Gemini API 키는 브라우저 로컬에만 저장되므로 GitHub 저장소에 올라가지 않습니다. 배포된 페이지의 `설정 → API 설정`에서 직접 입력해 사용하세요.

## 3. 추후 네이티브 앱(Android/iOS) 전환 시

현재 구조 그대로 **Capacitor**로 감싸면 웹 코드를 수정하지 않고 APK / IPA로 빌드할 수 있습니다.

```bash
npm init -y
npm install @capacitor/core @capacitor/cli
npx cap init "가계자산관리앱" "com.smartview.asset" --web-dir .
```
