/**
 * 페이지 스크립트 접근성 모듈 (12-04) — 본 스크립트에 data-a11y 가 있을 때만 받는다(SRI 고정). 없는 사이트는 받지 않아 비용 0.
 * 본 스크립트가 window.__imagemetaA11y = { key, lang, api, ai, givenLang } 를 두고 이 파일을 붙인다.
 *
 * 고치는 것은 CLI a11y fix 와 같은 기준 — 화면 모양 · 동작을 바꾸지 않는 것만. 고친 요소에는 data-a11y-fix="…" 가 붙는다.
 *   1단계(답이 하나): 모르는 요소 lang 은 글자로 짐작하거나 지움 · 틀린 aria 값 지움 · 꾸밈 이미지 alt="" · 링크 글과 같은 이미지 alt → "" · tabindex > 0 → 0 · lang 형식 · kr → ko ·
 *     onclick 만 있는 요소 키보드 · 마우스 전용 이벤트에 onfocus/onblur · 단순 표 scope · 빈 th role=cell · 목록 밖 li 묶음 role=list ·
 *     빈 iframe title · aria 이름 오타 · 모르는 aria 지움 · aria yes/no → true/false · 역할 없는 값 지움 · autocomplete 오타 ·
 *     링크 안 링크 · 버튼 tabindex -1 · 건너뛰기 링크 대상 · 빈 h2~h6 role=none
 *   2단계(추정, 보이는 것은 그대로): h1 이 없으면 안 보이는 h1(글은 <title>) · 건너뛴 제목 단계 aria-level · 역할 오타 ·
 *     th 없는 표 첫 줄 columnheader · 새 창 링크 title · 비밀번호 · 이메일 · 전화 autocomplete · 빈 h1 role=none · <html lang> 글자로 짐작 ·
 *     목록 안 li 아닌 요소 role=listitem · aria-label 앞에 보이는 글 · 막기만 하는 onpaste 지움 · 화면 밖 aria-hidden 안 링크 tabindex=-1(aria-hidden 이 풀리면 되돌림)
 *   CLI 와 다른 점: 화면이 바뀌어도 맞게 — 나중에 진짜 h1 이 오면 넣은 h1 을 빼고, 빈 제목에 글이 생기면 role 을 되돌리고,
 *     제목 단계는 매번 다시 맞춘다. 없는 id 참조는 지우지 않음(나중에 그려질 수 있어서). 같은 속성 두 번은 브라우저가 이미 버려 볼 수 없음.
 *   aria-hidden 안 포커스(4.1.2)는 화면 밖일 때만 — 보이는 곳(모달 뒤 배경 등)은 일부러 그런 경우가 많아 그대로.
 * data-a11y="ai" 면 문구도 — 빈 제목 · 이름 없는(기호뿐인) 링크 · 버튼 · iframe · 입력 레이블 · area alt · "더보기" · 같은 글 다른 목적지 링크 ·
 *   아이콘 svg · object 이름 · 라디오 묶음 이름. 서버(/a11y:texts)가 요소마다 한 번 지어 두고 방문 때는 저장된 것을 준다.
 */
(function () {
  'use strict';
  var C = window.__imagemetaA11y;
  if (!C || C.started) return;
  C.started = 1;
  var key = C.key || '', lang = C.lang || 'ko', api = C.api, aiOn = !!C.ai, givenLang = C.givenLang;
  var asked = typeof WeakSet === 'function' ? new WeakSet() : null;   // 문구를 물어본 요소
  var aiTimer = null, pageTimer = null;

  function toArr(c) { var a = []; for (var i = 0; i < c.length; i++) a.push(c[i]); return a; }
  function sq(t) { return (t || '').replace(/\s+/g, ' ').trim(); }
  function low(el, a) { return sq(el.getAttribute(a)).toLowerCase(); }
  function hid(el) { return !!(el.closest && el.closest('[hidden],[aria-hidden="true"]')); }
  function mark(el, what) {
    var cur = el.getAttribute('data-a11y-fix');
    if (!cur || (',' + cur + ',').indexOf(',' + what + ',') < 0) el.setAttribute('data-a11y-fix', cur ? cur + ',' + what : what);
  }
  function marked(el, what) { return (',' + (el.getAttribute('data-a11y-fix') || '') + ',').indexOf(',' + what + ',') >= 0; }
  function unmark(el, what) {
    var v = (el.getAttribute('data-a11y-fix') || '').split(',').filter(function (x) { return x && x !== what; }).join(',');
    if (v) el.setAttribute('data-a11y-fix', v); else el.removeAttribute('data-a11y-fix');
  }
  function set(el, a, v, what) { el.setAttribute(a, v); mark(el, what || a); }
  function deco(img) {
    var role = low(img, 'role').split(' ')[0];
    return role === 'presentation' || role === 'none' || !!(img.closest && img.closest('[aria-hidden="true"],[hidden]'));
  }
  // 편집 거리 — 오타로 보이면 가장 가까운 것 하나(거리 2 이하 · 하나뿐일 때만)
  function lev(a, b) {
    var p = [], i, j;
    for (j = 0; j <= b.length; j++) p[j] = j;
    for (i = 1; i <= a.length; i++) {
      var q = [i];
      for (j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      p = q;
    }
    return p[b.length];
  }
  function nearest(w, list) {
    var best = null, bd = 3, tie = false;
    for (var i = 0; i < list.length; i++) { var d = lev(w, list[i]); if (d < bd) { best = list[i]; bd = d; tie = false; } else if (d === bd) tie = true; }
    return best && !tie ? best : null;
  }

  // ── 목록(CLI 와 같은 것) ──
  var ROLES = ('alert alertdialog application article banner blockquote button caption cell checkbox code columnheader combobox comment complementary '
    + 'contentinfo definition deletion dialog directory document emphasis feed figure form generic grid gridcell group heading image img insertion link list '
    + 'listbox listitem log main mark marquee math menu menubar menuitem menuitemcheckbox menuitemradio meter navigation none note option paragraph presentation '
    + 'progressbar radio radiogroup region row rowgroup rowheader scrollbar search searchbox separator slider spinbutton status strong subscript suggestion '
    + 'superscript switch tab table tablist tabpanel term textbox time timer toolbar tooltip tree treegrid treeitem').split(' ');
  function isRole(t) { return ROLES.indexOf(t) >= 0 || /^doc-[a-z]+$/.test(t) || /^graphics-(document|object|symbol)$/.test(t); }
  var ROLE_ALIAS = { nav: 'navigation', btn: 'button', header: 'banner', footer: 'contentinfo', aside: 'complementary', section: 'region', tabs: 'tablist', modal: 'dialog', popup: 'dialog', anchor: 'link' };
  var ARIA = ('activedescendant atomic autocomplete braillelabel brailleroledescription busy checked colcount colindex colindextext colspan controls current '
    + 'describedby description details disabled dropeffect errormessage expanded flowto grabbed haspopup hidden invalid keyshortcuts label labelledby level live modal '
    + 'multiline multiselectable orientation owns placeholder posinset pressed readonly relevant required roledescription rowcount rowindex rowindextext rowspan selected '
    + 'setsize sort valuemax valuemin valuenow valuetext').split(' ').map(function (x) { return 'aria-' + x; });
  var TF = 'true false', TFU = 'true false undefined', TFM = 'true false mixed undefined';
  var ENUM = { 'aria-hidden': TFU, 'aria-expanded': TFU, 'aria-selected': TFU, 'aria-grabbed': TFU, 'aria-pressed': TFM, 'aria-checked': TFM,
    'aria-disabled': TF, 'aria-readonly': TF, 'aria-required': TF, 'aria-multiline': TF, 'aria-multiselectable': TF, 'aria-modal': TF, 'aria-atomic': TF, 'aria-busy': TF,
    'aria-haspopup': 'false true menu listbox tree grid dialog', 'aria-current': 'page step location date time true false',
    'aria-live': 'off polite assertive', 'aria-invalid': 'grammar false spelling true', 'aria-autocomplete': 'inline list both none',
    'aria-orientation': 'horizontal vertical undefined', 'aria-sort': 'ascending descending none other' };
  var AC = ('name honorific-prefix given-name additional-name family-name honorific-suffix nickname username new-password current-password one-time-code '
    + 'organization-title organization street-address address-line1 address-line2 address-line3 address-level4 address-level3 address-level2 address-level1 country '
    + 'country-name postal-code cc-name cc-given-name cc-additional-name cc-family-name cc-number cc-exp cc-exp-month cc-exp-year cc-csc cc-type transaction-currency '
    + 'transaction-amount language bday bday-day bday-month bday-year sex url photo tel tel-country-code tel-national tel-area-code tel-local tel-local-prefix '
    + 'tel-local-suffix tel-extension email impp on off').split(' ');
  var LANG_MISTAKE = { kr: 'ko', korean: 'ko', jp: 'ja', japanese: 'ja', cn: 'zh', chinese: 'zh', english: 'en', vn: 'vi', vietnamese: 'vi', spanish: 'es' };
  var WORDS = { ko: ['빈 프레임', '새 창'], ja: ['空のフレーム', '新しいウィンドウ'], zh: ['空框架', '新窗口'], en: ['Empty frame', 'Opens in a new window'] };
  var NEW_WINDOW = /새\s?창|새\s?탭|new (window|tab)|新しい(ウィンドウ|タブ)|新窗口|新視窗|nueva (ventana|pestaña)|cửa sổ mới|tab mới/i;
  var SKIP_TEXT = /skip|본문|건너뛰|바로\s*가기|main content|メイン|本文|跳到|跳至|saltar|bỏ qua/i;
  var SR_ONLY = 'position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0';
  var FOCUSABLE = 'a[href],button,input,select,textarea,summary,iframe,[tabindex],[contenteditable]';

  function canonLang(v) {
    var raw = (v || '').trim().replace(/_/g, '-');
    if (!raw) return null;
    try { return Intl.getCanonicalLocales(raw)[0]; } catch (e) { return null; }
  }
  function langOf(v) { var t = (v || '').trim(); return t ? (LANG_MISTAKE[t.toLowerCase()] || canonLang(t)) : null; }
  // 글자로 언어 짐작(추정, CLI guessLang 과 같음) — 한글 ko · 가나 ja · 한자 zh · 베트남어 글자 vi · 그 밖의 라틴 en
  function guessLang(t) {
    t = t || '';
    var n = function (re) { return (t.match(re) || []).length; };
    var ko = n(/[가-힣]/g), kana = n(/[぀-ヿ]/g), han = n(/[一-鿿]/g), lat = n(/[A-Za-zÀ-ɏẠ-ỹ]/g), vi = n(/[ăđơưĂĐƠƯẠ-ỹ]/g);
    var all = ko + kana + han + lat;
    if (all < 2) return null;
    if (ko / all >= 0.3) return 'ko';
    if (kana / all >= 0.1) return 'ja';
    if (han / all >= 0.3) return 'zh';
    if (lat / all >= 0.5) return vi >= 2 && vi / lat >= 0.03 ? 'vi' : 'en';
    return null;
  }
  function known(tag) {   // 형식만 맞고 없는 언어(zz)는 모르는 값
    try { return !!new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' }).of(tag.split('-')[0]); } catch (e) { return true; }
  }
  function words() { return WORDS[(document.documentElement.getAttribute('lang') || lang).toLowerCase().split(/[-_]/)[0]] || WORDS.en; }
  function plain(t) { return sq((t || '').toLowerCase().replace(/[!-/:-@[-`{-~·…»«›‹→←–—]/g, ' ')); }

  function fixLang() {
    var h = document.documentElement, cur = h.getAttribute('lang'), g = canonLang(givenLang);
    var guess = function () { return g || guessLang(document.body ? txt(document.body) : ''); };
    if (cur && cur.trim()) {
      var c = langOf(cur);
      if (c && !known(c)) c = null;
      if (!c) c = guess();
      if (c && c.toLowerCase() !== cur.trim().toLowerCase()) set(h, 'lang', c);
    } else if ((g = guess())) set(h, 'lang', g);
  }

  // ── 표 ──
  function cellsOf(tr) { var a = []; for (var i = 0; i < tr.children.length; i++) { var t = tr.children[i].tagName; if (t === 'TH' || t === 'TD') a.push(tr.children[i]); } return a; }
  function fixTable(t) {
    var role = low(t, 'role');
    if (role === 'presentation' || role === 'none') return;
    var rows = [], i, j, merged = false, anyTh = false;
    for (i = 0; i < t.children.length; i++) {
      var c = t.children[i];
      if (c.tagName === 'TR') rows.push({ tr: c, head: false });
      else if (/^T(HEAD|BODY|FOOT)$/.test(c.tagName)) for (j = 0; j < c.children.length; j++) if (c.children[j].tagName === 'TR') rows.push({ tr: c.children[j], head: c.tagName === 'THEAD' });
    }
    for (i = 0; i < rows.length; i++) {
      rows[i].cells = cellsOf(rows[i].tr);
      for (j = 0; j < rows[i].cells.length; j++) {
        var x = rows[i].cells[j];
        if (x.rowSpan > 1 || x.colSpan > 1 || x.hasAttribute('headers')) merged = true;
        if (x.tagName === 'TH') {
          anyTh = true;
          // 빈 머리글 → 보통 칸(맨 왼쪽 위 칸은 비어 있어도 됨)
          if ((i || j) && !x.hasAttribute('role') && !txt(x) && !sq(x.getAttribute('aria-label')) && !sq(x.getAttribute('abbr'))) set(x, 'role', 'cell');
        }
      }
    }
    if (!anyTh) {   // th 가 없는 표 — 첫 줄을 열 머리글로(추정, 모양 그대로). 병합 · 역할이 있으면 손으로
      var first = rows[0] && rows[0].cells, wide = 0;
      for (i = 0; i < rows.length; i++) wide = Math.max(wide, rows[i].cells.length);
      if (rows.length >= 2 && wide >= 2 && !merged && !first.some(function (c) { return c.hasAttribute('role'); })) first.forEach(function (c) { set(c, 'role', 'columnheader'); });
      return;
    }
    if (merged) return;   // 병합 · headers — 손으로
    for (i = 0; i < rows.length; i++) {
      var r = rows[i], allTh = true, hasTd = false;
      for (j = 0; j < r.cells.length; j++) { if (r.cells[j].tagName === 'TD') { allTh = false; hasTd = true; } }
      var lead = true;
      for (j = 0; j < r.cells.length; j++) {
        var cell = r.cells[j];
        if (cell.tagName !== 'TH') { lead = false; continue; }
        if (cell.getAttribute('role') === 'cell' || /^(col|row|colgroup|rowgroup)$/i.test((cell.getAttribute('scope') || '').trim())) continue;
        var sc = r.head || allTh ? 'col' : (lead && hasTd ? 'row' : null);
        if (sc) set(cell, 'scope', sc);
      }
    }
  }

  // ── 키보드 ──
  function focusable(el) { return el.matches(FOCUSABLE) && el.getAttribute('tabindex') !== '-1'; }
  function inFocusable(el) { return !!(el.parentElement && el.parentElement.closest(FOCUSABLE)); }
  // 2.1.1 onclick 만 있는 div · span — tabindex 0 · role · Enter / Space 로 클릭. addEventListener 로 단 것은 알 수 없음
  function keys(el) {
    if (/^(BODY|HTML|LABEL|OPTION|OPTGROUP)$/.test(el.tagName) || el.closest(FOCUSABLE.replace(',iframe', '') + ',label,option') || hid(el)) return;
    var r = sq(el.getAttribute('role')) || (/location|window\.open|href/.test(el.getAttribute('onclick')) ? 'link' : 'button');
    if (!el.hasAttribute('role')) el.setAttribute('role', r);
    set(el, 'tabindex', '0', 'keyboard');
    el.addEventListener('keydown', function (e) {
      if (e.target === el && (e.key === 'Enter' || (r === 'button' && e.key === ' '))) { e.preventDefault(); el.click(); }
    });
  }
  // 2.1.1 마우스를 올릴 때 하는 일을 키보드 초점에도 — 같은 코드를 onfocus · onblur 에
  function hover(el) {
    var over = el.getAttribute('onmouseover') || el.getAttribute('onmouseenter');
    if (!over || el.hasAttribute('onfocus') || el.hasAttribute('onfocusin')) return;
    set(el, 'onfocus', over, 'focus');
    var out = el.getAttribute('onmouseout') || el.getAttribute('onmouseleave');
    if (out && !el.hasAttribute('onblur') && !el.hasAttribute('onfocusout')) el.setAttribute('onblur', out);
    if (!focusable(el) && !inFocusable(el) && !el.hasAttribute('tabindex')) el.setAttribute('tabindex', '0');
  }

  // ── 요소 하나씩 ──
  function fixEl(el) {
    var t = el.tagName, i;
    // aria 이름 · 값(4.1.2) — 브라우저는 모르는 aria-* 를 버리므로 지워도 지금과 같다
    var at = toArr(el.attributes);
    for (i = 0; i < at.length; i++) {
      var n = at[i].name;
      if (n.indexOf('aria-') !== 0) continue;
      if (ARIA.indexOf(n) < 0) {
        var to = nearest(n, ARIA), v0 = at[i].value;
        el.removeAttribute(n);
        if (to && !el.hasAttribute(to)) el.setAttribute(to, v0);
        mark(el, 'aria');
      } else if (ENUM[n]) {
        var v = sq(at[i].value).toLowerCase(), ok = ENUM[n].split(' ');
        if (v && ok.indexOf(v) < 0) {
          var tf = /^(yes|on|1|y)$/.test(v) ? 'true' : /^(no|off|0|n|none)$/.test(v) ? 'false' : null;
          if (tf && ok.indexOf(tf) >= 0) set(el, n, tf, 'aria'); else { el.removeAttribute(n); mark(el, 'aria'); }   // 틀린 값은 브라우저도 무시
        }
      }
    }
    var role = el.getAttribute('role');
    if (role && sq(role) && !marked(el, 'role')) {
      var toks = sq(role).toLowerCase().split(' ');
      if (!toks.some(isRole)) {   // 대체 역할 중 하나라도 맞으면 그것이 쓰인다
        var fixTo = ROLE_ALIAS[toks[0]] || nearest(toks[0], ROLES);
        if (fixTo) set(el, 'role', fixTo); else { el.removeAttribute('role'); mark(el, 'role'); }
      }
    }
    if (t === 'IMG') {
      if (!el.hasAttribute('alt') && deco(el)) set(el, 'alt', '');
      else if (sq(el.getAttribute('alt')) && !hid(el)) {   // 이미지와 글이 한 링크 — alt 가 글과 같은 말이면 alt=""(같은 말을 두 번 읽음)
        var host = el.closest('a[href]'), pa = plain(el.getAttribute('alt')), rest = host && plain(txt(host, el));
        if (rest && pa && (rest.indexOf(pa) >= 0 || pa.indexOf(rest) >= 0)) set(el, 'alt', '');
      }
    }
    var ti = el.getAttribute('tabindex');
    if (ti && /^\s*\d+\s*$/.test(ti) && +ti > 0) set(el, 'tabindex', '0');
    var lg = el !== document.documentElement && el.getAttribute('lang'), cl = lg && lg.trim() && langOf(lg);   // 3.1.2 요소 lang
    if (lg && lg.trim() && (!cl || !known(cl))) { var gl = guessLang(txt(el)); if (gl) set(el, 'lang', gl); else { el.removeAttribute('lang'); mark(el, 'lang'); } }
    else if (cl && cl.toLowerCase() !== lg.trim().toLowerCase()) set(el, 'lang', cl);
    if (el.hasAttribute('onclick') && !focusable(el)) keys(el);
    if (el.hasAttribute('onmouseover') || el.hasAttribute('onmouseenter')) hover(el);
    if (hid(el)) return;
    if (t === 'IFRAME') {   // 내용 없는 프레임도 제목을(KWCAG 6.4.2)
      var src = sq(el.getAttribute('src'));
      if ((!src || src === 'about:blank') && !el.hasAttribute('srcdoc') && !sq(el.getAttribute('title')) && !sq(el.getAttribute('aria-label'))) set(el, 'title', words()[0]);
    }
    if (t === 'A' && el.hasAttribute('href')) {   // 새 창 안내(KWCAG 7.2.1, 추정)
      var tg = low(el, 'target');
      if (tg && !/^_(self|parent|top)$/.test(tg) && !el.hasAttribute('title') && !NEW_WINDOW.test(txt(el) + ' ' + (el.getAttribute('aria-label') || ''))) set(el, 'title', words()[1]);
    }
    if ((t === 'A' || t === 'BUTTON') && !el.hasAttribute('role') && !el.hasAttribute('tabindex') && el.parentElement && el.parentElement.closest('a[href],button')) {
      el.setAttribute('tabindex', '-1'); set(el, 'role', 'none', 'nested');   // 안쪽 링크 · 버튼은 따로 초점을 받지 않게
    }
    if (t === 'LI' && !el.hasAttribute('role')) {   // 목록 밖 li — 감싼 요소의 자식이 모두 li 면 그 요소를 목록으로
      var p = el.parentElement;
      if (p && !/^(UL|OL|MENU|BODY|HTML|TABLE|TR)$/.test(p.tagName) && !p.hasAttribute('role') && toArr(p.children).every(function (k) { return /^(LI|SCRIPT|TEMPLATE)$/.test(k.tagName); })) set(p, 'role', 'list');
    }
    if ((t === 'UL' || t === 'OL') && !el.hasAttribute('role')) {   // 목록 바로 아래 li 아닌 요소 → role=listitem(추정, 모양 그대로)
      toArr(el.children).forEach(function (k) { if (!/^(LI|SCRIPT|TEMPLATE)$/.test(k.tagName) && !k.hasAttribute('role')) set(k, 'role', 'listitem'); });
    }
    if ((t === 'A' && el.hasAttribute('href')) || t === 'BUTTON' || /^(link|button)$/.test(low(el, 'role')) || (t === 'INPUT' && /^(submit|button|reset)$/.test(low(el, 'type')))) {
      // 2.5.3 aria-label 에 보이는 글이 없으면 앞에 붙인다(추정, 원래 이름도 남김). labelledby 는 손으로
      var lab = sq(el.getAttribute('aria-label')), vis = t === 'INPUT' ? sq(el.value) : sq(el.textContent);
      if (lab && vis && !el.hasAttribute('aria-labelledby') && /[0-9A-Za-zÀ-￿]/.test(vis) && plain(lab).indexOf(plain(vis)) < 0) set(el, 'aria-label', vis + ', ' + lab, 'name');
    }
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(t) && low(el, 'type') !== 'hidden') {
      var ac = el.getAttribute('autocomplete'), acv = ac === null ? null : sq(ac).toLowerCase();
      if (acv && acv.indexOf(' ') < 0 && AC.indexOf(acv) < 0) {   // 낱말 하나의 오타(emial → email), 아니면 지움 — 틀린 값은 브라우저가 무시
        var acTo = nearest(acv, AC);
        if (acTo) set(el, 'autocomplete', acTo); else { el.removeAttribute('autocomplete'); mark(el, 'autocomplete'); }
      } else if (t === 'INPUT' && acv === null && /^(email|tel)$/.test(low(el, 'type'))) set(el, 'autocomplete', low(el, 'type'));   // 1.3.5(추정)
      else if (t === 'INPUT' && low(el, 'type') === 'password' && (acv === null || acv === '' || acv === 'off' || acv === 'on')) {
        // 같은 서식의 비밀번호 칸 수로 짐작 — 하나면 로그인, 둘 이상이면 가입 · 변경(추정)
        var n2 = (el.form || document).querySelectorAll('input[type=password]').length;
        set(el, 'autocomplete', n2 >= 2 ? 'new-password' : 'current-password');
      }
      // 3.3.8 막기만 하는 onpaste 는 지움(추정) — 다른 코드가 섞여 있으면 손으로
      if (t === 'INPUT' && low(el, 'type') === 'password' && /^\s*(return\s+false|(event|e)\.preventDefault\(\)(\s*;\s*return\s+false)?)\s*;?\s*$/.test(el.getAttribute('onpaste') || '')) { el.removeAttribute('onpaste'); mark(el, 'paste'); }
    }
  }
  function fixA11y(root) {
    if (!root.querySelectorAll) return;
    var all = [root].concat(toArr(root.querySelectorAll('*'))), tables = [], i;
    var up = root.parentNode && root.parentNode.closest ? root.parentNode.closest('table') : null;
    if (up) tables.push(up);   // 표 안에 줄이 더해짐
    for (i = 0; i < all.length; i++) {
      var el = all[i];
      if (el.nodeType !== 1 || /^(SCRIPT|STYLE|TEMPLATE)$/.test(el.tagName)) continue;
      if (el.tagName === 'TABLE' && tables.indexOf(el) < 0) tables.push(el);
      fixEl(el);
    }
    for (i = 0; i < tables.length; i++) fixTable(tables[i]);
  }

  // ── 페이지 전체를 봐야 하는 것 — 화면이 바뀔 때마다 다시 맞춘다 ──
  function pageSoon() { if (!pageTimer) pageTimer = setTimeout(fixPage, 300); }
  function fixPage() {
    pageTimer = null;
    var body = document.body;
    if (!body) return;
    var main = document.querySelector('main,[role=main]'), i;
    // 건너뛰기 링크(2.4.1) — 대상이 없으면 본문(main · 첫 h1)으로
    var links = document.querySelectorAll('a[href^="#"]');
    for (i = 0; i < links.length; i++) {
      var a = links[i], id = decodeURIComponent(a.getAttribute('href').slice(1));
      if (!id || !SKIP_TEXT.test(txt(a) || a.getAttribute('aria-label') || '') || document.getElementById(id) || document.getElementsByName(id).length) continue;
      var dest = main || document.querySelector('h1');
      if (!dest) continue;
      if (dest.id) set(a, 'href', '#' + dest.id); else set(dest, 'id', id);
    }
    // 제목(1.3.1 · 2.4.6) — 빈 제목은 role=none(빈 h1 이면 아래에서 안 보이는 h1 을 넣음), 건너뛴 단계는 aria-level(추정). 화면이 바뀌면 다시 맞춘다
    var hs = document.querySelectorAll('h1,h2,h3,h4,h5,h6'), prev = 0;
    for (i = 0; i < hs.length; i++) {
      var el = hs[i], tag = +el.tagName[1];
      if (hid(el)) continue;
      var empty = !txt(el) && !sq(el.getAttribute('aria-label')) && !sq(el.getAttribute('aria-labelledby'));
      if (marked(el, 'none') && !empty) { el.removeAttribute('role'); unmark(el, 'none'); }
      if (empty) { if (!el.hasAttribute('role') && !el.hasAttribute('data-a11y-h1')) set(el, 'role', 'none', 'none'); continue; }
      var ourLevel = marked(el, 'aria-level');
      var al = !ourLevel && /^\s*([1-6])\s*$/.exec(el.getAttribute('aria-level') || '');
      var level = al ? +al[1] : tag, eff = level;
      if (prev && level > prev + 1 && (!el.hasAttribute('aria-level') || ourLevel)) { eff = prev + 1; if (el.getAttribute('aria-level') !== String(eff)) set(el, 'aria-level', String(eff)); }
      else if (ourLevel) { el.removeAttribute('aria-level'); unmark(el, 'aria-level'); }
      prev = eff;
    }
    // h1 이 없으면 본문 맨 앞에 안 보이는 h1(글은 <title>, 추정). 진짜 h1 이 생기면 뺀다
    var ours = document.querySelector('h1[data-a11y-h1]');
    var real = toArr(document.querySelectorAll('h1,[role=heading][aria-level="1"]')).filter(function (h) { return h !== ours && !/^(none|presentation)$/.test(low(h, 'role')) && (txt(h) || sq(h.getAttribute('aria-label'))); });
    var redirect = document.querySelector('meta[http-equiv="refresh" i][content^="0"]');
    var title = sq(document.title);
    if (real.length || redirect || !title) { if (ours) ours.parentNode.removeChild(ours); }
    else if (!ours) {
      var h = document.createElement('h1');
      h.setAttribute('data-a11y-h1', ''); h.setAttribute('style', SR_ONLY); h.textContent = title; mark(h, 'h1');
      var host = main || body;
      host.insertBefore(h, host.firstChild);
    } else if (ours.textContent !== title) ours.textContent = title;
    // 4.1.2 aria-hidden 안에서 초점을 받는 요소 — 그 곳이 화면 밖(캐러셀 복제본 등)이면 tabindex=-1. aria-hidden 이 풀리거나 보이면 되돌린다.
    // 화면에 보이는 곳(모달 뒤 배경 등)은 일부러 그런 경우가 많아 건드리지 않는다
    var off = function (box) {
      var r = box.getBoundingClientRect(), st = getComputedStyle(box);
      return st.visibility === 'hidden' || +st.opacity === 0 || r.width < 2 || r.height < 2 || r.right <= 0 || r.bottom <= 0 || r.left >= (window.innerWidth || 1e4) + window.scrollX + 2000;
    };
    toArr(document.querySelectorAll('[data-a11y-fix*="unfocus"]')).forEach(function (f) {
      var box = f.closest('[aria-hidden="true"]');
      if (!box || !off(box)) { f.removeAttribute('tabindex'); unmark(f, 'unfocus'); }
    });
    toArr(document.querySelectorAll('[aria-hidden="true"]')).forEach(function (box) {
      if (box.parentElement && box.parentElement.closest('[aria-hidden="true"]')) return;
      var fs = toArr(box.querySelectorAll('a[href],button,input,select,textarea,summary,[tabindex]')).concat(box.matches('a[href],button,input,select,textarea,summary') ? [box] : []);
      fs = fs.filter(function (f) { return !f.hasAttribute('tabindex') && !f.disabled; });
      if (fs.length && off(box)) fs.forEach(function (f) { set(f, 'tabindex', '-1', 'unfocus'); });
    });
  }

  // ── 접근성 문구 (data-a11y="ai") — 서버가 저장해 둔 문구를 받아 넣는다. 짓는 건 서버가 요소마다 한 번 ──
  var SKIP_TAG = /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT)$/;
  var DROP_ATTR = /^(value|style|aria-(expanded|pressed|selected|checked|current|busy)|data-(a11y|meta)-.*)$/i;   // 방문마다 바뀌는 속성 · 우리가 붙인 것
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
  function symOnly(v) { try { return !!v && !new RegExp('[\\p{L}\\p{N}]', 'u').test(v); } catch (e) { return !!v && !/[0-9A-Za-zÀ-￿]/.test(v.replace(/[ -⯿︀-﹯]/g, '')); } }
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
  function want(el, shared) {   // → {kind, attr, name, ctx?} 문구가 필요하면
    var t = el.tagName, role = low(el, 'role').split(' ')[0], type = low(el, 'type'), n, k;
    var hasImg = function () { return !!el.querySelector('img'); };
    var named = function () { return byIds(el) || sq(el.getAttribute('aria-label')) || sq(el.getAttribute('title')); };
    if ((t === 'A' && el.hasAttribute('href')) || role === 'link' || role === 'button' || t === 'BUTTON') {
      k = t === 'BUTTON' || role === 'button' ? 'button' : 'link';
      n = nameOf(el);
      if (!n) return hasImg() ? null : { kind: k, attr: 'aria-label', name: '' };
      var free = !el.hasAttribute('aria-label') && !el.hasAttribute('aria-labelledby') && !el.hasAttribute('aria-describedby');
      if (k === 'link' && free && gen(n)) return { kind: k, attr: 'aria-label', name: n, vis: 'visible text "' + n + '" does not say the purpose' };
      var many = k === 'link' && free && t === 'A' && shared[plain(n)];
      if (many && many.length > 1) return { kind: k, attr: 'aria-label', name: n, vis: 'visible text "' + n + '" is shared by ' + many.length + ' links to different places' };
      return symOnly(n) ? { kind: k, attr: 'aria-label', name: n, vis: 'shows only the symbol "' + n + '"' } : null;
    }
    if (t === 'INPUT' && /^(button|submit|reset)$/.test(type)) {
      n = byIds(el) || sq(el.getAttribute('aria-label')) || sq(el.getAttribute('value')) || (type === 'button' ? sq(el.getAttribute('title')) : 'x');
      return !n ? { kind: 'button', attr: 'aria-label', name: '' } : symOnly(n) ? { kind: 'button', attr: 'aria-label', name: n, vis: 'shows only the symbol "' + n + '"' } : null;
    }
    if (t === 'IFRAME') return !named() && el.getAttribute('tabindex') !== '-1' ? { kind: 'iframe', attr: 'title', name: '' } : null;
    if (t === 'AREA') return el.hasAttribute('href') && !sq(el.getAttribute('alt')) && !sq(el.getAttribute('aria-label')) ? { kind: 'area', attr: 'alt', name: '' } : null;
    // 1.1.1 이름 없는 그림 — svg role=img · role=img · object · embed
    var svgT = t.toLowerCase() === 'svg' && el.querySelector('title');
    if (((t.toLowerCase() === 'svg' && (role === 'img' || role.indexOf('graphics-') === 0)) || (t !== 'IMG' && t.toLowerCase() !== 'svg' && role === 'img')) && !named() && !(svgT && sq(svgT.textContent))) return { kind: 'image', attr: 'aria-label', name: '' };
    if (((t === 'OBJECT' && !txt(el)) || t === 'EMBED') && !named()) return { kind: 'image', attr: t === 'EMBED' ? 'title' : 'aria-label', name: '', href: el.getAttribute('data') || el.getAttribute('src') };
    if ((t === 'INPUT' && !/^(hidden|submit|reset|button|image)$/.test(type)) || t === 'SELECT' || t === 'TEXTAREA') {
      var lb = '', ls = el.labels || [];
      for (var i = 0; i < ls.length; i++) lb += ' ' + txt(ls[i], el);
      return named() || sq(lb) ? null : { kind: 'label', attr: 'aria-label', name: '' };
    }
    return null;
  }
  function aiSoon() { if (aiOn && !aiTimer) aiTimer = setTimeout(aiScan, 300); }
  function job(el, w, ctx, href) {
    return { el: el, w: w, it: { kind: w.kind, html: tagOf(el), name: w.name, context: (w.name || w.vis ? (w.vis ? w.vis + '; around: ' : '') + ctx : ctx).slice(0, 380), href: href || undefined } };
  }
  function aiScan() {
    aiTimer = null;
    if (!asked || !document.body) return;
    var aLang = canonLang(document.documentElement.getAttribute('lang')) || canonLang(lang) || 'en', jobs = [], i, el;
    if (!sq(document.title) && !asked.has(document)) { asked.add(document); jobs.push({ el: document, w: { kind: 'title' }, it: { kind: 'title', html: '', context: '' } }); }
    // 같은 글인데 목적지가 다른 링크(2.4.4)
    var shared = {}, as = document.body.querySelectorAll('a[href]');
    for (i = 0; i < as.length; i++) {
      var an = plain(txt(as[i])), hr = as[i].getAttribute('href');
      if (!an || hid(as[i])) continue;
      var list = shared[an] || (shared[an] = []);
      if (list.indexOf(hr) < 0) list.push(hr);
    }
    var els = document.body.querySelectorAll('a[href],button,[role=button],[role=link],input,select,textarea,iframe,area[href],svg,[role=img],object,embed');
    for (i = 0; i < els.length; i++) {
      el = els[i];
      if (asked.has(el) || hid(el) || el.closest('[data-a11y-skip]')) continue;
      var w = want(el, shared);
      if (!w) { if (el.tagName !== 'A') asked.add(el); continue; }   // 링크는 같은 글의 다른 링크가 나중에 생길 수 있어 다시 본다
      asked.add(el);
      jobs.push(job(el, w, around(el), w.href || el.getAttribute('href') || el.getAttribute('src')));
    }
    // 라디오 묶음 이름(1.3.1) — 모두 품는 가장 가까운 요소에 role=radiogroup + 이름. form · body 면 손으로
    var groups = {}, rs = document.body.querySelectorAll('input[type=radio][name]');
    for (i = 0; i < rs.length; i++) { var gk = (rs[i].form ? 'f' : '') + '|' + rs[i].name; (groups[gk] = groups[gk] || []).push(rs[i]); }
    Object.keys(groups).forEach(function (gk) {
      var g = groups[gk];
      if (g.length < 2 || g.every(function (r) { return r.closest('fieldset,[role=radiogroup],[role=group]'); })) return;
      var box = g[0].parentElement;
      while (box && !g.every(function (r) { return box.contains(r); })) box = box.parentElement;
      if (!box || /^(FORM|BODY|HTML)$/.test(box.tagName) || box.hasAttribute('role') || box.hasAttribute('aria-label') || asked.has(box) || box.closest('[data-a11y-skip]')) return;
      asked.add(box);
      var names = g.map(function (r) { return (r.labels && r.labels[0] && txt(r.labels[0], r)) || r.value; }).filter(Boolean).slice(0, 8).join(' / ');
      jobs.push(job(box, { kind: 'label', attr: 'aria-label', name: '', also: 'radiogroup' }, ('name of a group of radio buttons (' + names + '); around: ' + around(box))));
    });
    if (!jobs.length) return;
    var h1 = document.querySelector('h1:not([data-a11y-h1])'), md = document.querySelector('meta[name="description"]');
    var page = { path: location.pathname, title: sq(document.title), h1: h1 ? txt(h1).slice(0, 200) : '', description: md ? sq(md.getAttribute('content')).slice(0, 300) : '' };
    for (i = 0; i < jobs.length; i += 40) aiAsk(jobs.slice(i, i + 40), aLang, page);
  }
  // 방문마다 드는 비용(12-03): ① 이 브라우저에 6시간 기억 ② GET — 주소가 같으면 엣지가 캐시(서버까지 안 감) ③ 빠진 것만 POST(짓기)
  var LS = 'imagemeta.a11y', TTL = 216e5, store;
  function ls(w) { try { if (w) localStorage.setItem(LS, JSON.stringify(store)); else store = store || JSON.parse(localStorage.getItem(LS) || '{}'); } catch (e) { store = store || {}; } return store; }
  function sigOf(j, aLang, page) { var it = j.it; return JSON.stringify([aLang, it.kind, it.html, it.name || '', it.href || '', it.kind === 'title' ? page.path + '\n' + page.h1 : '']); }
  function put(job, text) {
    if (job.el === document) { if (!sq(document.title)) { document.title = text; mark(document.documentElement, 'ai-title'); pageSoon(); } return; }
    if (job.w.attr === 'aria-label' ? !job.el.getAttribute('aria-label') : !sq(job.el.getAttribute(job.w.attr))) {
      job.el.setAttribute(job.w.attr, text);
      if (job.w.also && !job.el.hasAttribute('role')) job.el.setAttribute('role', job.w.also);
      mark(job.el, 'ai');
    }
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
    fixLang();
    fixA11y(document.body || document.documentElement);
    fixPage();
    aiSoon();
    if (window.MutationObserver) {
      new MutationObserver(function (muts) {
        var any = false;
        for (var i = 0; i < muts.length; i++) {
          var m = muts[i];
          for (var k = 0; k < m.addedNodes.length; k++) {
            var n = m.addedNodes[k];
            if (n.nodeType === 1 && !n.hasAttribute('data-a11y-h1')) { fixA11y(n); any = true; }
            else if (n.nodeType === 3) any = true;   // 빈 제목에 글이 들어옴
          }
          if (m.removedNodes.length || m.type === 'attributes') any = true;
        }
        if (any) { pageSoon(); aiSoon(); }
      }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-hidden'] });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
