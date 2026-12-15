// Таблицы данных не растут бесконечно: блок таблицы не выше min(70% окна, 720 px), прокрутка внутри, строка
// заголовка остаётся наверху. Таблицы справки (markdown) — без ограничения.
import { test, expect } from '../fixtures.mjs';

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

// every page with tables: no data table block taller than the limit
for (const hash of ['#/tests/history', '#/tests', '#/settings/backups', '#/settings/history', '#/tests/monitor', '#/tests/dns', '#/tests/community']) {
  test(`таблицы не выше лимита: ${hash}`, async ({ app, page }) => {
    await page.setViewportSize({ width: 1366, height: 800 });
    await app.open(hash);
    await page.waitForTimeout(1500);
    const bad = await page.evaluate(() => [...document.querySelectorAll('.scroll:not(.md-tbl)')].filter((s) => s.querySelector(':scope > table.tbl'))
      .map((s) => s.clientHeight).filter((h) => h > Math.min(innerHeight * 0.7, 720) + 1));
    expect(bad).toEqual([]);
  });
}
