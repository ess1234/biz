// 접근성 진단 · 수정 CLI(imagemeta a11y) 검사 — site/ 를 임시 폴더에 복사해 실제 CLI 를 자식 프로세스로 돌린다.
// 이미지 설명은 가짜 서버(실제 /meta:batch 와 같은 응답 모양). DB · 네트워크 없음.
// 실행: node check.mjs
import { execFile } from 'node:child_process';
import http from 'node:http';
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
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
const seen = { requests: 0, langs: [], auth: new Set() };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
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
  check('check en: 찾은 코드', codes(en) === 'R111E01,R111E01,R111E04,R111E06,R131E06,R131E06,R131E06,R131E06,R131E06,R241E02,R243E02,R311E02,R332W01,R412E01,R412E01,R412E02', codes(en));
  check('check en: 고칠 수 있음 = lang 형식 · 링크 이미지 · 파일 이름 alt · 꾸밈 · 단순 표 th 3 · tabindex',
    codes(en, 'fixable') === 'R111E01,R111E04,R111E06,R131E06,R131E06,R131E06,R243E02,R311E02', codes(en, 'fixable'));
  check('check en: 병합 셀 표 · 로컬 이미지 · 이름 없는 버튼 · iframe 은 손으로', codes(en, 'manual') === 'R111E01,R131E06,R131E06,R241E02,R332W01,R412E01,R412E01,R412E02', codes(en, 'manual'));
  check('check en: 사람이 쓴 정상 alt 는 문제 아님', !en.some((i) => i.snippet.includes(B)));
  check('check en: 설명 언어는 페이지 lang(en_US → en)', en.find((i) => i.code === 'R111E04').fix.to === 'Orange mug');
  const ko = issuesOf(rep, 'ko/index.html');
  check('check ko: 빈 title · alt 없음(ko 설명) · 참조되는 중복 id · 빈 링크', codes(ko) === 'R111E01,R242E02,R244E03,R412W02' && ko.find((i) => i.code === 'R111E01').fix.to === '주황 머그컵', codes(ko));
  const nl = issuesOf(rep, 'nolang.html');
  check('check: --lang 없으면 <html lang> 은 손으로(추측하지 않음)', codes(nl) === 'R311E01' && nl[0].status === 'manual', JSON.stringify(nl[0]));
  check('check: 줄 번호', en.find((i) => i.code === 'R243E02').line === 23, String(en.find((i) => i.code === 'R243E02').line));
  check('API 키는 Authorization: ApiKey 로만 · 출력에 키 없음', [...seen.auth].every((a) => a === `ApiKey ${KEY}`) && !r.out.includes(KEY));

  r = await run(['a11y', 'check', d, '--api-base', base, '--cache-dir', join(work, 'c1'), '--strict']);
  check('check --strict: 남은 오류가 있으면 종료 1 · 사람용 출력', r.code === 1 && r.stdout.includes('R111E04 1.1.1') && r.stdout.includes('index.html'), `code=${r.code}`);

  /* ───────── fix --dry-run ───────── */
  r = await run(['a11y', 'fix', d, '--api-base', base, '--cache-dir', join(work, 'c1'), '--dry-run', '--json']);
  rep = json(r);
  check('fix --dry-run: 고칠 예정만 · 쓰지 않음', rep.dryRun && rep.totals.fixed === 9 && rep.changedPages === 2 && (await read(d, 'index.html')) === before, `fixed=${rep.totals.fixed} changed=${rep.changedPages}`);

  /* ───────── fix --lang en ───────── */
  d = await fresh('fix');
  const reqBefore = seen.requests;
  r = await run(['a11y', 'fix', d, '--api-base', base, '--cache-dir', join(work, 'c2'), '--lang', 'en', '--json']);
  rep = json(r);
  check('fix: 종료 0 · 고침 10(nolang 포함) · 바뀐 페이지 3', r.code === 0 && rep.totals.fixed === 10 && rep.changedPages === 3, `fixed=${rep.totals.fixed} changed=${rep.changedPages}`);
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
  check('fix: 고친 자리 밖은 한 글자도 안 바뀜(주석 · 공백)', h.includes('<!-- 손대면 안 되는 서식:   공백   그대로 -->') && h.split('\n').length === before.split('\n').length
    && strip(h) === strip(before));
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

  /* ───────── 설명 서버 장애 · --no-meta · 주소 없음 ───────── */
  d = await fresh('fail');
  fail500 = true;
  r = await run(['a11y', 'fix', d, '--api-base', base, '--no-cache', '--json']);
  fail500 = false;
  rep = json(r);
  const hf = await read(d, 'index.html');
  check('서버 500: 종료 0 · 경고 · 설명 없이 고칠 것만(lang · 꾸밈 · scope 3 · tabindex)', r.code === 0 && rep.meta.error && rep.totals.fixed === 6 && r.out.includes('받지 못했습니다')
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
