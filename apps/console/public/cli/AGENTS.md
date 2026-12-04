# DOSSAI 이미지 연동 — AI 개발 도구용 안내

이 문서는 Claude Code · Cursor 같은 AI 개발 도구가 읽고 그대로 따라 하라고 만든 안내입니다.
사용자가 "이 프로젝트의 이미지를 DOSSAI 와 연동해 줘" 라고 하면 아래 순서로 진행하세요.
"접근성 문제를 찾아 고쳐 줘" 라고 하면 0번(CLI 받기) 뒤 바로 6번으로 가세요 — 연동 전이어도 됩니다.

목표: 프로젝트의 이미지를 DOSSAI 에 올리고, 소스의 이미지 경로를 DOSSAI 영구 주소로 바꾸고,
페이지에 이미지 설명(alt · 4개 언어 중 페이지 언어)이 들어가게 한다.

## 지켜야 할 것

- **API 키는 환경 변수 `IMAGEMETA_API_KEY` 로만 씁니다.** 사용자에게 키를 대화에 붙여 넣으라고 하지 말고,
  키를 파일 · 커밋 · 로그에 남기지 마세요. 없으면 사용자에게 "biz.dossai.app › 연동 › API 키에서
  'CLI · AI 개발 도구' 키를 만들어 환경 변수에 넣어 달라"고 안내하고 기다리세요.
- 원본 이미지 파일은 지우거나 옮기지 않습니다. 바뀌는 것은 소스 안의 이미지 **주소**뿐입니다.
- 실제로 올리기 전에 `--dry-run` 으로 무엇이 올라갈지 먼저 보여 주세요.
- 소스를 고친 뒤에는 바뀐 내용(diff)을 사용자에게 보여 주고, 배포는 사용자가 하게 두세요.
- 결과는 stdout, 진행 상황은 stderr 에 나옵니다. 자동 처리에는 `--json` 을 붙이세요.
  종료 코드: 0 정상 · 1 실패(API 오류 · 분석 실패 · 시간 초과 · 한도) · 2 사용법 오류.

## 순서

### 0. CLI 받기 (Node 18 이상)

한 파일짜리입니다. 프로젝트 밖이나 무시되는 폴더에 두세요.

```bash
curl -fsSL https://biz.dossai.app/cli/imagemeta.mjs -o imagemeta.mjs
```
Windows PowerShell:
```powershell
Invoke-WebRequest https://biz.dossai.app/cli/imagemeta.mjs -OutFile imagemeta.mjs
```
확인용 해시: https://biz.dossai.app/cli/imagemeta.mjs.sha256 · 도움말: `node imagemeta.mjs --help`
기본 API 주소가 들어 있어 `--api-base` 는 필요 없습니다.

키가 들어 있는지 먼저 확인합니다(사용량이 나오면 정상):
```bash
node imagemeta.mjs usage
```

### 1. 이미지 찾기 · 올리기

프로젝트에서 사이트가 쓰는 이미지 폴더를 찾습니다(예: `public/images`, `static/img`, `src/assets`).

```bash
node imagemeta.mjs upload public/images --dry-run
node imagemeta.mjs upload public/images
```
- `imagemeta.json`(로컬 경로 ↔ 이미지 id 목록)이 생깁니다. **커밋하세요** — 다시 돌릴 때 같은 사진은 올리지 않습니다.
- 큰 사진은 장마다 몇 초 걸립니다. 진행 상황이 stderr 에 나옵니다.

### 2. 설명 만들기 기다리기

```bash
node imagemeta.mjs wait --timeout 900
```
워크스페이스 설정에서 AI 분석이 꺼져 있으면 설명이 만들어지지 않습니다 — 사용자에게 콘솔 › 설정에서 켜 달라고 하세요.

### 3. 소스의 이미지 주소 바꾸기

```bash
node imagemeta.mjs rewrite src --public-dir public --dry-run
node imagemeta.mjs rewrite src --public-dir public
```
`<img src="/images/a.jpg">` 같은 로컬 경로가 `https://img.dossai.app/i/<id>` 로 바뀝니다.
크기는 `?w=400` · `?w=800` · `?w=1200` 을 붙여 고를 수 있고, 형식(WebP · AVIF)은 브라우저에 맞춰 자동입니다.

### 4. 설명(alt) 넣기 — 프로젝트 종류를 먼저 보세요

`package.json` 과 설정 파일로 어떤 사이트인지 먼저 판단하고 사용자에게 알려 주세요.

| 프로젝트 | 할 일 |
|---|---|
| 빌드가 HTML 페이지를 만드는 사이트 — 정적 HTML · Nuxt `nuxi generate` · Next `output: 'export'` · Astro · Gatsby · Eleventy | **A** (결과 폴더: Nuxt `.output/public` · Next `out` · Astro `dist` · Gatsby `public`) |
| SPA — Vue 3 · React + Vite(Nuxt · Next 없이), Vue CLI · Vue 2 · Create React App | **B**(페이지 스크립트) + **A**(index.html 의 구조화 데이터). 아래 'SPA 라면' |
| 서버 렌더(SSR) — Nuxt · Next 를 서버로 돌림, PHP · JSP 같은 서버 템플릿 | **B** |
| 빌드가 없는 정적 페이지 | **B** |

**SPA 라면**: 화면을 자바스크립트로 그리므로 빌드 결과 HTML 에는 `<div id="app">` 정도만 있고 이미지가 없습니다.
그래서 A(`inject dist`)는 index.html 에 구조화 데이터만 넣고, 컴포넌트(.vue · .jsx · .tsx) 안의 이미지 alt 는 **B 가 방문자 브라우저에서** 채웁니다.
- API 에서 받아 오는 이미지(`:src="item.image"` · `src={item.image}`)도 B 가 채웁니다. 쇼핑몰의 상품 목록 · 상세는 대부분 이쪽입니다.
- 사용자에게 꼭 알려 주세요: SPA 의 alt 는 JS 가 돈 뒤에 생기므로 구글은 읽지만 JS 를 실행하지 않는 크롤러(AI 검색 다수)는 못 읽습니다.
  검색 노출이 중요하면 정적 생성(Nuxt `nuxi generate` · Vite SSG 등)이나 서버 렌더로 바꾸는 것을 **제안만** 하세요 — 구조를 바꾸는 일이라 사용자가 정합니다.
- 3번의 `rewrite` 는 .vue · .jsx · .tsx 안의 경로도 바꿉니다. SPA 여도 3번까지는 그대로 하세요.

**A. 빌드 결과에 넣기(HTML 페이지가 나오는 사이트 — 검색엔진 · AI 검색이 HTML 에서 바로 읽음)**
```bash
npm run build
node imagemeta.mjs inject dist
```
빌드 결과 HTML 의 `<img>` 에 alt 와 이미지 구조화 데이터(JSON-LD)가 들어갑니다. 빌드 명령 뒤에 붙여 두면 됩니다
(예: package.json 의 `"build": "vite build && node imagemeta.mjs inject dist"`).

**B. 페이지 스크립트 한 줄(SPA · 서버 렌더 · 빌드가 없는 정적 페이지)**
사용자가 콘솔 › 연동 › 사이트 키에서 키를 만들고 허용 출처에 사이트 주소(예: `https://www.example.co.kr`)를 넣어야 합니다.
```html
<script src="https://biz.dossai.app/js/imagemeta-0.1.0.min.js" data-key="pk_…" data-lang="ko" data-api="https://biz.dossai.app/t23/v1" data-a11y defer></script>
```
`data-a11y` 가 있으면 방문자 브라우저에서 AI 없이 접근성도 고칩니다 — 6번 CLI `a11y fix` 와 같은 기준(화면 모양 · 동작은 그대로)입니다.
꾸밈 이미지 `alt=""` · 0 보다 큰 `tabindex` → 0 · 단순한 표 `th scope` · `lang` 형식(`kr` → `ko` 포함, `<html lang>` 이 없으면 `data-lang` 값) ·
`onclick` 만 있는 div · span 을 키보드로(`tabindex="0"` · `role` · Enter/Space) · 마우스 전용 이벤트에 onfocus/onblur · 잘못 쓴 aria · role · 빈 iframe 제목 ·
추정으로 안 보이는 h1(`<title>` 글, 나중에 진짜 h1 이 그려지면 뺌) · 건너뛴 제목 단계 `aria-level` · 새 창 링크 `title` · 비밀번호 `autocomplete`.
고친 요소에 `data-a11y-fix` 가 붙습니다. 접근성 코드는 `data-a11y` 가 있을 때만 같은 곳에서 따로 받습니다(`imagemeta-0.1.0.a11y.min.js`, SRI 고정 — CSP 를 쓰면 같은 출처라 따로 열 것 없음).
(`addEventListener` 로 단 클릭은 스크립트가 알 수 없어 고치지 않습니다 — `<button>` 으로 바꾸세요.)
`data-a11y="ai"` 로 쓰면 문구도 채웁니다(빈 페이지 제목 · 이름 없거나 ×, » 같은 기호뿐인 링크 · 버튼 · iframe 제목 · 입력 레이블 · "더보기" · "자세히" 처럼 목적이 없는 링크 · 같은 글인데 목적지가 다른 링크 — 보이는 글로 시작하는 이름, 예: "더보기 공지사항" · 아이콘 그림 · 라디오 묶음 이름).
DOSSAI 가 요소마다 한 번 지어 저장하고, 다음 방문부터는 저장된 문구만 받아 씁니다(방문마다 AI 를 부르지 않음. 받은 문구는 엣지 10분 · 방문자 브라우저 6시간 기억해 방문마다 서버도 부르지 않음). 워크스페이스 AI 분석이 켜져 있어야 하고,
요소 태그 · 주변 글 300자 · 페이지 제목 · h1 · 설명을 DOSSAI 서버로 보내므로 **사용자에게 먼저 묻고** 넣으세요. 로그인한 사람 정보가 보이는 곳은
`data-a11y-skip` 을 붙인 요소로 감싸면 보내지 않습니다. 빌드가 있는 사이트라면 6번(빌드 결과 고치기)이 더 확실합니다 — 검색엔진 · 검사기도 고친 HTML 을 봅니다.

### 5. 확인 · 보고

```bash
node imagemeta.mjs list
```
이미지마다 상태와 alt 가 나옵니다. 사용자에게 다음을 알려 주세요:
올린 이미지 수 · 바뀐 파일과 바꾼 곳 · 프로젝트 종류와 alt 를 넣은 방법(A · B · A+B) · 남은 일(배포, 사이트 키).
SPA 였다면 "JS 를 실행하지 않는 크롤러는 alt 를 못 읽는다"는 점도 같이 알려 주세요.

### 6. 접근성 점검 · 수정 (WCAG 2.2)

빌드 결과 HTML 을 WCAG 2.2(+ KWCAG 2.2 추가 항목) 기준으로 점검하고, 화면 모양 · 동작을 바꾸지 않는 것만 고칩니다.
API 키가 없어도 됩니다(키가 있으면 DOSSAI 이미지의 설명으로 alt 까지 채웁니다).

```bash
npm run build
node imagemeta.mjs a11y check dist                 # 찾기만 — 파일을 쓰지 않음
node imagemeta.mjs a11y fix dist --dry-run         # 고칠 곳만 보여 줌
node imagemeta.mjs a11y fix dist                   # 고침
```
- 점검하는 것(성공 기준 24개 · 코드 59개): 대체 텍스트(img · svg · object · area) · 자막 · 대본 · 표 · 목록 · 제목 단계 · 라디오 묶음 ·
  위치 · 색으로만 하는 안내 · autocomplete · 자동 재생 소리 · onclick 만 있는 요소 · meta refresh · marquee · 링크 글 · 빈 제목 ·
  보이는 글과 이름 일치 · 요소 lang · onchange 이동 · 비밀번호 붙여넣기 막기 · aria-hidden 안 포커스 · 겹친 링크 · 버튼 · aria 속성 이름 · 값 ·
  h1 없음 · 같은 글 다른 목적지 링크 · 새 창 안내 · 같은 속성 두 번 · 중복 id(KWCAG 8.1.1).
- 고치는 것: 꾸밈 이미지 `alt=""` · DOSSAI 이미지 설명 alt · 단순한 표 `<th scope>` · 0 보다 큰 `tabindex` → 0 · `lang` 형식(`en_US` → `en-US`, 요소 lang 포함) ·
  `onclick` 만 있는 div · span(R211E01) → `tabindex="0"` · `role` · Enter(버튼은 Space 도)로 누르는 `onkeydown`. 가장 좋은 것은 `<button>` 으로 바꾸는 것이니, 소스를 고칠 수 있으면 그렇게 하라고 알려 주세요.
  그 밖에 `kr` · `korean` → `ko` · 같은 속성 두 번이면 뒤엣것 지움 · 잘못된 aria 값(`yes` → `true`) · 없는 id 참조 지움 · aria 이름 오타(`aria-lable`) ·
  빈 iframe `title="빈 프레임"` · 마우스 전용 이벤트에 onfocus/onblur · 링크 글과 같은 이미지 alt → `alt=""` · 건너뛰기 링크 대상 · 빈 th · li 묶음 `role="list"`.
- **추정으로 고치는 것(보고에 `(추정)`)**: h1 이 없으면 화면에 안 보이는 h1 에 `<title>` 글 · 건너뛴 제목 단계 `aria-level` · 역할 오타(`role="buton"`) ·
  첫 줄이 th 아닌 표 `columnheader` · 새 창 링크 `title="새 창"` · 비밀번호 `autocomplete`(칸 하나면 current-, 둘 이상이면 new-password) ·
  이메일 · 전화 칸 `autocomplete` · 목록 안 li 아닌 요소 `role="listitem"` · aria-label 앞에 보이는 글(`aria-label="장바구니, 쇼핑백"`) ·
  막기만 하는 비밀번호 `onpaste` 지움 · 모르는 요소 lang 은 글자로 짐작(안 되면 지움) · 빈 h1 `role="none"` + 안 보이는 h1.
  보이는 것은 바뀌지 않지만 짐작이므로, `--dry-run` 결과에서 `(추정)` 줄은 사용자에게 보여 주세요.
- 경고(W)는 사람이 판단할 것입니다 — 예: R133W01 "오른쪽 버튼" 같은 글, R244W01 "더보기" 링크(같은 문단에 목적이 있으면 괜찮음).
  aria-label 을 넣을 때는 **보이는 글로 시작하게** 쓰세요(예: 보이는 글 "더보기" → `aria-label="더보기 — 공지사항"`). 아니면 R253E01 이 됩니다.
- `<html lang>` 이 없으면(R311E01) 본문 글자로 짐작해 넣습니다(추정 — 한글 ko · 가나 ja · 한자 zh · 그 밖의 라틴 글자는 en, 그래서 스페인어 · 프랑스어 페이지도 en).
  **페이지 언어를 사용자에게 물어보고** `--lang es` 처럼 주는 것이 가장 정확합니다.
- **`--ai` 를 붙이면** 페이지 제목 · 빈 링크 · 버튼 이름 · 기호뿐인 이름(×, », ☰) · iframe title · 입력 레이블 · "더보기" 링크(보이는 글로 시작, 예 "더보기 공지사항") ·
  아이콘 svg · object 이름 · 라디오 묶음 이름 · 같은 글인데 목적지가 다른 링크 문구를 DOSSAI 가 지어 넣습니다
  (보고에 `(AI)`). API 키가 있어야 하고, 워크스페이스 AI 분석이 켜져 있어야 합니다. 페이지 글 일부를 DOSSAI 서버로 보내므로
  **사용자에게 먼저 묻고** 붙이세요. 먼저 `--dry-run --ai` 로 지은 문구를 보여 주고, 사용자가 괜찮다고 하면 쓰세요.
  ```bash
  node imagemeta.mjs a11y fix dist --ai --dry-run
  node imagemeta.mjs a11y fix dist --ai
  ```
- 그래도 남은 것(보고에 `손으로`)은 고치지 않고 알려 줍니다.
  빌드 결과가 아니라 **소스에서** 고치는 게 맞습니다 — 보고의 코드(예: R332E01 = 3.3.2)와 요소를 보고 소스 파일을 찾아 고친 뒤 diff 를 보여 주세요.
  내용(레이블 문구 등)을 정해야 하면 사용자에게 확인하세요.
- 보고 형식: 코드 `R{성공 기준}{E|W}{번호}` · 파일 · 줄 · 상태(고침 · 고칠 수 있음 · 손으로). `--json` 이면 `files[].issues[]`.
- CI 에서 막으려면 `--strict`(남은 오류가 있으면 종료 1). 빌드에 붙이려면 inject 뒤에: `… && node imagemeta.mjs inject dist && node imagemeta.mjs a11y fix dist`.
- **`--ai` 를 CI · 배포 빌드에 붙일 때는 캐시를 남기세요.** 지은 문구는 `.cache/imagemeta.a11y.json` 에 저장되고, 같은 요소는
  다시 묻지 않습니다. CI 는 빌드마다 새 환경이라 이 파일이 사라지면 **매 빌드마다 모든 페이지를 다시 묻습니다**(비용이 빌드 횟수만큼).
  둘 중 하나를 고르세요.
  1. **캐시 파일을 커밋**(어느 CI 든 됨, 권장): 파일에는 요소 해시와 지은 문구만 있습니다(키 · 개인 정보 없음).
     `.gitignore` 에 `.cache/` 가 있으면 그 줄을 아래 두 줄로 **바꾸세요**(`.cache/` 그대로 두고 예외만 더하면 듣지 않습니다):
     ```gitignore
     .cache/*
     !.cache/imagemeta.a11y.json
     ```
     빌드 뒤 이 파일이 바뀌었으면 사용자에게 커밋하라고 알려 주세요(새 페이지 · 바뀐 요소의 문구가 더해진 것).
  2. **CI 캐시 기능** — GitHub Actions 예:
     ```yaml
     - uses: actions/cache@v4
       with:
         path: .cache/imagemeta.a11y.json
         key: imagemeta-a11y-${{ github.sha }}
         restore-keys: imagemeta-a11y-
     ```
     캐시를 다른 곳에 두려면 `--cache-dir <폴더>`(이미지 설명 캐시도 같이 옮겨집니다).
- 한계: HTML 원문을 봅니다. 명도 대비 · 터치 영역 크기 · 포커스 표시 · JS 로 그리는 화면은 점검하지 않습니다.

## 그 밖의 명령

| 명령 | 하는 일 |
|---|---|
| `describe <경로\|id> [--set "설명"] [--lang en]` | 설명 보기 · 고치기 |
| `visibility <site\|public\|private> <경로…> --yes` | 공개 범위 바꾸기(public · private 는 --yes 필요) |
| `usage` | 이번 달 사용량 · 한도 |
| `sites list` | 사이트 키 · 허용 출처 보기(만들기는 콘솔) |
| `a11y <check\|fix> <빌드 폴더> [--lang en] [--ai] [--dry-run] [--strict]` | WCAG 2.2 접근성 점검 · 고침, --ai 는 문구까지(6번) |

문의: hello@dossai.app · 사람이 읽는 안내: https://biz.dossai.app/cli
