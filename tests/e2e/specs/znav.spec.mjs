import { test, expect } from '../fixtures.mjs';
import { auditLayout } from 'pw-lib/layout.mjs';
import { contrastReport } from 'pw-lib/contrast.mjs';

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

const busy = (st) => {
  const t = Math.floor(Date.now() / 1000) - 300;
  st.monitor = { enabled: true, interval: 10, last: t, sites: [{ host: 'rutracker.org', last: [t, 0, 8002, 'тайм-аут'], recent: Array(24).fill(0), down: t - 3600, down_more: false },
    { host: 'youtube.com', last: [t, 1, 400, null], recent: Array(24).fill(400), down: null, down_more: false }] };
  st.auto = { ...(st.auto || {}), offers: [{}, {}] };
  st.ui = { ...st.ui, update: { available: true, latest: '9.9.9' } };
  st.snap = { ...(st.snap || {}), count: 71, last: t };
  return st;
};
const openZ = async (app, page, hash = '#/tests/monitor', look = {}) => {
  const st = busy(await app.api('state'));
  await app.mock((b) => b.cmd === 'state' ? st : undefined);
  await app.open(hash, { variant: 'z', layout: 'menu', ...look });
  await expect(page.locator('#side nav.zk')).toBeVisible();
};
const nav = (page) => page.locator('#side nav.zk');
const settled = (page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));

const geometry = (page) => page.evaluate(() => {
  const out = [], side = document.getElementById('side');
  const sb = side.getBoundingClientRect();
  for (const e of side.querySelectorAll('.zk-card, .zn-row, .zk-head')) {
    if (!e.offsetParent) continue;
    const r = e.getBoundingClientRect();
    if (r.right > sb.right + 0.5 || r.left < sb.left - 0.5) out.push(`${e.className} ${Math.round(r.left)}–${Math.round(r.right)} вне меню ${Math.round(sb.left)}–${Math.round(sb.right)}`);
  }
  for (const s of side.querySelectorAll('.zk-strip')) {
    if (!s.offsetParent) continue;
    const ws = [...s.children].map((i) => i.getBoundingClientRect().width);
    if (ws.some((w) => Math.abs(w - Math.round(w)) > 0.01 || w < 2)) out.push(`деления не в целых пикселях: ${ws.join(',')}`);
    const last = s.lastElementChild.getBoundingClientRect().right, box = s.getBoundingClientRect().right;
    if (last > box + 0.5) out.push('деления вылезают из полоски');
  }
  for (const e of side.querySelectorAll('.nm')) if (e.offsetParent && e.scrollWidth > e.clientWidth + 1) out.push('название обрезано: ' + e.textContent);
  return [...new Set(out)];
});

test('Z, меню: модули, отметки, текущий раздел открыт, полоска у свёрнутых, без прокрутки на 1697×922', async ({ app, page }) => {
  await page.setViewportSize({ width: 1697, height: 922 });
  await openZ(app, page);
  const cards = nav(page).locator('.zk-card');
  await expect(cards.locator('.zk-head > span:first-of-type')).toHaveText(['Проверка сайта', 'Наблюдение', 'Обход', 'Система']);
  await expect(cards.nth(1)).toHaveClass(/\bopen\b/);
  for (const i of [0, 2, 3]) {
    await expect(cards.nth(i)).not.toHaveClass(/\bopen\b/);
    await expect(cards.nth(i).locator('.zk-strip')).toBeVisible();
    await expect(cards.nth(i).locator('.zn-row').first()).toBeHidden();
  }
  await expect(cards.nth(0).locator('.zk-strip i')).toHaveCount(11);
  await expect(cards.nth(3).locator('.zk-strip i')).toHaveCount(9);
  const mon = nav(page).locator('a.zn-row', { hasText: 'Мониторинг' });
  await expect(mon).toHaveClass(/\bon\b/);
  await expect(mon.locator('.zn-tail')).toHaveText('1');
  await expect(mon.locator('.zn-tail .zlamp.bad')).toHaveCount(1);
  await expect(nav(page).locator('a.zn-row', { hasText: 'Автоподбор' }).locator('.zn-tail .zlamp.warn')).toHaveCount(1);
  await expect(cards.nth(1).locator('.zk-head .zn-tail')).toHaveText('2');
  const sys = cards.nth(3);
  await sys.locator('.zk-head').click();
  await expect(sys).toHaveClass(/\bopen\b/);
  await expect(sys.locator('a.zn-row', { hasText: 'Резервные копии' }).locator('.zn-tail')).toHaveText('71');
  await expect(sys.locator('a.zn-row', { hasText: 'О программе' }).locator('.zn-tail')).toHaveText('обновление');
  await sys.locator('.zk-head').click();
  const side = await page.locator('#side').evaluate((s) => s.scrollHeight - s.clientHeight);
  expect(side, 'меню помещается по высоте').toBeLessThanOrEqual(0);
  const mini = await page.locator('#side .zk > .nav-mini').evaluate((b) => { const s = b.closest('#side').getBoundingClientRect(), r = b.getBoundingClientRect(), cs = getComputedStyle(b);
    return { gap: Math.round(s.bottom - r.bottom), h: Math.round(r.height), w: r.width, sw: b.closest('#side').clientWidth, fs: cs.fontSize, color: cs.color, muted: getComputedStyle(b.closest('.zk')).getPropertyValue('--muted').trim() }; });
  expect(mini.gap, '«Свернуть меню» у нижнего края').toBeLessThanOrEqual(1);
  expect(mini.h).toBe(37);
  expect(mini.w, '«Свернуть меню» во всю ширину меню, до правой границы').toBe(mini.sw);
  expect(mini.fs).toBe('13px');
  const toggle = () => page.locator('#side .nav-mini').evaluate((b) => { const s = b.closest('#side').getBoundingClientRect(), r = b.getBoundingClientRect(), i = b.querySelector('svg').getBoundingClientRect();
    return { gap: s.bottom - r.bottom, ic: [i.left - s.left, s.bottom - i.top, i.width], path: b.querySelector('svg').innerHTML, label: b.getAttribute('aria-label') }; });
  const open = await toggle();
  expect(open.path, 'значок — три полоски, не стрелка').toContain('M4 6h16M4 12h16M4 18h16');
  await page.locator('#side .nav-mini').click();
  await page.waitForTimeout(400);
  const folded = await toggle();
  expect(folded.label).toBe('Развернуть меню');
  expect(folded.gap, '«Развернуть меню» в полоске у нижнего края').toBeLessThanOrEqual(1);
  expect(folded.ic, 'значок на том же месте в обоих состояниях').toEqual(open.ic);
  expect(folded.ic.every(Number.isInteger), 'значок на целых пикселях').toBe(true);
  await page.locator('#side .nav-mini').click();
  await page.waitForTimeout(400);
  await expect(page.locator('#side .zk')).toHaveCount(1);
  for (const mode of ['dark', 'light']) {
    await page.evaluate((m) => { document.documentElement.dataset.mode = m; }, mode);
    await page.waitForTimeout(150);
    await settled(page);
    expect(await geometry(page), mode).toEqual([]);
    expect(await auditLayout(page), `раскладка, ${mode}`).toEqual([]);
    expect(await contrastReport(page), `контраст, ${mode}`).toEqual([]);
  }
});

test('Z, меню: наведение ни на одной строке не двигает текст и не прячет отметку, булавка слева', async ({ app, page }) => {
  await page.setViewportSize({ width: 1697, height: 922 });
  await openZ(app, page);
  const heads = nav(page).locator('.zk-card:not(.open) > .zk-head');
  while (await heads.count()) await heads.first().click();
  const rows = nav(page).locator('a.zn-row:not(.zn-top)');
  const n = await rows.count();
  expect(n).toBe(28);
  for (let i = 0; i < n; i++) {
    const r = rows.nth(i);
    await r.scrollIntoViewIfNeeded();
    await page.mouse.move(1500, 10);
    const snap = () => r.evaluate((e) => {
      const nm = e.querySelector('.nm').getBoundingClientRect(), row = e.getBoundingClientRect(), pin = e.querySelector('.zn-pin'), t = e.querySelector('.zn-tail');
      return { h: row.height, nm: [nm.left - row.left, nm.top - row.top, nm.width, nm.height].map(Math.round), pin: getComputedStyle(pin).visibility,
        pinR: Math.round(pin.getBoundingClientRect().right - row.left), tail: t ? getComputedStyle(t).display : null, name: e.querySelector('.nm').textContent };
    });
    const a = await snap();
    await r.hover();
    const b = await snap();
    expect(b.h, `${a.name}: высота`).toBe(a.h);
    expect(b.nm, `${a.name}: название`).toEqual(a.nm);
    expect(b.pin, `${a.name}: булавка`).toBe('visible');
    expect(b.pinR, `${a.name}: булавка не на тексте`).toBeLessThanOrEqual(b.nm[0]);
    expect(b.tail, `${a.name}: отметка`).toBe(a.tail);
    expect(a.h, `${a.name}: в одну строку`).toBe(32);
  }
});

test('Z, меню: булавка закрепляет и не открывает страницу, раскрытый модуль помнится, ширина не меняется', async ({ app, page }) => {
  await page.setViewportSize({ width: 1697, height: 922 });
  await openZ(app, page, '#/tests/monitor', { pins: [] });
  const w0 = await nav(page).locator('.zk-card').first().evaluate((e) => e.getBoundingClientRect().width);
  const sys = nav(page).locator('.zk-card', { hasText: 'Система' });
  await sys.locator('.zk-head').click();
  const row = sys.locator('a.zn-row', { hasText: 'Конфиг целиком' });
  await row.hover();
  await row.locator('.zn-pin').click();
  await expect(page.locator('main h1')).toHaveText('Мониторинг');
  const pins = nav(page).locator('.zk-card').first();
  await expect(pins.locator('.zk-head > span:first-of-type')).toHaveText('Закреплённые');
  await expect(pins.locator('a.zn-row .nm')).toHaveText(['Конфиг целиком']);
  await expect(nav(page).locator('.zk-card', { hasText: 'Система' }).locator('a.zn-row.pinned', { hasText: 'Конфиг целиком' })).toHaveCount(1);
  const heads = nav(page).locator('.zk-card:not(.open) > .zk-head');
  while (await heads.count()) await heads.first().click();
  const w1 = await nav(page).locator('.zk-card').first().evaluate((e) => e.getBoundingClientRect().width);
  expect(w1, 'ширина модулей не меняется, когда меню стало длиннее окна').toBe(w0);
  expect(await page.locator('#side').evaluate((s) => s.offsetWidth - s.clientWidth - 1), 'нет полосы прокрутки в меню').toBeLessThanOrEqual(0);
  await page.evaluate(() => { location.hash = '#/'; });
  await expect(page.locator('main h1').first()).toHaveText('Обзор');
  await expect(nav(page).locator('.zk-card', { hasText: 'Обход' }), 'раскрытый модуль остаётся раскрытым на другой странице').toHaveClass(/\bopen\b/);
  const pinned = nav(page).locator('.zk-card').first().locator('a.zn-row.pinned', { hasText: 'Конфиг целиком' });
  await pinned.hover();
  await pinned.locator('.zn-pin').click();
  await expect(nav(page).locator('.zk-card .zk-head > span:first-of-type', { hasText: 'Закреплённые' })).toHaveCount(0);
  await page.evaluate(() => localStorage.removeItem('nfqws-ui-znav-open'));
});

test('Z, меню: окно сужают и расширяют, на телефоне меню выезжает', async ({ app, page }) => {
  await page.setViewportSize({ width: 1697, height: 922 });
  await openZ(app, page);
  for (const w of [1697, 1366, 1100, 1400, 1920, 1697]) {
    await page.setViewportSize({ width: w, height: w === 1366 ? 768 : 900 });
    await page.waitForTimeout(250);
    expect(await geometry(page), `окно ${w}`).toEqual([]);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.bottom > button', { hasText: 'Меню' }).click();
  const d = page.locator('#drawer nav.zk');
  await expect(d).toBeVisible();
  await expect(d.locator('.zk-card')).toHaveCount(4);
  await expect(d.locator('.drawer-x a', { hasText: 'nfqws2-ui на GitHub' })).toBeVisible();
  await settled(page);
  expect(await auditLayout(page), 'выезжающее меню').toEqual([]);
});

test('K: меню прежнее', async ({ app, page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await app.open('#/tests/monitor', { variant: 'k', layout: 'menu' });
  await expect(page.locator('#side nav.mnav .mgrp').first()).toBeVisible();
  await expect(page.locator('#side nav.zk')).toHaveCount(0);
});
