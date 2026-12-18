import { test, expect } from '../fixtures.mjs';

const PAGES = ['#/', '#/diag', '#/tests/freeze', '#/tests/dns', '#/tests/conns', '#/tests/voice', '#/tests/youtube', '#/tests', '#/tests/trace', '#/tests/history', '#/tests/community',
  '#/tests/configs', '#/tests/monitor', '#/tests/auto', '#/tests/learn', '#/tests/notify', '#/settings', '#/settings/p1', '#/sites', '#/sites/user.list',
  '#/devices', '#/asn', '#/settings/basic', '#/settings/base', '#/settings/raw', '#/settings/backup', '#/settings/hist', '#/log', '#/settings/report', '#/settings/look', '#/settings/about']
  .filter(() => !process.env.PW_PAGES).concat(process.env.PW_PAGES ? process.env.PW_PAGES.split(',') : []);
const EXPL = 'main :is(.panel > p.sm.muted, .stack > label.chk + .sm.muted, .stack > .row + .sm.muted, .frow > .hint:not(.error, .warning, .bad, :empty), label.chk span > br + .sm.muted, .own-st > .sm.muted, .row > .btn + .sm.muted, .dns-more-panel p.sm.muted)';

const audit = ({ expl, zd }) => {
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

for (const width of [1366, 390]) for (const variant of ['z', 'k', 'a', 'b', 'c']) {
  test(`коробки и пояснения по своду: стиль ${variant}, ${width} px`, async ({ app, page }) => {
    test.setTimeout(600_000);
    await page.setViewportSize({ width, height: 900 });
    const bad = [];
    for (const hash of PAGES) {
      await app.open(hash, { variant, mode: 'dark' });
      await page.waitForFunction(() => S.shownHash === location.hash, null, { timeout: 30_000 });
      await page.waitForTimeout(800);
      for (const x of await page.evaluate(audit, { expl: EXPL, zd: variant === 'z' })) bad.push(`${hash} ${x}`);
    }
    expect([...new Set(bad)]).toEqual([]);
  });
}
