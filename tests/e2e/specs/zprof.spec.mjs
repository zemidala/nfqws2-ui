// «Профили» в стиле Z (макет local/design/prof-v1.html, вариант Б, раскраска шагов Д). Данные — снимок с роутера
// владельца: 19 профилей, TLS на 443 у #18 и #19 забирает #7. Конфиг не меняется: сохранение перехвачено.
import { test, expect } from '../fixtures.mjs';
import { readFileSync } from 'node:fs';
import { auditLayout } from 'pw-lib/layout.mjs';
import { auditAlign } from 'pw-lib/design.mjs';

const SNAP = JSON.parse(readFileSync(new URL('../../../local/design/visual/prof_api.json', import.meta.url), 'utf8'));
const SIZES = [[1920, 1000], [1366, 768], [1100, 800], [900, 900], [390, 844]];
// auditAlign counts only text: a tile ends with a row of cells (12 px from its bottom, as from the top), the on/off
// button centres its dot and word together, and the «Добавить шаг» field lines up its frame, not the text inside it,
// with the column — all three read as «off» though they are not. «Для кого» without lists is a head and a foot, 12 px
// each; the audit measures from the cap top of the heading to the bottom of the foot buttons
const align = async (page) => (await auditAlign(page, { root: 'main' }))
  .filter((s) => !(s.startsWith('НЕ ПОСЕРЕДИНЕ') && s.includes(': div.dg-k'))
    && !(s.startsWith('НЕ ПОСЕРЕДИНЕ') && s.includes(': section.zy-box.ph-box «Для кого')) && !(s.startsWith('ТЕКСТ НЕ ПО ЦЕНТРУ') && /«(Включён|Выключен)»/.test(s))
    && !(s.startsWith('ЛЕВЫЙ КРАЙ ТЕКСТА') && s.includes('«+ Добавить шаг…'))
    && !(s.startsWith('НЕ ПОСЕРЕДИНЕ') && s.includes(': table.tbl.pf-t «⋮⋮')));

// auditAlign looks at text only: chips, fields and buttons standing side by side must also share one top and height
async function rows(page) {
  return page.evaluate(() => {
    const CTL = ':is(.chip, .btn, .input, .select, .dd-btn, .mini-sel, .seg, .tog)';
    const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
    const bad = [];
    const parents = new Set([...document.querySelectorAll('main ' + CTL)].filter(vis).map((el) => el.parentElement));
    for (const p of parents) {
      const kids = [...p.children].filter((k) => k.matches(CTL) && vis(k));
      if (kids.length < 2) continue;
      const lines = [];
      for (const k of kids) {
        const r = k.getBoundingClientRect();
        const c = r.top + r.height / 2;
        let ln = lines.find((l) => Math.abs(l.c - c) < 12);
        if (!ln) lines.push(ln = { c, items: [] });
        ln.items.push({ k, r });
      }
      for (const ln of lines) {
        if (ln.items.length < 2) continue;
        const t = ln.items.map((i) => i.r.top), hh = ln.items.map((i) => i.r.height);
        if (Math.max(...t) - Math.min(...t) > 0.5 || Math.max(...hh) - Math.min(...hh) > 0.5) {
          bad.push(ln.items.map((i) => `${i.k.tagName.toLowerCase()}.${[...i.k.classList].join('.')} «${(i.k.textContent || i.k.placeholder || '').trim().slice(0, 14)}» top ${i.r.top.toFixed(1)} h ${i.r.height.toFixed(1)}`).join(' | '));
        }
      }
    }
    // a «+ …» menu never shows a chosen value, so it is as wide as its label: text, 14 px, arrow — no empty run
    for (const b of document.querySelectorAll('main .dd-btn.mini-sel')) {
      const sel = b.nextElementSibling;
      if (!vis(b) || !sel?.matches('select') || sel.value !== '') continue;
      const rg = document.createRange();
      rg.selectNodeContents(b.querySelector('.dd-t'));
      const gap = b.querySelector('.dd-arr').getBoundingClientRect().left - rg.getBoundingClientRect().right;
      if (gap > 24) bad.push(`МЕНЮ ШИРЕ НАДПИСИ «${b.querySelector('.dd-t').textContent.trim()}»: ${gap.toFixed(1)} px пусто до стрелки`);
    }
    return bad;
  });
}

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

async function mock(page, saved = []) {
  await page.route('**/api.php*', async (route) => {
    let b = {};
    try { b = JSON.parse(route.request().postData() || '{}'); } catch { /* not JSON */ }
    if (b.cmd === 'state') {
      const r = await route.fetch();
      const st = await r.json();
      return route.fulfill({ response: r, body: JSON.stringify({ ...st, ...SNAP.state, ui: st.ui, version: st.version }) });
    }
    if (b.cmd === 'conf_get') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(SNAP.conf_get) });
    if (b.cmd === 'catalog') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(SNAP.catalog) });
    if (b.cmd === 'conf_save_vars') { saved.push(b.vars); return route.fulfill({ status: 200, contentType: 'application/json', body: '{"error":"не в проверке"}' }); }
    if (b.cmd === 'lint') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(SNAP.state.lint) });
    return route.continue();
  });
}

async function measure(page) {
  return page.evaluate(() => ({
    wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    cardy: !!document.querySelector('main :is(.pf-tbl, .pf-steps, .pf-lists).cardy'),
  }));
}

for (const mode of ['dark', 'light']) for (const [w, hgt] of SIZES) {
  test(`таблица профилей, ${mode}, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    await mock(page);
    await app.open('#/settings', { variant: 'z', mode });
    await expect(page.locator('main .pf-tbl tbody tr')).toHaveCount(SNAP.state.conf_profiles.length);
    await expect(page.locator('main .dg-vd')).toHaveClass(/\bwarn\b/);
    await expect(page.locator('main .dg-vd .dg-title')).toContainText('забирает #7');
    await expect(page.locator('main .dg-k')).toHaveCount(4);
    const m = await measure(page);
    expect(m.wide, 'страница не шире экрана').toBeLessThanOrEqual(0);
    expect(m.cardy, 'у таблицы своя раскладка на телефоне').toBe(false);
    expect(await auditLayout(page), 'раскладка').toEqual([]);
    expect(await align(page), 'ровность рядов').toEqual([]);
    expect(await rows(page), 'элементы ряда одной высоты и на одном уровне').toEqual([]);
  });

  for (const n of [7, 18, 15]) test(`профиль #${n}, ${mode}, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    await mock(page);
    await app.open('#/settings/p' + n, { variant: 'z', mode });
    await expect(page.locator('main .pf-head h1')).toHaveText(new RegExp('^#' + n + ' '));
    if (n === 15) {
      await expect(page.locator('main .dg-vd')).toHaveClass(/\binfo\b/);
    } else {
      await expect(page.locator('main .dg-k')).toHaveCount(4);
      await expect(page.locator('main .pf-cards > .zy-box > .zy-h h2')).toHaveText(['Профиль', 'Когда срабатывает', 'Для кого', 'Что делает']);
      await expect(page.locator('main .dg-vd')).toHaveClass(n === 18 ? /\bwarn\b/ : /\bok\b/);
    }
    const m = await measure(page);
    expect(m.wide, 'страница не шире экрана').toBeLessThanOrEqual(0);
    expect(m.cardy, 'у таблиц своя раскладка на телефоне').toBe(false);
    expect(await auditLayout(page), 'раскладка').toEqual([]);
    expect(await align(page), 'ровность рядов').toEqual([]);
    expect(await rows(page), 'элементы ряда одной высоты и на одном уровне').toEqual([]);
  });
}

for (const [w, hgt] of [[1697, 922], [1100, 800], [390, 844]]) test(`все профили ровные, ${w}`, async ({ app, page }) => {
  test.setTimeout(240000);
  await page.setViewportSize({ width: w, height: hgt });
  await mock(page);
  const bad = [];
  for (let n = 1; n <= SNAP.state.conf_profiles.length; n++) {
    await app.open('#/settings/p' + n, { variant: 'z', mode: 'dark' });
    await expect(page.locator('main .pf-head h1')).toHaveText(new RegExp('^#' + n + ' '));
    for (const s of [...await rows(page), ...await align(page), ...await auditLayout(page)]) bad.push(`#${n}: ${s}`);
  }
  expect(bad, 'ровность всех профилей').toEqual([]);
});

test('«Для кого»: другие профили списка и ошибки в списке', async ({ app, page }) => {
  const lists = SNAP.state.lists.map((l) => (l.name === 'strict-direct.list' ? { ...l, problems: { error: 2, warning: 0, info: 0 } } : l));
  await mock(page);
  await page.route('**/api.php*', async (route) => {
    let b = {};
    try { b = JSON.parse(route.request().postData() || '{}'); } catch { /* not JSON */ }
    if (b.cmd !== 'state') return route.fallback();
    const r = await route.fetch();
    const st = await r.json();
    return route.fulfill({ response: r, body: JSON.stringify({ ...st, ...SNAP.state, lists, ui: st.ui, version: st.version }) });
  });
  for (const [w, hgt] of [[1697, 922], [390, 844]]) {
    await page.setViewportSize({ width: w, height: hgt });
    await app.open('#/settings/p1', { variant: 'z', mode: 'dark' });
    await expect(page.locator('main .pf-lists td.c-also')).toHaveText('ещё в #2');
    await expect(page.locator('main .pf-lists td.c-also a')).toHaveAttribute('href', '#/settings/p2');
    await expect(page.locator('main .pf-lists .hint.error')).toContainText('2 ошибки в списке');
    expect(await align(page), 'ровность рядов').toEqual([]);
    expect(await rows(page), 'элементы ряда одной высоты и на одном уровне').toEqual([]);
    expect(await auditLayout(page), 'раскладка').toEqual([]);
  }
  await app.open('#/settings/p18', { variant: 'z', mode: 'dark' });
  await expect(page.locator('main .pf-lists td.c-also').first()).toHaveText('ещё в #16');
});

test('шаги #18 окрашены по смыслу параметров', async ({ app, page }) => {
  await mock(page);
  await app.open('#/settings/p18', { variant: 'z', mode: 'dark' });
  const roles = await page.locator('main .pf-steps .param').evaluateAll((els) => els.map((e) => [e.querySelector('.k').textContent, e.dataset.role, getComputedStyle(e).borderTopColor]));
  const of = (k) => roles.find((r) => r[0] === k);
  expect(of('blob')[1]).toBe('fake');
  expect(of('pos')[1]).toBe('cut');
  expect(of('repeats')[1]).toBe('num');
  expect(of('blob')[2]).not.toBe(of('pos')[2]);
  await expect(page.locator('main .pf-lg span')).toHaveText(['где резать', 'что в фейке', 'обман DPI', 'сколько']);
});

test('перетаскивание своего профиля сохраняет один раз и в новом порядке', async ({ app, page }) => {
  const saved = [];
  await page.setViewportSize({ width: 1366, height: 900 });
  await mock(page, saved);
  await app.open('#/settings', { variant: 'z', mode: 'dark' });
  const row = (n) => page.locator(`main .pf-tbl tr[data-key="p${n}"]`);
  await row(7).locator('.pf-grip').hover();
  await page.mouse.down();
  const box = await row(1).boundingBox();
  await page.mouse.move(box.x + 40, box.y + 4, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => saved.length).toBe(1);
  const toks = (s) => s.split(/\s+/).filter(Boolean);
  const was = SNAP.conf_get.vars.NFQWS_ARGS_CUSTOM, now = saved[0].NFQWS_ARGS_CUSTOM;
  expect(now, 'порядок изменился').not.toBe(was);
  expect(toks(now).sort(), 'профили те же').toEqual(toks(was).sort());
  const p7 = SNAP.state.conf_profiles.find((p) => p.index === 7).args.find((t) => t.startsWith('--filter'));
  expect(toks(now).indexOf(p7), '#7 стал первым').toBeLessThan(toks(was).indexOf(p7));
});

test('стрелки у своих профилей, замок у стандартных', async ({ app, page }) => {
  await mock(page);
  await app.open('#/settings', { variant: 'z', mode: 'dark' });
  await expect(page.locator('main .pf-tbl tr[data-key="p1"] .c-act .btn')).toHaveCount(2);
  await expect(page.locator('main .pf-tbl tr[data-key="p1"] .c-act .btn').first()).toBeDisabled();
  await expect(page.locator('main .pf-tbl tr[data-key="p18"] .pf-grip.lock')).toHaveCount(1);
  await expect(page.locator('main .pf-tbl tr[data-key="p18"] .c-act .btn')).toHaveCount(0);
  await page.locator('main .pf-tbl tr[data-key="p18"] .c-strat').click();
  await expect(page).toHaveURL(/#\/settings\/p18$/);
});
