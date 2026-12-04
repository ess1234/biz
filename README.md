# biz

B2B(이미지 클라우드) 프런트 저장소. 서버는 `dos`(`T23_PRODUCT=biz`, Vercel `dos-biz-stage`), 엣지는 `dos/edge`.
구성 전체는 `../doc/architecture-as-is-to-be.html` — DA-2 수정(11-10): B2B 콘솔은 sai 가 아니라 이 저장소에 둔다.

| 위치 | 무엇 | 상태 |
|---|---|---|
| `apps/console` | B2B 콘솔 + 소개 사이트 — Vercel `biz-console-stage` = **https://biz.dossai.app** (B2B 소개 · 무료 진단 신청 · 콘솔 · CLI 안내) | 1~3차 완료 · 교체 배포(11-10) · 사이트 분리(11-25) |
| `apps/console/public/cli` | 고객용 CLI 한 파일 `imagemeta.mjs`(+ `.sha256`) · AI 도구용 안내 `AGENTS.md` → `biz.dossai.app/cli/…`. `packages/core/scripts/build-cli.mjs` 가 만든다(손으로 고치지 않음) | 11-27 · 12-02 |
| `apps/console/public/audit/sample.html` | 무료 진단 보고서 예시(가상 쇼핑몰 하루살림) — `dos/scripts/make_report_sample.py --ai` 가 만든다 | 12-02 |
| `packages/core` | `@imagemeta/core` — 메타 묶음 조회 · alt 주입 · JSON-LD + CLI `imagemeta`(upload · wait · rewrite · list · describe · visibility · usage · sites list · inject · a11y) | v0.1 · CLI 11-12 · 에이전트 명령 11-13 · 접근성 12-02 |
| `packages/vite` | `@imagemeta/vite` — 빌드 연동 | v0.1 |
| `packages/pagescript` | 고객 페이지 스크립트 한 줄. `node build.mjs` 가 두 파일을 `apps/console/public/js/` 로 빌드 → 콘솔이 `/js/` 로 서빙: 본 스크립트 `imagemeta-<ver>.min.js`(src/imagemeta.js, gzip 한도 6KB, `.sri.txt`)와 접근성 모듈 `imagemeta-<ver>.a11y.min.js`(src/a11y.js, gzip 한도 10KB — `data-a11y` 가 있을 때만 같은 곳에서 받음, 본 스크립트가 그 SRI 를 박아 둠) | sai/pagescript 에서 옮김 · 접근성 모듈 분리 12-04 |
| `fixtures/vite-static` | 빌드 연동 검사용 사이트 — `dos/scripts/biz_client_fixture.py` 가 채워 빌드 | |
| `fixtures/agent` | 에이전트용 명령 검사 — 고객 프로젝트 흉내 + 가짜 서버(등록 → PUT → 완료 → 분석 · 중복 · 쪽 넘김 · 409 · 429), `node check.mjs` | 34/34 (11-13) · 실서버 17/17(`dos/scripts/biz_agent_cli_scenario.py`, 11-13) |
| `fixtures/postbuild` | CLI 검사 — Next 정적 export(out/) · webpack(dist/) 결과물 흉내, `node check.mjs`(가짜 메타 서버, DB 없음) | 26/26 (11-12) |
| `fixtures/a11y` | 접근성 명령 검사 — `site/`(en_US · ko · lang 없음 페이지) + 가짜 메타 · 문구 서버, `node check.mjs`(DB 없음): 찾기 · 고치기 · dry-run · 다시 돌리기 · 뒤 inject · 서버 500 · --no-meta · --ai(묶음 · 중복 · 캐시 · 409 · 키 없음) · 기호뿐인 이름 · 12-04 1·2단계 고침(추정 포함) | 72/72 (12-04) |
| `fixtures/pagescript-a11y` | 페이지 스크립트 접근성 검사 페이지(브라우저로 열어 봄, `/apps/console/public/js/` 의 빌드 결과를 씀 — 먼저 `packages/pagescript` 빌드): `index.html`(data-a11y) · `kw.html`(12-04 1·2단계 고침, CLI 와 같은 것) · `h1e.html`(빈 h1 · `<html lang>` 짐작) · `nolang.html` · `off.html`(data-a11y 없음) · `ai.html`(data-a11y="ai") + `fake-api.mjs`(가짜 `/a11y:texts`, DB · AI 없음). launch 설정 `pagescript-a11y`(biz 루트를 5199 로 서빙) · `pagescript-a11y-api`(가짜 서버 5198) | 12-03 · 12-04 |
| `fixtures/vite-vue` | Vue 3 + Vite 빌드 연동 검사 — `node check.mjs`(가짜 메타 서버, DB 없음): .vue 정적 img · 자식 컴포넌트 · 손으로 쓴 alt · `:alt` · `:src` · 비공개 · 남의 이미지 · JSON-LD · 캐시 | 14/14 (11-12) |

## 콘솔

- 로컬: `cd apps/console` → `.env.local`(git 무시, `.env.example` 참고) → `npm run dev` (http://localhost:5174, `BIZ_API_BASE` 로 dos 지정 — 기본 127.0.0.1:8000).
- 빌드 변수: `VITE_BRAND`(제품명 자리표시자) · `VITE_SUPABASE_URL` · `VITE_SUPABASE_ANON_KEY` · `VITE_IMAGE_BASE`(이미지 호스트) · `VITE_API_BASE`(비우면 같은 오리진 `/t23/v1`) · `VITE_PAGE_SCRIPT`(기본 `imagemeta-0.1.0.min.js`). sai 의 `VITE_T23_*` 와 이름이 다르다.
- 라우트: `/` 로그인 전 B2B 소개(무료 진단 신청 양식 `#audit`) · 로그인 뒤 홈 · `/audit` 진단 수집기 안내 · `/cli` 고객 CLI 안내 · `/welcome` 첫 로그인 · `/images` · `/images/:id` · `/integrations?tab=site|build|api` · `/billing?tab=usage|invoices|plan` · `/settings` · `/admin`(운영자만 — 진단 신청 검토 · 보내기 포함) · `/admin/acc/:id`. 옛 `/me*` 는 새 주소로 리다이렉트.
- 정적 · 프록시(`vercel.json`): `/t23/v1/*` · `/d/*` · `/r/*`(진단 보고서 링크) 는 dos-biz-stage 로, 그다음 `public/` 파일, 나머지는 SPA. `VITE_REPORT_SAMPLE_URL` 은 비우면 `/audit/sample.html`.
- 검사: `npm run typecheck` (strict · 안 쓰는 이름 금지).

### 콘솔 폴더 (`apps/console/src`, 리팩토링 2단계 11-17)

```
app/        App(라우트 · 옛 주소 넘기기) · Shell(상단 바 · 메뉴 · 한도 알림 · 사람 메뉴) · lazyPage(경로별로 나눠 받기 — 조각을 못 받으면 한 번 새로 고침)
features/   auth(Login · RequireAuth) · home(Home · Welcome) · images(Images · ImageDetail) · integrations · billing · settings · admin
ui/         여러 화면이 같이 쓰는 조각 — common(PageHead · Empty · Tabs · Loading · 아이콘) · confirm(askConfirm — window.confirm 대신) · ErrorBoundary(화면 하나가 실패해도 셸은 남김) · InvoiceSheet
data/       types(응답 타입) · keys(쿼리 키 qk) · hooks(useSettings · useUsage · useSiteKeys · useRecent · useAsset) · assets(공개 범위 · 설명 상태 문구) · usage(지표 문구) · invoices(청구서 상태)
lib/        api · session · supabase · env · urls(영구 주소) · thumbs · upload · toast · format · clipboard · errors
```

규칙: 아래 층은 위 층을 import 하지 않는다(lib → data → ui → features → app). `data/types` 는 의존이 없는 잎이라 lib 도 쓴다.
화면끼리(features 사이) import 는 같은 폴더 안에서만 — 둘 이상이 쓰면 `ui/` 나 `data/` 로 올린다. 응답 타입은 `data/types`, 쿼리 키는 `qk` 로만. 여러 화면이 쓰는 조회는 `data/hooks`, 한 화면만 쓰는 조회 · 변경은 그 화면에.
- 배포(Vercel, 모노레포): 프로젝트 Root Directory = `apps/console`, 저장소 루트(`biz/`)에서 `npx vercel deploy`. `npm run build` 의 prebuild 가 `../../packages/pagescript` 를 빌드한다.

- 패키지 이름 `imagemeta` 는 자리표시자 — npm 은 `@dossai/imagemeta` 로 올릴 예정(12-02 추천, 계정 · 조직 대기). 소스에는 호스트를 박지 않는다 — 기본 주소는 고객용 한 파일을 만들 때만 넣는다(`__IMAGEMETA_API_BASE__` = `https://biz.dossai.app/t23/v1`). 그래서 소스로 돌릴 땐 `--api-base` · `IMAGEMETA_API_BASE` 가 필요하고, 내려받은 `imagemeta.mjs` 는 키만 있으면 된다.
- 고객용 CLI 다시 만들기: `node packages/core/scripts/build-cli.mjs` → `public/cli/imagemeta.mjs` · `.sha256` 이 바뀐다. 둘 다 커밋하고 콘솔을 배포해야 고객에게 간다.
- npm 11 은 install-scripts 를 막는다 → esbuild 는 `npm rebuild esbuild`.

## 빌드 뒤 주입 CLI — Vite 가 아닌 빌드(Next 정적 export · Gatsby · Astro · Angular · webpack)

```bash
IMAGEMETA_API_KEY=<읽기 API 키> npx imagemeta inject out --api-base https://<dos>/t23/v1
```

- 결과 폴더의 `.html` 만 고친다: `<img src|data-src="…/i/{id}">` 에 alt + `data-meta-rev`, `<head>` 에 ImageObject JSON-LD 1개(`data-imagemeta`). JS 번들 안의 이미지는 그대로(페이지 스크립트 · 서버 렌더 몫).
- 언어는 페이지의 `<html lang>`(ko · en · ja · zh)을 따른다 — 없으면 `--lang`. 언어마다 요청 · 캐시를 따로(`.cache/imagemeta.<lang>.json`).
- 사람이 쓴 alt 는 유지(`--force` 로만 덮음). `alt=""` 도 기본은 유지(꾸밈 이미지) — Next `<Image alt="">` 처럼 비워 둔 사이트는 `--fill-empty-alt`.
- 다시 돌려도 안전: 우리 alt 는 rev 가 바뀔 때만 다시 쓰고, JSON-LD 는 중복 없이 바꿔 쓴다.
- 메타를 못 받으면 경고만 하고 종료 0(빌드를 막지 않음). `--strict` 면 종료 1. `--dry-run` 은 쓰지 않고 바뀔 파일만.
- API 키는 환경 변수로만 받는다(`--api-key` 는 거절 — 명령줄 기록에 남지 않게).

## 접근성 진단 · 수정 — `imagemeta a11y` (WCAG 2.2, 12-02)

흐름 한눈에(12-04):

| | CLI — 빌드 때 HTML 을 고침 | 페이지 스크립트 — 방문자 브라우저에서 고침 |
|---|---|---|
| 언제 | 빌드 스크립트에 `inject` · `a11y fix` 를 넣으면 빌드마다 | 방문자가 페이지를 열 때마다 |
| 이미지 대체 텍스트 | DOSSAI 이미지(`/i/{id}`)만 분석해 둔 설명으로 alt | 같음 — 방문 때 메타 API 로 받아 alt |
| AI 없는 고침 | 1단계(답이 하나) · 2단계(추정) — 화면 모양 · 동작은 그대로 | 같은 고침을 브라우저가(서버 안 부름 · 저장 안 함), 화면이 바뀌면 다시 맞춤 |
| AI 문구 | `--ai` 일 때만, `/a11y:suggest`(저장 안 함) → `.cache/imagemeta.a11y.json` 에 남아 다음 빌드는 안 물음 | `data-a11y="ai"` 일 때, 첫 방문자 브라우저가 `/a11y:texts` 로 묻고 서버가 요소마다 한 번 지어 `a11y_texts` 에 저장 |
| 다음 사용자 | 고친 HTML 이 배포됨 | AI 를 부르지 않고 저장된 문구를 받음(엣지 10분 · 브라우저 6시간), 콘솔에서 고치면 그 문구로 |
| 누가 보나 | 모두(스크린리더 · 검색엔진 · 검사기) | 브라우저 사용자 — HTML 원문을 읽는 크롤러 · 검사기는 못 볼 수 있음 |

```bash
imagemeta a11y check dist                 # 찾기만(쓰지 않음)
imagemeta a11y fix dist --lang en --dry-run
imagemeta a11y fix dist --lang en         # 정해진 것만 고침 → 그다음 inject 를 돌려도 된다
```

- 빌드 결과 `.html` 을 parse5 로 읽는다(화면에 그린 뒤가 아님 — JS 로 그리는 화면 · 대비 · 크기 · 포커스 표시는 안 봄). 고칠 땐 원문에서 그 속성 자리만 바꿔 끼운다(나머지 서식 그대로).
- 코드는 `R{성공 기준}{E|W}{번호}`(R111E01 = 1.1.1 오류 1번). 규칙 목록 · 문구는 `packages/core/src/a11y.js` 의 `RULES`.
- 고치는 것: 꾸밈 이미지(role=presentation|none · aria-hidden) `alt=""` · DOSSAI 이미지(`/i/{id}`)는 서버 설명으로 alt(R111E01·E03·E04, 파일 이름 · "image" 같은 alt 는 R111E06 으로 바꿈) + `data-meta-rev` · 단순한 표 th `scope`(병합 셀 · headers 있으면 손으로) · 0 보다 큰 tabindex → 0 · `lang` 형식(en_US → en-US) · `<html lang>` 은 `--lang`(또는 IMAGEMETA_LANG)을 줬을 때만 — 기본 ko 로 추측해 넣지 않는다.
- 찾기만: 데이터 표 th 없음 · 빈 th · 건너뛰기 링크 대상 없음 · 모르는 role · 참조되는 id 중복 · 그리고 아래 `--ai` 항목(--ai 가 없을 때).
- 원문 규칙 추가(12-03, 성공 기준 9 → 22 · 코드 20 → 51): role=img 이름 없음 · object/embed(1.1.1) · 오디오 대본 · 비디오 자막 트랙(1.2.1 · 1.2.2, 경고) · li · ul 구조 · 제목 단계 건너뜀 · 라디오 묶음(1.3.1) · "오른쪽 버튼" 같은 글(1.3.3, 경고 · 페이지당 3개까지) · autocomplete 값(1.3.5) · 소리 자동 재생(1.4.2) · onclick 만 있는 요소 · 마우스 전용 이벤트(2.1.1) · meta refresh 0초 초과(2.2.1) · marquee · blink · 자동 재생 영상(2.2.2) · "더보기" 같은 링크 글(2.4.4, 경고) · 빈 제목(2.4.6) · 보이는 글이 aria-label 에 없음(2.5.3) · 요소 lang 형식(3.1.2 — 형식만 고침) · onchange 이동(3.2.2, 경고) · 비밀번호 붙여넣기 막기 · autocomplete=off(3.3.8) · aria-hidden 안 포커스 · 겹친 링크 · 버튼 · 없는 id 참조 · aria 속성 이름 · 값(4.1.2). 인라인 이벤트 속성만 본다(addEventListener 는 못 봄). 검사 fixtures/a11y/check.mjs "추가 규칙".
- 기호뿐인 이름(12-03): 글자 · 숫자가 없는 링크 이름(», → — R244E01 오류) · 버튼 이름(×, ☰, + — R412W03 경고, `role=button|link` 요소 · input submit · reset 값 포함). 'X' 같은 글자 하나 · aria-label 이 있으면 잡지 않음.
- `fix --ai`(2단계): 페이지 제목(R242) · 빈 링크(R244E03) · 기호뿐인 이름(R244E01 · R412W03) · 버튼 · iframe 이름(R412E01) · 입력 레이블(R332) · area alt(R111E02) 문구를 dos `POST /a11y:suggest` 가 짓는다(페이지당 묶음 40개, 페이지 제목 · h1 · 글 1,500자와 요소 태그 · 주변 글을 보냄). 넣는 자리: `<title>` 글 · iframe `title` · area `alt` · 나머지 `aria-label`. 같은 요소(코드 · 태그 · 주변 글 · 언어)는 사이트 전체에서 한 번만 묻고 `.cache/imagemeta.a11y.json` 에 둔다(내용 해시라 기한 없음). API 키(assets:write) · 워크스페이스 AI 분석 켜짐이 필요하고, 못 받으면 경고만(받은 것까지 씀). 원가는 usage `analyses_usd` — 고객용 지표 · 한도는 아직 없음(새 지표는 DB 제약 변경 필요). 실측(12-03, dos/scripts/biz_a11y_ai_scenario.py 13/13) 2쪽 · 문구 8 · 약 1.2원(페이지당 약 0.6원).
- 페이지 스크립트 `data-a11y`(12-03): 같은 auto 수정(꾸밈 이미지 `alt=""` · tabindex>0 → 0 · 단순한 표 th scope · lang 형식(html · 요소, 요소 lang 은 12-03 원문 규칙 R312E01 과 같음), lang 없으면 직접 적은 `data-lang`)을 방문자 브라우저 DOM 에 한다. 나중에 붙는 요소도 MutationObserver 로. 고친 요소에 `data-a11y-fix`. 꾸밈 이미지는 메타 alt 를 넣지 않는다. 문구(AI)는 안 함 · 원문 HTML 을 읽는 검사기 · 크롤러는 못 봄. 넣지 않으면 예전과 같음(콘솔 스니펫에는 기본으로 넣음). 검사 페이지 `fixtures/pagescript-a11y/`(브라우저로 열어 봄).
- 페이지 스크립트 `data-a11y="ai"`(12-03): 문구가 필요한 요소(빈 제목 · 이름 없거나 기호뿐인 링크 · 버튼 · iframe · 입력 레이블 · area, 12-04 부터 아이콘 svg · object · embed 는 kind `image`)를 dos `POST /a11y:texts?key=pk_…`(text/plain JSON — 사전 요청 없음)로 묻는다. 서버는 사이트 키 + 허용 출처만 받고, 요소 지문(종류 · 언어 · 시작 태그 · 기호 이름 · href, 제목은 경로 · h1)을 스스로 만들어 `a11y_texts`(biz_0010, kind `image` 는 biz_0012 — 없으면 그 묶음 저장이 통째로 실패)에서 찾고 없는 것만 한 번 짓는다 — 다음 방문은 읽기만. 주변 글은 지문에 넣지 않는다(방문마다 바뀌는 글이 AI 를 다시 부르지 않게). 보내는 것: 시작 태그(value · style · 상태 aria 뺌) · 주변 글 300자 · 경로 · 제목 · h1 · 설명(본문 전체는 안 보냄), `data-a11y-skip` 안은 요소도 주변 글도 안 보냄. 원가 상한: 워크스페이스 월 `T23_A11Y_TEXTS_MONTH`(기본 2,000개) · 요청당 40개 · IP 분당 600. 검사: `fixtures/pagescript-a11y/ai.html` + `node fake-api.mjs`(가짜 서버 5198), dos `tests/t23/test_a11y_texts.py`.
- 고침 넓힘 · 모듈 분리(12-04): CLI `fix` 는 화면 모양 · 동작을 바꾸지 않는 것은 고친다(성공 기준 24개 · 코드 59개, KWCAG 2.2 추가 항목 포함) — 1단계(답이 하나: onclick 만 있는 div · span 키보드 · kr → ko · 같은 속성 두 번 · 잘못된 aria 값 · aria 이름 오타 · 빈 iframe title · 마우스 전용 이벤트에 onfocus/onblur 등)와 2단계(추정, 보고에 `(추정)`: 안 보이는 h1 · 건너뛴 제목 단계 aria-level · 역할 오타 · 새 창 링크 title · 비밀번호 · 이메일 · 전화 autocomplete · `<html lang>` 글자로 짐작 등). `--ai` 에 "더보기" 링크(보이는 글로 시작) · 아이콘 svg · object · 라디오 묶음 이름 · 같은 글 다른 목적지 링크 추가. 페이지 스크립트는 같은 1·2단계를 `packages/pagescript/src/a11y.js`(따로 받는 모듈)에서 한다 — 화면이 바뀌면 되돌리거나 다시 맞춤(진짜 h1 이 그려지면 넣은 h1 을 뺌 · 제목 단계는 매번 다시), 없는 id 참조는 지우지 않음. 차이는 a11y.js 머리 주석 · `../doc/biz-dev-15-a11y.html`.
- 방문마다 드는 비용 줄이기(12-03): 페이지 스크립트는 ① 받은 문구를 localStorage `imagemeta.a11y` 에 6시간 ② `GET /a11y:texts?key=&o=<출처>&q=<지문 재료 JSON, 주변 글 없음>` 로 먼저 읽기 — 모두 있으면 dos 가 `public, s-maxage=600` 이라 엣지가 캐시(출처는 주소에: Vercel 엣지가 Vary: Origin 을 키로 보장 안 함) ③ `missing` 만 POST(주변 글 포함, 짓기). AI 꺼짐 · 상한(`ai_off` · `limit`)이면 1시간 묻지 않음. dos 는 못 지은 요소를 `model=skip` 행으로 7일 기억(방문마다 AI 재호출 방지, 콘솔 목록엔 안 보임), 워크스페이스 월 요청 상한 `T23_A11Y_REQUESTS_MONTH`(기본 100,000, usage `a11y_requests` — biz_0011). 검사: `fixtures/pagescript-a11y/ai.html` + `fake-api.mjs`(GET 지원).
- CI 에서 `--ai` 를 쓰면 빌드마다 새 환경이라 캐시가 사라져 매번 다시 묻는다 — 안내(AGENTS.md 6번 · /cli)는 `.cache/imagemeta.a11y.json` 커밋(권장, `.gitignore` 예외) 또는 CI 캐시(actions/cache 예)를 권한다.
- 이미지 설명을 못 받으면(주소 없음 · 서버 오류) 경고만 하고 나머지는 진행. `--no-meta` 면 요청하지 않음. 종료 0 — `--strict` 면 남은 오류가 있을 때 1.
- parse5 를 넣어 배포용 한 파일이 약 37KB → 358KB 가 됐다(압축 안 함).

## 에이전트용 명령 — 사람 없이 끝까지 (biz-dev-09 1단계, AG-1~5)

고객은 `biz.dossai.app/cli` 를 보고 AI 개발 도구에 "이 프로젝트 이미지를 DOSSAI 와 연동해 줘"라고 하면 된다 — 도구는 `/cli/AGENTS.md` 순서대로 한다. 키는 콘솔 연동 → API 키의 **"CLI · AI 개발 도구"** 묶음(assets:read · assets:write · publish).

```bash
node imagemeta.mjs …                  # 내려받은 한 파일(주소 기본값 biz.dossai.app) — 아래 imagemeta 와 같다
export IMAGEMETA_API_KEY=<콘솔 연동 → API 키>  # 소스로 돌릴 땐 IMAGEMETA_API_BASE=https://<B2B API>/t23/v1 도
imagemeta upload public/images        # → imagemeta.json(경로 → id · sha256 · status · url · rev) 커밋
imagemeta wait --timeout 600          # 모두 analyzed 일 때까지 (AI 분석이 꺼져 있으면 바로 실패)
imagemeta rewrite src --dry-run       # 바뀔 곳 확인
imagemeta rewrite src                 # /images/a.jpg · ./a.jpg · url(...) → 영구 주소
npm run build && imagemeta inject dist
```

- 같은 내용(sha256)은 다시 올리지 않는다. 파일 내용이 바뀌면 새 이미지로 올라가고 매니페스트의 id 가 바뀐다.
- `rewrite` 는 따옴표 · 템플릿 문자열 · `url()` 안의 정확한 경로만 바꾼다. `import`/`require` 줄은 그대로(경고), 비공개 이미지는 주소가 없어 그대로.
- `visibility public|private` 는 `--yes` 가 있어야 한다(공개 · 영구 주소 멈춤은 되돌리기 어려움). 사이트 키 만들기는 콘솔에서만(`sites list` 는 읽기).
- 모든 명령 `--json`(결과 stdout 한 줄 · 진행 stderr — `--json` 이어도 진행은 stderr 에 나온다, 12-02). 종료 코드 0 정상 · 1 실패(API 오류 · 분석 실패 · 시간 초과 · 한도) · 2 사용법 · 확인 필요.
- `upload` 는 장마다 "올리는 중 i/N", 서버 마무리는 4장씩 알린다. 분석은 계정당 동시 8장(서버 `T23_JOB_MAX_RUNNING`).
- 안내 그대로 실서버 검사: `dos/scripts/biz_cli_guide_scenario.py` — 배포된 `imagemeta.mjs` 를 받아 AGENTS.md 순서대로(임시 계정 · 사진 3장 · 약 25원, 끝나면 지움). 12/12(12-02).
