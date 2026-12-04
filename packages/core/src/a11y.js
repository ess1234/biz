/**
 * 접근성 진단 · 수정 (WCAG 2.2 + KWCAG 2.2 추가 항목) — 빌드 결과 HTML 을 정적으로 본다. 빌드 도구와 상관없이 결과 폴더만.
 *
 *   import { auditHtml, a11yDir } from '@imagemeta/core/a11y'
 *   const r = await a11yDir('dist', { fix: true, apiBase, apiKey })   // 결과 폴더 전체
 *   const { issues, html } = auditHtml(text, { fix: true })           // 문자열 하나
 *
 * 코드 체계는 'R{성공 기준}{E|W}{번호}' — R111E01 = 1.1.1 오류 1번.
 *
 * 고치는 것은 화면 모양 · 동작을 바꾸지 않는 것만. 세 갈래:
 *   1단계 auto | meta — 결과가 하나로 정해짐:
 *   - 꾸밈 이미지(role=presentation|none · aria-hidden)에 alt="" · 링크 안 이미지 alt 가 링크 글과 같으면 alt=""
 *   - DOSSAI 이미지(/i/{id})는 서버 설명으로 alt (+ data-meta-rev — inject 와 같은 표시라 다음 inject 가 rev 를 따라 고친다)
 *   - 단순한 표(rowspan · colspan · headers 없음)의 th 에 scope · 빈 th 는 role=cell
 *   - 0 보다 큰 tabindex → 0 · onclick 만 있는 요소에 tabindex · role · Enter/Space · 마우스 전용 이벤트에 onfocus/onblur
 *   - <html lang> — --lang 이 있으면 그 값, 없으면 본문 글자로 짐작(추정 — 한글 ko · 가나 ja · 한자 zh · 라틴 en). en_US → en-US, kr · korean → ko(KWCAG 7.1.1)
 *   - 요소 lang 이 모르는 값이면 글자로 짐작, 안 되면 지움(페이지 언어를 따름) · 허용 안 된 aria 값은 지움(브라우저도 무시)
 *   - 같은 속성 두 번(KWCAG 8.1.1) 뒤엣것 지움 · 잘못된 aria 값 · 없는 id 참조 · aria 이름 오타(거리 2 이하 · 하나뿐) · 빈 iframe title
 *   - 건너뛰기 링크 대상이 없으면 main · h1 의 id 로
 *   2단계 guess — 추측이지만 보이는 것은 그대로(결과에 source: 'guess', 출력에 "(추정)"):
 *   - h1 없음 → 화면에 안 보이는 h1 에 <title> 글 · 건너뛴 제목 단계 aria-level · 역할 오타 · 첫 줄 th 없는 표 columnheader
 *   - 새 창 링크 title · 비밀번호 autocomplete(칸 하나면 current-, 둘 이상이면 new-password)
 *   - 12-04 검토 뒤: 빈 h1 도 role=none(→ 안 보이는 h1) · 목록 안 li 아닌 요소 role=listitem · 이메일 · 전화 autocomplete ·
 *     aria-label 앞에 보이는 글(2.5.3) · 막기만 하는 비밀번호 onpaste 지움
 * 문구를 정해야 하는 것(ai: true — 페이지 제목 · 링크 · 버튼 · iframe 이름 · 입력 레이블 · area alt)은 ai 옵션(--ai)일 때만
 *   서버(POST /a11y:suggest)가 지은 글로 채운다: 제목은 <title> 글, iframe 은 title, area 는 alt, 나머지는 aria-label.
 *   같은 요소(태그 · 주변 글 · 언어가 같음)는 사이트 전체에서 한 번만 묻고 .cache/imagemeta.a11y.json 에 둔다.
 * 그 밖(명도 대비 · 표 구조 …)은 찾기만 한다 — CSS · JS 몫이거나 구조를 바꿔야 해서.
 *
 * 한계: 화면에 그린 뒤가 아니라 HTML 원문이다. JS 로 그리는 화면 · 계산된 스타일(대비 · 크기 · 포커스 표시)은 보지 않는다.
 * 고칠 때는 원문에서 바꿀 자리만 바꿔 끼운다(나머지 서식 그대로). 다시 돌려도 같은 결과(고친 것은 다시 문제로 잡히지 않는다).
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { parse } from 'parse5';

import { api } from './agent.js';
import { createClient, extractIds } from './index.js';
import { htmlLang, walkHtml } from './inject.js';

// ── 규칙 목록 ─────────────────────────────────────────────────────────────
// fix: auto = 늘 고칠 수 있음 · meta = DOSSAI 이미지 설명이 있을 때만 · guess = 추정(보이는 것은 안 바꿈) · manual = 사람(또는 ai: true 면 AI)이 정해야 함
export const RULES = {
  R111E01: { sc: '1.1.1', level: 'A', severity: 'error', fix: 'meta', title: '이미지에 alt 속성이 없음', suggestion: '내용을 전하는 이미지는 그 내용을, 꾸밈 이미지는 alt="" 를 넣으세요.' },
  R111E02: { ai: true, sc: '1.1.1', level: 'A', severity: 'error', fix: 'manual', title: '이미지 맵 area 에 대체 텍스트가 없음', suggestion: '<area> 에 링크 목적을 alt 로 넣으세요.' },
  R111E03: { sc: '1.1.1', level: 'A', severity: 'error', fix: 'meta', title: 'input[type=image] 에 대체 텍스트가 없음', suggestion: '버튼 동작(예: "검색")을 alt 로 넣으세요.' },
  R111E04: { sc: '1.1.1', level: 'A', severity: 'error', fix: 'meta', title: '링크 · 버튼 안 이미지에 대체 텍스트가 없어 이름이 비어 있음', suggestion: '이미지 alt 에 링크 목적(이동할 곳)을 넣으세요.' },
  R111E06: { sc: '1.1.1', level: 'A', severity: 'error', fix: 'meta', title: '대체 텍스트가 파일 이름이거나 의미 없는 단어임', suggestion: '"이미지" · "photo" · 파일 이름 대신 이미지가 전하는 내용을 쓰세요.' },
  R131E05: { sc: '1.3.1', level: 'A', severity: 'error', fix: 'guess', title: '데이터 표에 th 셀이 없음', suggestion: '머리글 셀을 <th> 로 만들거나, 배치용 표라면 role="presentation" 을 넣으세요.' },
  R131E06: { sc: '1.3.1', level: 'A', severity: 'error', fix: 'auto', title: 'th 에 scope 가 없음', suggestion: '열 머리글은 scope="col", 행 머리글은 scope="row".' },
  R131E07: { sc: '1.3.1', level: 'A', severity: 'error', fix: 'auto', title: 'th 의 scope 값이 올바르지 않음', suggestion: 'scope 는 col · row · colgroup · rowgroup 중 하나.' },
  R131E08: { sc: '1.3.1', level: 'A', severity: 'error', fix: 'auto', title: 'th 가 비어 있음', suggestion: '머리글 셀에 그 열 · 행을 설명하는 글을 넣으세요.' },
  R241E02: { sc: '2.4.1', level: 'A', severity: 'error', fix: 'auto', title: '건너뛰기 링크의 대상이 없음', suggestion: 'href="#main" 이라면 본문 요소에 id="main" 을 넣으세요.' },
  R242E01: { ai: true, sc: '2.4.2', level: 'A', severity: 'error', fix: 'manual', title: '페이지에 <title> 이 없음', suggestion: '<head> 에 페이지 내용을 알려 주는 <title> 을 넣으세요.' },
  R242E02: { ai: true, sc: '2.4.2', level: 'A', severity: 'error', fix: 'manual', title: '<title> 이 비어 있음', suggestion: '<title> 에 페이지 이름을 넣으세요.' },
  R243E02: { sc: '2.4.3', level: 'A', severity: 'error', fix: 'auto', title: '0 보다 큰 tabindex 로 포커스 순서가 바뀜', suggestion: 'tabindex="0" 으로 두고 순서는 문서 순서로 맞추세요.' },
  R244E01: { ai: true, sc: '2.4.4', level: 'A', severity: 'error', fix: 'manual', title: '링크 이름이 기호뿐임(», →, … 등)', suggestion: '기호는 "오른쪽 화살표"처럼 읽혀 목적을 알 수 없습니다. aria-label 로 이동할 곳을 알려 주세요.' },
  R244E03: { ai: true, sc: '2.4.4', level: 'A', severity: 'error', fix: 'manual', title: '링크에 읽을 수 있는 이름이 없음', suggestion: '링크 안에 글을 넣거나 aria-label 로 목적을 알려 주세요.' },
  R311E01: { sc: '3.1.1', level: 'A', severity: 'error', fix: 'auto', title: '<html> 에 lang 이 없음', suggestion: '<html lang="en"> 처럼 페이지 주 언어를 넣으세요(--lang 으로 주면 고칩니다).' },
  R311E02: { sc: '3.1.1', level: 'A', severity: 'error', fix: 'auto', title: 'lang 값이 올바른 언어 코드가 아님', suggestion: 'BCP 47 형식(en · ko · en-US · zh-Hant)으로 쓰세요.' },
  R332E01: { ai: true, sc: '3.3.2', level: 'A', severity: 'error', fix: 'manual', title: '입력 필드에 레이블이 없음', suggestion: '<label for> 로 잇거나 aria-label 을 넣으세요.' },
  R332W01: { ai: true, sc: '3.3.2', level: 'A', severity: 'warning', fix: 'manual', title: '입력 필드 이름이 placeholder 뿐임', suggestion: 'placeholder 는 입력하면 사라집니다. 보이는 <label> 을 함께 두세요.' },
  R412E01: { ai: true, sc: '4.1.2', level: 'A', severity: 'error', fix: 'manual', title: '버튼 · iframe 에 접근 가능한 이름이 없음', suggestion: '버튼은 글이나 aria-label, iframe 은 title 을 넣으세요.' },
  R412E02: { sc: '4.1.2', level: 'A', severity: 'error', fix: 'auto', title: 'role 값이 ARIA 역할이 아님', suggestion: 'WAI-ARIA 역할 이름으로 고치세요(브라우저는 모르는 역할을 무시합니다).' },
  R412W03: { ai: true, sc: '4.1.2', level: 'A', severity: 'warning', fix: 'manual', title: '버튼 이름이 기호뿐임(×, ☰, + 등)', suggestion: '"×" 는 "곱하기"처럼 읽힙니다. aria-label="닫기" 처럼 동작을 알려 주세요.' },
  R412W02: { sc: '4.1.2', level: 'A', severity: 'warning', fix: 'manual', title: '레이블 · ARIA 가 참조하는 id 가 중복됨', suggestion: 'id 를 하나만 쓰세요 — 중복이면 첫 번째 요소만 이름으로 쓰입니다.' },
  // ── 12-03 추가: HTML 원문만으로 판정되는 것 ──
  R111E07: { ai: true, sc: '1.1.1', level: 'A', severity: 'error', fix: 'manual', title: 'role="img" 인 svg · 요소에 이름이 없음', suggestion: 'aria-label 이나 <title> 로 그림이 전하는 내용을 넣으세요. 꾸밈이면 aria-hidden="true".' },
  R111E08: { ai: true, sc: '1.1.1', level: 'A', severity: 'error', fix: 'manual', title: 'object · embed 에 대체 텍스트가 없음', suggestion: 'object 안에 대체 글을 넣거나 aria-label · title 로 내용을 알려 주세요.' },
  R121W01: { sc: '1.2.1', level: 'A', severity: 'warning', fix: 'manual', title: '오디오에 대본이 있는지 확인 필요', suggestion: '말 · 소리 내용을 글로 옮긴 대본을 같은 페이지나 링크로 주세요.' },
  R122W01: { sc: '1.2.2', level: 'A', severity: 'warning', fix: 'manual', title: '비디오에 자막 트랙이 없음', suggestion: '<track kind="captions"> 를 넣거나, 소리가 없는 영상인지 확인하세요.' },
  R131E01: { sc: '1.3.1', level: 'A', severity: 'error', fix: 'auto', title: 'li 가 ul · ol 밖에 있음', suggestion: '목록 항목은 <ul> · <ol> 안에 두세요(아니면 목록으로 읽히지 않습니다).' },
  R131E02: { sc: '1.3.1', level: 'A', severity: 'error', fix: 'guess', title: 'ul · ol 바로 아래에 li 가 아닌 요소가 있음', suggestion: '목록 바로 아래에는 <li> 만 두고, 다른 요소는 <li> 안에 넣으세요.' },
  R131W01: { sc: '1.3.1', level: 'A', severity: 'warning', fix: 'guess', title: '제목 단계를 건너뜀(h2 → h4 등)', suggestion: '제목은 한 단계씩 내려가게 두세요 — 스크린리더 사용자는 제목 단계로 구조를 파악합니다.' },
  R131W02: { ai: true, sc: '1.3.1', level: 'A', severity: 'warning', fix: 'manual', title: '라디오 버튼 묶음에 그룹 이름이 없음', suggestion: '<fieldset> + <legend> 로 묶거나 role="radiogroup" 과 aria-label 을 넣으세요.' },
  R133W01: { sc: '1.3.3', level: 'A', severity: 'warning', fix: 'manual', title: '위치 · 색 · 모양으로만 안내하는 글', suggestion: '"오른쪽 빨간 버튼" 대신 버튼 이름을 함께 쓰세요.' },
  R135E01: { sc: '1.3.5', level: 'AA', severity: 'error', fix: 'auto', title: 'autocomplete 값이 올바르지 않음', suggestion: 'email · tel · given-name 처럼 HTML 표준 값을 쓰세요(브라우저 · 보조 기술이 입력 목적을 압니다).' },
  R135W01: { sc: '1.3.5', level: 'AA', severity: 'warning', fix: 'guess', title: '이메일 · 전화 입력에 autocomplete 가 없음', suggestion: '본인 정보를 받는 칸이면 autocomplete="email" · "tel" 을 넣으세요.' },
  R142E01: { sc: '1.4.2', level: 'A', severity: 'error', fix: 'manual', title: '소리가 자동 재생되는데 멈출 수단이 없음', suggestion: 'autoplay 를 빼거나 muted · controls 를 넣으세요(3초 넘게 소리가 나면 해당).' },
  R211E01: { sc: '2.1.1', level: 'A', severity: 'error', fix: 'auto', title: '키보드로 갈 수 없는 요소에 onclick', suggestion: '<button> · <a href> 로 바꾸는 것이 가장 좋습니다. 고치기는 tabindex="0" · role · Enter(버튼은 Space 도)로 누르는 onkeydown 을 넣습니다.' },
  R211W01: { sc: '2.1.1', level: 'A', severity: 'warning', fix: 'auto', title: '마우스 이벤트만 있음(키보드 대응 없음)', suggestion: 'onmouseover 에는 onfocus, onmousedown 에는 onkeydown 처럼 키보드로도 같은 동작을 주세요.' },
  R221E01: { sc: '2.2.1', level: 'A', severity: 'error', fix: 'manual', title: 'meta refresh 로 시간이 지나면 새로 고침 · 이동', suggestion: '자동 이동은 서버 리디렉션(0초)으로, 새로 고침은 사용자가 고르게 하세요.' },
  R222E01: { sc: '2.2.2', level: 'A', severity: 'error', fix: 'manual', title: '<marquee> — 움직이는 글을 멈출 수 없음', suggestion: '움직이지 않는 글로 바꾸거나 멈춤 버튼이 있는 방식으로 바꾸세요.' },
  R222E02: { sc: '2.2.2', level: 'A', severity: 'error', fix: 'manual', title: '<blink> — 깜빡이는 글', suggestion: '깜빡임을 없애세요.' },
  R222W01: { sc: '2.2.2', level: 'A', severity: 'warning', fix: 'manual', title: '자동 재생 영상에 멈춤 수단이 없음', suggestion: '5초 넘게 움직이면 멈출 수 있어야 합니다. controls 나 멈춤 버튼을 넣으세요.' },
  R244W01: { sc: '2.4.4', level: 'A', severity: 'warning', fix: 'manual', title: '링크 글이 "더보기" · "여기" 처럼 목적을 알 수 없음', suggestion: '"공지 더보기" 처럼 목적을 넣거나, 같은 문단 · 목록에 목적이 있는지 확인하세요(aria-label 을 쓰면 보이는 글을 앞에 포함).' },
  R246E01: { sc: '2.4.6', level: 'AA', severity: 'error', fix: 'auto', title: '제목(h1~h6)이 비어 있음', suggestion: '제목에 글을 넣거나, 제목이 아니면 h 태그를 빼세요.' },
  R253E01: { sc: '2.5.3', level: 'A', severity: 'error', fix: 'guess', title: '보이는 글이 접근 가능한 이름에 없음', suggestion: 'aria-label 은 보이는 글로 시작하게 쓰세요 — 음성 입력은 보이는 글로 누릅니다.' },
  R312E01: { sc: '3.1.2', level: 'AA', severity: 'error', fix: 'auto', title: '요소의 lang 값이 올바른 언어 코드가 아님', suggestion: 'BCP 47 형식(en · ko · ja · zh-Hant)으로 쓰세요.' },
  R322W01: { sc: '3.2.2', level: 'A', severity: 'warning', fix: 'manual', title: '값을 고르기만 해도 페이지가 바뀔 수 있음(onchange)', suggestion: '고른 뒤 버튼을 눌러 이동하게 하거나, 바뀐다는 것을 미리 알려 주세요.' },
  R338E01: { sc: '3.3.8', level: 'AA', severity: 'error', fix: 'guess', title: '비밀번호 칸에 붙여넣기를 막음', suggestion: '비밀번호 관리 도구 · 붙여넣기를 막지 마세요.' },
  R338W01: { sc: '3.3.8', level: 'AA', severity: 'warning', fix: 'guess', title: '비밀번호 칸 autocomplete 가 off 이거나 없음', suggestion: 'current-password · new-password 로 두어 비밀번호 관리 도구가 채우게 하세요(KWCAG 7.3.3). 고치기는 같은 서식의 비밀번호 칸이 하나면 current-password, 둘 이상이면 new-password 로 짐작합니다.' },
  R412E03: { sc: '4.1.2', level: 'A', severity: 'error', fix: 'manual', title: 'aria-hidden 안에 포커스 가는 요소가 있음', suggestion: '숨긴 곳의 링크 · 버튼은 tabindex="-1" · inert 로 포커스도 막거나 aria-hidden 을 빼세요.' },
  R412E04: { sc: '4.1.2', level: 'A', severity: 'error', fix: 'auto', title: '링크 · 버튼 안에 링크 · 버튼이 있음', suggestion: '누를 수 있는 요소는 겹치지 않게 나란히 두세요.' },
  R412E05: { sc: '4.1.2', level: 'A', severity: 'error', fix: 'auto', title: 'aria-labelledby · describedby 가 없는 id 를 가리킴', suggestion: '가리키는 id 를 가진 요소를 두거나 속성을 고치세요.' },
  R412E06: { sc: '4.1.2', level: 'A', severity: 'error', fix: 'auto', title: '없는 aria-* 속성(오타 등)', suggestion: 'aria-label · aria-labelledby 처럼 WAI-ARIA 속성 이름을 쓰세요.' },
  R412E07: { sc: '4.1.2', level: 'A', severity: 'error', fix: 'auto', title: 'aria-* 값이 허용된 값이 아님', suggestion: '예: aria-hidden · aria-expanded 는 true · false.' },
  // 12-04 추가 — KWCAG 2.2(KS X OT0003) · 사내 가이드 체크리스트에서. guess = 화면 · 동작은 그대로지만 짐작이 든 고침(보고에 (추정))
  R111W01: { sc: '1.1.1', level: 'A', severity: 'warning', fix: 'auto', title: '링크 안 이미지 alt 가 같은 링크의 글과 겹침', suggestion: '이미지와 글이 한 링크면 이미지는 alt="" 로 — 같은 말을 두 번 읽지 않게(KWCAG 6.4.3).' },
  R246W01: { sc: '2.4.6', level: 'AA', severity: 'warning', fix: 'guess', title: '페이지에 h1 이 없음', suggestion: '본문 맨 앞에 페이지 주제를 h1 로 두세요(KWCAG 6.4.2). 고치기는 화면에 보이지 않는 h1 에 페이지 제목을 넣습니다.' },
  R244W02: { ai: true, sc: '2.4.4', level: 'A', severity: 'warning', fix: 'manual', title: '같은 글의 링크가 서로 다른 곳으로 감', suggestion: '링크마다 목적이 드러나게 쓰세요(KWCAG 6.4.3 — 목록의 링크가 모두 같은 글이 되지 않게). --ai 는 보이는 글로 시작하는 이름을 넣습니다.' },
  R325W01: { sc: '3.2.5', level: 'AAA', severity: 'warning', fix: 'guess', title: '새 창으로 열리는 링크에 안내가 없음', suggestion: 'target="_blank" 링크에 "새 창" 안내를 넣으세요(KWCAG 7.2.1). 고치기는 title="새 창" 을 넣습니다.' },
  R411E01: { sc: '4.1.1', level: 'A', severity: 'error', fix: 'auto', title: '한 요소에 같은 속성을 두 번 씀', suggestion: '속성은 한 번만 — 브라우저는 앞의 것만 씁니다(KWCAG 8.1.1). 고치기는 뒤의 것을 지웁니다.' },
  R411E02: { sc: '4.1.1', level: 'A', severity: 'error', fix: 'manual', title: 'id 가 중복됨', suggestion: '한 문서에서 id 는 하나만(KWCAG 8.1.1). CSS · 스크립트가 쓰는 id 일 수 있어 고치지 않습니다.' },
};

const ARIA_ROLES = new Set(('alert alertdialog application article banner blockquote button caption cell checkbox code columnheader combobox comment complementary '
  + 'contentinfo definition deletion dialog directory document emphasis feed figure form generic grid gridcell group heading image img insertion link list '
  + 'listbox listitem log main mark marquee math menu menubar menuitem menuitemcheckbox menuitemradio meter navigation none note option paragraph presentation '
  + 'progressbar radio radiogroup region row rowgroup rowheader scrollbar search searchbox separator slider spinbutton status strong subscript suggestion '
  + 'superscript switch tab table tablist tabpanel term textbox time timer toolbar tooltip tree treegrid treeitem').split(' '));
const isRole = (t) => ARIA_ROLES.has(t) || /^doc-[a-z]+$/.test(t) || /^graphics-(document|object|symbol)$/.test(t);

const BAD_ALT = /^(image|img|photo|picture|pic|graphic|icon|banner|이미지|사진|그림|아이콘|배너|画像|写真|图片|圖片)(\s*\d+)?$/i;
const FILE_ALT = /^[\w\-. ()]+\.(jpe?g|png|gif|webp|avif|svg|bmp|tiff?|heic)$|^(img|dsc|dscn|image|photo|screenshot)[_\- ]?\d{2,}/i;
/** 글자 · 숫자가 하나도 없는 이름(×, », ☰, →, +, …, 이모지) — 스크린리더가 기호 이름을 읽어 목적을 알 수 없다. 'X' 같은 글자 하나는 잡지 않는다 */
const symbolOnly = (s) => Boolean(s) && !/[\p{L}\p{N}]/u.test(s);
const SKIP_TEXT = /skip|본문|건너뛰|바로\s*가기|main content|メイン|本文|跳到|跳至|saltar|bỏ qua/i;
const HIDDEN_TAGS = new Set(['script', 'style', 'template', 'noscript', 'head']);
const NO_LABEL_INPUT = new Set(['hidden', 'submit', 'reset', 'button', 'image']);
const ARIA_ATTRS = new Set(('activedescendant atomic autocomplete braillelabel brailleroledescription busy checked colcount colindex colindextext colspan controls current '
  + 'describedby description details disabled dropeffect errormessage expanded flowto grabbed haspopup hidden invalid keyshortcuts label labelledby level live modal '
  + 'multiline multiselectable orientation owns placeholder posinset pressed readonly relevant required roledescription rowcount rowindex rowindextext rowspan selected '
  + 'setsize sort valuemax valuemin valuenow valuetext').split(' ').map((x) => 'aria-' + x));
const TF = ['true', 'false'], TFU = ['true', 'false', 'undefined'], TFM = ['true', 'false', 'mixed', 'undefined'];
const ARIA_ENUM = {
  'aria-hidden': TFU, 'aria-expanded': TFU, 'aria-selected': TFU, 'aria-grabbed': TFU, 'aria-pressed': TFM, 'aria-checked': TFM,
  'aria-disabled': TF, 'aria-readonly': TF, 'aria-required': TF, 'aria-multiline': TF, 'aria-multiselectable': TF, 'aria-modal': TF, 'aria-atomic': TF, 'aria-busy': TF,
  'aria-haspopup': ['false', 'true', 'menu', 'listbox', 'tree', 'grid', 'dialog'], 'aria-current': ['page', 'step', 'location', 'date', 'time', 'true', 'false'],
  'aria-live': ['off', 'polite', 'assertive'], 'aria-invalid': ['grammar', 'false', 'spelling', 'true'], 'aria-autocomplete': ['inline', 'list', 'both', 'none'],
  'aria-orientation': ['horizontal', 'vertical', 'undefined'], 'aria-sort': ['ascending', 'descending', 'none', 'other'],
};
// HTML autocomplete 값(자동 채우기 필드 이름). 앞에 section-* · shipping|billing, 연락처 앞에 home|work|mobile|fax|pager, 끝에 webauthn
const AC_FIELDS = new Set(('name honorific-prefix given-name additional-name family-name honorific-suffix nickname username new-password current-password one-time-code '
  + 'organization-title organization street-address address-line1 address-line2 address-line3 address-level4 address-level3 address-level2 address-level1 country '
  + 'country-name postal-code cc-name cc-given-name cc-additional-name cc-family-name cc-number cc-exp cc-exp-month cc-exp-year cc-csc cc-type transaction-currency '
  + 'transaction-amount language bday bday-day bday-month bday-year sex url photo').split(' '));
const AC_CONTACT = new Set('tel tel-country-code tel-national tel-area-code tel-local tel-local-prefix tel-local-suffix tel-extension email impp'.split(' '));
function validAutocomplete(v) {
  const t = norm(v).toLowerCase().split(' ').filter(Boolean);
  if (!t.length) return true;
  if (t.length === 1 && (t[0] === 'on' || t[0] === 'off')) return true;
  let i = 0;
  if (t[i] && t[i].startsWith('section-')) i++;
  if (t[i] === 'shipping' || t[i] === 'billing') i++;
  if (['home', 'work', 'mobile', 'fax', 'pager'].includes(t[i])) { i++; if (!AC_CONTACT.has(t[i])) return false; i++; }
  else if (AC_FIELDS.has(t[i]) || AC_CONTACT.has(t[i])) i++;
  else return false;
  if (t[i] === 'webauthn') i++;
  return i === t.length;
}
// 네이티브로 포커스가 가는 요소(tabindex 없이)
const focusable = (el) => {
  const t = el.tagName;
  if (has(el, 'disabled') && ['button', 'input', 'select', 'textarea'].includes(t)) return false;
  if ((t === 'a' || t === 'area') && has(el, 'href')) return true;
  if (t === 'input') return (attr(el, 'type') || '').toLowerCase() !== 'hidden';
  if (['button', 'select', 'textarea', 'summary', 'iframe'].includes(t)) return true;
  if ((t === 'audio' || t === 'video') && has(el, 'controls')) return true;
  const ce = attr(el, 'contenteditable');
  return ce !== undefined && ce.toLowerCase() !== 'false';
};
const tabbable = (el) => { const ti = attr(el, 'tabindex'); if (ti !== undefined && /^\s*-?\d+\s*$/.test(ti)) return Number(ti) >= 0; return focusable(el); };
const isInteractive = (el) => (el.tagName === 'a' && has(el, 'href')) || el.tagName === 'button'
  || (el.tagName === 'input' && (attr(el, 'type') || '').toLowerCase() !== 'hidden') || ['select', 'textarea'].includes(el.tagName);
// 목적을 알 수 없는 링크 글(소문자 · 문장 부호 뺀 뒤 그대로 같을 때만)
const GENERIC_LINK = new Set(['더보기', '더 보기', '자세히', '자세히 보기', '자세히보기', '여기', '여기를 클릭', '여기를 클릭하세요', '클릭', '클릭하세요', '링크',
  'click here', 'here', 'click', 'read more', 'more', 'learn more', 'details', 'more info', 'link', 'continue reading',
  'こちら', 'ここ', '詳細', '詳しく', 'もっと見る', '更多', '点击这里', '點擊這裡', '詳情', '详情', 'ver más', 'leer más', 'aquí', 'xem thêm', 'tại đây']);
const plain = (s) => norm(String(s || '').toLowerCase().replace(/[\p{P}\p{S}]/gu, ' '));
// 위치 · 색 · 모양만으로 가리키는 글 — 오탐을 줄이려고 "…버튼 · 아이콘 · 메뉴" 같은 대상과 붙은 것만
const SENSORY = [
  /(오른쪽|왼쪽|위쪽|아래쪽|상단|하단|우측|좌측|빨간|빨간색|초록색|파란|파란색|노란|노란색|둥근|동그란|네모난|네모)\s*(의\s*)?(버튼|아이콘|메뉴|링크|단추|화살표|표시)/,
  /\b(click|press|tap|select|use)\s+(the\s+)?(red|green|blue|yellow|round|square|circular)\s+(button|icon|link|arrow)/i,
  /\b(button|icon|link|menu)\s+(on|at|in)\s+the\s+(left|right|top|bottom)\b/i,
];

// ── 트리 도우미 ───────────────────────────────────────────────────────────
const attr = (el, name) => { const a = el.attrs && el.attrs.find((x) => x.name === name); return a ? a.value : undefined; };
const has = (el, name) => attr(el, name) !== undefined;
const isEl = (n) => n && n.tagName !== undefined;
const kids = (el) => (el.childNodes || []).filter(isEl);
const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();

function* walk(node, hidden = false) {
  for (const n of node.childNodes || []) {
    if (!isEl(n)) continue;
    const h = hidden || has(n, 'hidden') || attr(n, 'aria-hidden') === 'true';
    yield [n, h];
    if (n.tagName !== 'template') yield* walk(n, h);
  }
}
const closest = (el, pred) => { for (let p = el.parentNode; p && isEl(p); p = p.parentNode) if (pred(p)) return p; return null; };

/** 요소 안의 읽히는 글 — 글 · img alt · aria-label 을 모은다(aria-hidden · hidden · script 는 뺀다). 단순화한 accname */
function textOf(node, ctx, skip) {
  let s = '';
  for (const n of node.childNodes || []) {
    if (n === skip) continue;
    if (n.nodeName === '#text') { s += ' ' + n.value; continue; }
    if (!isEl(n) || HIDDEN_TAGS.has(n.tagName) || has(n, 'hidden') || attr(n, 'aria-hidden') === 'true') continue;
    const label = norm(attr(n, 'aria-label'));
    if (label) { s += ' ' + label; continue; }
    if (n.tagName === 'img' || (n.tagName === 'input' && attr(n, 'type') === 'image')) { s += ' ' + (attr(n, 'alt') || ''); continue; }
    if (n.tagName === 'svg') { const t = kids(n).find((k) => k.tagName === 'title'); s += ' ' + (t ? textOf(t, ctx) : ''); continue; }
    s += ' ' + textOf(n, ctx, skip);
  }
  return norm(s);
}
function labelledBy(el, ctx) {
  const ids = norm(attr(el, 'aria-labelledby')).split(' ').filter(Boolean);
  return norm(ids.map((id) => { const t = ctx.ids.get(id); return t ? textOf(t[0], ctx) || norm(attr(t[0], 'aria-label')) : ''; }).join(' '));
}
/** 링크 · 버튼 이름 */
function nameOf(el, ctx) {
  return labelledBy(el, ctx) || norm(attr(el, 'aria-label')) || textOf(el, ctx) || norm(attr(el, 'title'));
}
/** 입력 필드 이름 — { name, placeholderOnly } */
function controlName(el, ctx) {
  const id = attr(el, 'id');
  const viaFor = id && ctx.labelsFor.get(id);
  const wrap = closest(el, (p) => p.tagName === 'label');
  const name = labelledBy(el, ctx) || norm(attr(el, 'aria-label')) || (viaFor ? viaFor.map((l) => textOf(l, ctx, el)).join(' ').trim() : '')
    || (wrap ? textOf(wrap, ctx, el) : '') || norm(attr(el, 'title'));
  return { name, placeholderOnly: !name && Boolean(norm(attr(el, 'placeholder'))) };
}

// ── 고치기(원문 자리 바꿔 끼우기) ──────────────────────────────────────────
const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
function setAttrEdit(src, el, name, value) {
  const loc = el.sourceCodeLocation;
  if (!loc) return null;
  const a = loc.attrs && loc.attrs[name];
  if (a) return { start: a.startOffset, end: a.endOffset, text: `${name}="${esc(value)}"` };
  const tag = loc.startTag || loc;
  let pos = tag.endOffset - 1;                              // '>' 앞
  if (src[pos - 1] === '/') pos -= 1;                       // '/>' 면 '/' 앞
  const lead = /\s/.test(src[pos - 1]) ? '' : ' ';
  const trail = src[pos] === '/' ? ' ' : '';
  return { start: pos, end: pos, text: `${lead}${name}="${esc(value)}"${trail}` };
}
/** 속성 지우기 — 앞의 공백까지 */
function removeAttrEdit(src, el, name) {
  const loc = el.sourceCodeLocation;
  const a = loc && loc.attrs && loc.attrs[name];
  if (!a) return null;
  let start = a.startOffset;
  while (start > 0 && /[ \t\r\n]/.test(src[start - 1])) start--;
  return { start, end: a.endOffset, text: '' };
}
/** 속성 이름 바꾸기(값 그대로) — aria-lable → aria-label */
function renameAttrEdit(src, el, from, to) {
  const loc = el.sourceCodeLocation;
  const a = loc && loc.attrs && loc.attrs[from];
  return a ? { start: a.startOffset, end: a.endOffset, text: `${to}="${esc(attr(el, from) ?? '')}"` } : null;
}
/** 시작 태그 원문에서 두 번째부터 나온 같은 이름 속성의 자리(parse5 는 첫 것만 남긴다) */
function duplicateAttrs(src, el) {
  const loc = el.sourceCodeLocation;
  const tag = loc && (loc.startTag || loc);
  if (!tag) return [];
  const raw = src.slice(tag.startOffset, tag.endOffset);
  const re = /\s([^\s"'>\/=]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?/g;
  const seen = new Set(), out = [];
  re.lastIndex = Math.max(0, raw.search(/[\s/>]/));
  for (let m; (m = re.exec(raw));) {
    const n = m[1].toLowerCase();
    if (seen.has(n)) out.push({ name: n, start: tag.startOffset + m.index, end: tag.startOffset + m.index + m[0].length });
    else seen.add(n);
  }
  return out;
}
/** 편집 거리(짧은 낱말용) */
function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
/** 오타로 보이면 가장 가까운 것 하나(거리 2 이하 · 하나뿐일 때만), 아니면 null */
function nearest(word, list, max = 2) {
  let best = null, bd = max + 1, tie = false;
  for (const w of list) { const d = lev(word, w); if (d < bd) { best = w; bd = d; tie = false; } else if (d === bd) tie = true; }
  return best && bd <= max && !tie ? best : null;
}
// 자주 틀리는 언어 값(KWCAG 7.1.1 — "kr" · "korean" 은 잘못된 값). kr 은 형식상 카누리어 코드라 형식 검사로는 안 잡힌다
const LANG_MISTAKE = { kr: 'ko', korean: 'ko', jp: 'ja', japanese: 'ja', cn: 'zh', chinese: 'zh', english: 'en', vn: 'vi', vietnamese: 'vi', spanish: 'es' };
const langMistake = (v) => LANG_MISTAKE[norm(v).toLowerCase()] || null;
// 잘못 쓴 역할 이름 — 태그 이름을 역할로 쓴 것 등
const ROLE_ALIAS = { nav: 'navigation', btn: 'button', header: 'banner', footer: 'contentinfo', aside: 'complementary', section: 'region', tabs: 'tablist', modal: 'dialog', popup: 'dialog', anchor: 'link' };
// 고친 문구(빈 프레임 · 새 창)의 언어
const WORDS = { ko: ['빈 프레임', '새 창'], ja: ['空のフレーム', '新しいウィンドウ'], zh: ['空框架', '新窗口'], en: ['Empty frame', 'Opens in a new window'] };
const wordsOf = (lang) => WORDS[norm(lang).toLowerCase().split(/[-_]/)[0]] || WORDS.en;
const NEW_WINDOW = /새\s?창|새\s?탭|new (window|tab)|新しい(ウィンドウ|タブ)|新窗口|新視窗|nueva (ventana|pestaña)|cửa sổ mới|tab mới/i;
const SR_ONLY = 'position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0';
function applyEdits(src, edits) {
  const sorted = edits.map((e, i) => ({ ...e, i })).sort((a, b) => b.start - a.start || b.i - a.i);
  let out = src;
  for (const e of sorted) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
}

/** 글자로 언어 짐작(추정) — 한글 → ko · 가나 → ja · 한자 → zh · 베트남어 글자 → vi · 그 밖의 라틴 글자 → en. 글자가 2개 미만이면 null */
export function guessLang(text) {
  const t = String(text || '');
  const n = (re) => (t.match(re) || []).length;
  const ko = n(/[가-힣]/g), kana = n(/[぀-ヿ]/g), han = n(/[一-鿿]/g), lat = n(/[A-Za-zÀ-ɏẠ-ỹ]/g);
  const vi = n(/[ăđơưĂĐƠƯẠ-ỹ]/g);
  const all = ko + kana + han + lat;
  if (all < 2) return null;
  if (ko / all >= 0.3) return 'ko';
  if (kana / all >= 0.1) return 'ja';
  if (han / all >= 0.3) return 'zh';
  if (lat / all >= 0.5) return vi >= 2 && vi / lat >= 0.03 ? 'vi' : 'en';
  return null;
}
/** 'en_us' → 'en-US'. 고칠 수 없으면 null, 이미 맞으면 그대로 */
export function canonicalLang(v) {
  const raw = norm(v).replace(/_/g, '-');
  if (!raw) return null;
  let tag;
  try { [tag] = Intl.getCanonicalLocales(raw); } catch { return null; }
  const primary = tag.split('-')[0];
  let known = true;
  try { known = Boolean(new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' }).of(primary)); } catch { /* ICU 없음 — 형식만 본다 */ }
  return known ? tag : null;
}

// ── 표 ───────────────────────────────────────────────────────────────────
function tableRows(table) {
  const rows = [];
  for (const c of kids(table)) {
    if (c.tagName === 'tr') rows.push({ tr: c, section: 'tbody' });
    else if (['thead', 'tbody', 'tfoot'].includes(c.tagName)) for (const tr of kids(c)) if (tr.tagName === 'tr') rows.push({ tr, section: c.tagName });
  }
  return rows.map((r) => ({ ...r, cells: kids(r.tr).filter((c) => c.tagName === 'th' || c.tagName === 'td') }));
}
/** th 의 scope 를 정할 수 있으면 'col' | 'row', 아니면 null */
function inferScope(rows, ri, ci) {
  const row = rows[ri];
  if (row.section === 'thead') return 'col';
  if (row.cells.every((c) => c.tagName === 'th')) return 'col';
  if (row.cells.slice(0, ci + 1).every((c) => c.tagName === 'th') && row.cells.some((c) => c.tagName === 'td')) return 'row';
  return null;
}

// ── 한 페이지 진단 ─────────────────────────────────────────────────────────
/**
 * @param {string} src HTML 원문
 * @param {{fix?:boolean, lang?:string, metas?:Map<string, any>, imageHosts?:string[]}} [opts]
 *   lang: 사람이 준 페이지 언어(--lang) — 있을 때만 <html lang> 을 넣는다. metas: DOSSAI 이미지 설명(id → meta)
 * @returns {{issues: Array<{code:string, sc:string, severity:string, line:number|null, col:number|null, snippet:string, status:'fixed'|'fixable'|'manual', fix?:{attr:string, from:string|null, to:string}, note?:string}>, html:string, changed:boolean}}
 */
export function auditHtml(src, opts = {}) {
  const doc = parse(src, { sourceCodeLocationInfo: true });
  const metas = opts.metas || new Map();
  const issues = [];
  const edits = [];
  const ctx = { ids: new Map(), labelsFor: new Map() };
  const all = [...walk(doc)];
  for (const [el] of all) {
    const id = attr(el, 'id');
    if (id) { if (!ctx.ids.has(id)) ctx.ids.set(id, []); ctx.ids.get(id).push(el); }
    if (el.tagName === 'label' && attr(el, 'for')) { const f = attr(el, 'for'); if (!ctx.labelsFor.has(f)) ctx.labelsFor.set(f, []); ctx.labelsFor.get(f).push(el); }
  }

  // 같은 요소 · 같은 속성을 두 규칙이 함께 고칠 때(예: tabindex 를 R211E01 · R211W01 이 다 넣음) 한 번만 — 겹친 편집은 원문을 깨뜨린다
  const done = new Set();
  const push = (target, x, e) => {
    const k = e.start === e.end ? `${e.start}|${x.attr}` : `${e.start}-${e.end}`;
    if (done.has(k)) return;
    done.add(k);
    edits.push(e);
  };
  const report = (code, el, extra = {}) => {
    const loc = el && el.sourceCodeLocation;
    const tag = loc ? src.slice(loc.startOffset, (loc.startTag || loc).endOffset) : '';
    const rule = RULES[code];
    let status = 'manual';
    let aiReq = null;
    if (!extra.fix && extra.ai) {
      const a = extra.ai;
      const req = { kind: a.kind, html: tag.slice(0, 600), context: a.context || '', ...(a.href ? { href: a.href } : {}), ...(a.name ? { name: a.name } : {}) };
      const key = createHash('sha256').update(JSON.stringify([code, opts.aiLang || '', req])).digest('hex').slice(0, 20);
      const text = opts.suggestions && opts.suggestions.get(key);
      if (text) extra.fix = a.title ? { attr: '<title>', from: null, to: text, edit: a.title(text), source: 'ai' } : { attr: a.attr, from: attr(el, a.attr) ?? null, to: text, source: 'ai', also: a.also };
      else aiReq = { key, ...req };
    }
    if (extra.fix) {
      const f = extra.fix;
      const one = (x, target) => x.edit || (x.remove ? removeAttrEdit(src, target, x.attr) : x.renameFrom ? renameAttrEdit(src, target, x.renameFrom, x.attr) : setAttrEdit(src, target, x.attr, x.to));
      const e = one(f, el);
      if (e) {
        status = opts.fix ? 'fixed' : 'fixable';
        if (f.source === undefined && RULES[code].fix === 'guess') f.source = 'guess';
        if (opts.fix) {
          push(el, f, e);
          for (const more of f.also || []) { const t2 = more.el || el; const e2 = one(more, t2); if (e2) push(t2, more, e2); }
        }
      } else delete extra.fix;
    }
    const { fix, note } = extra;
    issues.push({ code, sc: rule.sc, severity: rule.severity, line: loc ? loc.startLine : null, col: loc ? loc.startCol : null,
      snippet: tag.length > 160 ? tag.slice(0, 157) + '…' : tag, status, ...(fix ? { fix: { attr: fix.attr, from: fix.from ?? null, to: fix.remove ? null : fix.to, ...(fix.source ? { source: fix.source } : {}) } } : {}),
      ...(note ? { note } : {}), ...(aiReq ? { aiRequest: aiReq } : {}) });
  };
  /** DOSSAI 이미지면 서버 설명으로 alt 고치기 */
  const metaAltFix = (img, from) => {
    const s = attr(img, 'src') || attr(img, 'data-src') || '';
    const [id] = extractIds(s + ' ', opts.imageHosts);
    const meta = id && metas.get(id);
    if (!meta || !meta.alt) return null;
    return { attr: 'alt', from, to: meta.alt, also: [{ attr: 'data-meta-rev', to: String(meta.rev ?? '') }] };
  };

  /** AI 에 줄 주변 글 — 가까운 덩어리 요소의 글(요소 자신 포함) */
  const around = (el) => {
    let p = el.parentNode;
    // 글이 짧으면 세 단계까지 올라간다. 문서 끝(#document)을 넘으면 마지막 요소에서 멈춘다(짧은 페이지에서 빈 글이 되던 것)
    for (let i = 0; i < 3 && p && isEl(p) && textOf(p, ctx).length < 20 && isEl(p.parentNode); i++) p = p.parentNode;
    return p && isEl(p) ? textOf(p, ctx).slice(0, 300) : '';
  };
  /** 2.1.1 onclick 만 있는 요소 — tabindex 0 · role(주소 이동이면 link) · Enter(버튼은 Space 도)로 클릭. 키 처리가 이미 있으면 tabindex · role 만 */
  const keyFix = (el) => {
    const role = norm(attr(el, 'role')).split(' ')[0].toLowerCase() || (/location|window\.open|href/.test(attr(el, 'onclick') || '') ? 'link' : 'button');
    const also = [];
    if (!has(el, 'role')) also.push({ attr: 'role', to: role });
    if (!has(el, 'onkeydown') && !has(el, 'onkeyup') && !has(el, 'onkeypress')) {
      also.push({ attr: 'onkeydown', to: `if(event.target===this&&(event.key==='Enter'${role === 'button' ? "||event.key===' '" : ''})){event.preventDefault();this.click()}` });
    }
    return { attr: 'tabindex', from: attr(el, 'tabindex') ?? null, to: '0', also };
  };
  const symCtx = (name, el) => `shows only the symbol "${name}"; around: ${around(el)}`.slice(0, 380);
  const aiAttr = (kind, attrName, el, more = {}) => ({ ai: { kind, attr: attrName, context: around(el), ...more } });

  // 페이지 단위 — 조각(부분 HTML)이 아니라 문서일 때만
  const htmlEl = kids(doc).find((n) => n.tagName === 'html');
  const isDoc = /<html[\s>]/i.test(src) || /<!doctype/i.test(src);
  if (htmlEl && isDoc) {
    const lang = attr(htmlEl, 'lang');
    const given = opts.lang && canonicalLang(opts.lang);
    const bodyEl = kids(htmlEl).find((n) => n.tagName === 'body');
    const guessed = bodyEl && guessLang(textOf(bodyEl, ctx));
    if (!norm(lang)) report('R311E01', htmlEl, !htmlEl.sourceCodeLocation ? { note: '<html> 태그가 원문에 없음' }
      : given ? { fix: { attr: 'lang', from: lang ?? null, to: given } }
      : guessed ? { fix: { attr: 'lang', from: lang ?? null, to: guessed, source: 'guess' }, note: '본문 글자로 짐작 — 틀리면 --lang 으로' }
      : { note: '--lang 을 주면 고칩니다' });
    else {
      const c = canonicalLang(lang);
      const syntaxOnly = c && c.toLowerCase() !== norm(lang).toLowerCase();       // en_US · 'en ' → en-US · en (대소문자만 다른 것은 정상)
      const mis = langMistake(lang);
      if (mis) report('R311E02', htmlEl, { fix: { attr: 'lang', from: lang, to: mis }, note: `lang="${lang}" 는 흔한 잘못(KWCAG 7.1.1)` });
      else if (!c) report('R311E02', htmlEl, given || guessed ? { fix: { attr: 'lang', from: lang, to: given || guessed, ...(given ? {} : { source: 'guess' }) }, note: `lang="${lang}"` } : { note: `lang="${lang}"` });
      else if (syntaxOnly) report('R311E02', htmlEl, { fix: { attr: 'lang', from: lang, to: c } });
    }
    const head = kids(htmlEl).find((n) => n.tagName === 'head');
    const title = head && kids(head).find((n) => n.tagName === 'title');
    const headTag = head && head.sourceCodeLocation && head.sourceCodeLocation.startTag;
    // 이번 실행에서 AI 가 지은 제목 — h1 도 같은 글로(안 그러면 다음 실행 때 h1 이 또 들어가 두 번 돌린 결과가 달라진다)
    let aiTitle = null;
    if (!title) { const x = headTag ? { ai: { kind: 'title', title: (t) => ({ start: headTag.endOffset, end: headTag.endOffset, text: `<title>${esc(t)}</title>` }) } } : {}; report('R242E01', headTag ? head : htmlEl, x); aiTitle = x.fix && x.fix.to; }
    else if (!norm(title.childNodes.map((n) => n.value || '').join(''))) {
      const tl = title.sourceCodeLocation;
      const x = tl && tl.startTag && tl.endTag ? { ai: { kind: 'title', title: (t) => ({ start: tl.startTag.endOffset, end: tl.endTag.startOffset, text: esc(t) }) } } : {};
      report('R242E02', title, x);
      aiTitle = x.fix && x.fix.to;
    }
    // h1 이 없음(KWCAG 6.4.2) — 화면에 보이지 않는 h1 에 페이지 제목을. 본문(main, 없으면 body) 맨 앞
    const body = kids(htmlEl).find((n) => n.tagName === 'body');
    // 빈 h1 · role=none 인 h1 은 h1 으로 치지 않는다(빈 h1 은 R246E01 이 역할을 뺀다)
    const realH1 = (n) => ['none', 'presentation'].includes(norm(attr(n, 'role')).toLowerCase()) ? false : (labelledBy(n, ctx) || norm(attr(n, 'aria-label')) || textOf(n, ctx));
    const hasH1 = all.some(([n]) => (n.tagName === 'h1' && realH1(n)) || (norm(attr(n, 'role')) === 'heading' && norm(attr(n, 'aria-level')) === '1'));
    // 0초 리디렉션 페이지는 보이는 본문이 없으니 h1 을 묻지 않음
    const redirect = head && kids(head).some((n) => n.tagName === 'meta' && norm(attr(n, 'http-equiv')).toLowerCase() === 'refresh' && /^\s*0+\s*(;|,|$)/.test(attr(n, 'content') || ''));
    if (body && !hasH1 && !redirect) {
      const main = all.find(([n]) => n.tagName === 'main' || norm(attr(n, 'role')) === 'main');
      const host = main ? main[0] : body;
      const at = host.sourceCodeLocation && host.sourceCodeLocation.startTag;
      const tt = (title && norm(title.childNodes.map((n) => n.value || '').join(''))) || aiTitle;
      report('R246W01', host, at && tt ? { fix: { attr: '<h1>', from: null, to: tt, edit: { start: at.endOffset, end: at.endOffset, text: `<h1 style="${SR_ONLY}">${esc(tt)}</h1>` } } }
        : { note: tt ? '' : '페이지 제목(<title>)이 없어 넣을 글이 없음' });
    }
  }
  const rawLang = (htmlEl && attr(htmlEl, 'lang')) || opts.lang || opts.aiLang || 'en';
  const pageLang = langMistake(rawLang) || rawLang;

  for (const [el, hidden] of all) {
    const t = el.tagName;
    if (t === 'img') {
      const alt = attr(el, 'alt');
      const role = norm(attr(el, 'role')).split(' ')[0];
      const decorative = role === 'presentation' || role === 'none' || hidden;
      const host = closest(el, (p) => (p.tagName === 'a' && has(p, 'href')) || p.tagName === 'button' || ['link', 'button'].includes(attr(p, 'role')));
      const hostEmpty = host && !hidden && !labelledBy(host, ctx) && !norm(attr(host, 'aria-label')) && !textOf(host, ctx, el) && !norm(attr(host, 'title'));
      if (alt === undefined) {
        if (decorative) report('R111E01', el, { fix: { attr: 'alt', from: null, to: '' }, note: '꾸밈 이미지' });
        else report(hostEmpty ? 'R111E04' : 'R111E01', el, { fix: metaAltFix(el, null) });
      } else if (!norm(alt) && hostEmpty) report('R111E04', el, { fix: metaAltFix(el, alt) });
      else if (norm(alt) && !hidden && (BAD_ALT.test(norm(alt)) || FILE_ALT.test(norm(alt)))) report('R111E06', el, { fix: metaAltFix(el, alt), note: `alt="${alt}"` });
      else if (norm(alt) && !hidden && host && host.tagName === 'a') {
        // 이미지와 글이 한 링크 — 이미지 alt 가 글과 같은 말이면 alt="" (KWCAG 6.4.3, 같은 말을 두 번 읽음)
        const rest = plain(textOf(host, ctx, el)), pa = plain(alt);
        if (rest && pa && (rest.includes(pa) || pa.includes(rest))) report('R111W01', el, { fix: { attr: 'alt', from: alt, to: '' }, note: `alt="${alt}"` });
      }
      continue;
    }
    if (hidden) continue;
    if (t === 'area' && has(el, 'href') && !norm(attr(el, 'alt')) && !norm(attr(el, 'aria-label'))) report('R111E02', el, aiAttr('area', 'alt', el, { href: attr(el, 'href') }));
    else if (t === 'input' && (attr(el, 'type') || '').toLowerCase() === 'image') {
      if (!norm(attr(el, 'alt')) && !norm(attr(el, 'aria-label')) && !labelledBy(el, ctx) && !norm(attr(el, 'title'))) report('R111E03', el, { fix: metaAltFix(el, attr(el, 'alt') ?? null) });
    } else if (t === 'table') {
      const role = norm(attr(el, 'role'));
      if (role === 'presentation' || role === 'none') continue;
      const rows = tableRows(el);
      const ths = rows.flatMap((r, ri) => r.cells.map((c, ci) => ({ c, ri, ci })).filter((x) => x.c.tagName === 'th'));
      if (!ths.length) {
        if (rows.length >= 2 && Math.max(...rows.map((r) => r.cells.length)) >= 2) {
          // 첫 줄을 열 머리글로 짐작 — role 만 바꿔 모양은 그대로. 병합 셀이 있으면 손으로
          const merged = rows.some((r) => r.cells.some((c) => Number(attr(c, 'rowspan') || 1) > 1 || Number(attr(c, 'colspan') || 1) > 1));
          const first = rows[0].cells;
          report('R131E05', el, merged || first.some((c) => has(c, 'role')) ? { note: '병합 셀이 있거나 역할이 이미 있음 — 손으로' }
            : { fix: { attr: 'role', from: null, to: 'columnheader', edit: setAttrEdit(src, first[0], 'role', 'columnheader'), also: first.slice(1).map((c) => ({ el: c, attr: 'role', to: 'columnheader' })) }, note: '첫 줄을 열 머리글로' });
        }
        continue;
      }
      const complex = rows.some((r) => r.cells.some((c) => Number(attr(c, 'rowspan') || 1) > 1 || Number(attr(c, 'colspan') || 1) > 1 || has(c, 'headers')));
      for (const { c, ri, ci } of ths) {
        if (!(ri === 0 && ci === 0) && !textOf(c, ctx) && !norm(attr(c, 'aria-label')) && !norm(attr(c, 'abbr'))) { report('R131E08', c, has(c, 'role') ? {} : { fix: { attr: 'role', from: null, to: 'cell' }, note: '빈 머리글 → 보통 칸' }); continue; }
        const scope = attr(c, 'scope');
        const valid = ['col', 'row', 'colgroup', 'rowgroup'].includes(norm(scope).toLowerCase());
        if (valid) continue;
        const s = complex ? null : inferScope(rows, ri, ci);
        report(scope === undefined ? 'R131E06' : 'R131E07', c, s ? { fix: { attr: 'scope', from: scope ?? null, to: s } } : { note: complex ? '병합 셀 · headers 가 있는 표 — 손으로' : '행 · 열 머리글을 정할 수 없음' });
      }
    } else if (t === 'a' && has(el, 'href')) {
      const href = attr(el, 'href');
      const name = nameOf(el, ctx);
      const hasImg = [...walk(el)].some(([n]) => n.tagName === 'img');   // 이미지가 이름인 링크는 img 쪽(R111E04)에서 잡는다
      if (!name && !hasImg) report('R244E03', el, aiAttr('link', 'aria-label', el, { href }));
      else if (symbolOnly(name)) report('R244E01', el, { note: `이름 "${name}"`, ...aiAttr('link', 'aria-label', el, { href, context: symCtx(name, el) }) });
      if (href.length > 1 && href[0] === '#' && SKIP_TEXT.test(name)) {
        const target = decodeURIComponent(href.slice(1));
        if (!ctx.ids.has(target) && !all.some(([n]) => n.tagName === 'a' && attr(n, 'name') === target)) {
          // 본문(main · role=main · 첫 h1)으로 잇는다 — id 가 있으면 링크를, 없으면 대상에 id 를
          const dest = (all.find(([n]) => n.tagName === 'main' || norm(attr(n, 'role')) === 'main') || all.find(([n]) => n.tagName === 'h1') || [])[0];
          const did = dest && norm(attr(dest, 'id'));
          report('R241E02', el, !dest ? { note: `대상 #${target} 없음 · 본문(main · h1)도 없음` }
            : did ? { fix: { attr: 'href', from: href, to: `#${did}` }, note: `대상 #${target} 없음 → #${did}` }
            : { fix: { attr: 'id', from: null, to: target, edit: setAttrEdit(src, dest, 'id', target) }, note: `<${dest.tagName}> 에 id="${target}"` });
        }
      }
      // 새 창 링크 안내(KWCAG 7.2.1) — title 이 없고 이름에도 "새 창" 이 없을 때
      const tg = norm(attr(el, 'target')).toLowerCase();
      if (tg && !['_self', '_parent', '_top'].includes(tg) && !NEW_WINDOW.test(`${name} ${attr(el, 'title') || ''}`)) {
        report('R325W01', el, has(el, 'title') ? { note: `title 은 있지만 새 창 안내가 없음` } : { fix: { attr: 'title', from: null, to: wordsOf(pageLang)[1] } });
      }
    } else if (t === 'button' || (t === 'input' && ['button', 'submit', 'reset'].includes((attr(el, 'type') || '').toLowerCase()))) {
      const type = (attr(el, 'type') || '').toLowerCase();
      // input 은 value 가 이름(없으면 submit · reset 은 브라우저 기본 이름 "제출" · "초기화")
      const name = t === 'button' ? nameOf(el, ctx) : (labelledBy(el, ctx) || norm(attr(el, 'aria-label')) || norm(attr(el, 'value')) || (type === 'button' ? norm(attr(el, 'title')) : 'default'));
      if (!name && !kids(el).some((k) => k.tagName === 'img')) report('R412E01', el, aiAttr('button', 'aria-label', el));
      else if (symbolOnly(name)) report('R412W03', el, { note: `이름 "${name}"`, ...aiAttr('button', 'aria-label', el, { context: symCtx(name, el) }) });
    } else if (['button', 'link'].includes(norm(attr(el, 'role')).split(' ')[0])) {
      // <div role="button">×</div> 처럼 역할만 준 요소 — 이름이 없거나 기호뿐이면 진짜 버튼 · 링크와 같게 본다
      const isLink = norm(attr(el, 'role')).split(' ')[0] === 'link';
      const name = nameOf(el, ctx);
      if (!name && !kids(el).some((k) => k.tagName === 'img')) report(isLink ? 'R244E03' : 'R412E01', el, aiAttr(isLink ? 'link' : 'button', 'aria-label', el));
      else if (symbolOnly(name)) report(isLink ? 'R244E01' : 'R412W03', el, { note: `이름 "${name}"`, ...aiAttr(isLink ? 'link' : 'button', 'aria-label', el, { context: symCtx(name, el) }) });
    } else if (t === 'iframe') {
      if (!norm(attr(el, 'title')) && !norm(attr(el, 'aria-label')) && !labelledBy(el, ctx) && attr(el, 'tabindex') !== '-1') {
        const srcv = norm(attr(el, 'src')).toLowerCase();
        // 내용 없는 프레임도 제목을("빈 프레임", KWCAG 6.4.2)
        if ((!srcv || srcv === 'about:blank') && !has(el, 'srcdoc')) report('R412E01', el, { note: 'iframe title · 빈 프레임', fix: { attr: 'title', from: attr(el, 'title') ?? null, to: wordsOf(pageLang)[0] } });
        else report('R412E01', el, { note: 'iframe title', ...aiAttr('iframe', 'title', el, { href: attr(el, 'src') }) });
      }
    }
    if ((t === 'input' && !NO_LABEL_INPUT.has((attr(el, 'type') || 'text').toLowerCase())) || t === 'select' || t === 'textarea') {
      const { name, placeholderOnly } = controlName(el, ctx);
      if (!name) report(placeholderOnly ? 'R332W01' : 'R332E01', el, aiAttr('label', 'aria-label', el));
    }
    const tabindex = attr(el, 'tabindex');
    if (tabindex !== undefined && /^\s*\d+\s*$/.test(tabindex) && Number(tabindex) > 0) report('R243E02', el, { fix: { attr: 'tabindex', from: tabindex, to: '0' } });
    const role = attr(el, 'role');
    if (role !== undefined && norm(role)) {
      const bad = norm(role).toLowerCase().split(' ').filter((x) => !isRole(x));
      if (bad.length === norm(role).split(' ').length) {   // 대체 역할이 하나라도 맞으면 그것이 쓰인다
        // 브라우저는 모르는 역할을 버린다 — 지워도 지금과 같다. 오타 · 태그 이름이면 맞는 역할로(추정)
        const w = bad[0], fixTo = ROLE_ALIAS[w] || nearest(w, [...ARIA_ROLES]);
        report('R412E02', el, { note: `role="${role}"`, fix: fixTo ? { attr: 'role', from: role, to: fixTo, source: 'guess' } : { attr: 'role', from: role, to: null, remove: true } });
      }
    }
  }

  // ── 12-03 추가 규칙(원문만으로 판정 · 찾기만, lang 형식만 고침) ──
  /** 보이는 글 — 글자 노드만(aria-hidden 이어도 화면에는 보임, hidden · script 는 뺌) */
  const visText = (node) => {
    let s = '';
    for (const n of node.childNodes || []) {
      if (n.nodeName === '#text') s += ' ' + n.value;
      else if (isEl(n) && !HIDDEN_TAGS.has(n.tagName) && !has(n, 'hidden')) s += ' ' + visText(n);
    }
    return norm(s);
  };
  const radios = new Map();
  let prevLevel = 0;
  let sensory = 0;
  for (const [el, hidden] of all) {
    const t = el.tagName;
    for (const a of el.attrs || []) {
      if (!a.name.startsWith('aria-')) continue;
      if (!ARIA_ATTRS.has(a.name)) {
        // 오타면 맞는 이름으로(같은 이름이 이미 있으면 지움), 아니면 지움 — 브라우저는 모르는 aria-* 를 버리므로 지워도 지금과 같다
        const to = nearest(a.name, [...ARIA_ATTRS]);
        report('R412E06', el, { note: a.name, fix: to && !has(el, to) ? { attr: to, from: a.name, to: a.value, renameFrom: a.name } : { attr: a.name, from: a.value, to: null, remove: true } });
      } else if (ARIA_ENUM[a.name] && norm(a.value) && !ARIA_ENUM[a.name].includes(norm(a.value).toLowerCase())) {
        const v = norm(a.value).toLowerCase();
        const to = /^(yes|on|1|y)$/.test(v) ? 'true' : /^(no|off|0|n|none)$/.test(v) ? 'false' : null;
        report('R412E07', el, { note: `${a.name}="${a.value}"`, fix: to && ARIA_ENUM[a.name].includes(to) ? { attr: a.name, from: a.value, to } : { attr: a.name, from: a.value, to: null, remove: true } });
      }
    }
    for (const a of ['aria-labelledby', 'aria-describedby']) {
      const ids = norm(attr(el, a)).split(' ').filter(Boolean);
      const miss = ids.filter((x) => !ctx.ids.has(x));
      // 없는 id 만 뺀다(브라우저도 없는 id 는 무시) — 남는 게 없으면 속성째
      if (miss.length) report('R412E05', el, { note: `${a} → #${miss.join(' #')} 없음`, fix: miss.length === ids.length ? { attr: a, from: attr(el, a), to: null, remove: true } : { attr: a, from: attr(el, a), to: ids.filter((x) => ctx.ids.has(x)).join(' ') } });
    }
    // 같은 속성 두 번(KWCAG 8.1.1) — 브라우저는 앞의 것만 쓰므로 뒤의 것을 지운다
    for (const d of duplicateAttrs(src, el)) report('R411E01', el, { note: d.name, fix: { attr: d.name, from: null, to: null, remove: true, edit: { start: d.start, end: d.end, text: '' } } });
    if (attr(el, 'aria-hidden') === 'true' && !has(el, 'hidden') && !has(el, 'inert') && !closest(el, (p) => attr(p, 'aria-hidden') === 'true' || has(p, 'hidden') || has(p, 'inert'))) {
      const blocked = (n) => { for (let p = n; p && p !== el; p = p.parentNode) if (has(p, 'hidden') || has(p, 'inert')) return true; return false; };
      const f = [el, ...[...walk(el)].map(([n]) => n)].find((n) => tabbable(n) && !blocked(n));
      if (f) report('R412E03', f, { note: f === el ? 'aria-hidden 요소 자신' : 'aria-hidden 안' });
    }
    if (t !== 'html' && has(el, 'lang') && norm(attr(el, 'lang'))) {
      const lang = attr(el, 'lang');
      const c = canonicalLang(lang), mis = langMistake(lang);
      if (mis) report('R312E01', el, { fix: { attr: 'lang', from: lang, to: mis } });
      else if (!c) {
        const g = guessLang(textOf(el, ctx));
        report('R312E01', el, { note: `lang="${lang}"`, fix: g ? { attr: 'lang', from: lang, to: g, source: 'guess' } : { attr: 'lang', from: lang, to: null, remove: true } });
      }
      else if (c.toLowerCase() !== norm(lang).toLowerCase()) report('R312E01', el, { fix: { attr: 'lang', from: lang, to: c } });
    }
    if (t === 'meta' && norm(attr(el, 'http-equiv')).toLowerCase() === 'refresh') {
      const m = /^\s*(\d+(?:\.\d+)?)/.exec(attr(el, 'content') || '');
      const sec = m ? Number(m[1]) : 0;
      if (sec > 0 && sec < 72000) report('R221E01', el, { note: `${sec}초 뒤 ${/url\s*=/i.test(attr(el, 'content') || '') ? '이동' : '새로 고침'}` });
    }
    if (hidden) continue;
    if (t === 'marquee') report('R222E01', el);
    else if (t === 'blink') report('R222E02', el);
    if (t === 'audio' || t === 'video') {
      const auto = has(el, 'autoplay'), muted = has(el, 'muted'), controls = has(el, 'controls');
      if (auto && !muted && !controls) report('R142E01', el);
      if (t === 'audio') report('R121W01', el);
      else {
        if (auto && !controls) report('R222W01', el);
        const captions = kids(el).some((k) => k.tagName === 'track' && ['captions', 'subtitles'].includes(norm(attr(k, 'kind')).toLowerCase()));
        if (!captions && !(auto && muted)) report('R122W01', el);   // autoplay muted 는 소리 없는 배경 영상으로 본다
      }
    }
    const role0 = norm(attr(el, 'role')).toLowerCase().split(' ')[0];
    if ((t === 'svg' && (role0 === 'img' || role0.startsWith('graphics-'))) || (t !== 'img' && t !== 'svg' && role0 === 'img')) {
      const svgTitle = t === 'svg' ? kids(el).find((k) => k.tagName === 'title') : null;
      if (!labelledBy(el, ctx) && !norm(attr(el, 'aria-label')) && !(svgTitle && textOf(svgTitle, ctx)) && !norm(attr(el, 'title'))) report('R111E07', el, aiAttr('image', 'aria-label', el));
    }
    if ((t === 'object' && !textOf(el, ctx) || t === 'embed') && !labelledBy(el, ctx) && !norm(attr(el, 'aria-label')) && !norm(attr(el, 'title'))) report('R111E08', el, aiAttr('image', t === 'embed' ? 'title' : 'aria-label', el, { href: attr(el, 'data') || attr(el, 'src') }));
    if (t === 'li' && !has(el, 'role')) {
      const p = el.parentNode;
      if (!(isEl(p) && (['ul', 'ol', 'menu'].includes(p.tagName) || ['list', 'listbox', 'menu', 'group', 'tree'].includes(norm(attr(p, 'role')).toLowerCase())))) {
        // 감싼 요소의 자식이 모두 li 면 그 요소를 목록으로(role="list") — 모양은 그대로
        const ok = isEl(p) && !has(p, 'role') && !['body', 'html', 'table', 'tr'].includes(p.tagName) && kids(p).every((k) => ['li', 'script', 'template'].includes(k.tagName));
        report('R131E01', el, ok ? { fix: { attr: 'role', from: null, to: 'list', edit: setAttrEdit(src, p, 'role', 'list') } } : {});
      }
    }
    if ((t === 'ul' || t === 'ol') && !norm(attr(el, 'role'))) {
      const bad = kids(el).find((k) => !['li', 'script', 'template'].includes(k.tagName));
      if (bad) report('R131E02', bad, { note: `<${bad.tagName}>`, ...(has(bad, 'role') ? {} : { fix: { attr: 'role', from: null, to: 'listitem' } }) });
    }
    const hm = /^h([1-6])$/.exec(t);
    if (hm) {
      const al = /^\s*([1-6])\s*$/.exec(attr(el, 'aria-level') || '');
      const level = al ? Number(al[1]) : Number(hm[1]);   // aria-level 이 있으면 그 단계로 읽힌다(고친 뒤 다시 잡지 않게)
      const empty = !labelledBy(el, ctx) && !norm(attr(el, 'aria-label')) && !textOf(el, ctx);
      // 본문 없는 곳의 제목(KWCAG 6.4.2) — 제목 역할만 뺀다(모양 그대로). h1 이면 R246W01 이 안 보이는 h1 을 넣는다
      if (empty) report('R246E01', el, !has(el, 'role') ? { fix: { attr: 'role', from: null, to: 'none' } } : {});
      else {
        // 건너뛴 단계(h2 → h4) — 태그 · 모양은 그대로 두고 aria-level 만 앞 단계 + 1 로(추정)
        let eff = level;
        if (prevLevel && level > prevLevel + 1) { eff = prevLevel + 1; report('R131W01', el, { note: `h${prevLevel} → h${level}`, ...(has(el, 'aria-level') ? {} : { fix: { attr: 'aria-level', from: null, to: String(eff) } }) }); }
        prevLevel = eff;
      }
    }
    const type = (attr(el, 'type') || '').toLowerCase();
    if (t === 'input' && type === 'radio' && attr(el, 'name')) {
      const key = `${attr(el, 'form') || ''}|${attr(el, 'name')}`;
      if (!radios.has(key)) radios.set(key, []);
      radios.get(key).push(el);
    }
    if (sensory < 3 && !closest(el, (p) => p.tagName === 'head')) {
      const own = norm((el.childNodes || []).filter((n) => n.nodeName === '#text').map((n) => n.value).join(' '));
      if (own && SENSORY.some((re) => re.test(own))) { sensory++; report('R133W01', el, { note: own.slice(0, 80) }); }
    }
    if (['input', 'select', 'textarea'].includes(t) && type !== 'hidden') {
      const ac = attr(el, 'autocomplete');
      if (ac !== undefined && !validAutocomplete(ac)) {
        // 낱말 하나의 오타면 고치고(emial → email), 아니면 지움 — 브라우저는 틀린 값을 무시하므로 지워도 지금과 같다
        const one = norm(ac).toLowerCase().split(' ');
        const to = one.length === 1 ? nearest(one[0], [...AC_FIELDS, ...AC_CONTACT]) : null;
        report('R135E01', el, { note: `autocomplete="${ac}"`, fix: to ? { attr: 'autocomplete', from: ac, to } : { attr: 'autocomplete', from: ac, to: null, remove: true } });
      }
      else if (ac === undefined && t === 'input' && (type === 'email' || type === 'tel')) report('R135W01', el, { fix: { attr: 'autocomplete', from: null, to: type } });
      if (t === 'input' && type === 'password') {
        const op = attr(el, 'onpaste') || '';
        if (/return\s+false|preventDefault/.test(op)) report('R338E01', el, /^\s*(return\s+false|(event|e)\.preventDefault\(\)(\s*;\s*return\s+false)?)\s*;?\s*$/.test(op) ? { fix: { attr: 'onpaste', from: op, to: null, remove: true } } : { note: '다른 코드도 있어 손으로' });
        if (ac === undefined || ['off', '', 'on'].includes(norm(ac).toLowerCase())) {
          // 같은 서식의 비밀번호 칸 수로 짐작 — 하나면 로그인(current-password), 둘 이상이면 가입 · 변경(new-password)
          const form = closest(el, (p) => p.tagName === 'form') || doc;
          const n = [...walk(form)].filter(([x]) => x.tagName === 'input' && (attr(x, 'type') || '').toLowerCase() === 'password').length;
          report('R338W01', el, { note: ac === undefined ? 'autocomplete 없음' : `autocomplete="${ac}"`, fix: { attr: 'autocomplete', from: ac ?? null, to: n >= 2 ? 'new-password' : 'current-password' } });
        }
      }
      const oc = attr(el, 'onchange');
      if (oc !== undefined && (t === 'select' || /submit\s*\(|location|href|navigate/i.test(oc))) report('R322W01', el);
    }
    if (has(el, 'onclick') && !tabbable(el) && !['label', 'body', 'html', 'option', 'optgroup'].includes(t) && !closest(el, (p) => tabbable(p))) report('R211E01', el, { fix: keyFix(el) });
    if ((has(el, 'onmouseover') || has(el, 'onmouseenter')) && !has(el, 'onfocus') && !has(el, 'onfocusin')) {
      // 마우스를 올릴 때 하는 일을 키보드 초점에도 — onfocus · onblur 에 같은 코드, 초점이 안 가면 tabindex 0
      const out = attr(el, 'onmouseout') ?? attr(el, 'onmouseleave');
      const also = [];
      if (out !== undefined && !has(el, 'onblur') && !has(el, 'onfocusout')) also.push({ attr: 'onblur', to: out });
      if (!tabbable(el) && !closest(el, (p) => tabbable(p))) also.push({ attr: 'tabindex', to: '0' });
      report('R211W01', el, { fix: { attr: 'onfocus', from: null, to: attr(el, 'onmouseover') ?? attr(el, 'onmouseenter'), also } });
    } else if ((has(el, 'onmousedown') || has(el, 'onmouseup')) && !has(el, 'onclick') && !has(el, 'onkeydown') && !has(el, 'onkeyup') && !has(el, 'onkeypress')) report('R211W01', el, { note: 'mousedown · mouseup 만 — 손으로' });
    if (isInteractive(el) && closest(el, (p) => (p.tagName === 'a' && has(p, 'href')) || p.tagName === 'button')) {
      // 안쪽 링크 · 버튼은 따로 초점을 받지 않게(누르면 바깥 것이 눌림). 입력 칸은 손으로
      const inner = (t === 'a' || t === 'button') && !has(el, 'role') && !has(el, 'tabindex');
      report('R412E04', el, inner ? { fix: { attr: 'tabindex', from: null, to: '-1', also: [{ attr: 'role', to: 'none' }] } } : {});
    }
    const isLinkish = (t === 'a' && has(el, 'href')) || role0 === 'link';
    const isButtonish = t === 'button' || role0 === 'button' || (t === 'input' && ['submit', 'button', 'reset'].includes(type));
    if (isLinkish && !has(el, 'aria-describedby') && GENERIC_LINK.has(plain(nameOf(el, ctx)))) {
      const n = nameOf(el, ctx);
      // --ai: 보이는 글로 시작하는 이름(2.5.3, 서버가 지킴). 이미 aria-label · labelledby 가 있으면 덮어쓰지 않는다
      const own = has(el, 'aria-label') || has(el, 'aria-labelledby');
      report('R244W01', el, { note: `"${n}"`, ...(own ? {} : aiAttr('link', 'aria-label', el, { href: attr(el, 'href'), name: n, context: `visible text "${n}" does not say the purpose; around: ${around(el)}`.slice(0, 380) })) });
    }
    if (isLinkish || isButtonish) {
      const label = labelledBy(el, ctx) || norm(attr(el, 'aria-label'));
      const vis = t === 'input' ? norm(attr(el, 'value')) : visText(el);
      if (label && vis && /[\p{L}\p{N}]/u.test(vis) && !plain(label).includes(plain(vis))) {
        // aria-label 이면 앞에 보이는 글을 붙인다(음성 입력이 보이는 글로 누를 수 있게, 원래 이름도 남김). labelledby 는 손으로
        const own = !labelledBy(el, ctx) && norm(attr(el, 'aria-label'));
        report('R253E01', el, { note: `보이는 글 "${vis.slice(0, 40)}" · 이름 "${label.slice(0, 40)}"`, ...(own ? { fix: { attr: 'aria-label', from: attr(el, 'aria-label'), to: `${vis}, ${own}` } } : {}) });
      }
    }
  }
  for (const group of radios.values()) {
    if (group.length < 2) continue;
    const named = (r) => closest(r, (p) => p.tagName === 'fieldset' || ['radiogroup', 'group'].includes(norm(attr(p, 'role')).toLowerCase()));
    if (group.some((r) => !named(r))) {
      // 라디오를 모두 품는 가장 가까운 요소를 묶음으로(role="radiogroup") + 묶음 이름은 AI. form · body 면 손으로
      const anc = [];
      for (let p = group[0].parentNode; p && isEl(p); p = p.parentNode) anc.push(p);
      const box = anc.find((p) => group.every((r) => closest(r, (q) => q === p)));
      const ok = box && !['form', 'body', 'html'].includes(box.tagName) && !has(box, 'role') && !has(box, 'aria-label');
      const opts2 = group.map((r) => controlName(r, ctx).name).filter(Boolean).slice(0, 8).join(' / ');
      report('R131W02', ok ? box : group.find((r) => !named(r)), { note: `name="${attr(group[0], 'name')}" ${group.length}개`,
        ...(ok ? { ai: { kind: 'label', attr: 'aria-label', context: `name of a group of radio buttons (${opts2}); around: ${around(box)}`.slice(0, 380), also: [{ attr: 'role', to: 'radiogroup' }] } } : {}) });
    }
  }

  // 참조되는 id 의 중복 — 레이블 · aria 가 엉뚱한 요소를 가리킨다
  const refs = new Set();
  for (const [el] of all) {
    for (const a of ['aria-labelledby', 'aria-describedby', 'aria-controls', 'aria-owns', 'aria-activedescendant', 'aria-details', 'aria-errormessage']) norm(attr(el, a)).split(' ').filter(Boolean).forEach((x) => refs.add(x));
    if (el.tagName === 'label' && attr(el, 'for')) refs.add(attr(el, 'for'));
  }
  for (const [id, els] of ctx.ids) {
    if (els.length > 1 && refs.has(id)) report('R412W02', els[1], { note: `id="${id}" ${els.length}개` });
    else if (els.length > 1) report('R411E02', els[1], { note: `id="${id}" ${els.length}개` });   // KWCAG 8.1.1 — 찾기만
  }
  // 같은 글인데 다른 곳으로 가는 링크(KWCAG 6.4.3) — "더보기" 같은 말은 R244W01 이 맡는다
  const byText = new Map();
  for (const [el, hidden] of all) {
    if (hidden || el.tagName !== 'a' || !has(el, 'href') || has(el, 'aria-label') || has(el, 'aria-labelledby') || has(el, 'aria-describedby')) continue;
    const n = nameOf(el, ctx), k = plain(n);
    if (!k || symbolOnly(n) || GENERIC_LINK.has(k)) continue;
    if (!byText.has(k)) byText.set(k, []);
    byText.get(k).push(el);
  }
  for (const els of byText.values()) {
    const hrefs = new Set(els.map((e) => norm(attr(e, 'href')).replace(/\/$/, '')));
    if (hrefs.size < 2) continue;
    for (const el of els) {
      const n = nameOf(el, ctx);
      report('R244W02', el, { note: `"${n}" ${els.length}개 · 목적지 ${hrefs.size}곳`, ...aiAttr('link', 'aria-label', el, { href: attr(el, 'href'), name: n, context: `visible text "${n}" is shared by ${els.length} links to different places; around: ${around(el)}`.slice(0, 380) }) });
    }
  }

  issues.sort((a, b) => (a.line ?? 0) - (b.line ?? 0) || (a.col ?? 0) - (b.col ?? 0));
  const html = edits.length ? applyEdits(src, edits) : src;
  const out = { issues, html, changed: html !== src };
  if (opts.pageInfo) {
    const body = htmlEl && kids(htmlEl).find((n) => n.tagName === 'body');
    const first = (tag) => { const f = all.find(([n]) => n.tagName === tag); return f ? textOf(f[0], ctx) : ''; };
    const desc = all.find(([n]) => n.tagName === 'meta' && (attr(n, 'name') || '').toLowerCase() === 'description');
    out.page = { title: first('title'), h1: first('h1'), description: desc ? norm(attr(desc[0], 'content')) : '', text: body ? textOf(body, ctx).slice(0, 1500) : '' };
  }
  return out;
}

// ── 폴더 ─────────────────────────────────────────────────────────────────
/**
 * @param {string} dir 빌드 결과 폴더
 * @param {{fix?:boolean, dryRun?:boolean, ai?:boolean, lang?:string, meta?:boolean, apiBase?:string, apiKey?:string, metaLang?:string, cacheDir?:string|null,
 *          imageHosts?:string[], fetch?:typeof fetch, log?:(m:string)=>void}} [opts]
 *   lang: 사람이 준 페이지 언어 — <html lang> 이 없을 때 넣는다. 설명 언어는 페이지 lang → metaLang → 'ko'
 *   ai: fix 일 때만. 문구가 필요한 항목을 페이지마다 묶어 POST /a11y:suggest(API 키 필요 · 워크스페이스 AI 분석 켜짐) — 받은 만큼 고친다
 */
export async function a11yDir(dir, opts = {}) {
  const log = opts.log || (() => {});
  const pages = [];
  for await (const file of walkHtml(dir)) {
    const html = await readFile(file, 'utf8');
    pages.push({ file, html, metaLang: htmlLang(html) || (opts.lang && htmlLang(`<html lang="${opts.lang}">`)) || opts.metaLang || 'ko' });
  }

  // DOSSAI 이미지 설명 — 받지 못해도 진단 · 다른 수정은 계속한다
  const metaInfo = { used: false, requests: 0, fetched: 0, cached: 0, missing: 0, error: null };
  const metasByLang = new Map();
  if (opts.meta !== false && opts.apiBase) {
    const cacheDir = opts.cacheDir === undefined ? '.cache' : opts.cacheDir;
    const groups = new Map();
    for (const p of pages) {
      if (!groups.has(p.metaLang)) groups.set(p.metaLang, { client: createClient({ ...opts, lang: p.metaLang, cacheFile: cacheDir ? join(cacheDir, `imagemeta.${p.metaLang}.json`) : null }), ids: new Set() });
      const g = groups.get(p.metaLang);
      for (const id of g.client.extractIds(p.html)) g.ids.add(id);
    }
    try {
      for (const [lang, g] of groups) {
        metasByLang.set(lang, g.ids.size ? await g.client.fetchMany([...g.ids]) : new Map());
        for (const k of ['requests', 'fetched', 'cached', 'missing']) metaInfo[k] += g.client.stats[k];
      }
      metaInfo.used = true;
    } catch (e) {
      metaInfo.error = String(e && e.message || e).split(opts.apiKey || '\u0000').join('***');
      log(`이미지 설명을 받지 못했습니다 — 설명이 필요한 alt 는 고치지 않습니다: ${metaInfo.error}`);
      metasByLang.clear();
    }
  }

  const fix = Boolean(opts.fix);
  const ai = await aiSuggestions(pages, { ...opts, root: dir, metasByLang, cacheDir: opts.cacheDir === undefined ? '.cache' : opts.cacheDir, log, enabled: fix && Boolean(opts.ai) });
  const totals = { issues: 0, errors: 0, warnings: 0, fixed: 0, fixable: 0, manual: 0, ai: 0 };
  const byCode = {};
  const files = [];
  let changedPages = 0;
  for (const p of pages) {
    const r = auditHtml(p.html, { fix, lang: opts.lang, metas: metasByLang.get(p.metaLang), imageHosts: opts.imageHosts, aiLang: aiLangOf(p, opts), suggestions: ai.suggestions });
    for (const i of r.issues) {
      delete i.aiRequest;
      if (i.fix && i.fix.source === 'ai' && i.status === 'fixed') totals.ai++;
      totals.issues++;
      totals[i.severity === 'error' ? 'errors' : 'warnings']++;
      totals[i.status]++;
      const b = (byCode[i.code] ||= { sc: i.sc, severity: i.severity, title: RULES[i.code].title, count: 0, fixed: 0, fixable: 0 });
      b.count++;
      if (i.status === 'fixed') b.fixed++;
      if (i.status === 'fixable') b.fixable++;
    }
    if (r.changed) { changedPages++; if (!opts.dryRun) await writeFile(p.file, r.html, 'utf8'); }
    if (r.issues.length) files.push({ file: relative(dir, p.file).replace(/\\/g, '/'), issues: r.issues });
  }
  const remainingErrors = files.reduce((n, f) => n + f.issues.filter((i) => i.severity === 'error' && i.status !== 'fixed').length, 0);
  return { mode: fix ? 'fix' : 'check', standard: 'WCAG 2.2', pages: pages.length, changedPages, totals, remainingErrors, byCode, files, meta: metaInfo, ai: ai.info, dryRun: Boolean(opts.dryRun) };
}

/** AI 에 물을 글 언어 — 페이지 lang(en-US 그대로) → --lang → 설명 언어 */
function aiLangOf(p, opts) {
  const m = /<html\b[^>]*\blang\s*=\s*["']?([^"'\s>]+)/i.exec(p.html);
  return (m && canonicalLang(m[1])) || (opts.lang && canonicalLang(opts.lang)) || p.metaLang;
}

const AI_BATCH = 40;
/** 문구 제안 받기 — 사이트 전체에서 같은 요소는 한 번만, 캐시(.cache/imagemeta.a11y.json, 내용 해시라 기한 없음)에 있으면 묻지 않는다.
 *  실패하면 거기서 멈추고 받은 것까지만 쓴다(빌드를 막지 않음). → { suggestions: Map<key, text>, info } */
async function aiSuggestions(pages, opts) {
  const info = { used: false, asked: 0, cached: 0, received: 0, empty: 0, calls: 0, prompt_tokens: 0, completion_tokens: 0, error: null };
  const suggestions = new Map();
  if (!opts.enabled) return { suggestions, info };
  if (!opts.apiBase || !opts.apiKey) {
    info.error = 'IMAGEMETA_API_KEY · API 주소가 있어야 문구를 받습니다';
    opts.log(`--ai: ${info.error} — 문구가 필요한 항목은 그대로 둡니다`);
    return { suggestions, info };
  }
  const cacheFile = opts.cacheDir ? join(opts.cacheDir, 'imagemeta.a11y.json') : null;
  let cache = { version: 1, entries: {} };
  if (cacheFile) { try { const j = JSON.parse(await readFile(cacheFile, 'utf8')); if (j && j.version === 1 && j.entries) cache = j; } catch { /* 없음 */ } }
  const client = api({ apiBase: opts.apiBase, apiKey: opts.apiKey, fetch: opts.fetch });
  const seen = new Set();
  let dirty = false;
  try {
    for (const p of pages) {
      const lang = aiLangOf(p, opts);
      const r = auditHtml(p.html, { lang: opts.lang, metas: opts.metasByLang.get(p.metaLang), imageHosts: opts.imageHosts, aiLang: lang, pageInfo: true });
      const need = [];
      for (const i of r.issues) {
        const q = i.aiRequest;
        if (!q || seen.has(q.key)) continue;
        seen.add(q.key);
        const hit = cache.entries[q.key];
        if (hit) { info.cached++; if (hit.text) suggestions.set(q.key, hit.text); continue; }
        need.push(q);
      }
      for (let k = 0; k < need.length; k += AI_BATCH) {
        const chunk = need.slice(k, k + AI_BATCH);
        info.asked += chunk.length;
        const path = relative(opts.root, p.file).split('\\').join('/');
        opts.log(`문구 제안 받는 중 — ${path} ${chunk.length}개`);
        const res = await client.post('/a11y:suggest', { lang, page: { path, ...r.page }, items: chunk });
        info.calls += (res.usage && res.usage.calls) || 0;
        info.prompt_tokens += (res.usage && res.usage.prompt_tokens) || 0;
        info.completion_tokens += (res.usage && res.usage.completion_tokens) || 0;
        const got = new Map((res.items || []).filter((x) => x && x.key && typeof x.text === 'string').map((x) => [x.key, norm(x.text).slice(0, 120)]));
        for (const q of chunk) {
          const t = got.get(q.key) || '';
          cache.entries[q.key] = { text: t, at: new Date().toISOString().slice(0, 10) };
          dirty = true;
          if (t) { suggestions.set(q.key, t); info.received++; } else info.empty++;
        }
      }
    }
    info.used = true;
  } catch (e) {
    info.error = `${e.code ? e.code + ': ' : ''}${String(e.message || e)}`.split(opts.apiKey || '\u0000').join('***');
    opts.log(`문구 제안을 받지 못했습니다(받은 것까지만 씁니다): ${info.error}`);
  }
  if (dirty && cacheFile) { await mkdir(dirname(cacheFile), { recursive: true }); await writeFile(cacheFile, JSON.stringify(cache, null, 1), 'utf8'); }
  return { suggestions, info };
}
