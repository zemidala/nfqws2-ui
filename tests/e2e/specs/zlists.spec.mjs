import { test, expect } from '../fixtures.mjs';
import { auditLayout } from 'pw-lib/layout.mjs';
import { auditAlign } from 'pw-lib/design.mjs';

const SIZES = [[1697, 922], [1100, 800], [390, 844]];
const align = async (page) => (await auditAlign(page, { root: 'main' }))
  .filter((s) => !(s.startsWith('НЕ ПОСЕРЕДИНЕ') && s.includes(': div.dg-k'))
    && !(s.startsWith('НЕ ПОСЕРЕДИНЕ') && /: (div\.scroll|table\.tbl)/.test(s))
    && !(s.startsWith('НЕ ПОСЕРЕДИНЕ (между линиями)') && /: (a\.ls-it|button\.ls-navh)/.test(s))
    // K's list head: the title beside the profile chips; chips are boxes, centred to the line, not on its letters
    && !(s.startsWith('БАЗОВАЯ ЛИНИЯ') && s.includes('h2.mono.ltitle') && s.includes('/ span.row.lfs-hide'))
    // K's column: the dropdown's label against the «+» glyph centred in the action's square, as in 1.40
    && !(s.startsWith('ЛЕВЫЙ КРАЙ ТЕКСТА') && s.includes('div.lnav-ctl') && s.includes('/ div.lnav-acts')));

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

const orderRoute = async (page, sent) => page.route('**/api.php*', async (route) => {
  let b = {};
  try { b = JSON.parse(route.request().postData() || '{}'); } catch { b = {}; }
  if (b.cmd === 'list_order') { sent.push(b.order); return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ list_order: b.order }) }); }
  if (b.cmd === 'list_add') { sent.push(['add', ...b.items]); return route.fulfill({ status: 200, contentType: 'application/json', body: '{"changed":1}' }); }
  return route.continue();
});
const segNames = (page, root) => page.evaluate((r) => {
  const it = [...document.querySelectorAll(r + ' [data-lo]')];
  const seg = it[0]?.dataset.seg;
  return it.filter((x) => x.dataset.seg === seg).map((x) => x.dataset.lo);
}, root);

for (const variant of ['z', 'k']) {
  const root = variant === 'z' ? 'main .ls-nav' : 'main nav.lnav';
  for (const mode of ['dark', 'light']) for (const [w, hgt] of SIZES) test(`${variant}: свой порядок, ${mode}, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    const sent = [];
    await orderRoute(page, sent);
    await app.open('#/sites', { variant, mode, listSort: 'name', listGroup: 'kind' });
    await page.locator(root + ' [data-lo]').first().waitFor();
    const before = await segNames(page, root);
    expect(before.length, 'в первой группе больше одного списка').toBeGreaterThan(1);
    const r = [await wide(page) > 0 ? 'шире экрана' : null, ...await auditLayout(page), ...await align(page), ...await rows(page)].filter(Boolean);
    expect(r, 'колонка ровная').toEqual([]);
    if (w >= 760) {
      const gr = await page.evaluate((rt) => {
        const it = document.querySelector(rt + ' [data-lo][draggable="true"]');
        const g = it?.querySelector(':scope > .grip, :scope > .pf-grip');
        if (!g) return null;
        const rg = document.createRange(); rg.selectNodeContents(it.querySelector('.name, b, .t') || it);
        const t = rg.getClientRects()[0], gb = g.getBoundingClientRect();
        return { g: (gb.top + gb.bottom) / 2, t: t ? (t.top + t.bottom) / 2 : null };
      }, root);
      expect(gr, 'у своего порядка есть ручка').not.toBeNull();
      expect(Math.abs(gr.g - gr.t), 'ручка по центру строки').toBeLessThanOrEqual(1);
      const tgt = page.locator(`${root} [data-lo="${before[1]}"]`);
      const tb = await tgt.boundingBox();
      await page.locator(`${root} [data-lo="${before[0]}"]`).dragTo(tgt, { targetPosition: { x: 40, y: tb.height - 4 } });
      await expect.poll(() => sent.length).toBe(1);
      expect((await segNames(page, root)).slice(0, 2)).toEqual([before[1], before[0]]);
    } else {
      await page.locator(root + ' .lo-ed .btn', { hasText: 'Изменить порядок' }).click();
      await expect(page.locator(root + ' [data-mv]').first()).toBeVisible();
      expect(await auditLayout(page), 'стрелки: раскладка').toEqual([]);
      expect(await rows(page), 'стрелки: ряды').toEqual([]);
      await page.locator(`${root} [data-lo="${before[0]}"] [data-mv="1"]`).click();
      await expect.poll(() => sent.length).toBe(1);
      expect((await segNames(page, root)).slice(0, 2)).toEqual([before[1], before[0]]);
      await page.locator(root + ' .lo-ed .btn', { hasText: 'Готово' }).click();
      await expect(page.locator(root + ' [data-mv]')).toHaveCount(0);
    }
    expect(sent[0].indexOf(before[1])).toBeLessThan(sent[0].indexOf(before[0]));
    expect(await page.evaluate(() => getLook().listSort), 'перенос включил «Свой»').toBe('own');
    await expect(page.locator(root + ' .dd-btn', { hasText: 'Свой' })).toHaveCount(1);
  });
}

const kNotice = (a) => a.filter((s) => !(s.startsWith('НЕ ПОСЕРЕДИНЕ (в рамке/на фоне)') && /: div\.(notice|k-rg)\b/.test(s)));
for (const [w, hgt] of SIZES) test(`K: поиск сайта во всех списках, ${w}`, async ({ app, page }) => {
  await page.setViewportSize({ width: w, height: hgt });
  const sent = [];
  await orderRoute(page, sent);
  await app.open('#/sites', { variant: 'k', mode: w === 1100 ? 'light' : 'dark' });
  const q = page.locator('main nav.lnav input[type="search"]');
  await expect(q).toHaveAttribute('placeholder', 'Найти список или сайт');
  const none = 'zz-nowhere-' + Date.now() + '.example';
  await q.fill(none);
  await expect(page.locator('main .k-find')).toBeVisible();
  await expect(page.locator('main .k-find .k-add')).toBeVisible();
  const r = [await wide(page) > 0 ? 'шире экрана' : null, ...await auditLayout(page), ...kNotice(await align(page)), ...await rows(page)].filter(Boolean);
  expect(r, 'выдача K ровная').toEqual([]);
  await page.locator('main .k-find .k-add .btn.primary').click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toEqual(['add', none]);
  const entry = await page.evaluate(async () => {
    for (const l of S.state.lists.filter((x) => x.kind === 'host' && x.entries)) {
      const r = await api('list_get', { name: l.name });
      const e = r.content.split('\n').map((x) => x.trim()).find((x) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(x));
      if (e) return e;
    }
    return null;
  });
  await q.fill(entry);
  await expect(page.locator('main .k-find .k-rg').first()).toBeVisible();
  const r2 = [await wide(page) > 0 ? 'шире экрана' : null, ...await auditLayout(page), ...kNotice(await align(page)), ...await rows(page)].filter(Boolean);
  expect(r2, 'найденные записи K ровные').toEqual([]);
  await q.fill('');
  await expect(page.locator('main .k-find')).toHaveCount(0);
});
