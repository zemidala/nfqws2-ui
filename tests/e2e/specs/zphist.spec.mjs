import { test, expect } from '../fixtures.mjs';
import { auditLayout } from 'pw-lib/layout.mjs';
import { contrastReport } from 'pw-lib/contrast.mjs';

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

const T = Math.floor(Date.now() / 1000) - 600;
const res = (name, ok, ms, step) => ({ name, from: 'стандартный набор', ok, tries: 3, ms, steps: ['--lua-desync=' + step] });
const run = (host, dt, o) => ({ ts: T - dt * 3600, host, proto: 'https', baseline: { ok: false, reason: 'тайм-аут' }, ok: 0, total: 0, state: 'done', repeats: 3, results: [], ...o });
const A = 'fake:blob=fake_default_tls:tcp_ts=-1000', B = 'multisplit:pos=1,midsld';
const ITEMS = [
  run('rutracker.org', 1, { ok: 2, total: 6, best: 'fake + multisplit', dur: 40, works: 2, results: [res('fake', 3, 480, A), res('multisplit', 3, 520, B), res('hostfakesplit', 0, null, 'hostfakesplit')] }),
  run('rutracker.org', 30, { ok: 0, total: 70, dur: 300 }),
  run('rutracker.org', 50, { ok: 1, total: 4, best: 'fake', auto: true, works: 1, results: [res('fake', 3, 600, A), res('multisplit', 1, 900, B)] }),
  run('rutracker.org', 60, { state: 'stopped' }),
  run('opennet.ru', 5, { baseline: { ok: true }, ok: 3, total: 3 }),
  run('x.com', 408, { ok: 0, total: 16, tls12: true }),
];
const forHost = (h) => ITEMS.filter((x) => x.host === h);

const clean = async (page, tag) => {
  for (const mode of ['dark', 'light']) {
    await page.evaluate((m) => { document.documentElement.dataset.mode = m; }, mode);
    await page.waitForTimeout(150);
    expect(await auditLayout(page), `раскладка, ${tag}, ${mode}`).toEqual([]);
    expect(await contrastReport(page), `контраст, ${tag}, ${mode}`).toEqual([]);
  }
};
// text and controls inside the cards keep 12 px from the sides and 8 px from top and bottom; strips and cells on whole pixels
const geometry = (page) => page.evaluate(() => {
  const bad = [];
  for (const box of document.querySelectorAll('main :is(.zy-box, .dg-vd, .dg-k)')) {
    const B = box.getBoundingClientRect();
    for (const e of box.querySelectorAll('*')) {
      if (e.matches('td, th') || !e.checkVisibility()) continue;
      const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || e.matches('input, button, .ph-runs, .ph-cells, .zlamp');
      const r = e.getBoundingClientRect();
      if (!own || !r.width || !r.height) continue;
      const g = [r.left - B.left, B.right - r.right, r.top - B.top, B.bottom - r.bottom].map(Math.round);
      if (g[0] < 12 || g[1] < 12 || g[2] < 8 || g[3] < 8) bad.push(`у края: «${e.textContent.trim().slice(0, 20)}» ${g}`);
    }
  }
  for (const i of document.querySelectorAll('main :is(.ph-runs, .ph-cells) > i')) {
    const r = i.getBoundingClientRect();
    if (Math.abs(r.left - Math.round(r.left)) > 0.02 || Math.abs(r.top - Math.round(r.top)) > 0.02) bad.push(`дробно: ${r.left},${r.top}`);
  }
  return bad;
});
const settle = (page) => page.waitForTimeout(400);

for (const [w, hgt] of [[390, 844], [1366, 900]]) {
  test(`Z, История подборов: итог, плитки, полоска подборов, подсказки, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    await app.mock((b) => b.cmd === 'tests_history' ? { items: b.host ? forHost(b.host) : ITEMS } : undefined);
    await app.open('#/tests/history', { variant: 'z' });
    const vd = page.locator('main .dg-vd');
    await expect(vd.locator('.dg-title')).toHaveText('Для 1 из 3 сайтов есть рабочая стратегия');
    await expect(vd).toHaveClass(/\bwarn\b/);
    await expect(page.locator('main .dg-k b')).toHaveText(['3', '1', '1', '1']);
    await expect(page.locator('main .dg-k small')).toHaveText(['Сайтов', 'Нашлась стратегия', 'Ничего не помогло', 'Открываются без обхода']);
    const spark = page.locator('main .dg-k').nth(1).locator('.zv-spark > i');
    await expect(spark).toHaveCount(3);
    expect(await spark.evaluateAll((a) => a.map((i) => [i.className, i.querySelector('s') ? 1 : 0]))).toEqual([['', 1], ['z', 0], ['', 1]]);
    await expect(spark.nth(2)).toHaveAttribute('title', /5 подборов\nнашлась стратегия — 2, ничего не помогло — 1\nоткрылся без обхода — 1\nостановлен — 1/);
    await expect(spark.nth(1)).toHaveAttribute('title', /подборов не было/);
    await expect(page.locator('main .dg-k').nth(1).locator('.zv-cap span').first()).toHaveText('3 недели назад');
    expect(await spark.evaluateAll((a) => a.filter((i) => { const r = i.getBoundingClientRect(); return r.left % 1 || r.width % 1; }).length), 'график на целых пикселях').toBe(0);
    const rows = page.locator('main .ph-tbl tbody tr');
    await expect(rows).toHaveCount(3);
    const rt = rows.filter({ hasText: 'rutracker.org' });
    await expect(rt.locator('.ph-runs > i')).toHaveCount(4);
    expect(await rt.locator('.ph-runs > i').evaluateAll((a) => a.map((i) => i.className))).toEqual(['skip', 'ok', 'bad', 'ok']);
    await expect(rt.locator('.ph-best')).toHaveText('fake + multisplit');
    await expect(rows.filter({ hasText: 'x.com' }).locator('.ph-chip')).toHaveText('TLS 1.2');
    await expect(rows.filter({ hasText: 'opennet.ru' }).locator('.ph-out b')).toHaveText('открывается и без обхода');
    const untipped = await page.locator('main :is(.ph-tbl .ph-lamp, .ph-tbl .ph-runs > i, .ph-chip)').evaluateAll((a) => a.filter((e) => !e.title && !e.dataset.tip).length);
    expect(untipped, 'у каждого значка подсказка').toBe(0);
    if (w > 600) {
      await rt.locator('.ph-runs > i').nth(1).hover();
      const tip = page.locator('#ui-tip');
      await expect(tip).toBeVisible();
      await expect(tip).toContainText('стратегия нашлась — fake');
      await expect(tip).toContainText('Запущен автоподбором');
      await rt.locator('.ph-lamp').hover();
      await expect(tip).toHaveText('В последнем подборе нашлась стратегия, которая открывает сайт');
      await page.mouse.move(5, 5);
    }
    await page.locator('main .ph-tools input').fill('x.c');
    await expect(rows).toHaveCount(1);
    await page.locator('main .ph-tools input').fill('');
    await settle(page);
    expect(await geometry(page)).toEqual([]);
    const sc = await page.locator('main .ph-box > .scroll').evaluate((s) => [s.scrollWidth - s.clientWidth, s.scrollHeight - s.clientHeight]);
    expect(sc, 'таблица без своей прокрутки').toEqual([0, 0]);
    await clean(page, 'список');
  });

  test(`Z, История подборов: сайт — стратегии с клетками, запуски, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    await app.mock((b) => b.cmd === 'tests_history' ? { items: b.host ? forHost(b.host) : ITEMS } : undefined);
    await app.open('#/tests/history?host=rutracker.org', { variant: 'z' });
    const vd = page.locator('main .dg-vd');
    await expect(vd.locator('.dg-title')).toHaveText('Последний подбор нашёл: fake + multisplit');
    await expect(vd.locator('.dg-acts .btn')).toHaveText(['Проверить снова', 'Полный подбор', 'Диагноз', 'Удалить историю']);
    await expect(page.locator('main .dg-k b')).toHaveText(['4', '2', '480 мс', '—']);
    await expect(page.locator('main .dg-k').first().locator('.ph-runs > i')).toHaveCount(4);
    const st = page.locator('main .ph-tbl tbody tr');
    await expect(st).toHaveCount(2);
    const fake = st.filter({ hasText: 'fake:blob' });
    expect(await fake.locator('.ph-cells > i').evaluateAll((a) => a.map((i) => i.className))).toEqual(['ok', 'ok']);
    const ms = st.filter({ hasText: 'multisplit:pos' });
    expect(await ms.locator('.ph-cells > i').evaluateAll((a) => a.map((i) => i.className))).toEqual(['', 'ok']);
    await expect(ms.locator('.ph-lamp')).toHaveAttribute('title', 'Открывала не в каждом запуске: сайт или провайдер менялись');
    await expect(page.locator('main .ph-run')).toHaveCount(4);
    await expect(page.locator('main .ph-run summary .n').last()).toHaveText('—');
    await page.locator('main .ph-run summary').first().click();
    await expect(page.locator('main .ph-run').first().locator('.ph-res tr')).toHaveCount(3);
    await settle(page);
    expect(await geometry(page)).toEqual([]);
    await clean(page, 'сайт');
  });
}

test('Z, История подборов: пусто — итог с кнопкой подбора; K прежняя', async ({ app, page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await app.mock((b) => b.cmd === 'tests_history' ? { items: [] } : undefined);
  await app.open('#/tests/history', { variant: 'z' });
  await expect(page.locator('main .dg-vd .dg-title')).toHaveText('Подбор стратегии ещё не запускался');
  await expect(page.locator('main .dg-vd .dg-acts a')).toHaveText('Подобрать стратегию');
  await app.mock((b) => b.cmd === 'tests_history' ? { items: ITEMS } : undefined);
  await page.goto('about:blank');
  await app.open('#/tests/history', { variant: 'k' });
  await expect(page.locator('main .ph-box')).toHaveCount(0);
  await expect(page.locator('main .tbl tbody tr')).toHaveCount(3);
});
