// 접근성 진단 · 수정 CLI(imagemeta a11y) 검사 — site/ 를 임시 폴더에 복사해 실제 CLI 를 자식 프로세스로 돌린다.
// 이미지 설명은 가짜 서버(실제 /meta:batch 와 같은 응답 모양). DB · 네트워크 없음.
// 실행: node check.mjs
import { execFile } from 'node:child_process';
import http from 'node:http';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const CLI = join(here, '../../packages/core/bin/imagemeta.js');
const KEY = 'imk_a11y_secret_should_not_leak';
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', C = '33333333-3333-4333-8333-333333333333';
const META = {
  [A]: { rev: 7, cap: { ko: '주황 머그컵', en: 'Orange mug' } },
  [B]: { rev: 7, cap: { ko: '첫 장터의 창업자', en: 'Founder' } },
  [C]: { rev: 7, cap: { ko: '파란 의자', en: 'Blue "camp" chair' } },
};
let fail500 = false;
let aiMode = 'ok';   // ok | 409
const seen = { requests: 0, langs: [], auth: new Set() };
const ai = { bodies: [] };
const AI_TEXT = { title: '캠프 상점', link: '빈 곳으로 가는 링크', button: 'Close', iframe: 'Store map', label: 'Email "address" <x>', area: 'Area' };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/t23/v1/a11y:suggest' && req.method === 'POST') {
    let raw = '';
    req.on('data', (c) => { raw += c; }).on('end', () => {
      const body = JSON.parse(raw);
      ai.bodies.push({ body, auth: req.headers.authorization });
      if (aiMode === '409') { res.writeHead(409, { 'Content-Type': 'application/json' }).end(JSON.stringify({ code: 'AI_DISABLED', message: 'AI 분석이 꺼져 있습니다', retryable: false })); return; }
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ items: body.items.map((i) => ({ key: i.key, text: AI_TEXT[i.kind] })), usage: { calls: 1, prompt_tokens: 900, completion_tokens: 40 } }));
    });
    return;
  }
  if (u.pathname !== '/t23/v1/meta:batch') { res.writeHead(404).end(); return; }
  seen.requests++; seen.auth.add(req.headers.authorization || ''); seen.langs.push(u.searchParams.get('lang'));
  if (fail500) { res.writeHead(500).end('boom'); return; }
  const lang = u.searchParams.get('lang') || 'ko';
  const ids = (u.searchParams.get('ids') || '').split(',').filter(Boolean);
  const items = ids.filter((i) => META[i]).map((i) => ({ id: i, rev: META[i].rev, visibility: 'site', alt: META[i].cap[lang] || META[i].cap.ko, captions: META[i].cap,
    jsonld: { '@context': 'https://schema.org', '@type': 'ImageObject', contentUrl: `https://img.example-cdn.test/i/${i}` } }));
  res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ items, missing: ids.filter((i) => !META[i]) }));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/t23/v1`;

const pass = [], fail = [];
const check = (name, ok, info = '') => { (ok ? pass : fail).push(name); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${info ? `  ${info}` : ''}`); };
const run = (args, env = {}) => new Promise((resolve) => execFile(process.execPath, [CLI, ...args], { env: { ...process.env, IMAGEMETA_API_KEY: KEY, IMAGEMETA_LANG: '', ...env }, encoding: 'utf8' },
  (err, stdout, stderr) => resolve({ code: err ? err.code ?? 1 : 0, stdout, out: stdout + stderr })));
const json = (r) => JSON.parse(r.stdout.trim().split('\n').pop());
const issuesOf = (rep, file) => (rep.files.find((f) => f.file === file) || { issues: [] }).issues;
const codes = (list, status) => list.filter((i) => !status || i.status === status).map((i) => i.code).sort().join(',');
const strip = (html) => html.replace(/ (alt|scope|data-meta-rev)="[^"]*"/g, '').replace(/lang="en[-_]US"/, '').replace(/tabindex="\d"/, '');
const tag = (html, needle) => (html.match(new RegExp(`<[a-z]+\\b[^>]*${needle}[^>]*>`, 'i')) || [''])[0];

const work = await mkdtemp(join(tmpdir(), 'imagemeta-a11y-'));
const fresh = async (name) => { const d = join(work, name); await cp(join(here, 'site'), d, { recursive: true }); return d; };
const read = (d, f) => readFile(join(d, f), 'utf8');
try {
  /* ───────── check: 찾기만, 쓰지 않음 ───────── */
  let d = await fresh('check');
  const before = await read(d, 'index.html');
  let r = await run(['a11y', 'check', d, '--api-base', base, '--cache-dir', join(work, 'c1'), '--json']);
  let rep = json(r);
  check('check: 종료 0 · 페이지 3 · WCAG 2.2', r.code === 0 && rep.pages === 3 && rep.standard === 'WCAG 2.2' && rep.mode === 'check', `code=${r.code}`);
  check('check: 파일을 쓰지 않음', (await read(d, 'index.html')) === before && rep.changedPages === 0);
  const en = issuesOf(rep, 'index.html');
  check('check en: 찾은 코드', codes(en) === 'R111E01,R111E01,R111E04,R111E06,R131E06,R131E06,R131E06,R131E06,R131E06,R135W01,R241E02,R243E02,R246W01,R311E02,R332W01,R412E01,R412E01,R412E02', codes(en));
  check('check en: 고칠 수 있음 = lang 형식 · 링크 이미지 · 파일 이름 alt · 꾸밈 · 단순 표 th 3 · tabindex · 건너뛰기 링크 · h1 · 역할 오타',
    codes(en, 'fixable') === 'R111E01,R111E04,R111E06,R131E06,R131E06,R131E06,R135W01,R241E02,R243E02,R246W01,R311E02,R412E02', codes(en, 'fixable'));
  check('check en: 추정 고침은 source guess(이메일 autocomplete · h1 · 역할 오타)', en.filter((i) => i.fix && i.fix.source === 'guess').map((i) => i.code).sort().join() === 'R135W01,R246W01,R412E02'
    && en.find((i) => i.code === 'R412E02').fix.to === 'button' && en.find((i) => i.code === 'R246W01').fix.to === 'Camp Shop');
  check('check en: 병합 셀 표 · 로컬 이미지 · 이름 없는 버튼 · iframe 은 손으로', codes(en, 'manual') === 'R111E01,R131E06,R131E06,R332W01,R412E01,R412E01', codes(en, 'manual'));
  check('check en: 사람이 쓴 정상 alt 는 문제 아님', !en.some((i) => i.snippet.includes(B)));
  check('check en: 설명 언어는 페이지 lang(en_US → en)', en.find((i) => i.code === 'R111E04').fix.to === 'Orange mug');
  const ko = issuesOf(rep, 'ko/index.html');
  check('check ko: 빈 title · alt 없음(ko 설명) · 참조되는 중복 id · 빈 링크', codes(ko) === 'R111E01,R242E02,R244E03,R246W01,R412W02' && ko.find((i) => i.code === 'R111E01').fix.to === '주황 머그컵', codes(ko));
  const nl = issuesOf(rep, 'nolang.html');
  const nl1 = nl.find((i) => i.code === 'R311E01');
  check('check: --lang 없으면 <html lang> 은 본문 글자로 짐작(추정, "Hello" → en)', nl1.status === 'fixable' && nl1.fix.to === 'en' && nl1.fix.source === 'guess', JSON.stringify(nl1));
  check('check: 줄 번호', en.find((i) => i.code === 'R243E02').line === 23, String(en.find((i) => i.code === 'R243E02').line));
  check('API 키는 Authorization: ApiKey 로만 · 출력에 키 없음', [...seen.auth].every((a) => a === `ApiKey ${KEY}`) && !r.out.includes(KEY));

  r = await run(['a11y', 'check', d, '--api-base', base, '--cache-dir', join(work, 'c1'), '--strict']);
  check('check --strict: 남은 오류가 있으면 종료 1 · 사람용 출력', r.code === 1 && r.stdout.includes('R111E04 1.1.1') && r.stdout.includes('index.html'), `code=${r.code}`);

  /* ───────── fix --dry-run ───────── */
  r = await run(['a11y', 'fix', d, '--api-base', base, '--cache-dir', join(work, 'c1'), '--dry-run', '--json']);
  rep = json(r);
  check('fix --dry-run: 고칠 예정만 · 쓰지 않음', rep.dryRun && rep.totals.fixed === 15 && rep.changedPages === 3 && (await read(d, 'index.html')) === before, `fixed=${rep.totals.fixed} changed=${rep.changedPages}`);

  /* ───────── fix --lang en ───────── */
  d = await fresh('fix');
  const reqBefore = seen.requests;
  r = await run(['a11y', 'fix', d, '--api-base', base, '--cache-dir', join(work, 'c2'), '--lang', 'en', '--json']);
  rep = json(r);
  check('fix: 종료 0 · 고침 15(nolang 포함) · 바뀐 페이지 3', r.code === 0 && rep.totals.fixed === 15 && rep.changedPages === 3, `fixed=${rep.totals.fixed} changed=${rep.changedPages}`);
  check('fix: 설명은 언어별 1회씩 요청(en · ko)', seen.requests - reqBefore === 2, `requests=${seen.requests - reqBefore}`);
  const h = await read(d, 'index.html');
  check('fix: lang en_US → en-US', h.includes('<html lang="en-US">'));
  check('fix: 링크 이미지 alt + data-meta-rev', tag(h, A).includes('alt="Orange mug" data-meta-rev="7"'), tag(h, A));
  check('fix: 파일 이름 alt → 설명(따옴표 이스케이프) · 자기닫힘 유지', tag(h, C).includes('alt="Blue &quot;camp&quot; chair" data-meta-rev="7" />'), tag(h, C));
  check('fix: 사람이 쓴 alt 유지', tag(h, B).includes('alt="Our founder at the first market"') && !tag(h, B).includes('data-meta-rev'));
  check('fix: 꾸밈 이미지 alt=""', tag(h, 'wave').includes('role="presentation" alt=""'), tag(h, 'wave'));
  check('fix: 로컬 이미지는 그대로', tag(h, 'local/photo').endsWith('src="/local/photo.jpg">'));
  check('fix: 단순 표 scope col · col · row', h.includes('<th scope="col">Item</th><th scope="col">Price</th>') && h.includes('<th scope="row">Tent</th>'));
  check('fix: 병합 셀 표는 그대로', h.includes('<tr><th colspan="2">Merged</th></tr>') && h.includes('<tr><th>A</th><td>1</td></tr>'));
  check('fix: tabindex 5 → 0', h.includes('<div tabindex="0">focus me</div>'));
  check('fix: 건너뛰기 링크 → 있는 main id · 역할 오타 buton → button · 안 보이는 h1 에 <title>', h.includes('<a href="#main">Skip to content</a>') && h.includes('<div role="button">x</div>')
    && /<main id="main"><h1 style="position:absolute;[^"]*">Camp Shop<\/h1>content<\/main>/.test(h));
  const undo = (x) => strip(x).replace('href="#main">Skip', 'href="#content">Skip').replace('role="button">x', 'role="buton">x').replace(/<h1 style="[^"]*">Camp Shop<\/h1>/, '').replace(' autocomplete="email"', '');
  check('fix: 고친 자리 밖은 한 글자도 안 바뀜(주석 · 공백)', h.includes('<!-- 손대면 안 되는 서식:   공백   그대로 -->') && h.split('\n').length === before.split('\n').length
    && undo(h) === strip(before));
  check('fix: --lang 이 있으면 <html lang> 넣음', (await read(d, 'nolang.html')).includes('<html lang="en">'));
  check('fix: JS 번들은 그대로', (await read(d, 'app.js')).includes('`<img src="/x.png">`'));
  const k = await read(d, 'ko/index.html');
  check('fix ko: 한국어 설명 · 빈 title 은 그대로(손으로)', tag(k, A).includes('alt="주황 머그컵"') && k.includes('<title></title>'));

  r = await run(['a11y', 'fix', d, '--api-base', base, '--cache-dir', join(work, 'c2'), '--lang', 'en', '--json']);
  rep = json(r);
  check('fix 두 번째: 바뀐 페이지 0 · 고칠 것 0(다시 돌려도 같음)', rep.changedPages === 0 && rep.totals.fixed === 0, `changed=${rep.changedPages} fixed=${rep.totals.fixed}`);
  const afterFix = await read(d, 'index.html');
  r = await run(['inject', d, '--api-base', base, '--cache-dir', join(work, 'c2'), '--no-jsonld', '--json']);
  check('fix 뒤 inject: 같은 rev 라 alt 를 다시 쓰지 않음', r.code === 0 && json(r).altAdded === 0 && (await read(d, 'index.html')) === afterFix, r.out.slice(0, 120));

  /* ───────── 2단계: fix --ai (문구 제안) ───────── */
  d = await fresh('ai');
  await writeFile(join(d, 'copy.html'), await read(d, 'index.html'));   // 같은 요소는 사이트 전체에서 한 번만 묻는지
  r = await run(['a11y', 'fix', d, '--api-base', base, '--cache-dir', join(work, 'c3'), '--lang', 'en', '--ai', '--json']);
  rep = json(r);
  check('ai: 종료 0 · AI 문구 8(en 3 · copy 3 · ko 2) · 요청 2번(copy 는 같은 요소라 안 물음)', r.code === 0 && rep.totals.ai === 8 && ai.bodies.length === 2 && rep.ai.received === 5,
    `ai=${rep.totals.ai} bodies=${ai.bodies.length} received=${rep.ai.received}`);
  const enBody = ai.bodies.find((b) => ['index.html', 'copy.html'].includes(b.body.page.path));   // 둘 중 먼저 읽힌 쪽만 묻는다
  const koBody = ai.bodies.find((b) => b.body.page.path === 'ko/index.html');
  check('ai: 페이지 언어 그대로(en-US · ko) · 종류 · 페이지 글 · 키는 Authorization 으로만', enBody && koBody && enBody.body.lang === 'en-US' && koBody.body.lang === 'ko'
    && enBody.body.items.map((i) => i.kind).sort().join() === 'button,iframe,label' && koBody.body.items.map((i) => i.kind).sort().join() === 'link,title'
    && enBody.body.page.title === 'Camp Shop' && enBody.body.page.text.includes('focus me') && ai.bodies.every((b) => b.auth === `ApiKey ${KEY}`) && !JSON.stringify(ai.bodies.map((b) => b.body)).includes(KEY));
  check('ai: iframe 은 src 를 href 로 · 주변 글', enBody.body.items.find((i) => i.kind === 'iframe').href === 'https://maps.example.test/embed');
  const ha = await read(d, 'index.html');
  check('ai: 버튼 aria-label · iframe title · 입력 aria-label(이스케이프)', ha.includes('<button aria-label="Close"></button>') && ha.includes('<iframe src="https://maps.example.test/embed" title="Store map"></iframe>')
    && /<input type="email" placeholder="Email"( autocomplete="email")? aria-label="Email &quot;address&quot; &lt;x>"( autocomplete="email")?>/.test(ha), (ha.match(/<input type="email"[^>]*>/) || [''])[0]);
  const ka = await read(d, 'ko/index.html');
  check('ai ko: 빈 <title> 채움 · 빈 링크 aria-label', ka.includes('<title>캠프 상점</title>') && ka.includes('<a href="/empty" aria-label="빈 곳으로 가는 링크"></a>'));
  check('ai: 사람용 출력에 (AI) 표시', (await run(['a11y', 'fix', await fresh('ai-human'), '--api-base', base, '--cache-dir', join(work, 'c3'), '--ai'])).stdout.includes('(AI)'));
  const nBodies = ai.bodies.length;
  r = await run(['a11y', 'fix', d, '--api-base', base, '--cache-dir', join(work, 'c3'), '--lang', 'en', '--ai', '--json']);
  check('ai 두 번째: 바뀐 페이지 0 · 요청 0', json(r).changedPages === 0 && ai.bodies.length === nBodies);
  d = await fresh('ai-cache');
  r = await run(['a11y', 'fix', d, '--api-base', base, '--cache-dir', join(work, 'c3'), '--lang', 'en', '--ai', '--json']);
  rep = json(r);
  check('ai 캐시: 새 폴더여도 같은 요소는 캐시에서 · 요청 0', rep.totals.ai === 5 && rep.ai.cached === 5 && ai.bodies.length === nBodies, `ai=${rep.totals.ai} cached=${rep.ai.cached}`);

  aiMode = '409';
  d = await fresh('ai-409');
  r = await run(['a11y', 'fix', d, '--api-base', base, '--cache-dir', join(work, 'c4'), '--lang', 'en', '--ai', '--json']);
  rep = json(r);
  aiMode = 'ok';
  check('ai 409(AI 꺼짐): 종료 0 · 경고 · AI 문구 0 · 다른 수정은 그대로', r.code === 0 && rep.totals.ai === 0 && /AI_DISABLED/.test(rep.ai.error) && rep.totals.fixed === 15 && r.out.includes('받지 못했습니다'),
    `fixed=${rep.totals.fixed} err=${rep.ai.error}`);
  const nb = ai.bodies.length;
  r = await run(['a11y', 'fix', await fresh('ai-nokey'), '--api-base', base, '--no-cache', '--ai', '--json'], { IMAGEMETA_API_KEY: '' });
  check('ai 키 없음: 요청 0 · 경고', ai.bodies.length === nb && json(r).ai.error && r.out.includes('--ai:'));
  r = await run(['a11y', 'check', await fresh('ai-check'), '--api-base', base, '--no-cache', '--ai', '--json']);
  check('check --ai: AI 를 부르지 않음 · 경고', ai.bodies.length === nb && r.out.includes('fix 에서만'));

  /* ───────── 기호뿐인 이름(×, », ☰ …) ───────── */
  d = await fresh('sym');
  await writeFile(join(d, 'sym.html'), `<!doctype html>
<html lang="en"><head><title>Symbols</title></head><body>
<div class="modal"><p>Get 10% off</p><button class="close">×</button></div>
<button class="menu">☰</button>
<a href="/page/2">»</a>
<div role="button" tabindex="0">+</div>
<input type="submit" value="→">
<button aria-label="Close">×</button><button>X</button><a href="/next">Next »</a><input type="submit">
</body></html>`);
  r = await run(['a11y', 'check', d, '--no-meta', '--json']);
  const sym = issuesOf(json(r), 'sym.html').filter((i) => i.code !== 'R246W01');   // h1 없음은 이 검사와 상관없음
  check('기호뿐: 버튼 × · ☰ · role=button + · submit → 는 R412W03(경고), 링크 » 는 R244E01(오류)', codes(sym) === 'R244E01,R412W03,R412W03,R412W03,R412W03'
    && sym.find((i) => i.code === 'R244E01').severity === 'error' && sym.find((i) => i.code === 'R412W03').severity === 'warning', codes(sym));
  check('기호뿐: aria-label 이 있으면 · 글자 X · "Next »" · 기본 submit 은 문제 아님', sym.every((i) => !/aria-label|>X<|Next|type="submit">$/.test(i.snippet)) && sym.length === 5);
  const nSym = ai.bodies.length;
  r = await run(['a11y', 'fix', d, '--api-base', base, '--no-cache', '--no-meta', '--ai', '--json']);
  const symBody = ai.bodies.slice(nSym).find((b) => b.body.page.path === 'sym.html');
  const hs = await read(d, 'sym.html');
  check('기호뿐 --ai: 지금 기호와 주변 글을 AI 에 줌 · aria-label 로 채움', symBody && symBody.body.items.some((i) => i.context.includes('"×"') && i.context.includes('Get 10% off'))
    && hs.includes('<button class="close" aria-label="Close">×</button>') && hs.includes('<a href="/page/2" aria-label="빈 곳으로 가는 링크">»</a>'), (hs.match(/<button class="close"[^>]*>/) || [''])[0]);
  r = await run(['a11y', 'check', d, '--no-meta', '--json']);
  check('기호뿐 --ai 뒤: 다시 잡지 않음', issuesOf(json(r), 'sym.html').length === 0, codes(issuesOf(json(r), 'sym.html')));

  /* ───────── 12-03 추가 규칙(원문만으로 판정) ───────── */
  d = await fresh('more');
  await writeFile(join(d, 'more.html'), `<!doctype html>
<html lang="en"><head><title>More rules</title><meta http-equiv="refresh" content="30"></head><body>
<h1>Shop</h1>
<h3>Skipped</h3>
<h2></h2>
<svg role="img" viewBox="0 0 1 1"></svg>
<svg role="img"><title>Logo</title></svg>
<object data="/a.pdf"></object>
<object data="/b.pdf">Annual report PDF</object>
<audio src="/a.mp3" autoplay></audio>
<video src="/v.mp4" autoplay muted loop></video>
<video src="/v2.mp4" controls></video>
<video src="/v3.mp4" controls><track kind="captions" src="/c.vtt"></video>
<marquee>Sale</marquee>
<blink>New</blink>
<div><li>orphan</li></div>
<ul><li>ok</li><div>bad</div></ul>
<p>Press the red button to continue.</p>
<p>오른쪽 버튼을 누르세요</p>
<form><label><input type="radio" name="size" value="s"> S</label><label><input type="radio" name="size" value="m"> M</label></form>
<fieldset><legend>Color</legend><label><input type="radio" name="c"> R</label><label><input type="radio" name="c"> G</label></fieldset>
<label>Email <input type="email" autocomplete="emial"></label>
<label>Phone <input type="tel" autocomplete="work tel"></label>
<label>Ship <input autocomplete="section-a shipping street-address"></label>
<label>Password <input type="password" autocomplete="off" onpaste="return false"></label>
<label>Sort <select onchange="this.form.submit()"><option>a</option></select></label>
<div onclick="go()">Open</div>
<button onclick="go()">Go</button>
<span onmouseover="tip()" tabindex="0">tip</span>
<a href="/x"><button>Buy</button></a>
<div aria-hidden="true"><a href="/hidden">Hidden link</a></div>
<div aria-hidden="true"><a href="/h2" tabindex="-1">Skip me</a></div>
<span aria-lable="x">typo</span>
<button aria-expanded="yes">Menu</button>
<input aria-describedby="nope" aria-label="Code">
<a href="/news">Read more</a>
<span id="h-news">News</span><a href="/news2" aria-describedby="h-news">Read more</a>
<a href="/cart" aria-label="Shopping bag">Cart</a>
<a href="/cart2" aria-label="Cart, 3 items">Cart</a>
<p lang="en_GB">Colour</p>
<p lang="zz-!!">x</p>
<span lang="ja">日本</span>
</body></html>`);
  await writeFile(join(d, 'redirect.html'), '<!doctype html><html lang="en"><head><title>Moved</title><meta http-equiv="refresh" content="0; url=/new"></head><body><p>Moved</p></body></html>');
  r = await run(['a11y', 'check', d, '--no-meta', '--json']);
  rep = json(r);
  const more = issuesOf(rep, 'more.html');
  const MORE = 'R111E07,R111E08,R121W01,R122W01,R131E01,R131E02,R131W01,R131W02,R133W01,R133W01,R135E01,R142E01,R211E01,R211W01,R221E01,R222E01,R222E02,R222W01,'
    + 'R244W01,R246E01,R253E01,R312E01,R312E01,R322W01,R338E01,R338W01,R412E03,R412E04,R412E05,R412E06,R412E07';
  check('추가 규칙: 원문으로 잡는 코드 31개(정상 예시는 안 잡음)', codes(more) === MORE, codes(more));
  check('추가 규칙: 0초 리디렉션은 문제 아님', issuesOf(rep, 'redirect.html').length === 0, codes(issuesOf(rep, 'redirect.html')));
  check('추가 규칙: 기준 24개(KWCAG 로 더한 3.2.5 · 4.1.1 포함) · AA 표시', new Set(Object.values((await import('../../packages/core/src/a11y.js')).RULES).map((x) => x.sc)).size === 24
    && rep.byCode.R135E01.sc === '1.3.5');
  check('추가 규칙: 고칠 수 있는 것 16 · 모르는 lang 값은 글자로 짐작하거나 지움', codes(more, 'fixable') === 'R131E01,R131E02,R131W01,R135E01,R211E01,R211W01,R246E01,R253E01,R312E01,R312E01,R338E01,R338W01,R412E04,R412E05,R412E06,R412E07' && more.find((i) => i.code === 'R312E01' && i.status === 'fixable').fix.to === 'en-GB', codes(more, 'fixable'));
  r = await run(['a11y', 'fix', d, '--no-meta', '--json']);
  const hm = await read(d, 'more.html');
  check('추가 규칙 fix: <p lang="en-GB"> · 다시 돌리면 고칠 것 0', hm.includes('<p lang="en-GB">Colour</p>') && json(await run(['a11y', 'fix', d, '--no-meta', '--json'])).totals.fixed === 0);
  check('onclick fix: tabindex 0 · role button · Enter/Space onkeydown · <button onclick> 는 그대로',
    hm.includes(`<div onclick="go()" tabindex="0" role="button" onkeydown="if(event.target===this&amp;&amp;(event.key==='Enter'||event.key===' ')){event.preventDefault();this.click()}">Open</div>`)
    && hm.includes('<button onclick="go()">Go</button>'), (hm.match(/<div onclick[^>]*>/) || [''])[0]);
  {   // 고친 onkeydown 이 실제로 Enter 에 클릭하는지 — 속성 값을 함수로 돌려 본다
    const v = hm.match(/onkeydown="([^"]*)"/)[1].replace(/&amp;/g, '&');
    let clicks = 0, prevented = 0;
    const self = { click: () => clicks++ };
    const fire = (key, target = self) => new Function('event', v).call(self, { key, target, preventDefault: () => prevented++ });
    fire('Enter'); fire(' '); fire('a'); fire('Enter', {});
    check('onclick fix: Enter · Space 에 클릭, 다른 키 · 안쪽 요소에서 온 키는 무시', clicks === 2 && prevented === 2, `clicks=${clicks}`);
  }
  // "더보기" 링크 --ai: 보이는 글을 name 으로 보내고, aria-describedby · aria-label 이 있는 링크는 묻지 않는다
  ai.bodies.length = 0;
  r = await run(['a11y', 'fix', d, '--no-meta', '--api-base', base, '--cache-dir', join(work, 'c-more'), '--ai', '--json']);
  const sent = ai.bodies.flatMap((b) => b.body.items).filter((i) => i.name === 'Read more');
  const hm2 = await read(d, 'more.html');
  check('"더보기" --ai: 보이는 글 name · 목적 없음 안내를 보냄 · 1개만 · aria-label 넣음', sent.length === 1 && sent[0].kind === 'link' && sent[0].href === '/news'
    && sent[0].context.startsWith('visible text "Read more"') && hm2.includes(`<a href="/news" aria-label="${AI_TEXT.link}">Read more</a>`), JSON.stringify(sent).slice(0, 200));

  /* ───────── 12-04 KWCAG 로 더한 규칙 · 1·2단계 고침 ───────── */
  d = await fresh('kw');
  await writeFile(join(d, 'kw.html'), `<!doctype html>
<html lang="kr"><head><title>KW</title></head><body>
<main id="m"><h1>Shop</h1>
<img src="/a.png" alt="logo" alt="x">
<p id="dup">a</p><p id="dup">b</p>
<iframe src="about:blank"></iframe>
<a href="/a" target="_blank">Help</a>
<a href="/b" target="_blank">Help (새 창)</a>
<a href="/one">Buy</a><a href="/two">Buy</a>
<a href="/p"><img src="/p.png" alt="Product"> Product</a>
<form><label>PW <input type="password"></label></form>
<form><label>Old <input type="password"></label><label>New <input type="password"></label></form>
</main></body></html>`);
  r = await run(['a11y', 'check', d, '--no-meta', '--json']);
  const kw = issuesOf(json(r), 'kw.html');
  check('KWCAG: lang kr · 중복 속성 · 중복 id · 빈 프레임 · 새 창 · 같은 글 다른 곳 · 이미지+글 · 비밀번호', codes(kw) === 'R111W01,R244W02,R244W02,R311E02,R325W01,R338W01,R338W01,R338W01,R411E01,R411E02,R412E01', codes(kw));
  check('KWCAG: 고칠 것 · 추정 표시', codes(kw, 'fixable') === 'R111W01,R311E02,R325W01,R338W01,R338W01,R338W01,R411E01,R412E01'
    && kw.filter((i) => i.fix && i.fix.source === 'guess').map((i) => i.code).sort().join() === 'R325W01,R338W01,R338W01,R338W01'
    && kw.find((i) => i.code === 'R411E01').fix.to === null, codes(kw, 'fixable'));
  r = await run(['a11y', 'fix', d, '--no-meta', '--json']);
  const hk = await read(d, 'kw.html');
  check('KWCAG fix: lang="ko" · 두 번째 alt 지움 · iframe title="빈 프레임" · 새 창 title(페이지 언어) · 이미지 alt=""',
    hk.includes('<html lang="ko">') && hk.includes('<img src="/a.png" alt="logo">') && hk.includes('<iframe src="about:blank" title="빈 프레임"></iframe>')
    && hk.includes('<a href="/a" target="_blank" title="새 창">Help</a>') && hk.includes('<a href="/b" target="_blank">Help (새 창)</a>') && hk.includes('<img src="/p.png" alt=""> Product'), hk);
  check('KWCAG fix: 비밀번호 칸 하나면 current-password, 둘이면 new-password · 중복 id · 같은 글 링크는 그대로',
    hk.includes('PW <input type="password" autocomplete="current-password">') && hk.includes('Old <input type="password" autocomplete="new-password">')
    && hk.includes('<p id="dup">a</p><p id="dup">b</p>') && hk.includes('<a href="/one">Buy</a><a href="/two">Buy</a>'));
  check('KWCAG fix: 다시 돌리면 고칠 것 0', json(await run(['a11y', 'fix', d, '--no-meta', '--json'])).totals.fixed === 0);
  {   // 12-03 규칙 쪽 고침 결과(more.html — 위에서 fix 함)
    const m = await read(join(work, 'more'), 'more.html');
    check('추가 규칙 fix: 건너뛴 제목 aria-level · 빈 h2 role=none · li 묶음 role=list · 라디오를 품은 게 form 이면 묶지 않음(손으로)',
      /<h3 aria-level="2">Skipped<\/h3>/.test(m) && m.includes('<h2 role="none"></h2>') && m.includes('<div role="list"><li>orphan</li></div>') && !/role="radiogroup"/.test(m),
      (m.match(/<h3[^>]*>|<h2[^>]*>|<div role="list">|<form[^>]*>/g) || []).join(' '));
    check('추가 규칙 fix: autocomplete 오타 email · aria-lable → aria-label · yes → true · 없는 id 참조 지움 · 링크 안 버튼 role=none',
      m.includes('autocomplete="email"') && m.includes('<span aria-label="x">typo</span>') && m.includes('aria-expanded="true"')
      && !m.includes('aria-describedby="nope"') && /<a href="\/x"><button[^>]*role="none"/.test(m), (m.match(/<a href="\/x">[^\n]*/) || [''])[0]);
    check('추가 규칙 fix: 마우스만 → onfocus · 비밀번호 off → current-password · aria-hidden 안 링크는 그대로(CLI 는 찾기만)',
      /<span onmouseover="tip\(\)" tabindex="0" onfocus="tip\(\)">/.test(m) && /type="password" autocomplete="current-password"/.test(m) && m.includes('<a href="/hidden">Hidden link</a>'),
      (m.match(/<span onmouseover[^>]*>|<input type="password"[^>]*>|<a href="\/hidden"[^>]*>/g) || []).join(' '));
  }

  {   // 12-04 검토 뒤 더 고침(more.html — 위에서 fix 함)
    const m = await read(join(work, 'more'), 'more.html');
    check('검토 고침: ul 안 div → role=listitem · aria-label 앞에 보이는 글 · 모르는 lang 은 지움 · 막기만 하는 onpaste 지움',
      m.includes('<div role="listitem">bad</div>') && m.includes('<a href="/cart" aria-label="Cart, Shopping bag">Cart</a>') && m.includes('<p>x</p>')
      && !m.includes('onpaste'), (m.match(/<div role="listitem">[^<]*|<a href="\/cart"[^>]*>|<p[^>]*>x|onpaste="[^"]*"/g) || []).join(' '));
  }
  d = await fresh('h1empty');
  await writeFile(join(d, 'h1e.html'), '<!doctype html><html><head><title>Tienda</title></head><body><h1></h1><p lang="??">안녕하세요 반가워요</p><span aria-live="loud">x</span><p>Hola, bienvenidos a la tienda</p></body></html>');
  r = await run(['a11y', 'fix', d, '--no-meta', '--json']);
  const he = await read(d, 'h1e.html');
  check('검토 고침: 빈 h1 → role=none + 안 보이는 h1(<title>) · 요소 lang ?? → 글자로 ko · 틀린 aria 값 지움 · <html lang> 짐작',
    he.includes('<h1 role="none"></h1>') && /<body><h1 style="[^"]*">Tienda<\/h1>/.test(he) && he.includes('<p lang="ko">') && he.includes('<span>x</span>') && /<html lang="(en|ko)">/.test(he), he);
  check('검토 고침: 다시 돌리면 고칠 것 0', json(await run(['a11y', 'fix', d, '--no-meta', '--json'])).totals.fixed === 0);

  /* ───────── 설명 서버 장애 · --no-meta · 주소 없음 ───────── */
  d = await fresh('fail');
  fail500 = true;
  r = await run(['a11y', 'fix', d, '--api-base', base, '--no-cache', '--json']);
  fail500 = false;
  rep = json(r);
  const hf = await read(d, 'index.html');
  check('서버 500: 종료 0 · 경고 · 설명 없이 고칠 것만(lang · 꾸밈 · scope 3 · tabindex · 건너뛰기 · 역할 · h1 2 · 이메일 · nolang 짐작)', r.code === 0 && rep.meta.error && rep.totals.fixed === 12 && r.out.includes('받지 못했습니다')
    && !tag(hf, A).includes('alt=') && hf.includes('<html lang="en-US">'), `fixed=${rep.totals.fixed}`);
  check('서버 500: 출력에 키 없음', !r.out.includes(KEY));

  const n = seen.requests;
  d = await fresh('nometa');
  r = await run(['a11y', 'check', d, '--api-base', base, '--no-meta', '--json']);
  rep = json(r);
  check('--no-meta: 요청 0 · 설명 필요한 alt 는 손으로', seen.requests === n && issuesOf(rep, 'index.html').find((i) => i.code === 'R111E04').status === 'manual');
  r = await run(['a11y', 'check', d, '--json'], { IMAGEMETA_API_BASE: '' });
  check('주소 없음: 종료 0 · 진단은 됨', r.code === 0 && json(r).totals.issues > 0 && r.out.includes('--api-base 가 없어'), `code=${r.code}`);

  r = await run(['a11y', 'repair', d]);
  check('사용법 오류: 종료 2', r.code === 2);
  r = await run(['a11y', 'check', join(work, 'none')]);
  check('없는 폴더: 종료 2', r.code === 2);
} finally {
  server.close();
  await rm(work, { recursive: true, force: true });
}
console.log(`\n${pass.length}/${pass.length + fail.length} 통과`);
process.exitCode = fail.length ? 1 : 0;
