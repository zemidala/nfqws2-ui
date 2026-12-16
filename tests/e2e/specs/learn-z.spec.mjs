// «Что выучил роутер» в стиле Z (макет local/design/learn-v1.html, вариант А). Данные обучения — снимок с роутера
// владельца (161 сайт), профили из него же: TLS профиля #18 забирает профиль #7 выше.
import { test, expect } from '../fixtures.mjs';
import { readFileSync } from 'node:fs';

const SNAP = JSON.parse(readFileSync(new URL('../../../local/design/visual/learn_api.json', import.meta.url), 'utf8'));
const LEARN = SNAP.learn_get;

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

// learn_get from the snapshot; state from the device with the snapshot's profiles when starved=true
async function mock(page, { starved, partial }) {
  await page.route('**/api.php*', async (route) => {
    let b = {};
    try { b = JSON.parse(route.request().postData() || '{}'); } catch { /* not JSON */ }
    if (b.cmd === 'learn_get') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(LEARN) });
    // starved=false: the device's own profiles with nothing shadowed (the owner's router really has #7 above learn)
    if (b.cmd === 'state') {
      const r = await route.fetch();
      const st = await r.json();
      st.profiles = partial ? SNAP.state.profiles.map((p) => p.desync.some((d) => d.fn === 'learn') ? { ...p, starved: [], state: 'partial', taken: [{ by: 7, proto: 'tcp', ports: '443', excludes: false }] } : { ...p, starved: [], state: 'active' })
        : starved ? SNAP.state.profiles : st.profiles.map((p) => ({ ...p, starved: [], state: ['dead', 'excludes-only', 'partial'].includes(p.state) ? 'active' : p.state }));
      return route.fulfill({ response: r, body: JSON.stringify(st) });
    }
    return route.continue();
  });
}

const SIZES = [[1697, 922], [1366, 768], [1100, 800], [694, 844], [683, 768], [390, 844]];

for (const [w, hh] of SIZES) {
  test(`таблица сайтов высотой с экран, ${w}×${hh}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hh });
    await mock(page, { starved: false });
    await app.open('#/tests/learn', { variant: 'z', mode: 'dark' });
    const box = page.locator('.ph-box.z-fit');
    await expect(box).toBeVisible();
    await expect(page.locator('.z-fit tbody tr:not(.lmore)')).toHaveCount(LEARN.items.length);
    // as a person scrolls to it: the box right under the header bar
    await page.evaluate(() => {
      const top = document.querySelector('header.top'), tH = top && ['sticky', 'fixed'].includes(getComputedStyle(top).position) ? top.getBoundingClientRect().height : 0;
      scrollTo({ top: scrollY + document.querySelector('.z-fit').getBoundingClientRect().top - tH - 16, behavior: 'instant' });
    });
    const m = await page.evaluate(() => {
      const b = document.querySelector('.z-fit'), sc = b.querySelector(':scope > .scroll'), r = b.getBoundingClientRect();
      const bot = document.querySelector('nav.bottom');
      const bH = bot && getComputedStyle(bot).display !== 'none' ? bot.getBoundingClientRect().height : 0;
      const th = b.querySelector('thead th:nth-child(2)'), foot = b.querySelector('.zy-foot');
      const thTop = th.getBoundingClientRect().top;
      sc.scrollTop = 2000;
      const thTop2 = th.getBoundingClientRect().top;
      return { h: r.height, top: r.top, bottom: r.bottom, vh: innerHeight - bH, inner: sc.scrollHeight - sc.clientHeight, st: sc.scrollTop,
        thMoved: Math.abs(thTop2 - thTop), footIn: foot.getBoundingClientRect().bottom <= r.bottom + 0.5,
        frac: [r.height, r.top % 1].some((x) => x % 1 !== 0), wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        side: sc.scrollWidth - sc.clientWidth, thd: sc.classList.contains('thd'), headShown: getComputedStyle(b.querySelector('thead')).display !== 'none',
        trackTop: sc.style.getPropertyValue('--thead-h'), headH: Math.round(b.querySelector('thead').getBoundingClientRect().height) + 'px' };
    });
    expect(m.thd, 'полоса прокрутки начинается под шапкой таблицы').toBe(true);
    expect(m.trackTop).toBe(m.headH);
    expect(m.h, 'блок не ниже 400 px').toBeGreaterThanOrEqual(400);
    expect(m.bottom, 'блок помещается в экран').toBeLessThanOrEqual(m.vh + 0.5);
    expect(m.inner, 'строки прокручиваются внутри').toBeGreaterThan(0);
    expect(m.st).toBeGreaterThan(0);
    expect(m.footIn, 'легенда внутри блока').toBe(true);
    expect(m.frac, 'дробная высота блока').toBe(false);
    expect(m.wide, 'страница не шире экрана').toBeLessThanOrEqual(0);
    if (w >= 1100) expect(m.side, 'таблица не шире блока').toBeLessThanOrEqual(0);
    expect(m.headShown, w > 600 ? 'таблица со столбцами и шапкой' : 'на телефоне строки карточками').toBe(w > 600);
    if (w > 600) expect(m.thMoved, 'шапка таблицы на месте').toBeLessThanOrEqual(0.5);
  });
}

test('раскрытие строки не сбрасывает прокрутку и фокус', async ({ app, page }) => {
  await page.setViewportSize({ width: 1697, height: 922 });
  await mock(page, { starved: false });
  await app.open('#/tests/learn', { variant: 'z', mode: 'dark' });
  const sc = page.locator('.z-fit > .scroll');
  await sc.evaluate((e) => { e.scrollIntoView({ block: 'end', behavior: 'instant' }); e.scrollTop = 1500; });
  const ex = page.locator('.z-fit .lex').nth(40);
  await ex.scrollIntoViewIfNeeded();
  const host = await ex.getAttribute('data-host');
  const pre = await sc.evaluate((e) => e.scrollTop);
  const y0 = await ex.evaluate((e) => Math.round(e.getBoundingClientRect().top));
  const cols = () => page.evaluate(() => [...document.querySelector('.z-fit tbody tr').children].map((td) => td.getBoundingClientRect().left));
  const c0 = await cols();
  for (const want of ['true', 'false']) {
    await ex.click();
    expect(await cols(), 'столбцы не сдвигаются при раскрытии').toEqual(c0);
    const r = await page.evaluate(() => ({ st: document.querySelector('.z-fit > .scroll').scrollTop, host: document.activeElement?.dataset?.host, exp: document.activeElement?.getAttribute('aria-expanded'), y: Math.round(document.activeElement.getBoundingClientRect().top) }));
    expect(r).toEqual({ st: pre, host, exp: want, y: y0 });
    await expect(page.locator('.z-fit tr.lmore')).toHaveCount(want === 'true' ? 1 : 0);
  }
  await ex.click();
  const more = page.locator('.z-fit tr.lmore');
  await expect(more).toContainText('сейчас');
  await expect(more.getByRole('button', { name: 'Закрепить для сайта' })).toBeVisible();
});

test('итог, «Подобрать» в строках, поиск', async ({ app, page }) => {
  await mock(page, { starved: false });
  await app.open('#/tests/learn', { variant: 'z', mode: 'dark' });
  const vd = page.locator('.dg-vd').first();
  await expect(vd).toContainText('rutracker.org и globalsign.com не открывает ни одна из 3 стратегий');
  await expect(vd.locator('a.btn')).toHaveCount(0);
  const pick = page.locator('.z-fit tbody a.btn', { hasText: 'Подобрать' });
  await expect(pick).toHaveCount(2);
  expect(await pick.first().getAttribute('href')).toContain('rutracker.org');
  await expect(page.locator('.dg-kpi .dg-k')).toHaveCount(4);
  await expect(page.locator('.zs-box .zs-d')).toHaveCount(2);
  await page.locator('.ph-tools input').fill('rutracker');
  await expect(page.locator('.z-fit tbody tr:not(.lmore)')).toHaveCount(1);
  await expect(page.locator('.ph-tools input')).toBeFocused();
});

test('часть соединений забирает профиль выше — предупреждение под итогом', async ({ app, page }) => {
  await mock(page, { partial: true });
  await app.open('#/tests/learn', { variant: 'z', mode: 'dark' });
  await expect(page.locator('.dg-vd').first()).not.toContainText('не получает');
  const n = page.locator('main .notice.warn', { hasText: 'Часть соединений профиля #18 забирает профиль #7 выше' });
  await expect(n).toHaveCount(1);
  await expect(n).toContainText('Обучение видит не все сайты.');
});

test('итог: обучение не получает TLS — ведёт на профиль #7', async ({ app, page }) => {
  await mock(page, { starved: true });
  await app.open('#/tests/learn', { variant: 'z', mode: 'dark' });
  const vd = page.locator('.dg-vd').first();
  await expect(vd).toContainText('Обучение не получает TLS');
  await expect(vd).toContainText('Профиль #18, 161 сайт');
  await expect(vd.locator('a.btn', { hasText: 'Профиль #7' })).toHaveAttribute('href', '#/settings/p7');
  await expect(page.locator('main .notice.warn', { hasText: 'Профиль #19' })).toHaveCount(1);
  await expect(page.locator('main')).toContainText('Как работает');
  await expect(page.locator('main')).toContainText('learn:fails=2:time=300:retrans=3:nld=2');
  await expect(page.locator('main')).toContainText('Домен 2-го уровня');
});
