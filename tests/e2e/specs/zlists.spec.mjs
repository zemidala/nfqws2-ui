import { test, expect } from '../fixtures.mjs';
import { auditLayout } from 'pw-lib/layout.mjs';
import { auditAlign } from 'pw-lib/design.mjs';

const SIZES = [[1697, 922], [1100, 800], [390, 844]];
const align = async (page) => (await auditAlign(page, { root: 'main' }))
  .filter((s) => !(s.startsWith('НЕ ПОСЕРЕДИНЕ') && s.includes(': div.dg-k'))
    && !(s.startsWith('НЕ ПОСЕРЕДИНЕ') && /: (div\.scroll|table\.tbl)/.test(s))
    && !(s.startsWith('НЕ ПОСЕРЕДИНЕ (между линиями)') && /: (a\.ls-it|button\.ls-navh)/.test(s)));

async function rows(page) {
  return page.evaluate(() => {
    const CTL = ':is(.chip, .btn, .input, .select, .dd-btn, .mini-sel, .seg, .tog)';
    const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
    const bad = [];
    for (const p of new Set([...document.querySelectorAll('main ' + CTL)].filter(vis).map((el) => el.parentElement))) {
      const lines = [];
      for (const k of [...p.children].filter((k) => k.matches(CTL) && vis(k))) {
        const r = k.getBoundingClientRect(), c = r.top + r.height / 2;
        let ln = lines.find((l) => Math.abs(l.c - c) < 12);
        if (!ln) lines.push(ln = { c, items: [] });
        ln.items.push({ k, r });
      }
      for (const ln of lines) {
        if (ln.items.length < 2) continue;
        const t = ln.items.map((i) => i.r.top), hh = ln.items.map((i) => i.r.height);
        if (Math.max(...t) - Math.min(...t) > 0.5 || Math.max(...hh) - Math.min(...hh) > 0.5) bad.push(ln.items.map((i) => `${i.k.className} «${(i.k.textContent || i.k.placeholder || '').trim().slice(0, 14)}» top ${i.r.top.toFixed(1)} h ${i.r.height.toFixed(1)}`).join(' | '));
      }
    }
    for (const tr of document.querySelectorAll('main table.tbl tbody tr')) {
      const acts = tr.querySelector('.ph-acts .btn');
      const e = tr.querySelector('td.c-e');
      if (!acts || !e || !vis(acts) || getComputedStyle(tr).display === 'grid') continue;
      const rg = document.createRange(); rg.selectNodeContents(e);
      const t = rg.getClientRects()[0], b = acts.getBoundingClientRect();
      if (t && Math.abs((t.top + t.bottom) / 2 - (b.top + b.bottom) / 2) > 1.5) bad.push(`СТРОКА «${e.textContent.slice(0, 20)}»: текст ${((t.top + t.bottom) / 2).toFixed(1)}, кнопки ${((b.top + b.bottom) / 2).toFixed(1)}`);
    }
    return bad;
  });
}
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const lists = (page) => page.evaluate(() => S.state.lists.map((l) => ({ name: l.name, kind: l.kind, entries: l.entries, used: l.used.length, exists: l.exists })));

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

for (const mode of ['dark', 'light']) for (const [w, hgt] of SIZES) {
  test(`все списки, ${mode}, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    await app.open(w < 760 ? '#/sites/~all' : '#/sites', { variant: 'z', mode });
    const L = await lists(page);
    await expect(page.locator('main .ls-t tbody tr.ls-hit')).toHaveCount(L.length);
    await expect(page.locator('main .dg-k')).toHaveCount(4);
    await expect(page.locator('main .dg-vd')).toHaveCount(1);
    expect(await wide(page), 'страница не шире экрана').toBeLessThanOrEqual(0);
    expect(await auditLayout(page), 'раскладка').toEqual([]);
    expect(await align(page), 'ровность').toEqual([]);
    expect(await rows(page), 'ряды').toEqual([]);
  });
}

for (const [w, hgt] of SIZES) test(`каждый список, ${w}`, async ({ app, page }) => {
  test.setTimeout(600000);
  await page.setViewportSize({ width: w, height: hgt });
  await app.open('#/sites/~all', { variant: 'z', mode: w === 1100 ? 'light' : 'dark' });
  const bad = [];
  for (const l of (await lists(page)).filter((x) => x.exists)) {
    await app.open('#/sites/' + encodeURIComponent(l.name), { variant: 'z', mode: w === 1100 ? 'light' : 'dark' });
    await expect(page.locator('main .pf-head :is(h1, h2)')).toContainText(l.name);
    await page.locator('main table.ls-ent').waitFor();
    await expect(page.locator('main .dg-k')).toHaveCount(4);
    const r = [await wide(page) > 0 ? 'шире экрана' : null, ...await auditLayout(page), ...await align(page), ...await rows(page)].filter(Boolean);
    if (r.length) bad.push(`${l.name}: ${r.join(' || ')}`);
  }
  expect(bad, 'все списки ровные').toEqual([]);
});

test('поиск: найти, открыть, добавить', async ({ app, page }) => {
  await page.setViewportSize({ width: 1697, height: 922 });
  const added = [];
  await page.route('**/api.php*', async (route) => {
    let b = {};
    try { b = JSON.parse(route.request().postData() || '{}'); } catch { b = {}; }
    if (b.cmd === 'list_add') { added.push(b); return route.fulfill({ status: 200, contentType: 'application/json', body: '{"changed":1}' }); }
    return route.continue();
  });
  await app.open('#/sites', { variant: 'z', mode: 'dark' });
  const entry = await page.evaluate(async () => {
    for (const l of S.state.lists.filter((x) => x.kind === 'host' && x.entries)) {
      const r = await api('list_get', { name: l.name });
      const e = r.content.split('\n').map((x) => x.trim()).find((x) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(x));
      if (e) return { list: l.name, e };
    }
    return null;
  });
  expect(entry, 'на стенде есть список сайтов с записями').not.toBeNull();
  const q = page.locator('main .ls-q input');
  await q.fill(entry.e);
  await expect(page.locator('main .ls-res')).toBeVisible();
  await expect(page.locator('main .dg-vd .dg-title')).toContainText(entry.e);
  expect(await auditLayout(page), 'выдача: раскладка').toEqual([]);
  expect(await rows(page), 'выдача: ряды').toEqual([]);
  await q.fill('www.' + entry.e);
  await expect(page.locator('main .ls-res td.c-n', { hasText: 'входит как поддомен' }).first()).toBeVisible();
  await page.locator('main .ls-res .ph-acts .btn', { hasText: 'Открыть' }).first().click();
  await expect(page).toHaveURL(/\?hl=/);
  await expect(page.locator('main .ls-ent tr.new')).toHaveCount(1);
  await expect(page.locator('main .ls-ent tr.new td.c-e')).toHaveText(entry.e);
  const none = 'zz-nowhere-' + Date.now() + '.example';
  await page.locator('main .ls-q input').fill(none);
  await expect(page.locator('main .ls-addq')).toBeVisible();
  expect(await rows(page), 'строка «Добавить»: ряды').toEqual([]);
  await page.locator('main .ls-addq .btn.primary').click();
  await expect.poll(() => added.length).toBe(1);
  expect(added[0].items).toEqual([none]);
  await page.locator('main .ls-q input').fill('');
  await expect(page.locator('main table.ls-ent:not(.ls-res)')).toBeVisible();
  await expect(page.locator('main .ls-res')).toHaveCount(0);
});

test('телефон: два экрана', async ({ app, page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await app.open('#/sites', { variant: 'z', mode: 'dark' });
  await expect(page.locator('main .ls-nav .ls-q input')).toBeVisible();
  await expect(page.locator('main .ls-main')).toHaveCount(0);
  await page.locator('main .ls-it').nth(1).click();
  await expect(page.locator('main .pf-crumb a')).toHaveText('Списки');
  await expect(page.locator('main .ls-ent')).toBeVisible();
  expect(await auditLayout(page), 'раскладка').toEqual([]);
  await page.locator('main .pf-crumb a').click();
  await expect(page.locator('main .ls-nav')).toBeVisible();
});

test('стиль K не изменился: колонка списков прежняя', async ({ app, page }) => {
  await page.setViewportSize({ width: 1697, height: 922 });
  await app.open('#/sites', { variant: 'k', mode: 'dark' });
  await expect(page.locator('main nav.lnav')).toBeVisible();
  await expect(page.locator('main .ls-nav')).toHaveCount(0);
  await expect(page.locator('main .lpanel .ltitle')).toBeVisible();
});
