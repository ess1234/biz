/// biz.dossai.app/cli — 고객이 AI 개발 도구(Claude Code · Cursor 등)로 직접 연동해 보는 안내(11-27).
/// 사람은 키를 만들고 한 문장만 말하면 되고, 나머지는 AI 도구가 /cli/AGENTS.md 를 읽고 한다 — "AI 로 편하게 만들어진다"를 느끼게.
/// CLI 는 npm 에 올리기 전이라 /cli/imagemeta.mjs 한 파일로 내려준다(packages/core/scripts/build-cli.mjs).
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import { CONTACT, SITE_BRAND, SiteFoot, SiteTop } from './Landing';
import './site.css';

const AGENT_DOC = 'https://biz.dossai.app/cli/AGENTS.md';
const PROMPT = `${AGENT_DOC} 를 읽고, 이 프로젝트의 이미지를 ${SITE_BRAND} 와 연동해 줘. 바꾸기 전에 무엇을 바꿀지 먼저 보여 줘.`;
const A11Y_PROMPT = `${AGENT_DOC} 를 읽고, 이 사이트의 접근성 문제를 WCAG 2.2 기준으로 찾아 고쳐 줘. 바꾸기 전에 무엇을 바꿀지 먼저 보여 줘.`;

function Copy({ text, label = '복사' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="bs-btn bs-copy" onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); } catch { /* 복사 막힘 — 직접 선택 */ } }}>
      {done ? '복사했어요' : label}
    </button>
  );
}

function Code({ children, copy = true }: { children: string; copy?: boolean }) {
  return (
    <div className="bs-codebox">
      <pre className="bs-code">{children}</pre>
      {copy && <Copy text={children} />}
    </div>
  );
}

export function CliGuidePage() {
  useEffect(() => { document.title = `${SITE_BRAND} — AI 개발 도구로 연동하기`; }, []);
  return (
    <div className="bs">
      <SiteTop />
      <main className="bs-wrap bs-doc">
        <span className="bs-lbl">AI 개발 도구로 연동하기</span>
        <h1>한 문장만 말하세요.<br />나머지는 AI 개발 도구가 합니다.</h1>
        <p className="bs-lead">Claude Code · Cursor 같은 AI 개발 도구에게 아래 문장을 붙여 넣으면, 도구가 이 안내를 읽고 이미지 올리기 · 4개 언어 설명 만들기 · 사이트의 이미지 주소 바꾸기 · 설명(alt) 넣기까지 진행합니다. 사람은 키를 만들고 바뀐 내용을 확인만 하면 됩니다.</p>

        <section className="bs-sec">
          <h2>1. API 키 만들기</h2>
          <p className="bs-lead"><Link to="/login">콘솔</Link>에 로그인 › <b>연동 › API 키</b>에서 <b>"CLI · AI 개발 도구"</b>를 골라 키를 만드세요. 키는 만들 때 한 번만 보입니다. <b>설정 › AI 분석</b>도 켜져 있어야 설명이 만들어집니다.</p>
        </section>

        <section className="bs-sec">
          <h2>2. 키를 환경 변수에 넣기</h2>
          <p className="bs-lead">AI 개발 도구를 여는 터미널에 넣습니다. <b>키를 AI 와의 대화창에 붙여 넣지 마세요</b> — 도구는 환경 변수에서 읽습니다.</p>
          <div className="bs-cards two">
            <div className="bs-card"><h3>Windows PowerShell</h3><Code>{'$env:IMAGEMETA_API_KEY = "만든 키"'}</Code></div>
            <div className="bs-card"><h3>macOS · Linux</h3><Code>{'export IMAGEMETA_API_KEY="만든 키"'}</Code></div>
          </div>
          <p className="bs-small">이 창을 닫으면 사라집니다. 계속 쓰려면 셸 설정 파일이나 비밀 값 관리 도구에 넣으세요. 저장소 파일에는 넣지 마세요.</p>
        </section>

        <section className="bs-sec">
          <h2>3. AI 개발 도구에게 말하기</h2>
          <p className="bs-lead">사이트 소스가 있는 폴더에서 AI 개발 도구를 열고, 이 문장을 그대로 붙여 넣으세요.</p>
          <Code>{PROMPT}</Code>
          <div className="bs-cards two" style={{ marginTop: 16 }}>
            <div className="bs-card"><h3>도구가 하는 일</h3><p>CLI 한 파일 받기 → 올릴 이미지 미리 보여 주기 → 올리기 → 설명이 만들어질 때까지 기다리기 → 소스의 이미지 주소를 영구 주소로 바꾸기 → 빌드 결과에 alt · 구조화 데이터 넣기</p></div>
            <div className="bs-card"><h3>사람이 하는 일</h3><p>도구가 보여 주는 바뀐 내용(diff)을 확인하고, 괜찮으면 배포. 원본 이미지 파일은 지워지지 않고, 바뀌는 건 소스 안의 주소뿐입니다</p></div>
          </div>
        </section>

        <section className="bs-sec">
          <h2>어떻게 바뀌나요</h2>
          <Code copy={false}>{`<!-- 전 -->
<img src="/images/sofa-gray.jpg">

<!-- 후 -->
<img src="https://img.dossai.app/i/3cdeca05-…?w=800"
     alt="밝은 회색 패브릭 3인용 소파, 나무 다리, 쿠션 두 개">`}</Code>
          <p className="bs-small">이미지는 {SITE_BRAND} 가 화면에 맞는 크기 · 형식(WebP · AVIF)으로 빠르게 전달하고, 설명은 페이지 언어(한국어 · 영어 · 일본어 · 중국어)에 맞춰 들어갑니다. 설명은 콘솔에서 언제든 고칠 수 있고, 고치면 몇 분 안에 사이트에 반영됩니다.</p>
        </section>

        <section className="bs-sec">
          <h2>접근성 점검 · 수정 (WCAG 2.2)</h2>
          <p className="bs-lead">같은 CLI 로 빌드 결과를 WCAG 2.2 기준으로 점검하고(KWCAG 2.2 추가 항목 포함, 성공 기준 24개 · 규칙 59개 — 대체 텍스트 · 표 · 목록 · 제목 · 폼 · 자동 재생 · 키보드 · ARIA 등), 화면 모양 · 동작을 바꾸지 않는 것은 바로 고칩니다. 연동 전이어도, API 키가 없어도 됩니다. AI 개발 도구에게는 이렇게 말하세요.</p>
          <Code>{A11Y_PROMPT}</Code>
          <div className="bs-cards two" style={{ marginTop: 16 }}>
            <div className="bs-card"><h3>바로 고치는 것</h3><p>꾸밈 이미지의 빈 alt · {SITE_BRAND} 이미지 설명 alt · 표 머리글 scope · 순서를 흐트러뜨리는 tabindex · 페이지 언어(lang) 형식 · 키보드로 못 누르는 onclick 요소 · 잘못 쓴 ARIA · 중복 속성 · 빈 iframe 제목. 추정으로(보고에 &quot;추정&quot;): 안 보이는 h1 · 제목 단계 · 새 창 안내 · 자동 완성 · 페이지 언어 · 보이는 글과 이름 맞추기</p></div>
            <div className="bs-card"><h3>문구까지 채우는 것 (--ai)</h3><p>페이지 제목 · 이름 없는 링크와 버튼 · ×, » 같은 기호뿐인 이름 · &quot;더보기&quot; 같은 링크 · 입력 레이블 · iframe 제목 · 아이콘 그림 이름 — {SITE_BRAND} 가 페이지 내용을 보고 문구를 지어 넣습니다. 미리 보기로 확인한 뒤 쓰고, 같은 요소는 사이트 전체에서 한 번만 짓습니다</p></div>
          </div>
          <p className="bs-small">--ai 는 API 키와 설정 › AI 분석이 켜져 있어야 하고, 페이지 글 일부를 {SITE_BRAND} 서버로 보냅니다. 지은 문구는 <code>.cache/imagemeta.a11y.json</code> 에 남아 다음 빌드에서 다시 묻지 않으니, CI 에서 빌드한다면 이 파일을 커밋하거나 CI 캐시에 넣으세요(없으면 빌드마다 다시 묻습니다). 빌드가 없는 정적 페이지라면 페이지 스크립트 한 줄에 <code>data-a11y</code> 를 넣어 방문자 브라우저에서 바로 고치는 것들만 고칠 수도 있고, <code>data-a11y="ai"</code> 면 문구까지 채웁니다(요소마다 한 번 지어 저장 — 방문마다 AI 를 부르지 않음). HTML 원문을 점검합니다. 명도 대비 · 터치 영역 크기 · 포커스 표시처럼 화면을 그려야 알 수 있는 항목은 아직 점검하지 않습니다.</p>
        </section>

        <section className="bs-sec">
          <h2>직접 해 보고 싶다면</h2>
          <p className="bs-lead">AI 개발 도구 없이도 같은 명령으로 할 수 있습니다(Node 18 이상).</p>
          <Code>{`curl -fsSL https://biz.dossai.app/cli/imagemeta.mjs -o imagemeta.mjs
node imagemeta.mjs upload public/images
node imagemeta.mjs wait
node imagemeta.mjs rewrite src --public-dir public
npm run build && node imagemeta.mjs inject dist
node imagemeta.mjs a11y check dist        # 접근성 점검 (고치려면 a11y fix dist)`}</Code>
          <p className="bs-small">명령 전체와 규칙은 AI 개발 도구가 읽는 안내와 같습니다: <a href="/cli/AGENTS.md" target="_blank" rel="noreferrer">/cli/AGENTS.md</a> · CLI 파일 해시 <a href="/cli/imagemeta.mjs.sha256" target="_blank" rel="noreferrer">sha256</a></p>
        </section>

        <section className="bs-sec">
          <h2>자주 묻는 것</h2>
          <div className="bs-cards two">
            <div className="bs-card"><h3>키가 AI 회사로 넘어가나요?</h3><p>키는 환경 변수에만 두고 대화에 붙여 넣지 않습니다. 도구는 명령을 실행할 때만 키를 씁니다.</p></div>
            <div className="bs-card"><h3>되돌릴 수 있나요?</h3><p>소스 변경은 git 으로 되돌릴 수 있고, 올린 이미지는 콘솔에서 지우거나 비공개로 바꿀 수 있습니다.</p></div>
            <div className="bs-card"><h3>Vue · React 로 만든 사이트도 되나요?</h3><p>됩니다. 도구가 프로젝트 종류를 보고 방법을 고릅니다. 정적 생성(Nuxt generate · Next export · Astro)은 빌드 결과 HTML 에 alt 를 넣고, SPA 는 페이지 스크립트 한 줄이 화면에서 채웁니다 — SPA 는 JS 를 실행하지 않는 크롤러가 alt 를 못 읽는다는 점은 알아 두세요.</p></div>
            <div className="bs-card"><h3>이미지가 많으면요?</h3><p>같은 사진은 다시 올리지 않습니다. 중간에 끊겨도 다시 돌리면 이어서 진행합니다.</p></div>
            <div className="bs-card"><h3>막히면요?</h3><p>도구가 보여 준 오류 줄을 <a href={`mailto:${CONTACT}`}>{CONTACT}</a> 로 보내 주세요(키는 빼고).</p></div>
          </div>
        </section>

        <section className="bs-cta">
          <div><h2>아직 계정이 없으신가요?</h2><p>무료 이미지 진단부터 받아 보셔도 됩니다.</p></div>
          <Link className="bs-btn primary" to="/#audit">무료 진단 신청</Link>
        </section>
        <SiteFoot />
      </main>
    </div>
  );
}
