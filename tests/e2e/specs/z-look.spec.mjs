// Style Z: surfaces with visible steps, the current menu item, tiles on the overview, both themes and widths.
import { test, expect } from '../fixtures.mjs';
import { auditLayout } from 'pw-lib/layout.mjs';

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

const PAGES = ['#/', '#/settings/p1', '#/sites', '#/tests', '#/settings/look', '#/settings/about', '#/log'];

for (const mode of ['light', 'dark']) {
  test(`Z ${mode}: шрифты, поверхности, меню и плитки`, async ({ app, page }) => {
    await page.setViewportSize({ width: 1366, height: 900 });
    await app.open('#/', { variant: 'z', mode });
    await page.waitForTimeout(800);
    const r = await page.evaluate(() => {
      const c = (s) => getComputedStyle(document.querySelector(s));
      const root = getComputedStyle(document.documentElement);
      return { sans: root.getPropertyValue('--sans'), bg: c('body').backgroundColor, h1: c('main h1').fontFamily,
        on: { shadow: c('.zk .zn-top.on').boxShadow, weight: c('.zk .zn-top.on').fontWeight, bg: c('.zk .zn-top.on').backgroundColor },
        head: { size: c('.zk .zk-head').fontSize, weight: c('.zk .zk-head').fontWeight, tick: getComputedStyle(document.querySelector('.zk .zk-head'), '::before').content, item: c('.zk-card .zn-row').fontSize },
        tiles: document.querySelectorAll('.ov-tiles .tile').length };
    });
    console.log(mode, JSON.stringify(r));
    expect(r.sans).toContain('Golos Text');
    expect(r.h1).toContain('Geologica');
    expect(r.bg).toBe(mode === 'dark' ? 'rgb(18, 23, 33)' : 'rgb(232, 234, 238)');
    // the menu, local/design/bbb.html: the open page is a step of the fill, not bold, no bar; a section is an orange
    // tick and 15 px text over 13 px items
    expect(r.on.shadow).toBe(mode === 'dark' ? 'rgb(56, 189, 248) 0px 0px 0px 1px inset' : 'rgb(36, 123, 161) 0px 0px 0px 1px inset');
    expect(r.on.weight).toBe('500');
    expect(r.on.bg).toBe(mode === 'dark' ? 'rgb(32, 58, 76)' : 'rgb(231, 240, 245)');
    expect(r.head).toEqual({ size: '13px', weight: '700', tick: 'none', item: '13px' });
    expect(r.tiles).toBeGreaterThan(3);
  });
}

// what the layout and contrast checks cannot see: the signs of a template. Only the menu is passed over; the notes had
// a 4 px bar on the left until 2026-11-11 and were passed over too, so nothing caught it
const signs = () => {
  const out = new Set();
  for (const e of document.querySelectorAll('body *')) {
    const b = e.getBoundingClientRect();
    if (!b.width || !b.height || e.closest('.mnav')) continue;
    const b4 = getComputedStyle(e, '::before');
    if ((b4.maskImage || b4.webkitMaskImage || '').includes('svg')) continue;
    const s = getComputedStyle(e);
    const name = `${e.tagName.toLowerCase()}.${String(e.className.baseVal ?? e.className).split(' ').slice(0, 2).join('.')}`;
    if (/inset \d+px 0(px)? /.test(s.boxShadow) || /rgba?\([^)]*\) \d+px 0px 0px 0px inset/.test(s.boxShadow)) { if (!/ 0px 0px 0px \d+px inset/.test(s.boxShadow)) out.add(`полоса сбоку: ${name}`); }
    const left = parseFloat(s.borderLeftWidth);
    if (left >= 2 && s.borderLeftStyle !== 'none' && parseFloat(s.borderRightWidth) < left && s.borderLeftColor !== 'rgba(0, 0, 0, 0)' && b.height > 16) out.add(`полоса сбоку: ${name}`);
    if ([...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 2)) {
      if (s.textTransform === 'uppercase' && !e.closest('.zk-head')) out.add(`капс: ${name} «${e.textContent.trim().slice(0, 20)}»`);
      if (parseFloat(s.letterSpacing) > 0.5) out.add(`разрядка: ${name}`);
    }
  }
  return [...out];
};

for (const mode of ['light', 'dark']) {
  test(`Z ${mode}: нет полос сбоку, капса и разрядки`, async ({ app, page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1366, height: 900 });
    const all = new Set();
    for (const hash of [...PAGES, '#/tests/dns', '#/tests/monitor', '#/settings/basic', '#/settings/backup', '#/devices', '#/settings/raw']) {
      await app.open(hash, { variant: 'z', mode });
      await page.waitForTimeout(500);
      for (const x of await page.evaluate(signs)) all.add(`${hash} ${x}`);
    }
    console.log(`приметы ${mode}: ${all.size}\n${[...all].join('\n')}`);
    expect([...all]).toEqual([]);
  });
}

test('Z: подсказка без полосы', async ({ app, page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await app.open('#/', { variant: 'z', mode: 'dark' });
  await page.locator('main [data-tip], .top-in [data-tip]').first().hover();
  const tip = page.locator('.ui-tip');
  await expect(tip).toBeVisible();
  expect(await tip.evaluate((e) => getComputedStyle(e).boxShadow)).not.toContain('inset');
});

for (const [w, ht] of [[390, 844], [1366, 900], [1697, 922]]) {
  test(`Z: раскладка страниц, ${w}px`, async ({ app, page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: w, height: ht });
    const out = [];
    for (const mode of ['light', 'dark']) {
      for (const hash of PAGES) {
        await app.open(hash, { variant: 'z', mode });
        await page.reload();   // a change of the hash alone does not reload the page, so the theme would stay
        await page.waitForTimeout(700);
        expect(await page.evaluate(() => document.documentElement.dataset.mode)).toBe(mode);
        const a = await auditLayout(page, { ignore: ['ПРОКРУТКА ВБОК nav.subtabs', 'span.tk-', 'span.iss'] });
        if (a.length) out.push(`${mode} ${hash}: ${a.slice(0, 3).join(' | ')}`);
      }
    }
    console.log(`${w}: ${out.length ? out.join('\n') : 'чисто'}`);
    expect(out).toEqual([]);
  });
}
