'use strict';
// Interface: the code editor with highlighting and input hints.
// A plain script, loaded by index.html in a fixed order (see the list there); its names are shared by all.

// ============ редактор с подсветкой ============

// Step parameters by meaning, so the eye finds a place among the steps: where to cut, what goes into the fake,
// how DPI is fooled, how many times. Colours of the MikroDash palette; red is left for errors
const zpRole = (k) => /^(pos|seqovl|midhost)$/.test(k) ? 'cut'
  : /^(blob|host|sni|tls_mod|seqovl_pattern|pattern)$/.test(k) ? 'fake'
    : /^(tcp_|ip_|ip6_|ip4_)|^(badsum|autottl|ttl|md5)$/.test(k) ? 'fool'
      : /^(repeats|strategy|fails|time|retrans|nld)$/.test(k) ? 'num' : 'other';
const zpFam = (fn) => /^(fake|fakedsplit|fakeddisorder|hostfakesplit|syndata)$/.test(fn) ? 'fake'
  : /^(multisplit|multidisorder|split|disorder)$/.test(fn) ? 'cut'
    : /^(learn|circular)$/.test(fn) ? 'orch' : 'other';
const ZP_ROLES = [['cut', 'где резать', 'pos, seqovl, midhost'], ['fake', 'что в фейке', 'blob, host, tls_mod, seqovl_pattern'], ['fool', 'обман DPI', 'tcp_md5, tcp_ts, tcp_seq, badsum, ttl'], ['num', 'сколько', 'repeats, strategy, fails, time']];

function argPieces(tok) {
  if (isNewArg(tok)) return [[tok, 'tk-new']];
  if (tok[0] === '#') return [[tok, 'tk-comment']];
  if (tok[0] === '$') return [[tok, 'tk-var']];
  if (!tok.startsWith('--')) return [[tok, 'tk-bad']];
  const eq = tok.indexOf('=');
  if (eq < 0) return [[tok, 'tk-opt']];
  const name = tok.slice(0, eq);
  const val = tok.slice(eq + 1);
  const out = [[name, 'tk-opt'], ['=', 'tk-p']];
  if (name === '--lua-desync') {
    const parts = val.split(':');
    out.push([parts[0], 'tk-fn kf-' + zpFam(parts[0])]);
    for (const p of parts.slice(1)) {
      out.push([':', 'tk-p']);
      const e = p.indexOf('=');
      if (e < 0) out.push([p, 'tk-key kr-' + zpRole(p)]);
      else out.push([p.slice(0, e), 'tk-key kr-' + zpRole(p.slice(0, e))], ['=', 'tk-p'], [p.slice(e + 1), 'tk-val']);
    }
  } else {
    out.push([val, 'tk-val']);
  }
  return out;
}

function tokenize(text) {
  const out = [];
  for (const m of text.matchAll(/\S+/g)) out.push({ text: m[0], start: m.index, end: m.index + m[0].length });
  return out;
}

// Добавляет в frag текст, подсвечивая совпадения поиска
function pushFind(frag, text, cls, find) {
  if (!text) return;
  if (find && text.toLowerCase().includes(find)) {
    const low = text.toLowerCase();
    let pos = 0;
    for (let i = low.indexOf(find); i >= 0; i = low.indexOf(find, pos)) {
      if (i > pos) frag.append(cls ? h('span', { class: cls, text: text.slice(pos, i) }) : text.slice(pos, i));
      frag.append(h('span', { class: 'hl-find' + (cls ? ' ' + cls : ''), text: text.slice(i, i + find.length) }));
      pos = i + find.length;
    }
    if (pos < text.length) frag.append(cls ? h('span', { class: cls, text: text.slice(pos) }) : text.slice(pos));
  } else {
    frag.append(cls ? h('span', { class: cls, text }) : text);
  }
}

function appendArgs(frag, text, issuesByTok, find) {
  let idx = 0;
  for (const m of text.matchAll(/\s+|\S+/g)) {
    const s = m[0];
    if (/^\s/.test(s)) { frag.append(s); continue; }
    const lvl = worst(issuesByTok?.[idx]);
    const wrap = lvl ? h('span', { class: 'iss ' + lvl }) : frag;
    const q1 = s[0] === '"' ? '"' : '';
    const q2 = s.length > 1 && s.endsWith('"') ? '"' : '';
    const core = s.slice(q1.length, s.length - q2.length);
    if (q1) pushFind(wrap, q1, 'tk-str', find);
    for (const [t, c] of argPieces(core)) if (t) pushFind(wrap, t, c, find);
    if (q2) pushFind(wrap, q2, 'tk-str', find);
    if (lvl) frag.append(wrap);
    idx++;
  }
}

function confVarRanges(text) {
  const out = {};
  for (const m of text.matchAll(/^([A-Z_][A-Z0-9_]*)="([^"]*)"/gm)) {
    out[m[1]] = { start: m.index + m[1].length + 2, end: m.index + m[1].length + 2 + m[2].length, line: text.slice(0, m.index).split('\n').length };
  }
  return out;
}

function paintConf(frag, text, issues, find) {
  const ranges = Object.entries(confVarRanges(text)).filter(([n]) => ARG_VARS.includes(n)).sort((a, b) => a[1].start - b[1].start);
  let pos = 0;
  const plain = (s) => {
    s.split(/(\n)/).forEach((line) => {
      if (line === '\n') { frag.append(line); return; }
      const cm = line.match(/^(\s*)(#.*)$/);
      const vm = line.match(/^([A-Z_][A-Z0-9_]*)(=)(.*)$/);
      if (cm) { frag.append(cm[1]); pushFind(frag, cm[2], 'tk-comment', find); }
      else if (vm) {
        pushFind(frag, vm[1], 'tk-var', find); pushFind(frag, '=', 'tk-p', find);
        const v = vm[3]; const lq = v[0] === '"' ? '"' : ''; const rq = v.length > lq.length && v.endsWith('"') ? '"' : '';
        const core = v.slice(lq.length, v.length - rq.length);
        if (lq) pushFind(frag, lq, 'tk-str', find);
        if (core && /^\s*(--|\$)/.test(core)) appendArgs(frag, core, null, find);
        else if (core) pushFind(frag, core, 'tk-val', find);
        if (rq) pushFind(frag, rq, 'tk-str', find);
      }
      else appendArgs(frag, line, null, find);
    });
  };
  for (const [name, r] of ranges) {
    plain(text.slice(pos, r.start));
    const byTok = {};
    for (const x of issues) if (x.var === name && x.tok != null) (byTok[x.tok] ||= []).push(x);
    appendArgs(frag, text.slice(r.start, r.end), byTok, find);
    pos = r.end;
  }
  plain(text.slice(pos));
}

const ED_PLAIN_CHARS = 200000;   // больше — без подсветки и номеров строк

// «#» в начале строк под курсором или выделением: если все непустые строки закомментированы — снять, иначе поставить.
// Замена через insertText, чтобы Ctrl+Z её отменял (прямая запись в value стирает историю отмены)
function toggleComment(ta) {
  const v = ta.value;
  const s0 = ta.selectionStart, e0 = ta.selectionEnd;
  const from = v.lastIndexOf('\n', s0 - 1) + 1;
  const endAt = e0 > s0 && v[e0 - 1] === '\n' ? e0 - 1 : e0;
  let to = v.indexOf('\n', endAt);
  if (to < 0) to = v.length;
  const lines = v.slice(from, to).split('\n');
  const filled = lines.filter((l) => l.trim());
  if (!filled.length) return;
  const off = filled.every((l) => /^\s*#/.test(l));
  const out = lines.map((l) => !l.trim() ? l : off ? l.replace(/^(\s*)# ?/, '$1') : '# ' + l).join('\n');
  ta.focus();
  ta.setSelectionRange(from, to);
  if (!document.execCommand('insertText', false, out)) {
    ta.setRangeText(out, from, to, 'end');
    ta.dispatchEvent(new Event('input'));
  }
  // одна строка без выделения — курсор остаётся на своём месте в тексте строки
  if (s0 === e0 && lines.length === 1) { const p = Math.max(from, s0 + out.length - (to - from)); ta.setSelectionRange(p, p); }
  else ta.setSelectionRange(from, from + out.length);
}

// Текстовое поле с подсвеченной подложкой. mode: 'args' | 'conf' | 'list'
function codeEditor({ value, mode, onInput, onCaret, rows = 4, maxHeight = 520, gutter = false, suggest = null }) {
  const hl = h('pre', { class: 'ed-hl', 'aria-hidden': 'true' });
  const ta = h('textarea', { class: 'ed-ta', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', wrap: 'off', rows, value });
  const gut = gutter ? h('div', { class: 'ed-gut', 'aria-hidden': 'true' }) : null;
  const el = h('div', { class: 'ed' + (gutter ? ' gutter-on' : '') }, hl, ta, gut);
  let issues = [];
  let find = '';
  const fit = () => {
    if (!maxHeight) return;
    ta.style.height = 'auto';
    ta.style.height = Math.min(ta.scrollHeight + 2, maxHeight) + 'px';
  };
  const sync = () => { hl.scrollTop = ta.scrollTop; hl.scrollLeft = ta.scrollLeft; if (gut) gut.scrollTop = ta.scrollTop; };
  function lineMarks() {
    const marks = {};
    if (mode === 'list') { for (const x of issues) marks[x.line] = worst([x, ...(marks[x.line] ? [{ level: marks[x.line] }] : [])]); return marks; }
    const text = ta.value;
    if (mode === 'args') {
      const toks = tokenize(text);
      for (const x of issues) if (x.tok != null && toks[x.tok]) { const ln = text.slice(0, toks[x.tok].start).split('\n').length - 1; marks[ln] = worst([x, ...(marks[ln] ? [{ level: marks[ln] }] : [])]); }
    } else {
      const ranges = confVarRanges(text);
      for (const x of issues) {
        const r = ranges[x.var];
        if (!r) continue;
        const t = x.tok != null ? tokenize(text.slice(r.start, r.end))[x.tok] : null;
        const ln = text.slice(0, t ? r.start + t.start : r.start).split('\n').length - 1;
        marks[ln] = worst([x, ...(marks[ln] ? [{ level: marks[ln] }] : [])]);
      }
    }
    return marks;
  }
  function paint() {
    const text = ta.value;
    // большой текст (списки на сотни тысяч строк) — простое поле: подсветка и номера строк
    // на каждую строку вешают телефон и переполняют стек
    const big = text.length > ED_PLAIN_CHARS;
    el.classList.toggle('plain', big);
    if (big) { hl.replaceChildren(); gut?.replaceChildren(); sync(); return; }
    const frag = document.createDocumentFragment();
    if (mode === 'args') {
      const byTok = {};
      for (const x of issues) if (x.tok != null) (byTok[x.tok] ||= []).push(x);
      appendArgs(frag, text, byTok, find);
    } else if (mode === 'list') {
      const byLine = {};
      for (const x of issues) (byLine[x.line] ||= []).push(x);
      text.split('\n').forEach((line, i, all) => {
        const lvl = worst(byLine[i]);
        const cls = /^\s*#/.test(line) ? 'tk-comment' : '';
        if (lvl) { const w = h('span', { class: 'iss ' + lvl }); pushFind(w, line, cls, find); frag.append(w); } else pushFind(frag, line, cls, find);
        if (i < all.length - 1) frag.append('\n');
      });
    } else {
      paintConf(frag, text, issues, find);
    }
    frag.append('\n ');
    hl.replaceChildren(frag);
    if (gut) {
      const marks = lineMarks();
      const n = text.split('\n').length;
      const lines = document.createDocumentFragment();
      for (let i = 0; i < n; i++) lines.append(h('div', { class: marks[i] === 'error' ? 'e' : marks[i] === 'warning' ? 'w' : marks[i] === 'info' ? 'i' : null, text: String(i + 1) }));
      lines.append(h('div', { text: ' ' }));
      gut.replaceChildren(lines);
    }
    sync();
  }
  const caret = () => { onCaret?.(ta.selectionStart, ta.value); suggest?.update(ta); };
  ta.addEventListener('input', () => { paint(); fit(); onInput?.(ta.value); caret(); });
  ta.addEventListener('scroll', sync);
  ['keyup', 'click', 'focus'].forEach((ev) => ta.addEventListener(ev, caret));
  ta.addEventListener('blur', () => suggest?.hide());
  ta.addEventListener('keydown', (e) => {
    if (suggest?.key(e, ta)) { e.preventDefault(); e.stopPropagation(); return; }
    // Ctrl+/ (⌘+/) — закомментировать или раскомментировать строки; только в списках:
    // в конфиге строки стратегий стоят внутри кавычек, и «#» там не комментарий, а аргумент nfqws2
    if (mode === 'list' && (e.ctrlKey || e.metaKey) && !e.altKey && (e.code === 'Slash' || e.key === '/')) { e.preventDefault(); toggleComment(ta); }
  });
  requestAnimationFrame(() => { paint(); fit(); });
  return {
    el, ta,
    setIssues(list) { issues = list || []; paint(); },
    setFind(f) { find = (f || '').toLowerCase(); paint(); },
    setValue(v) { ta.value = v; paint(); fit(); },
    select(start, end) { ta.focus({ preventScroll: true }); ta.setSelectionRange(start, end); const ln = ta.value.slice(0, start).split('\n').length; ta.scrollTop = Math.max(0, (ln - 5) * (parseFloat(getComputedStyle(ta).lineHeight) || 20.6)); sync(); const er = el.getBoundingClientRect(); if (er.top < 0 || er.top > innerHeight - 120) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); caret(); },
    repaint: paint,
  };
}

// ---------- подсказки ввода (Tab — принять первую) ----------

const AC = { pop: null, owner: null, ch: {} };
function acPop() {
  if (AC.pop) return AC.pop;
  AC.pop = h('div', { class: 'dd-pop ac-pop', role: 'listbox', 'aria-label': 'Подсказки', hidden: true });
  AC.pop.addEventListener('mousedown', (e) => { e.preventDefault(); const o = e.target.closest('[data-i]'); if (o) AC.owner?.pick(+o.dataset.i); });
  const re = () => { if (!AC.pop.hidden) AC.owner?.place(); };
  addEventListener('resize', re);
  addEventListener('scroll', re, { capture: true, passive: true });
  document.body.append(AC.pop);
  return AC.pop;
}
function acCaret(ta, pos) {
  const cs = getComputedStyle(ta), r = ta.getBoundingClientRect();
  const font = cs.font;
  if (!AC.ch[font]) {
    const probe = h('span', { text: 'x'.repeat(100) });
    probe.style.cssText = `font:${font};position:absolute;visibility:hidden;white-space:pre`;
    document.body.append(probe);
    AC.ch[font] = probe.getBoundingClientRect().width / 100;
    probe.remove();
  }
  const before = ta.value.slice(0, pos).split('\n');
  const lh = parseFloat(cs.lineHeight) || 20;
  return { x: r.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft) + before[before.length - 1].length * AC.ch[font] - ta.scrollLeft,
    top: r.top + parseFloat(cs.borderTopWidth) + parseFloat(cs.paddingTop) + (before.length - 1) * lh - ta.scrollTop, lh };
}

function createSuggest() {
  const box = h('div', { class: 'suggest', 'aria-live': 'polite' });
  let current = null, act = 0, closedAt = -1, lastTa = null;
  function context(ta) {
    const pos = ta.selectionStart;
    const text = ta.value;
    let s = pos;
    while (s > 0 && !/\s/.test(text[s - 1])) s--;
    const word = text.slice(s, pos);
    return { pos, s, word };
  }
  function candidates(word) {
    const cat = S.catalog;
    if (!cat) return null;
    const lists = S.state.lists.filter((l) => l.exists);
    const blobs = [...new Set(declaredBlobs().concat(cat.lua.globals.filter((g) => /^(fake_|tls_|quic_)/.test(g))))];
    if (word.startsWith('--') && !word.includes('=')) {
      const p = word.slice(2);
      return { typed: p, items: Object.entries(cat.help.options).filter(([o]) => o.startsWith(p)).map(([o, v]) => {
        const ins = '--' + o + (v.value ? '=' : '');
        return { ins, name: ins, doc: v.syntax, desc: v.desc || (v.global ? 'общий параметр процесса' : 'параметр профиля') };
      }) };
    }
    let m = word.match(/^(--filter-l7=(?:[^,]*,)*)([^,]*)$/);
    if (m) return { typed: m[2], items: cat.help.l7.filter((x) => x.startsWith(m[2])).map((x) => ({ ins: m[1] + x, name: x, doc: '--filter-l7=' + x, desc: 'протокол' })) };
    m = word.match(/^(--payload=(?:[^,]*,)*)([^,]*)$/);
    if (m) return { typed: m[2], items: cat.help.payloads.filter((x) => x.startsWith(m[2])).map((x) => ({ ins: m[1] + x, name: x, doc: '--payload=' + x, desc: 'тип пакета' })) };
    m = word.match(/^(--(?:hostlist|hostlist-exclude|ipset|ipset-exclude)=)(.*)$/);
    if (m) return { typed: m[2], items: lists.filter((l) => l.path.startsWith(m[2]) || base(l.path).startsWith(m[2])).map((l) => ({ ins: m[1] + l.path, name: base(l.path), doc: l.path, desc: l.entries != null ? plural(l.entries, 'запись', 'записи', 'записей') : '' })) };
    m = word.match(/^--lua-desync=([^:]*)$/);
    if (m) return { typed: m[1], items: Object.entries(cat.lua.functions).filter(([f]) => f.startsWith(m[1])).map(([f, v]) => ({ ins: '--lua-desync=' + f, name: f, fam: zpFam(f),
      doc: v.file + (v.nfqws1 ? ', в nfqws1 ' + v.nfqws1 : ''), desc: (v.doc || []).join(' ') })) };
    m = word.match(/^(--lua-desync=([^:]+)(?::[^:]*)*:)([^:=]*)$/);
    if (m) {
      const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return { typed: m[3], items: allowedKeys(m[2]).filter((x) => x.key.startsWith(m[3])).map((x) => {
        const d = String(x.desc || '');
        const rest = d === x.key ? '' : d.replace(new RegExp('^' + esc(x.key) + '(=\\S*)?\\s*[.—-]\\s*'), '');
        return { ins: m[1] + x.key + (keyNeedsValue(m[2], x.key) ? '=' : ''), name: x.key, role: zpRole(x.key), doc: d.split(/\s[.—-]\s/)[0], desc: rest || x.src };
      }) };
    }
    m = word.match(/^(.*:(?:blob|seqovl_pattern|pattern)=)([^:]*)$/);
    if (m) return { typed: m[2], items: blobs.filter((b) => b.startsWith(m[2])).map((b) => ({ ins: m[1] + b, name: b, doc: b, desc: 'блоб' })) };
    return null;
  }
  const inPop = () => getLook().variant === 'z' && matchMedia('(min-width: 640px)').matches;
  function insert(ta, ctx, text) {
    act = 0;
    ta.setRangeText(text, ctx.s, ctx.pos, 'end');
    ta.dispatchEvent(new Event('input'));
    ta.focus();
  }
  function drawPop() {
    const pop = acPop();
    AC.owner = self;
    const { items, typed } = current;
    const x = items[act];
    pop.replaceChildren(
      h('div', { class: 'ac-opts' }, items.map((it, i) => h('div', { class: 'dd-o' + (i === act ? ' act' : ''), role: 'option', 'aria-selected': String(i === act), 'data-i': i, 'data-role': it.role, 'data-fam': it.fam },
        h('span', { class: 'ac-n' }, typed && it.name.startsWith(typed) ? [h('b', { text: typed }), it.name.slice(typed.length)] : h('b', { text: it.name }))))),
      h('div', { class: 'ac-doc' }, h('code', { text: x.doc || x.name }), x.desc && x.desc !== x.doc ? h('p', { text: x.desc }) : null),
      h('div', { class: 'ac-keys' }, h('span', {}, h('kbd', { text: '↑' }), h('kbd', { text: '↓' }), 'выбрать'),
        h('span', {}, h('kbd', { text: 'Tab' }), h('kbd', { text: 'Enter' }), 'вставить'), h('span', {}, h('kbd', { text: 'Esc' }), 'закрыть')));
    pop.hidden = false;
    self.place();
    pop.querySelector('.act')?.scrollIntoView({ block: 'nearest' });
  }
  const self = {
    el: box,
    update(ta) {
      lastTa = ta;
      const ctx = context(ta);
      if (closedAt >= 0 && closedAt !== ctx.pos) closedAt = -1;
      const c = ctx.word && closedAt < 0 ? candidates(ctx.word) : null;
      const pop = inPop();
      const items = c ? c.items.filter((x) => x.ins !== ctx.word) : [];
      if (!current || current.ctx.s !== ctx.s || current.ctx.word !== ctx.word) act = 0;
      if (act >= items.length) act = 0;
      current = items.length ? { ctx, items: pop ? items : items.slice(0, 12), typed: c.typed, pop } : null;
      box.replaceChildren(current && !pop ? [h('span', { class: 'muted', text: 'Подсказки:' }), current.items.map((it) => h('button', { type: 'button', text: getLook().variant === 'z' ? it.name : it.ins.replace(/^.*[=:,](?=[^=:,]*=?$)/, '') || it.ins, title: it.ins, onmousedown: (e) => { e.preventDefault(); insert(ta, ctx, it.ins); } })), h('kbd', { text: 'Tab' })] : []);
      if (current?.pop && document.activeElement === ta) drawPop();
      else self.hide();
    },
    key(e, ta) {
      if (!current || e.ctrlKey || e.metaKey || e.altKey) return false;
      if (!current.pop) {
        if (e.key !== 'Tab' || e.shiftKey) return false;
        insert(ta, current.ctx, current.items[0].ins);
        return true;
      }
      const n = current.items.length;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { act = (act + (e.key === 'ArrowDown' ? 1 : -1) + n) % n; drawPop(); return true; }
      if (e.key === 'Escape') { closedAt = current.ctx.pos; current = null; self.hide(); return true; }
      if ((e.key === 'Tab' && !e.shiftKey) || e.key === 'Enter') { insert(ta, current.ctx, current.items[act].ins); return true; }
      return false;
    },
    pick(i) { if (current && lastTa) insert(lastTa, current.ctx, current.items[i].ins); },
    place() {
      const pop = AC.pop;
      if (!pop || AC.owner !== self || !current?.pop || !lastTa?.isConnected || document.activeElement !== lastTa) { self.hide(); return; }
      const p = acCaret(lastTa, current.ctx.s);
      const w = pop.offsetWidth, hgt = pop.offsetHeight;
      const name = pop.querySelector('.dd-o .ac-n b');
      const left = p.x - pop.clientLeft - (name ? name.offsetLeft : 4 + 8 + 12 + 8);
      pop.style.left = Math.round(Math.max(8, Math.min(left, innerWidth - w - 8))) + 'px';
      const below = p.top + p.lh + 4;
      pop.style.top = Math.round(below + hgt > innerHeight - 8 ? Math.max(8, p.top - hgt - 4) : below) + 'px';
    },
    hide() { if (AC.pop && AC.owner === self) AC.pop.hidden = true; },
  };
  return self;
}

// Блобы, которые nfqws2 объявляет сам (как BUILTIN_BLOBS в api.php)
const BUILTIN_BLOBS = ['fake_default_tls', 'fake_default_http', 'fake_default_quic'];

// Блобы, которые можно подставить в blob=…: объявленные в параметрах запуска и встроенные
function declaredBlobs() {
  const own = tokensOf(S.conf?.vars?.NFQWS_BASE_ARGS).map((t) => (t.match(/^--blob=([^:]+):/) || [])[1]).filter(Boolean);
  return [...new Set([...own, ...BUILTIN_BLOBS])];
}

// Справка по аргументу под курсором
function helpFor(tokText, offset) {
  const cat = S.catalog;
  if (!cat || !tokText) return null;
  if (tokText[0] === '#') return { title: 'Комментарий', lines: ['Внутри кавычек «#» не комментарий: строка уйдёт в nfqws2 как аргумент. Пишите комментарии над переменной.'] };
  const eq = tokText.indexOf('=');
  const name = (eq < 0 ? tokText : tokText.slice(0, eq)).replace(/^--/, '');
  if (name === 'lua-desync' && eq >= 0) {
    const val = tokText.slice(eq + 1);
    const inVal = offset - eq - 1;
    const parts = val.split(':');
    let acc = 0, part = 0;
    for (; part < parts.length; part++) { if (inVal <= acc + parts[part].length) break; acc += parts[part].length + 1; }
    if (part > 0 && part < parts.length) return keyHelp(parts[0], parts[part].split('=')[0]);
    return fnHelp(parts[0]);
  }
  const o = cat.help.options[name];
  if (!o) return { title: '--' + name, lines: ['Нет такого параметра в справке nfqws2.'] };
  const lines = [o.desc || 'Без описания'];
  if (name === 'filter-l7') lines.push('Протоколы: ' + cat.help.l7.join(', '));
  if (name === 'payload' || name === 'payload-disable') lines.push('Типы: ' + cat.help.payloads.join(', '));
  return { title: o.syntax, sub: o.global ? 'общий параметр процесса' : 'параметр профиля', lines };
}
function fnHelp(fnName) {
  const fn = S.catalog?.lua.functions[fnName];
  if (!fn) return { title: fnName, lines: ['Такой функции нет в lua-скриптах.'] };
  const lines = [...fn.doc];
  if (fn.nfqws1) lines.unshift('Аналог в nfqws1: ' + fn.nfqws1);
  if (fn.required.length) lines.push('Обязательно: ' + fn.required.join(', '));
  const own = Object.values(fn.args);
  return { title: `lua-функция ${fnName}`, sub: fn.file, lines, list: own.length ? ['Параметры:', own] : null,
    std: fn.std.length ? fn.std.map((g) => `${g}: ${Object.keys(S.catalog.lua.std[g] || {}).join(', ')}`) : null };
}
function keyHelp(fnName, key) {
  const k = allowedKeys(fnName).find((x) => x.key === key);
  return { title: `${fnName} : ${key}`, sub: k ? k.src : 'не описан для этой функции', lines: [k ? k.desc : 'Нет в документации этой функции — возможно, параметр не действует.'] };
}
function allowedKeys(fnName) {
  const cat = S.catalog;
  const fn = cat?.lua.functions[fnName];
  if (!fn) return [];
  const out = [];
  const seen = new Set();
  const add = (key, desc, src) => { if (!seen.has(key)) { seen.add(key); out.push({ key, desc, src }); } };
  for (const [k, d] of Object.entries(fn.args)) add(k, d, 'параметр функции');
  for (const g of fn.std) for (const [k, d] of Object.entries(cat.lua.std[g] || {})) add(k, d, 'стандартный, ' + g);
  for (const k of fn.file_keys) add(k, k, 'параметр оркестратора/детектора');
  add('strategy', 'strategy=N — номер стратегии для circular (с 1 без пропусков)', 'оркестратор');
  return out;
}
function keyNeedsValue(fnName, key) {
  const k = allowedKeys(fnName).find((x) => x.key === key);
  if (!k) return true;
  return new RegExp('^' + key + '=').test(k.desc);
}

function renderHelp(box, info, tokIssues) {
  if (!info && !tokIssues?.length) { box.replaceChildren(h('span', { class: 'sm muted', text: box.dataset.empty || 'Поставьте курсор на аргумент или шаг — здесь появится справка.' })); return; }
  box.replaceChildren(
    (tokIssues || []).map((x) => h('div', { class: 'help-iss ' + x.level }, levelIcon(x.level), h('span', { text: x.msg }))),
    info ? h('div', { class: 'help-t' }, h('code', { text: info.title }), info.sub ? h('span', { class: 'sm muted', text: ' · ' + info.sub }) : null) : null,
    info ? info.lines.map((l) => h('div', { text: l })) : null,
    info?.list ? h('div', {}, h('b', { text: info.list[0] }), h('ul', { class: 'mono' }, info.list[1].map((x) => h('li', { text: x })))) : null,
    info?.std ? h('details', {}, h('summary', { text: 'стандартные параметры' }), h('ul', { class: 'mono sm' }, info.std.map((x) => h('li', { text: x })))) : null);
}

function issuesListEl(issues, onPick, lineOf, fixFor = fixButton) {
  if (!issues.length) return null;
  let tagged = false;
  return h('ul', { class: 'iss-list' }, issues.map((x) => {
    const tag = x.key && !tagged ? (tagged = true, newTag('raw:hide')) : null;
    const li = h('li', {},
      h('div', { class: 'row iss-row' },
        h('button', { type: 'button', class: 'iss-item', onclick: () => onPick?.(x) }, levelIcon(x.level),
          h('span', {}, lineOf ? h('span', { class: 'muted', text: lineOf(x) + ': ' }) : null, x.msg)),
        h('div', { class: 'iss-acts' }, fixFor(x),
          // config warnings and tips only (they carry a key); errors stay — nfqws2 will not start with them
          x.key ? btn('Не показывать', async () => { if (await lintHide(x, true)) li.remove(); }, 'small', null,
            { title: 'Скрыть это замечание на всех страницах и в «Проблемах». Вернуть — «Скрыто» в «Конфиге целиком»' }) : null, tag)));
    return li;
  }));
}

// «Don't show» on a config note (or show it again). The router keeps the list, so every browser sees the same.
// A page that keeps its own copy of the notes (the config editor) sets S.lintHook to re-check after the change.
async function lintHide(x, on) {
  const r = await guarded(() => api('lint_hide', { key: x.key, msg: x.msg, on }));
  if (!r) return false;
  S.state.lint = r.lint;
  updateSide();
  if (S.lintHook?.()) { /* the config editor re-checks itself */ }
  // a page without its own hook (a profile, «Основное») shows the note again by redrawing, unless there are unsaved edits
  else if (!on && !S.dirty && !document.querySelector('.modal-bg')) route();
  if (on) toast('Замечание скрыто', { undo: () => lintHide(x, false) });
  return true;
}

function hiddenNotesDialog() {
  const list = h('div', { class: 'stack', style: 'gap:0' });
  const draw = () => {
    const hid = Object.entries(S.state.lint?.hidden || {});
    const part = (msg) => { const m = /^([^:]{1,40}):\s+(.+)$/s.exec(msg); return m ? [h('b', { text: m[1] }), h('span', { text: m[2] })] : [h('span', { text: msg })]; };
    list.replaceChildren(hid.length ? hid.map(([key, msg]) => h('div', { class: 'row hid-row' }, h('div', { class: 'grow hid-t' }, ...part(msg)),
      btn('Показать снова', async () => { if (await lintHide({ key, msg }, false)) draw(); }, 'small'))): h('p', { class: 'muted', text: 'Скрытых замечаний нет.' }));
  };
  draw();
  modal('Скрытые замечания', h('div', { class: 'modal-b' }, h('p', { class: 'sm muted', style: 'margin-top:0', text: 'Ошибки не скрываются. Если в конфиге изменится то, о чём говорит замечание, и его текст станет другим, оно снова появится.' }), list));
}
