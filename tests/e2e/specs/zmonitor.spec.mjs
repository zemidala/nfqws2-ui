import { test, expect, clockNow } from '../fixtures.mjs';
import { auditLayout } from 'pw-lib/layout.mjs';
import { contrastReport } from 'pw-lib/contrast.mjs';

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

const TO = 'нет ответа (тайм-аут) — похоже на блокировку';
const now = () => Math.floor(clockNow() / 1000);
// 96 checks every ivl minutes, the newest 120 s ago; fail(i) — the i-th check (0 = oldest) did not open
const hist = (ivl, last, fail, ms = 400) => Array.from({ length: 96 }, (_, i) => {
  const t = last - (95 - i) * ivl * 60;
  return fail(i) ? [t, 0, 5003, TO] : [t, 1, ms + (i % 7) * 10, null];
});
const mon = (ivl, enabled, sites) => { const last = now() - 120;
  return { settings: { enabled, interval: ivl, sites: sites.map(([h]) => h) }, data: { last, sites: Object.fromEntries(sites.map(([h, f, ms]) => [h, hist(ivl, last, f, ms)])) } }; };
const M = {
  stand: () => mon(30, true, [['rutracker.org', (i) => i < 70], ['youtube.com', () => true], ['discord.com', () => true], ['x.com', () => true]]),
  router: () => mon(10, true, [['rutracker.org', (i) => i >= 40 && i < 54, 500], ['youtube.com', () => false, 420], ['github.com', () => false, 330]]),
  off: () => mon(10, false, [['youtube.com', () => false, 420]]),
  empty: () => ({ settings: { enabled: true, interval: 30, sites: [] }, data: { last: 0, sites: {} } }),
};

const clean = async (page, tag) => {
  for (const mode of ['dark', 'light']) {
    await page.evaluate((m) => { document.documentElement.dataset.mode = m; }, mode);
    await page.waitForTimeout(150);
    expect(await auditLayout(page), `раскладка, ${tag}, ${mode}`).toEqual([]);
    expect(await contrastReport(page), `контраст, ${tag}, ${mode}`).toEqual([]);
  }
};
const tiles = (page) => page.locator('main .dg-k');

for (const [w, hgt] of [[390, 844], [1366, 900]]) {
  test(`Z, мониторинг: не открываются, сбои были, выключено, пусто, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    let st = M.stand();
    await app.mock((b) => b.cmd === 'monitor_get' ? st : b.cmd === 'monitor_set' ? { ok: true } : undefined);
    await app.open('#/tests/monitor', { variant: 'z' });
    const vd = page.locator('main .dg-vd');
    await expect(vd.locator('.dg-title')).toHaveText('3 из 4 сайтов не открываются');
    await expect(vd).toHaveClass(/\bbad\b/);
    await expect(vd.locator('.dg-desc')).toHaveText(`youtube.com, discord.com и x.com: ${TO}. Не открылись ни разу за 48 часов.`);
    await expect(vd.locator('.dg-eye')).toHaveText('Сейчас, проверка 2 мин назад');
    await expect(vd.getByRole('button', { name: 'Проверить все' })).toBeVisible();
    await expect(tiles(page)).toHaveText([/Открываются сейчас1 из 4не открываются: 3 сайта/, /Доступность за 48 часов7 %/, /Сбои за 48 часов358у всех 4 сайтов/, /Следующая проверка≈ 28 минкаждые 30 мин/]);
    const box = page.locator('main .zm-box');
    await expect(box.locator('.zm-h h2')).toHaveText('Сайты, 4');
    await expect(box.locator('.zm-h #mon-on')).toBeVisible();
    await expect(box.locator('.zm-bar .seg')).toHaveCount(2);
    await expect(box.locator('table.zmon tbody tr:not(.ev-tr)')).toHaveCount(4);
    await expect(box.locator('table.zmon tbody tr.mon-down')).toHaveCount(3);
    if (w > 600) await expect(box.locator('.zm-addbar #mon-add')).toBeInViewport();
    else await expect(box.locator('.zm-addbar #mon-add')).toBeVisible();
    expect(await box.locator('.zm-addbar').evaluate((e) => e.getBoundingClientRect().top < e.parentElement.querySelector('.mon-box').getBoundingClientRect().top)).toBe(true);
    await expect(box.locator('.zm-foot p')).toContainText('История — последние 96 проверок');
    await expect(page.locator('main .mon-tiles, main .panel .mon-ctrls')).toHaveCount(0);
    await clean(page, 'не открываются');

    if (w > 600) {
      await box.getByRole('button', { name: 'Шкала времени' }).click();
      await expect(box.locator('.mtl')).toBeVisible();
      await clean(page, 'шкала времени');
      await box.getByRole('button', { name: 'Таблица' }).click();
    }

    st = M.router();
    await page.reload();
    await expect(vd.locator('.dg-title')).toHaveText('Все 3 сайта открываются');
    await expect(vd).toHaveClass(/\bok\b/);
    await expect(vd.locator('.dg-desc')).toContainText('За 16 часов сбои были только у rutracker.org: 14 проверок из 96, последний');
    await expect(tiles(page).nth(2)).toContainText('все у rutracker.org');
    await expect(tiles(page).nth(2)).toHaveClass(/\bwarn\b/);
    await clean(page, 'сбои были');

    st = M.off();
    await page.reload();
    await expect(vd.locator('.dg-title')).toHaveText('Сайт открывается');
    await expect(vd.locator('.dg-eye')).toHaveText('Сейчас, расписание выключено');
    await expect(tiles(page).nth(3)).toContainText('выкл.');
    await expect(tiles(page).nth(3)).toContainText('сайты проверяются только кнопками');
    await clean(page, 'выключено');

    st = M.empty();
    await page.reload();
    await expect(vd.locator('.dg-title')).toHaveText('Сайтов нет');
    await expect(tiles(page)).toHaveCount(0);
    await expect(page.locator('main .zm-box .mon-box')).toContainText('Сайтов нет — добавьте хотя бы один.');
    await clean(page, 'пусто');
  });
}

test('K: мониторинг — прежний вид', async ({ app, page }) => {
  await app.mock((b) => b.cmd === 'monitor_get' ? M.stand() : undefined);
  await app.open('#/tests/monitor', { variant: 'k' });
  await expect(page.locator('main .mon-tiles .mon-tile')).toHaveCount(3);
  await expect(page.locator('main .panel .mon-ctrls').getByRole('button', { name: 'Проверить все' })).toBeVisible();
  await expect(page.locator('main .dg-vd, main .dg-k, main .zm-box, main table.zmon')).toHaveCount(0);
});
