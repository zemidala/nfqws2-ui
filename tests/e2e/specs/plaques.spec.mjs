import { test, expect } from '../fixtures.mjs';

const PAGES = ['#/', '#/diag', '#/tests/freeze', '#/tests/dns', '#/tests/conns', '#/tests/voice', '#/tests', '#/tests/trace', '#/tests/history', '#/tests/community',
  '#/tests/configs', '#/tests/monitor', '#/tests/auto', '#/tests/learn', '#/tests/notify', '#/settings', '#/settings/p1', '#/sites', '#/sites/user.list',
  '#/devices', '#/asn', '#/settings/basic', '#/settings/base', '#/settings/raw', '#/settings/backup', '#/settings/hist', '#/log', '#/settings/report', '#/settings/look', '#/settings/about', '#/tests/youtube']
  .filter(() => !process.env.PW_PAGES).concat(process.env.PW_PAGES ? process.env.PW_PAGES.split(',') : []);
const EXPL = 'main :is(.panel > p.sm.muted, .stack > label.chk + .sm.muted, .stack > .row + .sm.muted, .frow > .hint:not(.error, .warning, .bad, :empty), label.chk span > br + .sm.muted, .own-st > .sm.muted, .row > .btn + .sm.muted, .dns-more-panel p.sm.muted)';

const measure = (expl) => {
  const out = [];
  const lines = (el) => { const r = document.createRange(); r.selectNodeContents(el); return [...r.getClientRects()].filter((x) => x.width > 0); };
  const check = (box, icon, textEls, label) => {
    const o = box.getBoundingClientRect();
    const ls = textEls.flatMap(lines);
    if (!ls.length) return;
    const lh = parseFloat(getComputedStyle(textEls[0]).lineHeight);
    const firstTop = Math.min(...ls.map((l) => l.top)), firstMid = firstTop + (ls[0].height) / 2;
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
  for (const n of document.querySelectorAll('main .notice')) {
    if (!n.getBoundingClientRect().width) continue;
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
    const inner = { getBoundingClientRect: () => ({ top: o.top + parseFloat(cs.paddingTop), bottom: o.bottom - parseFloat(cs.paddingBottom), left: o.left + parseFloat(cs.paddingLeft), right: o.right - parseFloat(cs.paddingRight) }) };
    const ls = lines(e);
    if (!ls.length) continue;
    const t = Math.round((Math.min(...ls.map((l) => l.top)) - o.top) * 10) / 10;
    const bad = [];
    if (parseFloat(b.left) !== 12) bad.push(`icon left ${b.left}`);
    if (cs.paddingTop !== '12px' || cs.paddingBottom !== '12px' || cs.paddingRight !== '12px' || cs.paddingLeft !== '44px') bad.push(`padding ${cs.padding}`);
    if (Math.abs(icon.top + 10 - (o.top + parseFloat(cs.paddingTop) + parseFloat(cs.lineHeight) / 2)) > 0.6) bad.push(`icon not on first line`);
    if (bad.length) out.push(`expl «${e.textContent.trim().slice(0, 28)}»: ${bad.join(', ')}`);
  }
  return out;
};

for (const w of [390, 1366]) for (const variant of ['a', 'b', 'c', 'k', 'z']) {
  test(`плашки: отступ 16 со всех сторон, значок по первой строке: стиль ${variant}, ${w} px`, async ({ app, page }) => {
    test.setTimeout(600_000);
    await page.setViewportSize({ width: w, height: 900 });
    const all = [];
    let seen = 0;
    for (const hash of PAGES) {
      await app.open(hash, { variant, mode: 'dark' });
      await page.waitForTimeout(1200);
      const r = await page.evaluate(measure, variant === 'z' ? EXPL : null);
      seen += await page.locator(variant === 'z' ? `main .notice, ${EXPL}` : 'main .notice').count();
      for (const x of r) all.push(`${hash} ${x}`);
    }
    if (PAGES.length > 3) expect(seen, 'плашек на страницах не нашлось — проверять нечего').toBeGreaterThan(0);
    expect([...new Set(all)]).toEqual([]);
  });
}
