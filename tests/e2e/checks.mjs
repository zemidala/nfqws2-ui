import { auditLayout } from 'pw-lib/layout.mjs';
import { auditRules } from 'pw-lib/rules.mjs';
import { auditDesign } from 'pw-lib/design.mjs';
import { auditShifts } from 'pw-lib/rules-states.mjs';

// полосы вкладок над страницей прокручиваются вбок намеренно
// редактор: подсветка (span.tk-*) шире окна и прокручивается вбок вместе с полем ввода — так задумано
const LAYOUT_IGNORE = ['ПРОКРУТКА ВБОК nav.subtabs', 'span.tk-', 'span.iss', 'ПРОКРУТКА ВБОК div.conn-box'];

export async function layout(page) {
  const out = await auditLayout(page, { ignore: LAYOUT_IGNORE });
  // ячейка таблицы с display:flex перестаёт быть ячейкой: кнопки отрываются от строки (так было в «Резервных копиях»)
  // a column hidden on a narrow screen (display: none) is fine — only a cell turned into something else is wrong
  // .conn-tbl, .dnsx-tbl and .cardy (any wide table, cardTable() in app.js) turn rows into cards on a phone on purpose
  const cells = await page.$$eval('table:not(.conn-tbl, .dnsx-tbl, .cardy) td, table:not(.conn-tbl, .dnsx-tbl, .cardy) th', (els) => els.filter((e) => /table/.test(getComputedStyle(e.closest('table')).display) && !['table-cell', 'none'].includes(getComputedStyle(e).display)).map((e) => e.outerHTML.slice(0, 80)));
  return out.concat(cells.map((c) => `ячейка таблицы не ячейка: ${c}`));
}

const GRID = [4, 8, 12, 16, 24];
const MAY_DIFFER = [
  / input\.input → span\.hint «Через какой интерфейс/,   // «Интерфейс провайдера»: the list of interfaces stands between the field and its note
];

const spacingCollect = () => {
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const name = (e) => `${e.tagName.toLowerCase()}${typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/)[0] : ''}`;
  const out = [];
  // the containers the grid lays out; lists of rows (log lines, events, menus, table rows) touch or keep their own step
  const LAID = 'main, main :is(.mcol, .mwrap, .stack, .panel, .blk, .frow, details, .group, .seq, .step-main, .lhead, .cards2, .two, .ov-pair, .ov-tiles, .item-main)';
  for (const parent of document.querySelectorAll(LAID)) {
    const s = getComputedStyle(parent);
    // a column of parts: block flow, a grid or a column flex; a wrapping row is a line of controls, its lines are not parts
    if (!['block', 'grid', 'flow-root'].includes(s.display) && !(s.display === 'flex' && s.flexDirection.startsWith('column'))) continue;
    if (parent.style.gap === '0px' || parent.style.gap === '0') continue;   // a seamless list: rows touch on purpose
    const flat = (el) => [...el.children].flatMap((e) => (getComputedStyle(e).display === 'contents' ? flat(e) : [e]));
    const kids = flat(parent).filter((e) => !(parent.tagName === 'DETAILS' && !parent.open && e.tagName !== 'SUMMARY') && vis(e) && !getComputedStyle(e).display.startsWith('inline') && getComputedStyle(e).position !== 'absolute');
    for (let i = 1; i < kids.length; i++) {
      const a = kids[i - 1], z = kids[i], ra = a.getBoundingClientRect(), rz = z.getBoundingClientRect();
      if (rz.top < ra.bottom - 1 || rz.left >= ra.right || rz.right <= ra.left) continue;   // not one under the other
      if (s.display === 'grid' && s.gridTemplateColumns.split(' ').length > 1 && Math.abs(rz.left - ra.left) > 1) continue;   // another column of a grid
      out.push({ gap: Math.round(rz.top - ra.bottom), what: `${name(parent)}: ${name(a)} → ${name(z)} «${z.textContent.trim().replace(/\s+/g, ' ').slice(0, 30)}»` });
    }
  }
  return out;
};

export async function spacing(page) {
  return (await page.evaluate(spacingCollect)).map((x) => `${x.gap}px ${x.what}`)
    .filter((line) => !GRID.includes(parseInt(line, 10)) && !MAY_DIFFER.some((re) => re.test(line)));
}

const fractions = () => {
  const frac = (n) => Math.abs(n - Math.round(n)) > 0.02;
  const out = new Set();
  for (const e of document.querySelectorAll('body *')) {
    const b = e.getBoundingClientRect();
    if (!b.width || !b.height || b.bottom < 0 || b.top > innerHeight * 3) continue;
    const cs = getComputedStyle(e);
    if (cs.visibility === 'hidden' || cs.opacity === '0' || cs.animationName === 'spin') continue;
    const draws = (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none') || (parseFloat(cs.borderLeftWidth) > 0 && cs.borderLeftStyle !== 'none') || cs.backgroundColor !== 'rgba(0, 0, 0, 0)';
    if (!draws) continue;
    if (frac(b.top) || frac(b.height)) out.add(`${e.tagName.toLowerCase()}.${String(e.className).split(' ').slice(0, 2).join('.')} y${b.top.toFixed(2)} h${b.height.toFixed(2)}`);
  }
  return [...out];
};

export async function noblur(page) {
  return page.evaluate(fractions);
}

export async function fields(page) {
  const bad = [];
  await page.evaluate(async () => { await Promise.all([...document.fonts].filter((f) => f.status !== 'loaded').map((f) => f.load().catch(() => null))); await document.fonts.ready; });
  // style Z puts a field's label on its top frame: hidden for the shots (it keeps its room), or it reads as text
  const hide = await page.addStyleTag({ content: 'main :is(.lbl, label:not(.chk)) { visibility: hidden !important; }' });
  const list = page.locator('main :is(input.input, .dd-btn):visible');
  const n = Math.min(await list.count(), 12);
  for (let i = 0; i < n; i++) {
    // a page that redraws itself may have dropped the field meanwhile: skipped, not waited for
    const f = await list.nth(i).elementHandle({ timeout: 2000 }).catch(() => null);
    if (!f || !(await f.isVisible().catch(() => false))) continue;
    // the capitals «НН08» go in for the shot, the old text comes back
    const info = await f.evaluate((e) => {
      const cs = getComputedStyle(e);
      let restore = null;
      // a password field shows dots, not letters: plain text for the shot
      if (e.tagName === 'INPUT') { restore = e.value; if (e.type === 'password') { e.type = 'text'; e.dataset.pw = '1'; } e.value = 'НН08'; } else { const t = e.querySelector('.dd-t'); if (t) { restore = t.textContent; t.textContent = 'НН08'; } }
      return { label: e.getAttribute('aria-label') || e.placeholder || e.className, restore, bt: parseFloat(cs.borderTopWidth), bb: parseFloat(cs.borderBottomWidth) };
    });
    await f.scrollIntoViewIfNeeded().catch(() => {});
    await page.mouse.move(0, 0);
    const box = await f.boundingBox();
    if (!box || box.height < 10 || box.width < 50) continue;
    // the field's own shot: a page that redraws between measuring and shooting moved the window's clip onto the next
    // block («сверху 11 / снизу 0»); the text's columns are cut out of it below
    const shown = () => f.evaluate((e) => e.isConnected && (e.tagName === 'INPUT' ? e.value === 'НН08' : e.querySelector('.dd-t')?.textContent === 'НН08')).catch(() => false);
    let png = null;
    for (let tries = 0; tries < 3 && !png; tries++) {
      await f.evaluate((e) => { if (e.tagName === 'INPUT') e.value = 'НН08'; else { const t = e.querySelector('.dd-t'); if (t) t.textContent = 'НН08'; } }).catch(() => {});
      await page.waitForTimeout(tries ? 400 : 0);
      const shot = await f.screenshot({ timeout: 5000 }).catch(() => null);
      if (shot && await shown()) png = shot;
    }
    if (!png) continue;
    await f.evaluate((e, r) => { if (e.tagName === 'INPUT') { e.value = r ?? ''; if (e.dataset.pw) { e.type = 'password'; delete e.dataset.pw; } } else { const t = e.querySelector('.dd-t'); if (t && r != null) t.textContent = r; } }, info.restore).catch(() => {});
    const gaps = await page.evaluate(async ([b64, bt, bb]) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + b64;
      await img.decode();
      const c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      const px = (x, y) => { const i = (y * c.width + x) * 4; return [d[i], d[i + 1], d[i + 2]]; };
      const top = Math.ceil(bt) + 1, bottom = c.height - Math.ceil(bb) - 1, bg = px(6, Math.floor(c.height / 2));
      // from 16 px in (the frame's rounded corner is not text) to 120 px or the arrow of a dropdown
      const ink = (y) => { for (let x = 16; x < Math.min(124, c.width - 30); x++) { const p = px(x, y); if (Math.abs(p[0] - bg[0]) + Math.abs(p[1] - bg[1]) + Math.abs(p[2] - bg[2]) > 90) return true; } return false; };
      let a = -1, z = -1;
      for (let y = top; y < bottom; y++) if (ink(y)) { if (a < 0) a = y; z = y; }
      return a < 0 ? null : [a - top, bottom - 1 - z];
    }, [png.toString('base64'), info.bt, info.bb]);
    if (gaps && Math.abs(gaps[0] - gaps[1]) > 1) bad.push(`«${String(info.label).slice(0, 30)}» сверху ${gaps[0]} / снизу ${gaps[1]}`);
  }
  await hide.evaluate((e) => e.remove()).catch(() => {});
  return bad;
}

export const EXPL = 'main :is(.panel > p.sm.muted, .stack > label.chk + .sm.muted, .stack > .row + .sm.muted, .frow > .hint:not(.error, .warning, .bad, :empty), label.chk span > br + .sm.muted, .own-st > .sm.muted, .row > .btn + .sm.muted, .dns-more-panel p.sm.muted)';

const plaquesMeasure = (expl) => {
  const out = [];
  const lines = (el) => { const r = document.createRange(); r.selectNodeContents(el); return [...r.getClientRects()].filter((x) => x.width > 0); };
  const check = (box, icon, textEls, label) => {
    const o = box.getBoundingClientRect();
    const ls = textEls.flatMap(lines);
    if (!ls.length) return;
    const lh = parseFloat(getComputedStyle(textEls[0]).lineHeight);
    const top = Math.round((icon.top - o.top) * 10) / 10, left = Math.round((icon.left - o.left) * 10) / 10;
    const lastBottom = Math.max(...textEls.map((e) => e.getBoundingClientRect().bottom));
    const bottom = Math.round((o.bottom - lastBottom) * 10) / 10;
    const textTop = Math.round((Math.min(...textEls.map((e) => e.getBoundingClientRect().top)) - o.top) * 10) / 10;
    const right = Math.round((o.right - Math.max(...textEls.map((e) => e.getBoundingClientRect().right))) * 10) / 10;
    const gap = Math.round((Math.min(...textEls.map((e) => e.getBoundingClientRect().left)) - icon.right) * 10) / 10;
    const bad = [];
    if (left !== 16) bad.push(`icon left ${left}`);
    if (textTop !== 16) bad.push(`text top ${textTop}`);
    if (bottom !== 16) bad.push(`bottom ${bottom}`);
    if (right < 16 - 0.01) bad.push(`right ${right}`);
    if (gap !== 12) bad.push(`icon-text ${gap}`);
    if (Math.abs(icon.top + icon.height / 2 - (o.top + textTop + lh / 2)) > 0.6) bad.push(`icon not on first line (icon top ${top}, lh ${lh})`);
    if (bad.length) out.push(`${label} «${box.textContent.trim().slice(0, 28)}»: ${bad.join(', ')}`);
  };
  let seen = 0;
  for (const n of document.querySelectorAll('main .notice')) {
    if (!n.getBoundingClientRect().width) continue;
    seen++;
    const svg = n.querySelector(':scope > svg');
    const grow = n.querySelector(':scope > .grow');
    const extra = [...n.children].filter((c) => c !== svg && c !== grow && !c.classList.contains('spin') && c.getBoundingClientRect().height);
    check(n, svg.getBoundingClientRect(), [grow, ...extra], 'notice');
  }
  if (expl) for (const e of document.querySelectorAll(expl)) {
    const o = e.getBoundingClientRect();
    if (!o.width || getComputedStyle(e, '::before').content === 'none') continue;
    const b = getComputedStyle(e, '::before'), cs = getComputedStyle(e);
    const icon = { top: o.top + parseFloat(b.top), left: o.left + parseFloat(b.left), height: 20, right: o.left + parseFloat(b.left) + 20 };
    const ls = lines(e);
    if (!ls.length) continue;
    const bad = [];
    if (parseFloat(b.left) !== 12) bad.push(`icon left ${b.left}`);
    if (cs.paddingTop !== '12px' || cs.paddingBottom !== '12px' || cs.paddingRight !== '12px' || cs.paddingLeft !== '44px') bad.push(`padding ${cs.padding}`);
    if (Math.abs(icon.top + 10 - (o.top + parseFloat(cs.paddingTop) + parseFloat(cs.lineHeight) / 2)) > 0.6) bad.push(`icon not on first line`);
    if (bad.length) out.push(`expl «${e.textContent.trim().slice(0, 28)}»: ${bad.join(', ')}`);
  }
  return { out, seen };
};

export async function plaques(page, ctx) {
  const r = await page.evaluate(plaquesMeasure, ctx.variant === 'z' ? EXPL : null);
  ctx.notices = (ctx.notices || 0) + r.seen;
  return r.out;
}

const boxesAudit = ({ expl, zd }) => {
  const out = [];
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const txt = (e) => e.textContent.trim().replace(/\s+/g, ' ').slice(0, 32);
  const name = (e) => e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/)[0] : '');
  const lineBox = (s) => {
    const r = s.getBoundingClientRect(), c = getComputedStyle(s);
    if (!c.display.startsWith('inline')) return r;
    const rs = [...s.getClientRects()];
    const first = rs[0], last = rs[rs.length - 1], lh = parseFloat(c.lineHeight);
    return { top: first.top - (lh - first.height) / 2, bottom: last.bottom + (lh - last.height) / 2, left: r.left, right: r.right };
  };
  const flowSib = (e, dir) => {
    let s = dir < 0 ? e.previousElementSibling : e.nextElementSibling;
    while (s && (!vis(s) || getComputedStyle(s).position === 'absolute')) s = dir < 0 ? s.previousElementSibling : s.nextElementSibling;
    if (!s) return null;
    const a = e.getBoundingClientRect(), b = lineBox(s);
    if (b.right <= a.left || b.left >= a.right) return null;
    const gap = dir < 0 ? a.top - b.bottom : b.top - a.bottom;
    return gap >= -0.5 ? { s, gap: Math.round(gap * 10) / 10 } : null;
  };
  const opaque = (c) => c && c !== 'transparent' && !/rgba\(.*, 0\)$/.test(c);
  for (const e of document.querySelectorAll('main *')) {
    if (!vis(e) || e.closest('table:not(.cardy), button, .btn, .input, .select, .dd-btn, .seg, .chip, .tag, svg, pre, code, nav, .lnav, .ls-nav, .mnav, .tabs, .subtabs, .menu, .dd-pop') || /^H[1-6]$/.test(e.tagName)) continue;
    const c = getComputedStyle(e);
    if (!['block', 'grid', 'flex', 'flow-root'].includes(c.display) && !(e.tagName === 'TR' && c.display === 'block')) continue;
    const boxed = opaque(c.backgroundColor) && c.backgroundColor !== getComputedStyle(e.parentElement).backgroundColor || parseFloat(c.borderTopWidth) > 0 && parseFloat(c.borderBottomWidth) > 0;
    const pad = Math.min(parseFloat(c.paddingTop) + parseFloat(c.borderTopWidth), parseFloat(c.paddingBottom) + parseFloat(c.borderBottomWidth));
    if (!boxed || pad < 8 || e.getBoundingClientRect().height < 24) continue;
    for (const dir of [-1, 1]) {
      const n = flowSib(e, dir);
      if (n && n.gap === 0 && (parseFloat(getComputedStyle(e.parentElement).rowGap) || 0) === 0 && n.s.classList[0] === e.classList[0]) continue;
      if (n && n.gap === 0 && parseFloat(getComputedStyle(n.s)[dir < 0 ? 'borderBottomWidth' : 'borderTopWidth']) > 0) continue;
      const pc = getComputedStyle(e.parentElement);
      if (n && n.gap > 0 && n.gap <= 1 && n.s.parentElement === e.parentElement && parseFloat(pc.rowGap) === n.gap && pc.backgroundColor !== 'rgba(0, 0, 0, 0)') continue;
      if (n && n.gap + 0.5 < pad - 1) out.push(`внутри ${pad} > снаружи ${n.gap}: ${name(e)} «${txt(e)}» ${dir < 0 ? 'под' : 'над'} ${name(n.s)}`);
    }
  }
  const want = zd ? 12 : 8;
  for (const e of document.querySelectorAll(expl)) {
    if (!vis(e) || e.parentElement.querySelector(':scope > .iface-pick')) continue;
    const up = flowSib(e, -1);
    if (up && /^P$/.test(up.s.tagName)) continue;
    if (up && Math.abs(up.gap - want) > 0.5) out.push(`пояснение в ${up.gap} от своего элемента, нужно ${want}: «${txt(e)}» под ${name(up.s)}`);
    const down = flowSib(e, 1);
    if (up && down && !down.s.matches(expl) && down.gap <= up.gap) out.push(`пояснение не ближе к своему элементу (${up.gap}) чем к следующему (${down.gap}): «${txt(e)}»`);
  }
  return out;
};

export async function boxes(page, ctx) {
  return page.evaluate(boxesAudit, { expl: EXPL, zd: ctx.variant === 'z' });
}

const evenCollect = () => {
  const out = new Map();
  const add = (k) => out.set(k, (out.get(k) || 0) + 1);
  const name = (e) => `${e.tagName.toLowerCase()}.${String(e.className.baseVal ?? e.className).split(' ').slice(0, 2).join('.')}`;
  const textBox = (n) => { const r = document.createRange(); r.selectNodeContents(n); return r.getClientRects()[0]; };
  const firstText = (e) => { const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (n.textContent.trim()) return n; return null; };
  for (const svg of document.querySelectorAll('main svg, main .lvl')) {
    const b = svg.getBoundingClientRect();
    if (!b.width || b.width > 30 || svg.closest('.chips')) continue;   // the cross of a chip and the plus button stand apart from any text
    if (svg.closest('td') && getComputedStyle(svg.closest('td')).display !== 'table-cell') continue;   // a table as cards on a phone: the mark has its own line
    let host = svg.parentElement, t = null;
    const cell = svg.closest('td');
    if (cell && !firstText(cell) && cell.nextElementSibling) t = firstText(cell.nextElementSibling);
    else t = firstText(host) || (host.parentElement && firstText(host.parentElement));
    if (!t) continue;
    const r = textBox(t);
    if (!r || Math.abs(r.left - b.right) > 60 || r.left < b.left) continue;
    const d = (b.top + b.bottom) / 2 - (r.top + r.bottom) / 2;
    if (Math.abs(d) > 2) add(`значок ${Math.round(d)}px от текста: ${name(svg.closest('td, li, div, a, span'))} «${t.textContent.trim().slice(0, 18)}»`);
  }
  for (const p of document.querySelectorAll('main *')) {
    if (p.matches('.vh')) continue;   // a status chip beside the page title is a label, not a control of the row
    const kids = [...p.children].filter((c) => c.matches('input.input, select, .btn, .dd-btn, .chip, .pchip') && c.getBoundingClientRect().height);
    if (kids.length < 2) continue;
    const rows = new Map();
    for (const c of kids) { const b = c.getBoundingClientRect(); const k = Math.round((b.top + b.bottom) / 2 / 24); (rows.get(k) || rows.set(k, []).get(k)).push([c, b]); }
    for (const row of rows.values()) {
      if (row.length < 2) continue;
      const hs = [...new Set(row.map(([, b]) => Math.round(b.height)))];
      if (Math.max(...hs) - Math.min(...hs) > 2) add(`разная высота ${hs.join('/')}: ${name(p)} [${row.map(([c]) => name(c)).join(' ')}]`);
    }
  }
  return [...out].map(([k, n]) => `${k}${n > 1 ? ' ×' + n : ''}`);
};

export async function even(page) {
  return page.evaluate(evenCollect);
}

export const RULES_OPTS = {
  root: 'main', iconSlot: 16, ctlVars: ['--ctl-h', '--ctl-hs', '--pf-ch', '--ctl-h-s', '--ctl-h-xs', '--ctl-h-2xs', '--bar-h'], emptyOk: '.dg-k .cf-tc', bleed: '.cfg-body, .mon-box',
  kindGroups: ['.problem', '.param', '.chip', '.params', '.c-par', '.tbl'], decor: '.thumb, .th-z, .th-k', tipAttrs: ['data-tip', 'title'],
  ctlAllow: [{ sel: '.mini-sel, .chip, .chip.add', h: [30, 26, 22, 40] }, { sel: '.k, .x, input.v', h: [22, 24, 26, 30] }, { sel: '.sw' }, { sel: '.iface' },
    { sel: '.chips > .btn, .chips > .input', h: [30] }, { sel: '.btn.small.ghost.icon', h: [24] }, { sel: '.zmon-row, .mon-row, .st-opt' },
    { sel: 'main td .btn', h: [32] }, { sel: '.problem .btn.small', h: [26] }, { sel: '.st-outline button' }],
};

export async function rules(page) {
  return auditRules(page, RULES_OPTS);
}

export const DESIGN_OPTS = {
  boldOk: 'b, strong, .dg-title, .sn, .svc-state, .sq, .zd-bm',
  italicOk: '.sm.muted, .frow > .hint, .tk-comment',
  surfaceSkip: '.thumb, .th-z, .th-k',
  colorRoles: ['--fg', '--muted', '--faint', '--accent-ink', '--accent-fg', '--sel-fg', '--ok', '--bad', '--warn', '--ok-ink', '--bad-ink', '--warn-ink',
    '--bad-fg', '--new-fg', '--n-ink', '--code-fg', '--track-fg', '--zd-blue', '--ag-ok', '--ag-bad', '--ag-warn', '--ink-ok', '--ink-bad', '--ink-link', '--ink-ip',
    '--tk-key', '--tk-opt', '--tk-fn', '--tk-var', '--tk-val', '--tk-str', '--tk-p', '--tk-com', '--zt-var', '--zt-str', '--zt-opt', '--zt-fn', '--surface', '--bg'],
};

export async function design(page) {
  const r = await auditDesign(page, { root: 'main', ...DESIGN_OPTS });
  return [...r.type, ...r.surface];
}

const BARS = `() => {
  const out = [];
  const shown = (d) => d && d.isConnected && !d.classList.contains('sbar-gone');
  for (const el of [document.documentElement, ...document.querySelectorAll('body *')]) {
    if (el.classList?.contains('sbar')) continue;
    const cs = getComputedStyle(el);
    const root = el === document.documentElement;
    const y = (root || /auto|scroll/.test(cs.overflowY)) && el.scrollHeight > el.clientHeight + 1;
    const x = !root && /auto|scroll/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1;
    if (!y && !x) continue;
    const r = el.getBoundingClientRect();
    if (!root && (!r.width || !r.height || cs.visibility === 'hidden')) continue;
    const name = el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : '');
    const native = root ? innerWidth - document.documentElement.clientWidth : el.offsetWidth - el.clientWidth - (parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth));
    if (native > 0.5) out.push({ name, text: 'системная полоса прокрутки ' + native.toFixed(1) + ' px' });
    const s = el._sbar;
    const none = el.matches(':root[data-palette="zd"] #side:has(> .zk), .subtabs, #side, .rail');
    if (!none && ((y && !shown(s?.y)) || (x && !shown(s?.x)))) {
      el.dataset.sbq = String(out.length);
      out.push({ name, q: el.dataset.sbq, text: 'нет своей полосы прокрутки' + (y ? ' по высоте' : '') + (x ? ' вбок' : '') });
    }
    if (shown(s?.y)) {
      const q = s.y.getBoundingClientRect();
      const right = root ? document.documentElement.clientWidth : r.left + el.clientLeft + el.clientWidth;
      if (Math.abs(q.right - right) > 0.6) out.push({ name, text: 'своя полоса не у края, сдвиг ' + (q.right - right).toFixed(1) });
    }
  }
  return out;
}`;

const BAR_AFTER = `(q) => {
  const e = document.querySelector('[data-sbq="' + q + '"]');
  if (!e) return true;
  const shown = (d) => d && d.isConnected && !d.classList.contains('sbar-gone');
  const cs = getComputedStyle(e);
  const y = e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(cs.overflowY);
  const x = e.scrollWidth > e.clientWidth + 1 && /auto|scroll/.test(cs.overflowX);
  return (!y || shown(e._sbar?.y)) && (!x || shown(e._sbar?.x));
}`;

export async function bars(page) {
  const found = await page.evaluate(`(${BARS})()`);
  const out = [];
  for (const f of found) {
    let ok = false;
    if (f.q != null) for (const block of ['end', 'start']) {
      await page.evaluate(([q, block]) => document.querySelector(`[data-sbq="${q}"]`)?.scrollIntoView({ block }), [f.q, block]);
      await page.waitForTimeout(400);
      if (await page.evaluate(`(${BAR_AFTER})(${JSON.stringify(f.q)})`)) { ok = true; break; }
    }
    if (!ok) out.push(`${f.text}: ${f.name}`);
  }
  await page.evaluate(() => { for (const e of document.querySelectorAll('[data-sbq]')) delete e.dataset.sbq; scrollTo(0, 0); const m = document.querySelector('main'); if (m) m.scrollTop = 0; });
  return out;
}

export async function shifts(page) {
  return (await auditShifts(page, { toggles: 'main .seg button, main [role="tab"]', max: 30 })).filter((x) => x.startsWith('В-10'));
}
