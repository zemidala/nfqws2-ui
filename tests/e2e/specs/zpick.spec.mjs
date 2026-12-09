import { test, expect } from '../fixtures.mjs';
import { auditLayout } from 'pw-lib/layout.mjs';
import { contrastReport } from 'pw-lib/contrast.mjs';
import { checkShares } from '../z-checks.mjs';

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

const now = Math.floor(Date.now() / 1000);
const okRes = (name, from, ms, kbps) => ({ name, from, steps: [`--lua-desync=${name.replace(/ .*/, '')}:x=${ms}`], ok: 3, tries: 3, ms, kbps: kbps ?? null });
const badRes = (name, from) => ({ name, from, steps: [`--lua-desync=${name}`], ok: 0, tries: 1, ms: null, reason: 'тайм-аут' });
const results = [
  ...Array.from({ length: 4 }, (_, i) => okRes(`fake c${i}`, `профиль #${i + 1}`, 640 + i)), ...Array.from({ length: 3 }, (_, i) => badRes(`split c${i}`, `профиль #${i + 5}`)),
  okRes('fake ozon.ru + multisplit', 'стандартный набор', 616, 71), ...Array.from({ length: 10 }, (_, i) => okRes(`fake s${i}`, 'стандартный набор', 620 + i)),
  ...Array.from({ length: 6 }, (_, i) => badRes(`split s${i}`, 'стандартный набор')),
  okRes('multisplit', 'история: помогла discord.com', 618, 71), okRes('fake tcp_ts', 'история: помогла discord.com', 619, 65),
  ...Array.from({ length: 4 }, (_, i) => okRes(`fake h${i}`, 'история подборов', 630 + i)),
];
const base = { type: 'test', host: 'rutracker.org', proto: 'https', repeats: 3, started: now - 131, total: 31, groups: { config: 7, std: 17, hist: 6 },
  baseline: { ok: false, code: 0, ms: 4002, reason: 'тайм-аут' } };
const running = { ...base, state: 'running', phase: 'pick', done: 17, current: 'fake + multisplit', results: results.slice(0, 16), started: now - 25 };
const done = { ...base, state: 'done', done: 31, finished: now, results };
const catalog = { type: 'test', host: 'rutracker.org', proto: 'https', repeats: 1, state: 'done', started: now - 144, finished: now, total: 276, done: 276, parallel: 15,
  groups: { catalog: 275 }, cat: ('2' + '0'.repeat(9) + '1' + '0'.repeat(9)).repeat(13) + '0'.repeat(15), baseline: base.baseline,
  results: [okRes('fake badsum + multisplit', 'каталог zapret2 (расширенный)', 870, 55)], failed: { 'тайм-аут': 260 } };
const check = { host: 'rutracker.org', routes: { https: { profile: 99, steps: [] }, http: { profile: 99, steps: [] }, quic: { profile: 99, steps: [] } } };

const mock = (app, st) => app.mock((b) => b.cmd === 'test_status' ? st : b.cmd === 'check' ? check : undefined);
const clean = async (page, tag) => {
  for (const mode of ['dark', 'light']) {
    await page.evaluate((m) => { document.documentElement.dataset.mode = m; }, mode);
    await page.waitForTimeout(150);
    expect(await auditLayout(page), `раскладка, ${tag}, ${mode}`).toEqual([]);
    expect(await contrastReport(page), `контраст, ${tag}, ${mode}`).toEqual([]);
  }
};

for (const [w, hgt] of [[390, 844], [1366, 900]]) {
  test(`Z, подбор: форма в одну строку, «Параметры» и «?», ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    await mock(app, { state: 'idle' });
    await app.open('#/tests/pick?host=rutracker.org', { variant: 'z' });
    const bar = page.locator('.pk-bar3');
    await expect(bar.getByRole('button', { name: 'Подобрать' })).toBeVisible();
    await expect(page.locator('.pk-what')).toContainText(/стратеги/);
    if (w > 760) {
      const tops = await bar.evaluate((el) => [...el.children].filter((c) => c.offsetParent).map((c) => Math.round(c.getBoundingClientRect().top + c.getBoundingClientRect().height / 2)));
      expect(Math.max(...tops) - Math.min(...tops), 'режим, сайт, протокол и кнопка в одном ряду').toBeLessThanOrEqual(1);
    }
    await expect(page.locator('.pk-params')).toBeHidden();
    await page.getByRole('button', { name: 'Параметры' }).click();
    await expect(page.locator('.pk-params')).toBeVisible();
    const q = page.locator('.pk-params .qbtn').first();
    await q.click();
    await expect(page.locator('.pk-params .qhint.on').first()).toContainText('абонентов вашего провайдера');
    await clean(page, 'форма');
  });

  test(`Z, подбор: ход — этапы и клетка на стратегию, форма свёрнута, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    await mock(app, running);
    await app.open('#/tests/pick', { variant: 'z' });
    await expect(page.locator('.pk-run h2')).toHaveText('Подбираю для rutracker.org');
    await expect(page.locator('.pk-mini')).toBeVisible();
    await expect(page.locator('.pk-bar3')).toBeHidden();
    await expect(page.locator('.pk-step')).toHaveCount(4);
    await expect(page.locator('.pk-step').nth(1)).toContainText('16 из 30');
    await expect(page.locator('.pk-cells i')).toHaveCount(30);
    await expect(page.locator('.pk-cells i:not([class])')).toHaveCount(14);
    await expect(page.locator('main .zs-box'), 'во время подбора полосы нет').toHaveCount(0);
    await clean(page, 'ход');
  });

  test(`Z, подбор: итог — вывод первым, цифры, три лучшие и итоговые строки, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    await mock(app, done);
    await app.open('#/tests/pick', { variant: 'z' });
    const v = page.locator('.pk-verdict');
    await expect(v).toContainText('Примените лучшую для rutracker.org');
    await expect(v.getByRole('button', { name: 'Применить только для этого сайта' })).toBeVisible();
    await expect(page.locator('.pk-k')).toHaveCount(4);
    await expect(page.locator('.pk-k').first()).toContainText('21 из 30');
    await expect(page.locator('.pk-k').first()).toContainText('не помогли 9');
    const around = await checkShares(page, expect, [['Стратегии30 проверено', ['работают 21', 'не помогли:', 'тайм-аут 9'], ['ok', 'bad']]], 'итог');
    expect(around[2], 'полоса над плитками').toMatch(/\bpk-kpi\b/);
    await expect(page.locator('.pk-cells i.ok')).toHaveCount(21);
    await expect(page.locator('.pk-top3 .nm')).toHaveCount(3);
    await expect(page.locator('.pk-top3 .sum')).toContainText(['Ещё 18 рабочих', '9 не открыли сайт']);
    const all = page.getByRole('button', { name: 'Все 30 стратегий' });
    await all.click();
    await expect(page.locator('main table.tbl').first()).toBeVisible();
    await clean(page, 'итог');
  });

  test(`Z, подбор: каталог — клетка на 10 стратегий, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    await mock(app, catalog);
    await app.open('#/tests/pick', { variant: 'z' });
    await expect(page.locator('.pk-group small')).toHaveText('каталог zapret2, клетка — 10 стратегий');
    await expect(page.locator('.pk-cells i')).toHaveCount(28);
    await expect(page.locator('.pk-cells i.ok')).toHaveCount(13);
    await checkShares(page, expect, [['Стратегии275 проверено', ['работают 1', 'не помогли:', 'тайм-аут 260', 'другое 14'], ['ok', 'bad', 'bad hatch']]], 'каталог');
    await clean(page, 'каталог');
  });
}

test('в стиле K форма подбора прежняя', async ({ app, page }) => {
  await mock(app, { state: 'idle' });
  await app.open('#/tests/pick', { variant: 'k' });
  await expect(page.locator('main').getByRole('button', { name: 'Запустить тест' })).toBeVisible();
  await expect(page.locator('.pk-bar3')).toHaveCount(0);
  await mock(app, done);
  await page.reload();
  await expect(page.locator('main')).toContainText('fake ozon.ru + multisplit');
  await expect(page.locator('main .zs-box')).toHaveCount(0);
});
