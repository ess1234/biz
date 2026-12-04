/* 페이지 스크립트 v1 — 고객 페이지의 <img src=".../i/{id}"> 에 설명(alt)을 채운다. (biz-dev-05, 제품명 미정이라 파일명은 자리표시자)
 * <script src="https://…/js/imagemeta-0.1.0.min.js" data-key="pk_…" data-lang="ko" [data-api="https://…/t23/v1"] [data-jsonld] [data-force] [data-xmp[="20"]] [data-a11y] defer></script>
 *  - 의존성 없음 · ES2017 · 페이지당 메타 요청 1회(100장 단위) · 나중에 추가된 <img> 도 MutationObserver 로 채움
 *  - alt 가 이미 있으면 건드리지 않는다(data-force 면 덮어씀). data-jsonld 면 ImageObject JSON-LD 를 <head> 에 넣는다
 *  - data-xmp (선택, 11-16 자기 식별 이미지): 우리 주소가 아닌 이미지(퍼간 파일·고객 서버에 복사된 파일)와 메타 API 에 실패한 이미지는
 *    파일 앞부분(최대 256KB)을 받아 XMP 를 읽는다. im:id 가 있으면 그 id 로 최신 설명을 메타 API 에 묻고, 못 받으면 파일 안 설명을 쓴다.
 *    기본 최대 20장(data-xmp="50" 처럼 숫자로 조정). CORS 가 막힌 이미지는 조용히 건너뜀. JPEG(APP1)·PNG(iTXt)·WebP·AVIF.
 *  - data-a11y (선택, 12-03): AI 없이 답이 하나로 정해지는 WCAG 2.2 수정을 화면에 붙은 요소에 한다(CLI a11y fix 의 auto 와 같은 기준).
 *    꾸밈 이미지(role=presentation|none · aria-hidden · hidden 안)에 alt="" · 0 보다 큰 tabindex → 0 · 단순한 표 th 에 scope ·
 *    <html lang> · 요소 lang 형식(en_US → en-US) · lang 이 없으면 data-lang 을 직접 적었을 때만 넣음 ·
 *    onclick 속성만 있는 div · span → tabindex=0 · role(button, 주소 이동이면 link) · Enter(button 은 Space 도)로 클릭. 고친 요소에는 data-a11y-fix="…" 가 붙는다.
 *    브라우저에서 고치므로 HTML 원문을 읽는 검사기 · 크롤러는 못 본다
 *  - data-a11y="ai" (선택, 12-03): 위에 더해 문구가 필요한 것 — 빈 페이지 제목 · 이름 없는(또는 ×, » 같은 기호뿐인) 링크 · 버튼 · iframe 제목 ·
 *    입력 레이블 · area alt · "더보기" 처럼 목적이 없는 링크(서버가 보이는 글로 시작하게 지음 — 2.5.3) — 을 /a11y:texts 로 묻는다. 서버는 저장된 문구를 주고, 없는 것만 한 번 지어 둔다(방문마다 AI 를 부르지 않음).
 *    보내는 것: 요소 시작 태그(value · style · 상태 속성 뺌) · 요소의 기호 이름 · 주변 글 300자 · href · 페이지 경로 · 제목 · h1 · 설명. 본문 전체는 보내지 않는다.
 *    data-a11y-skip 안의 요소는 묻지 않는다(로그인한 사람 정보가 보이는 곳 등). 워크스페이스 AI 분석이 꺼져 있으면 아무것도 바꾸지 않는다
 *  - 실패해도 페이지는 그대로(조용히 끝). 콘솔에 아무것도 찍지 않는다
 */
(function () {
  'use strict';
  var s = document.currentScript || (function () { var a = document.getElementsByTagName('script'); return a[a.length - 1]; })();
  if (!s) return;
  var key = s.getAttribute('data-key') || '';
  var lang = s.getAttribute('data-lang') || document.documentElement.lang || 'ko';   // 자르지 않는다 — zh-Hant · zh-TW(번체)가 zh(간체)로 바뀌지 않게. 맞추기는 서버가
  var api = s.getAttribute('data-api');
  if (!api) { try { api = new URL(s.src).origin + '/t23/v1'; } catch (e) { api = '/t23/v1'; } }
  api = api.replace(/\/$/, '');
  var wantLd = s.hasAttribute('data-jsonld');
  var force = s.hasAttribute('data-force');
  var xmpOn = s.hasAttribute('data-xmp');
  var xmpMax = parseInt(s.getAttribute('data-xmp') || '', 10) || 20;
  var xmpUsed = 0;
  var ID_RE = /\/i\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:[/?#]|$)/i;
  var done = {};       // id → true (요청했거나 채운 것)
  var pending = {};    // id → [img]
  var timer = null;
  var tried = typeof WeakSet === 'function' ? new WeakSet() : null;   // XMP 를 읽어 본 img
  var a11yOn = s.hasAttribute('data-a11y');
  var aiOn = (s.getAttribute('data-a11y') || '').toLowerCase() === 'ai';
  var asked = typeof WeakSet === 'function' ? new WeakSet() : null;   // 문구를 물어본 요소
  var aiTimer = null;
  var givenLang = s.getAttribute('data-lang');   // 사람이 적은 값만 <html lang> 에 넣는다(문서 lang · 'ko' 기본값은 아님)

  function idOf(img) {
    var m = ID_RE.exec(img.currentSrc || img.src || img.getAttribute('src') || '');
    return m ? m[1].toLowerCase() : null;
  }
  function wants(img) { return force || !img.getAttribute('alt') || img.getAttribute('data-meta-src') === 'xmp'; }
  function collect(root) {
    var imgs = root.querySelectorAll ? root.querySelectorAll('img') : [];
    if (root.tagName === 'IMG') imgs = [root];
    for (var i = 0; i < imgs.length; i++) {
      var img = imgs[i];
      if (!force && img.getAttribute('alt')) continue;
      if (a11yOn && deco(img)) continue;   // 꾸밈 이미지는 alt="" 그대로 — 설명을 넣지 않는다
      var id = idOf(img);
      if (!id) { if (xmpOn) tryXmp(img); continue; }
      if (done[id]) continue;
      (pending[id] = pending[id] || []).push(img);
    }
    schedule();
  }
  function schedule() {
    if (timer) return;
    timer = setTimeout(flush, 0);
  }
  function flush() {
    timer = null;
    var ids = Object.keys(pending);
    if (!ids.length) return;
    var batch = pending; pending = {};
    for (var i = 0; i < ids.length; i++) done[ids[i]] = true;
    for (var j = 0; j < ids.length; j += 100) fetchBatch(ids.slice(j, j + 100), batch);
  }
  function apply(img, alt, rev, src) {
    // 파일(xmp)에서 채운 alt 는 API 가 더 새 버전을 주면 덮는다. 사람이 쓴 alt 는 force 아니면 그대로
    var cur = img.getAttribute('data-meta-src');
    if (alt && (force || !img.getAttribute('alt') || (cur === 'xmp' && src === 'api' && rev != null && rev >= (parseInt(img.getAttribute('data-meta-rev') || '0', 10) || 0)))) {
      img.setAttribute('alt', alt);
      img.setAttribute('data-meta-src', src);
    }
    if (rev != null && (src === 'api' || !img.getAttribute('data-meta-rev'))) img.setAttribute('data-meta-rev', String(rev));
  }
  function fetchBatch(ids, batch) {
    var url = api + '/meta:batch?ids=' + ids.join(',') + '&lang=' + encodeURIComponent(lang) + (key ? '&key=' + encodeURIComponent(key) : '') + (wantLd ? '&jsonld=1' : '');
    fetch(url, { mode: 'cors', credentials: 'omit' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || !j.items) { fail(); return; }
      var ld = [];
      for (var i = 0; i < j.items.length; i++) {
        var it = j.items[i], imgs = batch[it.id] || [];
        for (var k = 0; k < imgs.length; k++) apply(imgs[k], it.alt, it.rev, 'api');
        if (wantLd && it.jsonld) ld.push(it.jsonld);
      }
      if (ld.length) {
        var el = document.createElement('script');
        el.type = 'application/ld+json';
        el.textContent = JSON.stringify(ld.length === 1 ? ld[0] : ld);
        (document.head || document.documentElement).appendChild(el);
      }
    }).catch(fail);
    function fail() {
      // 메타 API 에 닿지 못함 → 파일 안 설명으로 (data-xmp 일 때만)
      if (!xmpOn) return;
      for (var i = 0; i < ids.length; i++) { var imgs = batch[ids[i]] || []; for (var k = 0; k < imgs.length; k++) tryXmp(imgs[k]); }
    }
  }

  // ── 파일 읽기 폴백 (data-xmp)
  function tryXmp(img) {
    if (!tried || tried.has(img) || xmpUsed >= xmpMax) return;
    tried.add(img);
    var src = img.currentSrc || img.src || img.getAttribute('src');
    if (!src || /^data:/i.test(src)) return;
    xmpUsed++;
    fetch(src, { mode: 'cors', credentials: 'omit', headers: { Range: 'bytes=0-262143' } })
      .then(function (r) { return r.ok ? r.arrayBuffer() : null; })
      .then(function (buf) {
        if (!buf) return;
        var xml = xmpFromBytes(new Uint8Array(buf));
        if (!xml) return;
        var m = parseXmp(xml);
        if (!m) return;
        if (m.text) apply(img, m.text, m.rev, 'xmp');
        if (m.id && !done[m.id] && idOf(img) !== m.id) {   // 파일이 자기 id 를 안다 → 최신 설명을 API 에 묻는다
          (pending[m.id] = pending[m.id] || []).push(img);
          schedule();
        }
      }).catch(function () { /* CORS·네트워크 — 조용히 */ });
  }
  function xmpFromBytes(b) {
    var dec = function (u8) { try { return new TextDecoder('utf-8').decode(u8); } catch (e) { return null; } };
    if (b[0] === 0xFF && b[1] === 0xD8) {   // JPEG: APP1 "http://ns.adobe.com/xap/1.0/\0"
      var ns = 'http://ns.adobe.com/xap/1.0/\0', p = 2;
      while (p + 4 <= b.length && b[p] === 0xFF) {
        var mk = b[p + 1], len = (b[p + 2] << 8) | b[p + 3];
        if (mk === 0xDA || mk === 0xD9) break;
        if (mk === 0xE1 && p + 4 + ns.length <= b.length) {
          var ok = true;
          for (var i = 0; i < ns.length; i++) if (b[p + 4 + i] !== ns.charCodeAt(i)) { ok = false; break; }
          if (ok) return dec(b.subarray(p + 4 + ns.length, Math.min(b.length, p + 2 + len)));
        }
        p += 2 + len;
      }
      return null;
    }
    if (b[0] === 0x89 && b[1] === 0x50) {   // PNG: iTXt "XML:com.adobe.xmp"
      var q = 8;
      while (q + 8 <= b.length) {
        var n = ((b[q] << 24) | (b[q + 1] << 16) | (b[q + 2] << 8) | b[q + 3]) >>> 0;
        var type = String.fromCharCode(b[q + 4], b[q + 5], b[q + 6], b[q + 7]);
        if (type === 'IDAT' || type === 'IEND') break;
        if (type === 'iTXt' && q + 8 + n <= b.length) {
          var d = b.subarray(q + 8, q + 8 + n), j = 0, kw = '';
          while (j < d.length && d[j] !== 0) kw += String.fromCharCode(d[j++]);
          if (kw === 'XML:com.adobe.xmp') {
            var comp = d[j + 1]; j += 3;                       // \0, 압축 플래그, 압축 방식
            while (j < d.length && d[j] !== 0) j++; j++;       // 언어 태그
            while (j < d.length && d[j] !== 0) j++; j++;       // 번역된 키워드
            if (comp === 0) return dec(d.subarray(j));
          }
        }
        q += 12 + n;
      }
      return null;
    }
    // WebP(RIFF…WEBP) · AVIF/HEIF(…ftyp): XMP 는 압축 없이 들어 있어 패킷을 바이트로 찾는다 (AVIF 는 파일 앞쪽, WebP 는 끝 — 받은 256KB 안에 있을 때만)
    if ((b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[8] === 0x57) || (b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70)) {
      var s0 = find(b, '<x:xmpmeta', 0), e0 = s0 < 0 ? -1 : find(b, '</x:xmpmeta>', s0);
      if (e0 > 0) return dec(b.subarray(s0, e0 + 12));
    }
    return null;
  }
  function find(b, str, from) {
    var c0 = str.charCodeAt(0), n = str.length;
    for (var i = from; i + n <= b.length; i++) {
      if (b[i] !== c0) continue;
      var k = 1;
      while (k < n && b[i + k] === str.charCodeAt(k)) k++;
      if (k === n) return i;
    }
    return -1;
  }
  function parseXmp(xml) {
    var doc;
    try { doc = new DOMParser().parseFromString(xml.replace(/^[\s\S]*?(<x:xmpmeta)/, '$1').replace(/<\?xpacket end[\s\S]*$/, ''), 'application/xml'); } catch (e) { return null; }
    if (!doc || doc.getElementsByTagName('parsererror').length) return null;
    var IM = 'urn:t23:imagemeta:1.0', RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';
    var one = function (ns, name) { var el = doc.getElementsByTagNameNS(ns, name)[0]; return el ? (el.textContent || '').trim() : ''; };
    var id = one(IM, 'id').toLowerCase(), rev = parseInt(one(IM, 'rev'), 10);
    var text = '';
    var props = [].concat(toArr(doc.getElementsByTagNameNS('http://iptc.org/std/Iptc4xmpCore/1.0/xmlns/', 'AltTextAccessibility')), toArr(doc.getElementsByTagNameNS('http://purl.org/dc/elements/1.1/', 'description')));
    for (var i = 0; i < props.length && !text; i++) {
      var lis = props[i].getElementsByTagNameNS(RDF, 'li'), def = '';
      for (var k = 0; k < lis.length; k++) {
        var l = (lis[k].getAttribute('xml:lang') || 'x-default').toLowerCase(), t = (lis[k].textContent || '').trim();
        if (!t) continue;
        if (l === lang.toLowerCase() || l.slice(0, 2) === lang.toLowerCase()) { text = t; break; }
        if (l === 'x-default' && !def) def = t;
      }
      if (!text) text = def;
    }
    if (!id && !text) return null;
    return { id: /^[0-9a-f-]{36}$/.test(id) ? id : null, rev: isNaN(rev) ? null : rev, text: text };
  }
  function toArr(c) { var a = []; for (var i = 0; i < c.length; i++) a.push(c[i]); return a; }

  // ── 접근성 수정 (data-a11y) — AI 없이, 답이 하나인 것만
  function mark(el, what) {
    var cur = el.getAttribute('data-a11y-fix');
    if (!cur || (',' + cur + ',').indexOf(',' + what + ',') < 0) el.setAttribute('data-a11y-fix', cur ? cur + ',' + what : what);
  }
  function deco(img) {
    var role = (img.getAttribute('role') || '').trim().split(/\s+/)[0].toLowerCase();
    return role === 'presentation' || role === 'none' || !!(img.closest && img.closest('[aria-hidden="true"],[hidden]'));
  }
  function canonLang(v) {
    var raw = (v || '').trim().replace(/_/g, '-');
    if (!raw) return null;
    try { return Intl.getCanonicalLocales(raw)[0]; } catch (e) { return null; }
  }
  function fixLang() {
    var h = document.documentElement, cur = h.getAttribute('lang');
    if (cur && cur.trim()) {
      var c = canonLang(cur);
      if (c && c.toLowerCase() !== cur.trim().toLowerCase()) { h.setAttribute('lang', c); mark(h, 'lang'); }
    } else if (givenLang) {
      var g = canonLang(givenLang);
      if (g) { h.setAttribute('lang', g); mark(h, 'lang'); }
    }
  }
  function cellsOf(tr) { var a = []; for (var i = 0; i < tr.children.length; i++) { var t = tr.children[i].tagName; if (t === 'TH' || t === 'TD') a.push(tr.children[i]); } return a; }
  function fixTable(t) {
    var role = (t.getAttribute('role') || '').trim().toLowerCase();
    if (role === 'presentation' || role === 'none') return;
    var rows = [], i, j;
    for (i = 0; i < t.children.length; i++) {
      var c = t.children[i];
      if (c.tagName === 'TR') rows.push({ tr: c, head: false });
      else if (/^T(HEAD|BODY|FOOT)$/.test(c.tagName)) for (j = 0; j < c.children.length; j++) if (c.children[j].tagName === 'TR') rows.push({ tr: c.children[j], head: c.tagName === 'THEAD' });
    }
    for (i = 0; i < rows.length; i++) {
      rows[i].cells = cellsOf(rows[i].tr);
      for (j = 0; j < rows[i].cells.length; j++) { var x = rows[i].cells[j]; if (x.rowSpan > 1 || x.colSpan > 1 || x.hasAttribute('headers')) return; }   // 병합 · headers — 손으로
    }
    for (i = 0; i < rows.length; i++) {
      var r = rows[i], allTh = true, hasTd = false;
      for (j = 0; j < r.cells.length; j++) { if (r.cells[j].tagName === 'TD') { allTh = false; hasTd = true; } }
      var lead = true;
      for (j = 0; j < r.cells.length; j++) {
        var cell = r.cells[j];
        if (cell.tagName !== 'TH') { lead = false; continue; }
        if (/^(col|row|colgroup|rowgroup)$/i.test((cell.getAttribute('scope') || '').trim())) continue;
        var sc = r.head || allTh ? 'col' : (lead && hasTd ? 'row' : null);
        if (sc) { cell.setAttribute('scope', sc); mark(cell, 'scope'); }
      }
    }
  }
  // 2.1.1 onclick 만 있는 div · span — 키보드로 갈 수 있게(tabindex 0 · role · Enter / Space 로 클릭). addEventListener 로 단 것은 알 수 없음
  function keys(el) {
    if (/^(BODY|HTML)$/.test(el.tagName) || el.closest('a[href],button,input,select,textarea,summary,label,option,[tabindex]') || hid(el)) return;
    var r = sq(el.getAttribute('role')) || (/location|window\.open|href/.test(el.getAttribute('onclick')) ? 'link' : 'button');
    if (!el.hasAttribute('role')) el.setAttribute('role', r);
    el.setAttribute('tabindex', '0'); mark(el, 'keyboard');
    el.addEventListener('keydown', function (e) {
      if (e.target === el && (e.key === 'Enter' || (r === 'button' && e.key === ' '))) { e.preventDefault(); el.click(); }
    });
  }
  function fixA11y(root) {
    if (!a11yOn || !root.querySelectorAll) return;
    var all = [root].concat(toArr(root.querySelectorAll('img,[tabindex],table,[lang],[onclick]'))), tables = [], i;
    if (root.closest) { var up = root.parentNode && root.parentNode.closest ? root.parentNode.closest('table') : null; if (up) tables.push(up); }   // 표 안에 줄이 더해짐
    for (i = 0; i < all.length; i++) {
      var el = all[i];
      if (el.nodeType !== 1) continue;
      if (el.tagName === 'IMG' && !el.hasAttribute('alt') && deco(el)) { el.setAttribute('alt', ''); mark(el, 'alt'); }
      if (el.tagName === 'TABLE' && tables.indexOf(el) < 0) tables.push(el);
      var ti = el.getAttribute('tabindex');
      if (ti && /^\s*\d+\s*$/.test(ti) && +ti > 0) { el.setAttribute('tabindex', '0'); mark(el, 'tabindex'); }
      var lg = el !== document.documentElement && el.getAttribute('lang'), cl = lg && lg.trim() && canonLang(lg);   // 3.1.2 요소 lang 형식(en_GB → en-GB)
      if (cl && cl.toLowerCase() !== lg.trim().toLowerCase()) { el.setAttribute('lang', cl); mark(el, 'lang'); }
      if (el.hasAttribute('onclick')) keys(el);
    }
    for (i = 0; i < tables.length; i++) fixTable(tables[i]);
  }

  // ── 접근성 문구 (data-a11y="ai") — 서버가 저장해 둔 문구를 받아 넣는다. 짓는 건 서버가 요소마다 한 번
  var SKIP_TAG = /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT)$/;
  var DROP_ATTR = /^(value|style|aria-(expanded|pressed|selected|checked|current|busy)|data-(a11y|meta)-.*)$/i;   // 방문마다 바뀌는 속성 · 우리가 붙인 것
  function sq(t) { return (t || '').replace(/\s+/g, ' ').trim(); }
  function hid(el) { return !!(el.closest && el.closest('[hidden],[aria-hidden="true"]')); }
  function txt(n, skip) {
    var out = '';
    for (var c = n.firstChild; c; c = c.nextSibling) {
      if (c === skip) continue;
      if (c.nodeType === 3) { out += ' ' + c.nodeValue; continue; }
      if (c.nodeType !== 1 || SKIP_TAG.test(c.tagName) || c.hasAttribute('hidden') || c.hasAttribute('data-a11y-skip') || c.getAttribute('aria-hidden') === 'true') continue;   // 건너뛸 곳의 글은 주변 글로도 보내지 않는다
      var al = sq(c.getAttribute('aria-label'));
      if (al) out += ' ' + al;
      else if (c.tagName === 'IMG') out += ' ' + (c.getAttribute('alt') || '');
      else if (c.tagName.toLowerCase() === 'svg') { var t = c.querySelector('title'); out += ' ' + (t ? t.textContent : ''); }
      else out += ' ' + txt(c, skip);
    }
    return sq(out);
  }
  function byIds(el) {
    var ids = sq(el.getAttribute('aria-labelledby')).split(' '), out = '';
    for (var i = 0; i < ids.length; i++) { var t = ids[i] && document.getElementById(ids[i]); if (t) out += ' ' + (txt(t) || sq(t.getAttribute('aria-label'))); }
    return sq(out);
  }
  function nameOf(el) { return byIds(el) || sq(el.getAttribute('aria-label')) || txt(el) || sq(el.getAttribute('title')); }
  // 2.4.4 목적을 알 수 없는 링크 글 — 문구는 보이는 글로 시작(2.5.3, 서버가 지킴)
  var GEN = /^(더 ?보기|자세히( ?보기)?|여기(를 클릭(하세요)?)?|클릭(하세요)?|링크|(click )?here|click|(read |learn )?more|more info|details|link|continue reading|こちら|ここ|詳細|詳しく|もっと見る|更多|点击这里|點擊這裡|詳情|详情|ver más|leer más|aquí|xem thêm|tại đây)$/;
  function gen(v) { return GEN.test(sq(v.toLowerCase().replace(/[.,!?:;…»›>()"'\-→]/g, ' '))); }
  function symOnly(v) { try { return !!v && !new RegExp('[\\p{L}\\p{N}]', 'u').test(v); } catch (e) { return !!v && !/[0-9A-Za-zÀ-￿]/.test(v.replace(/[ -⯿︀-﹯]/g, '')); } }
  function around(el) {
    var p = el.parentElement;
    for (var i = 0; i < 3 && p && p.parentElement && txt(p).length < 20; i++) p = p.parentElement;
    return p ? txt(p).slice(0, 300) : '';
  }
  function tagOf(el) {
    var h = '<' + el.tagName.toLowerCase();
    for (var i = 0; i < el.attributes.length; i++) { var a = el.attributes[i]; if (!DROP_ATTR.test(a.name)) h += ' ' + a.name + '="' + a.value.replace(/"/g, '&quot;') + '"'; }
    return (h + '>').slice(0, 600);
  }
  function want(el) {   // → {kind, attr, name} 문구가 필요하면
    var t = el.tagName, role = sq(el.getAttribute('role')).split(' ')[0].toLowerCase(), type = (el.getAttribute('type') || '').toLowerCase(), n, k;
    var hasImg = function () { return !!el.querySelector('img'); };
    if ((t === 'A' && el.hasAttribute('href')) || role === 'link' || role === 'button' || t === 'BUTTON') {
      k = t === 'BUTTON' || role === 'button' ? 'button' : 'link';
      n = nameOf(el);
      if (!n) return hasImg() ? null : { kind: k, attr: 'aria-label', name: '' };
      if (k === 'link' && !el.hasAttribute('aria-label') && !el.hasAttribute('aria-labelledby') && !el.hasAttribute('aria-describedby') && gen(n)) return { kind: k, attr: 'aria-label', name: n, vis: 1 };
      return symOnly(n) ? { kind: k, attr: 'aria-label', name: n } : null;
    }
    if (t === 'INPUT' && /^(button|submit|reset)$/.test(type)) {
      n = byIds(el) || sq(el.getAttribute('aria-label')) || sq(el.getAttribute('value')) || (type === 'button' ? sq(el.getAttribute('title')) : 'x');
      return !n ? { kind: 'button', attr: 'aria-label', name: '' } : symOnly(n) ? { kind: 'button', attr: 'aria-label', name: n } : null;
    }
    if (t === 'IFRAME') return !sq(el.getAttribute('title')) && !sq(el.getAttribute('aria-label')) && !byIds(el) && el.getAttribute('tabindex') !== '-1' ? { kind: 'iframe', attr: 'title', name: '' } : null;
    if (t === 'AREA') return el.hasAttribute('href') && !sq(el.getAttribute('alt')) && !sq(el.getAttribute('aria-label')) ? { kind: 'area', attr: 'alt', name: '' } : null;
    if ((t === 'INPUT' && !/^(hidden|submit|reset|button|image)$/.test(type)) || t === 'SELECT' || t === 'TEXTAREA') {
      var lb = '', ls = el.labels || [];
      for (var i = 0; i < ls.length; i++) lb += ' ' + txt(ls[i], el);
      return byIds(el) || sq(el.getAttribute('aria-label')) || sq(lb) || sq(el.getAttribute('title')) ? null : { kind: 'label', attr: 'aria-label', name: '' };
    }
    return null;
  }
  function aiSoon() { if (aiOn && !aiTimer) aiTimer = setTimeout(aiScan, 300); }
  function aiScan() {
    aiTimer = null;
    if (!asked || !document.body) return;
    var aLang = canonLang(document.documentElement.getAttribute('lang')) || canonLang(lang) || 'en', jobs = [], i;
    if (!sq(document.title) && !asked.has(document)) { asked.add(document); jobs.push({ el: document, w: { kind: 'title' }, it: { kind: 'title', html: '', context: '' } }); }
    var els = document.body.querySelectorAll('a[href],button,[role=button],[role=link],input,select,textarea,iframe,area[href]');
    for (i = 0; i < els.length; i++) {
      var el = els[i];
      if (asked.has(el) || hid(el) || el.closest('[data-a11y-skip]')) continue;
      asked.add(el);
      var w = want(el);
      if (!w) continue;
      var ctx = around(el);
      jobs.push({ el: el, w: w, it: { kind: w.kind, html: tagOf(el), name: w.name, context: w.name ? ((w.vis ? 'visible text "' + w.name + '" does not say the purpose' : 'shows only the symbol "' + w.name + '"') + '; around: ' + ctx).slice(0, 380) : ctx, href: el.getAttribute('href') || el.getAttribute('src') || undefined } });
    }
    if (!jobs.length) return;
    var h1 = document.querySelector('h1'), md = document.querySelector('meta[name="description"]');
    var page = { path: location.pathname, title: sq(document.title), h1: h1 ? txt(h1).slice(0, 200) : '', description: md ? sq(md.getAttribute('content')).slice(0, 300) : '' };
    for (i = 0; i < jobs.length; i += 40) aiAsk(jobs.slice(i, i + 40), aLang, page);
  }
  // 방문마다 드는 비용(12-03): ① 이 브라우저에 6시간 기억 ② GET — 주소가 같으면 엣지가 캐시(서버까지 안 감) ③ 빠진 것만 POST(짓기)
  var LS = 'imagemeta.a11y', TTL = 216e5, store;
  function ls(w) { try { if (w) localStorage.setItem(LS, JSON.stringify(store)); else store = store || JSON.parse(localStorage.getItem(LS) || '{}'); } catch (e) { store = store || {}; } return store; }
  function sigOf(j, aLang, page) { var it = j.it; return JSON.stringify([aLang, it.kind, it.html, it.name || '', it.href || '', it.kind === 'title' ? page.path + '\n' + page.h1 : '']); }
  function put(job, text) {
    if (job.el === document) { if (!sq(document.title)) { document.title = text; mark(document.documentElement, 'ai-title'); } return; }
    if (job.w.attr === 'aria-label' ? !job.el.getAttribute('aria-label') : !sq(job.el.getAttribute(job.w.attr))) { job.el.setAttribute(job.w.attr, text); mark(job.el, 'ai'); }
  }
  function got(jobs, items, now) {
    var c = ls(), ks = Object.keys(c);
    for (var i = 0; i < items.length; i++) { var job = jobs[items[i].i]; if (job && items[i].text) { put(job, items[i].text); c[job.sig] = [items[i].text, now]; } }
    if (ks.length > 300) for (i = 0; i < ks.length - 200; i++) delete c[ks[i]];
    ls(1);
  }
  function aiAsk(jobs, aLang, page) {
    var c = ls(), now = Date.now(), rest = [], i;
    for (i = 0; i < jobs.length; i++) {
      var j = jobs[i], hit = c[j.sig = sigOf(j, aLang, page)];
      if (hit && now - hit[1] < TTL) put(j, hit[0]); else rest.push(j);
    }
    if (!rest.length || (c._off && now < c._off)) return;
    var base = api + '/a11y:texts?key=' + encodeURIComponent(key) + '&o=' + encodeURIComponent(location.origin) + '&q=';
    var q = function (js) { return base + encodeURIComponent(JSON.stringify({ lang: aLang, path: page.path, h1: page.h1, items: js.map(function (x) { return [x.it.kind, x.it.html, x.it.name || '', x.it.href || '']; }) })); };
    if (rest.length > 1 && q(rest).length > 7000) { var h = rest.length >> 1; aiAsk(rest.slice(0, h), aLang, page); aiAsk(rest.slice(h), aLang, page); return; }
    var ok = function (r) { return r.ok ? r.json() : null; };
    fetch(q(rest), { mode: 'cors', credentials: 'omit' }).then(ok).then(function (g) {
      if (!g) return;
      got(rest, g.items || [], now);
      if (g.status === 'ai_off' || g.status === 'limit') { c._off = now + 36e5; ls(1); return; }
      var miss = (g.missing || []).map(function (m) { return rest[m]; }).filter(Boolean);
      if (!miss.length) return;
      // text/plain — 사전 요청(preflight) 없이 한 번에. 주변 글은 짓는 POST 에만
      return fetch(api + '/a11y:texts?key=' + encodeURIComponent(key), { method: 'POST', mode: 'cors', credentials: 'omit', headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify({ lang: aLang, page: page, items: miss.map(function (x) { return x.it; }) }) }).then(ok).then(function (p) { if (p && p.items) got(miss, p.items, now); });
    }).catch(function () { /* 조용히 */ });
  }

  function start() {
    if (a11yOn) { fixLang(); fixA11y(document.body || document.documentElement); aiSoon(); }
    collect(document);
    if (window.MutationObserver) {
      new MutationObserver(function (muts) {
        for (var i = 0; i < muts.length; i++) {
          var m = muts[i];
          if (m.type === 'attributes') { if (m.target.tagName === 'IMG') { var id = idOf(m.target); if (id) delete done[id]; if (tried) tried.delete(m.target); collect(m.target); } continue; }
          for (var k = 0; k < m.addedNodes.length; k++) if (m.addedNodes[k].nodeType === 1) { fixA11y(m.addedNodes[k]); collect(m.addedNodes[k]); aiSoon(); }
        }
      }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
