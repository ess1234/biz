/**
 * 접근성 진단 · 수정 (WCAG 2.2) — 빌드 결과 HTML 을 정적으로 본다. 빌드 도구와 상관없이 결과 폴더만.
 *
 *   import { auditHtml, a11yDir } from '@imagemeta/core/a11y'
 *   const r = await a11yDir('dist', { fix: true, apiBase, apiKey })   // 결과 폴더 전체
 *   const { issues, html } = auditHtml(text, { fix: true })           // 문자열 하나
 *
 * 코드 체계는 'R{성공 기준}{E|W}{번호}' — R111E01 = 1.1.1 오류 1번.
 *
 * 고치는 것은 결과가 하나로 정해지는 것만(fix: 'auto' | 'meta'):
 *   - 꾸밈 이미지(role=presentation|none · aria-hidden)에 alt=""
 *   - DOSSAI 이미지(/i/{id})는 서버 설명으로 alt (+ data-meta-rev — inject 와 같은 표시라 다음 inject 가 rev 를 따라 고친다)
 *   - 단순한 표(rowspan · colspan · headers 없음)의 th 에 scope
 *   - 0 보다 큰 tabindex → 0
 *   - <html lang> — 값은 사람이 준 것만(--lang). 추측하지 않는다. en_US 같은 형식 오류는 en-US 로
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
// fix: auto = 늘 고칠 수 있음 · meta = DOSSAI 이미지 설명이 있을 때만 · manual = 사람(또는 2단계 AI)이 정해야 함
export const RULES = {
  R111E01: { sc: '1.1.1', level: 'A', severity: 'error', fix: 'meta', title: '이미지에 alt 속성이 없음', suggestion: '내용을 전하는 이미지는 그 내용을, 꾸밈 이미지는 alt="" 를 넣으세요.' },
  R111E02: { ai: true, sc: '1.1.1', level: 'A', severity: 'error', fix: 'manual', title: '이미지 맵 area 에 대체 텍스트가 없음', suggestion: '<area> 에 링크 목적을 alt 로 넣으세요.' },
  R111E03: { sc: '1.1.1', level: 'A', severity: 'error', fix: 'meta', title: 'input[type=image] 에 대체 텍스트가 없음', suggestion: '버튼 동작(예: "검색")을 alt 로 넣으세요.' },
  R111E04: { sc: '1.1.1', level: 'A', severity: 'error', fix: 'meta', title: '링크 · 버튼 안 이미지에 대체 텍스트가 없어 이름이 비어 있음', suggestion: '이미지 alt 에 링크 목적(이동할 곳)을 넣으세요.' },
  R111E06: { sc: '1.1.1', level: 'A', severity: 'error', fix: 'meta', title: '대체 텍스트가 파일 이름이거나 의미 없는 단어임', suggestion: '"이미지" · "photo" · 파일 이름 대신 이미지가 전하는 내용을 쓰세요.' },
  R131E05: { sc: '1.3.1', level: 'A', severity: 'error', fix: 'manual', title: '데이터 표에 th 셀이 없음', suggestion: '머리글 셀을 <th> 로 만들거나, 배치용 표라면 role="presentation" 을 넣으세요.' },
  R131E06: { sc: '1.3.1', level: 'A', severity: 'error', fix: 'auto', title: 'th 에 scope 가 없음', suggestion: '열 머리글은 scope="col", 행 머리글은 scope="row".' },
  R131E07: { sc: '1.3.1', level: 'A', severity: 'error', fix: 'auto', title: 'th 의 scope 값이 올바르지 않음', suggestion: 'scope 는 col · row · colgroup · rowgroup 중 하나.' },
  R131E08: { sc: '1.3.1', level: 'A', severity: 'error', fix: 'manual', title: 'th 가 비어 있음', suggestion: '머리글 셀에 그 열 · 행을 설명하는 글을 넣으세요.' },
  R241E02: { sc: '2.4.1', level: 'A', severity: 'error', fix: 'manual', title: '건너뛰기 링크의 대상이 없음', suggestion: 'href="#main" 이라면 본문 요소에 id="main" 을 넣으세요.' },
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
  R412E02: { sc: '4.1.2', level: 'A', severity: 'error', fix: 'manual', title: 'role 값이 ARIA 역할이 아님', suggestion: 'WAI-ARIA 역할 이름으로 고치세요(브라우저는 모르는 역할을 무시합니다).' },
  R412W03: { ai: true, sc: '4.1.2', level: 'A', severity: 'warning', fix: 'manual', title: '버튼 이름이 기호뿐임(×, ☰, + 등)', suggestion: '"×" 는 "곱하기"처럼 읽힙니다. aria-label="닫기" 처럼 동작을 알려 주세요.' },
  R412W02: { sc: '4.1.2', level: 'A', severity: 'warning', fix: 'manual', title: '레이블 · ARIA 가 참조하는 id 가 중복됨', suggestion: 'id 를 하나만 쓰세요 — 중복이면 첫 번째 요소만 이름으로 쓰입니다.' },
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
function applyEdits(src, edits) {
  const sorted = edits.map((e, i) => ({ ...e, i })).sort((a, b) => b.start - a.start || b.i - a.i);
  let out = src;
  for (const e of sorted) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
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

  const report = (code, el, extra = {}) => {
    const loc = el && el.sourceCodeLocation;
    const tag = loc ? src.slice(loc.startOffset, (loc.startTag || loc).endOffset) : '';
    const rule = RULES[code];
    let status = 'manual';
    let aiReq = null;
    if (!extra.fix && extra.ai) {
      const a = extra.ai;
      const req = { kind: a.kind, html: tag.slice(0, 600), context: a.context || '', ...(a.href ? { href: a.href } : {}) };
      const key = createHash('sha256').update(JSON.stringify([code, opts.aiLang || '', req])).digest('hex').slice(0, 20);
      const text = opts.suggestions && opts.suggestions.get(key);
      if (text) extra.fix = a.title ? { attr: '<title>', from: null, to: text, edit: a.title(text), source: 'ai' } : { attr: a.attr, from: attr(el, a.attr) ?? null, to: text, source: 'ai' };
      else aiReq = { key, ...req };
    }
    if (extra.fix) {
      const e = extra.fix.edit || setAttrEdit(src, el, extra.fix.attr, extra.fix.to);
      if (e) {
        status = opts.fix ? 'fixed' : 'fixable';
        if (opts.fix) {
          edits.push(e);
          for (const more of extra.fix.also || []) { const e2 = setAttrEdit(src, el, more.attr, more.to); if (e2) edits.push(e2); }
        }
      } else delete extra.fix;
    }
    const { fix, note } = extra;
    issues.push({ code, sc: rule.sc, severity: rule.severity, line: loc ? loc.startLine : null, col: loc ? loc.startCol : null,
      snippet: tag.length > 160 ? tag.slice(0, 157) + '…' : tag, status, ...(fix ? { fix: { attr: fix.attr, from: fix.from ?? null, to: fix.to, ...(fix.source ? { source: fix.source } : {}) } } : {}),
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
  const symCtx = (name, el) => `shows only the symbol "${name}"; around: ${around(el)}`.slice(0, 380);
  const aiAttr = (kind, attrName, el, more = {}) => ({ ai: { kind, attr: attrName, context: around(el), ...more } });

  // 페이지 단위 — 조각(부분 HTML)이 아니라 문서일 때만
  const htmlEl = kids(doc).find((n) => n.tagName === 'html');
  const isDoc = /<html[\s>]/i.test(src) || /<!doctype/i.test(src);
  if (htmlEl && isDoc) {
    const lang = attr(htmlEl, 'lang');
    const given = opts.lang && canonicalLang(opts.lang);
    if (!norm(lang)) report('R311E01', htmlEl, given && htmlEl.sourceCodeLocation ? { fix: { attr: 'lang', from: lang ?? null, to: given } } : { note: htmlEl.sourceCodeLocation ? '--lang 을 주면 고칩니다' : '<html> 태그가 원문에 없음' });
    else {
      const c = canonicalLang(lang);
      const syntaxOnly = c && c.toLowerCase() !== norm(lang).toLowerCase();       // en_US · 'en ' → en-US · en (대소문자만 다른 것은 정상)
      if (!c) report('R311E02', htmlEl, { note: `lang="${lang}"` });
      else if (syntaxOnly) report('R311E02', htmlEl, { fix: { attr: 'lang', from: lang, to: c } });
    }
    const head = kids(htmlEl).find((n) => n.tagName === 'head');
    const title = head && kids(head).find((n) => n.tagName === 'title');
    const headTag = head && head.sourceCodeLocation && head.sourceCodeLocation.startTag;
    if (!title) report('R242E01', headTag ? head : htmlEl, headTag ? { ai: { kind: 'title', title: (t) => ({ start: headTag.endOffset, end: headTag.endOffset, text: `<title>${esc(t)}</title>` }) } } : {});
    else if (!norm(title.childNodes.map((n) => n.value || '').join(''))) {
      const tl = title.sourceCodeLocation;
      report('R242E02', title, tl && tl.startTag && tl.endTag ? { ai: { kind: 'title', title: (t) => ({ start: tl.startTag.endOffset, end: tl.endTag.startOffset, text: esc(t) }) } } : {});
    }
  }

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
      if (!ths.length) { if (rows.length >= 2 && Math.max(...rows.map((r) => r.cells.length)) >= 2) report('R131E05', el); continue; }
      const complex = rows.some((r) => r.cells.some((c) => Number(attr(c, 'rowspan') || 1) > 1 || Number(attr(c, 'colspan') || 1) > 1 || has(c, 'headers')));
      for (const { c, ri, ci } of ths) {
        if (!(ri === 0 && ci === 0) && !textOf(c, ctx) && !norm(attr(c, 'aria-label')) && !norm(attr(c, 'abbr'))) report('R131E08', c);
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
        if (!ctx.ids.has(target) && !all.some(([n]) => n.tagName === 'a' && attr(n, 'name') === target)) report('R241E02', el, { note: `대상 #${target} 없음` });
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
      if (!norm(attr(el, 'title')) && !norm(attr(el, 'aria-label')) && !labelledBy(el, ctx) && attr(el, 'tabindex') !== '-1') report('R412E01', el, { note: 'iframe title', ...aiAttr('iframe', 'title', el, { href: attr(el, 'src') }) });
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
      if (bad.length === norm(role).split(' ').length) report('R412E02', el, { note: `role="${role}"` });   // 대체 역할이 하나라도 맞으면 그것이 쓰인다
    }
  }

  // 참조되는 id 의 중복 — 레이블 · aria 가 엉뚱한 요소를 가리킨다
  const refs = new Set();
  for (const [el] of all) {
    for (const a of ['aria-labelledby', 'aria-describedby', 'aria-controls', 'aria-owns', 'aria-activedescendant', 'aria-details', 'aria-errormessage']) norm(attr(el, a)).split(' ').filter(Boolean).forEach((x) => refs.add(x));
    if (el.tagName === 'label' && attr(el, 'for')) refs.add(attr(el, 'for'));
  }
  for (const [id, els] of ctx.ids) if (els.length > 1 && refs.has(id)) report('R412W02', els[1], { note: `id="${id}" ${els.length}개` });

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
