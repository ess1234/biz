// 페이지 스크립트 data-a11y="ai" 검사용 가짜 /a11y:texts (12-03). DB · AI 없음 — 받은 요청을 기록하고 종류별 문구를 돌려준다.
// 사용: node fake-api.mjs [포트=5198]  · GET /log 로 받은 요청 보기 · GET /reset 으로 비우기
// 서버(dos)처럼: 키 · 출처가 맞을 때만 답하고(ACAO), 같은 요소(종류 · 태그 · 이름 · href)는 한 번만 "짓는다". GET 은 읽기만(빠진 것은 missing)
import { createServer } from 'node:http';

const port = Number(process.argv[2] || 5198);
const KEY = 'pk_' + 'a'.repeat(24);
const ALLOWED = ['http://localhost:5199', 'http://127.0.0.1:5199'];
const TEXT = { ko: { title: '테스트 페이지', link: '장바구니 보기', button: '닫기', iframe: '매장 위치 지도', label: '이메일 주소', area: '본사 위치', image: '재활용 표시' },
  en: { title: 'Test page', link: 'View cart', button: 'Close', iframe: 'Store map', label: 'Email address', area: 'Head office', image: 'Recycled badge' } };
let log = [];
const store = new Map();

createServer((req, res) => {
  const u = new URL(req.url, `http://${req.headers.host}`);
  const origin = req.headers.origin;
  const send = (code, obj, acao) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(acao ? { 'Access-Control-Allow-Origin': acao } : {}) }); res.end(JSON.stringify(obj)); };
  if (req.method === 'GET' && u.pathname === '/log') return send(200, { log, stored: store.size }, '*');
  if (req.method === 'GET' && u.pathname === '/reset') { log = []; store.clear(); return send(200, { ok: true }, '*'); }
  if (req.method === 'OPTIONS') { log.push({ preflight: true, origin }); res.writeHead(405); return res.end(); }   // 사전 요청이 오면 안 된다
  const fpOf = (lang, path, it) => JSON.stringify([it.kind, lang, it.html, it.name || '', it.href || '', it.kind === 'title' ? path : '']);
  if (req.method === 'GET' && u.pathname === '/t23/v1/a11y:texts') {   // 읽기만(12-03) — 주소에 출처(o)가 들어 있어야 하고 실제 출처와 같아야 함
    const entry = { method: 'GET', origin, key: u.searchParams.get('key'), o: u.searchParams.get('o') };
    log.push(entry);
    if (entry.key !== KEY || !ALLOWED.includes(origin) || entry.o !== origin) return send(404, { error: 'NOT_FOUND' });
    const q = JSON.parse(u.searchParams.get('q') || '{}');
    entry.q = q;
    const its = q.items.map(([kind, html, name, href]) => ({ kind, html, name, href }));
    const items = [], missing = [];
    its.forEach((it, i) => { const t = store.get(fpOf(q.lang, q.path, it)); if (t) items.push({ i, text: t }); else missing.push(i); });
    return send(200, { items, missing, status: 'ok' }, origin);
  }
  if (req.method !== 'POST' || u.pathname !== '/t23/v1/a11y:texts') return send(404, { error: 'not found' });
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    const entry = { method: 'POST', origin, contentType: req.headers['content-type'], key: u.searchParams.get('key') };
    log.push(entry);
    if (entry.key !== KEY || !ALLOWED.includes(origin)) return send(404, { error: 'NOT_FOUND' });
    let body;
    try { body = JSON.parse(raw); } catch { return send(400, { error: 'VALIDATION_FAILED' }, origin); }
    entry.body = body;
    const base = TEXT[(body.lang || 'en').slice(0, 2)] || TEXT.en;
    let generated = 0;
    const items = body.items.map((it, i) => {
      const fp = fpOf(body.lang, body.page.path, it);
      if (!store.has(fp)) { store.set(fp, it.name === '더보기' ? '더보기 공지사항' : it.name === '구매' ? (it.href === '/buy/tent' ? '구매 텐트' : '구매 침낭') : it.name === '+' ? '수량 늘리기' : it.name === '−' ? '수량 줄이기' : base[it.kind]); generated++; }
      return { i, text: store.get(fp) };
    });
    entry.generated = generated;
    send(200, { items, status: 'ok', generated }, origin);
  });
}).listen(port, '127.0.0.1', () => console.log(`fake a11y api http://127.0.0.1:${port}`));
