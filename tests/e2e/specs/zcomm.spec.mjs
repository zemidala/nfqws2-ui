import { test, expect } from '../fixtures.mjs';
import { auditLayout } from 'pw-lib/layout.mjs';
import { contrastReport } from 'pw-lib/contrast.mjs';

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

const T = (host, asn) => (host ? { host, asn } : { asn });
const ITEM = (o) => ({ id: 'x', asn: 60840, provider: 'TELECOMSERVICEVRN OJSC Telecom-Service', proto: 'tls', reports: 1, fails: 0, last_fail: '', issues: [], first: '2026-11-03', last: '2026-12-06', fresh: true, skipped: false, ...o });
const ITEMS = [
  ITEM({ name: 'hostfakesplit ×4 tcp_ts,tcp_md5', steps: ['--lua-desync=hostfakesplit:repeats=4:tcp_ts=-600000:tcp_md5:host=ya.ru'], reports: 5,
    targets: [T('discord.com', 13335), T('www.youtube.com', 15169), T(null, 15169), T('youtube.com', 15169), T('rutracker.org', 13335), T(null, 9009), T('kinozal.guru', 13335), T('x.com', 13414)] }),
  ITEM({ name: 'fake + multisplit', steps: ['--lua-desync=fake:blob=fake_default_tls', '--lua-desync=multisplit:pos=1,midsld'], reports: 3, fails: 1, last_fail: '2026-12-01', fresh: false, targets: [T('rutracker.org', 13335)] }),
  ITEM({ name: 'multidisorder', proto: 'http', steps: ['--lua-desync=multidisorder:pos=1'], reports: 1, fails: 3, skipped: true, targets: [] }),
];
const BASE = { asn: 60840, provider: 'TELECOMSERVICEVRN OJSC Telecom-Service', hosting: false, fetched: 1796817161, error: '', total: 34, providers: 18,
  repo: 'https://github.com/zemidala/nfqws2-strategies', page: 'https://github.com/zemidala/nfqws2-strategies/blob/main/STRATEGIES.md', mine: 'https://github.com/zemidala/nfqws2-strategies/blob/main/providers/AS60840.md' };
const SHARE = { relay: true, auto: true, name: '', stats: { live: 0, waiting: 1, confirmed: 0, providers: 1 }, last: { t: 1796173504, learned: 0, works: 2 }, queued: 2, ready: [] };
const CASES = {
  mine: { ...BASE, items: ITEMS },
  noasn: { ...BASE, asn: null, provider: null, items: [] },
  err: { ...BASE, error: 'GitHub не ответил за 10 с', items: [] },
  empty: { ...BASE, items: [] },
  hosting: { ...BASE, hosting: true, items: ITEMS.slice(0, 1) },
};

const clean = async (page, tag) => {
  for (const mode of ['dark', 'light']) {
    await page.evaluate((m) => { document.documentElement.dataset.mode = m; }, mode);
    await page.waitForTimeout(150);
    expect(await auditLayout(page), `раскладка, ${tag}, ${mode}`).toEqual([]);
    expect(await contrastReport(page), `контраст, ${tag}, ${mode}`).toEqual([]);
  }
};
// text (by its own text range) and controls keep 12 px from the card sides and 8 px from top and bottom
const edges = (page) => page.evaluate(() => {
  const bad = [];
  for (const box of document.querySelectorAll('main :is(.zy-box, .dg-vd, .dg-k)')) {
    const B = box.getBoundingClientRect();
    for (const e of box.querySelectorAll('*')) {
      if (e.matches('td, th') || !e.checkVisibility()) continue;
      const texts = [...e.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim());
      const ctl = e.matches('input, button, .cm-cells, .zlamp, .sw');
      if (!texts.length && !ctl) continue;
      let r;
      if (ctl) r = e.getBoundingClientRect();
      else { const rg = document.createRange(); rg.setStartBefore(texts[0]); rg.setEndAfter(texts[texts.length - 1]); r = rg.getBoundingClientRect(); }
      if (!r.width || !r.height) continue;
      const g = [r.left - B.left, B.right - r.right, r.top - B.top, B.bottom - r.bottom].map(Math.round);
      if (g[0] < 12 || g[1] < 12 || g[2] < 8 || g[3] < 8) bad.push(`«${e.textContent.trim().slice(0, 24)}» ${g}`);
    }
  }
  return bad;
});
const open = async (app, page, c) => {
  await app.mock((b) => b.cmd === 'community_get' ? CASES[c] : b.cmd === 'share_get' ? SHARE : undefined);
  await page.goto('about:blank');
  await app.open('#/tests/community', { variant: 'z' });
  await expect(page.locator('main .dg-vd')).toBeVisible();
};

for (const [w, hgt] of [[390, 844], [1366, 900]]) {
  test(`Z, Стратегии сообщества: итог, плитки, стратегии с отметками, вклад, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    await open(app, page, 'mine');
    const vd = page.locator('main .dg-vd');
    await expect(vd).toHaveClass(/\bok\b/);
    await expect(vd.locator('.dg-eye')).toHaveText('AS60840, TELECOMSERVICEVRN OJSC Telecom-Service');
    await expect(vd.locator('.dg-title')).toHaveText('Для вашего провайдера 3 стратегии');
    await expect(vd.locator('.dg-acts .btn')).toHaveText(['Обновить', 'Изменить провайдера']);
    await expect(page.locator('main .dg-k b')).toHaveText(['3', '9', '4', '34']);
    await expect(page.locator('main .dg-k').first().locator('span')).toHaveText('2 для HTTPS, 1 для HTTP');
    await expect(page.locator('main .zy-box h2')).toHaveText(['Проверить на своём сайте', 'HTTPS (TLS), 2', 'HTTP, 1', 'Ваш вклад', 'Как это устроено']);
    const rows = page.locator('main .cm-tbl tbody tr');
    await expect(rows).toHaveCount(3);
    const first = rows.first();
    await expect(first.locator('.cm-where > span')).toHaveText(['discord.com AS13335', 'www.youtube.com AS15169', 'youtube.com AS15169', 'rutracker.org AS13335', 'kinozal.guru AS13335']);
    await expect(first.locator('.cm-where > em')).toHaveText('и ещё 3');
    await expect(first.locator('.cm-cells > i.ok')).toHaveCount(5);
    const second = rows.nth(1);
    await expect(second.locator('.cm-cells > i.ok')).toHaveCount(3);
    await expect(second.locator('.cm-cells > i.bad')).toHaveCount(1);
    await expect(second.locator('.zlamp')).toHaveClass(/\bwarn\b/);
    await expect(second.locator('.ph-chip')).toHaveText('давно не подтверждалась');
    await expect(rows.nth(2).locator('.zlamp')).toHaveClass(/\bbad\b/);
    await expect(rows.nth(2).locator('.ph-chip')).toHaveText('подбор не пробует');
    await expect(rows.nth(2).locator('.cm-where')).toHaveCount(0);
    const untipped = await page.locator('main :is(.cm-tbl .ph-lamp, .cm-cells, .cm-where > em, .ph-chip)').evaluateAll((a) => a.filter((e) => !e.title && !e.dataset.tip).length);
    expect(untipped, 'у каждого значка подсказка').toBe(0);
    if (w > 600) {
      await second.locator('.cm-cells').hover();
      const tip = page.locator('#ui-tip');
      await expect(tip).toBeVisible();
      await expect(tip).toContainText('3 роутера подтвердили, что она открыла сайт');
      await expect(tip).toContainText('1 — что не сработала, последний раз 01.12.2026');
      await page.mouse.move(5, 5);
    }
    const sw = page.locator('main .cb-sw .sw');
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('main .cb-stat small')).toHaveText(['Отправлено', 'Подтвердили', 'Провайдеров']);
    await expect(page.locator('main .cb-stat b')).toHaveText(['1', '0', '1']);
    await expect(page.locator('main .cm-box .cf-lbl')).toHaveText(['Помогать базе', 'Последняя отправка', 'Что видит база', 'Подпись']);
    await expect(page.locator('main .cb-sw span')).toHaveText('включено');
    await page.waitForTimeout(300);
    expect(await edges(page)).toEqual([]);
    const sc = await page.locator('main .cm-box > .scroll').evaluateAll((a) => a.map((s) => s.scrollWidth - s.clientWidth + s.scrollHeight - s.clientHeight));
    expect(sc, 'таблицы без своей прокрутки').toEqual([0, 0]);
    await clean(page, 'ваш провайдер');
  });

  test(`Z, Стратегии сообщества: провайдер не определён, база не загрузилась, пусто, VPN, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    const want = {
      noasn: ['warn', 'Провайдер не определён', ['Определить', 'Указать вручную'], 0],
      err: ['bad', 'База не загрузилась', ['Обновить', 'Изменить провайдера'], 0],
      empty: ['skip', 'Для AS60840 в базе пока ничего нет', ['Обновить', 'Изменить провайдера'], 4],
      hosting: ['warn', 'Похоже, это не провайдер, а VPN или туннель', ['Указать провайдера', 'Обновить'], 4],
    };
    for (const [c, [lvl, title, acts, tiles]] of Object.entries(want)) {
      await open(app, page, c);
      const vd = page.locator('main .dg-vd');
      await expect(vd, c).toHaveClass(new RegExp(`\\b${lvl}\\b`));
      await expect(vd.locator('.dg-title'), c).toHaveText(title);
      await expect(vd.locator('.dg-acts .btn'), c).toHaveText(acts);
      await expect(page.locator('main .dg-k'), c).toHaveCount(tiles);
      await page.waitForTimeout(200);
      expect(await edges(page), c).toEqual([]);
      if (c === 'noasn') await clean(page, c);
    }
  });
}

test('Z, Стратегии сообщества: «Изменить провайдера» открывает поле номера AS в итоге, «Отмена» возвращает итог; K прежняя', async ({ app, page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await open(app, page, 'mine');
  await page.locator('main .dg-vd .btn', { hasText: 'Изменить провайдера' }).click();
  const vd = page.locator('main .dg-vd');
  await expect(vd.locator('.dg-title')).toHaveText('Номер AS вашего провайдера');
  await expect(vd.locator('input[aria-label="Номер AS провайдера"]')).toHaveValue('60840');
  expect(await edges(page)).toEqual([]);
  await vd.locator('.btn', { hasText: 'Отмена' }).click();
  await expect(vd.locator('.dg-title')).toHaveText('Для вашего провайдера 3 стратегии');
  await page.goto('about:blank');
  await app.open('#/tests/community', { variant: 'k' });
  await expect(page.locator('main .contrib')).toBeVisible();
  await expect(page.locator('main .cm-box')).toHaveCount(0);
});
