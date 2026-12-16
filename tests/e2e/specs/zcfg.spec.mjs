import { test, expect } from '../fixtures.mjs';
import { auditLayout } from 'pw-lib/layout.mjs';
import { contrastReport } from 'pw-lib/contrast.mjs';

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

const H = ['rutracker.org', 'youtube.com', 'discord.com', 'x.com'];
const ok = (ms) => ({ ok: 3, tries: 3, ms, reason: null });
const no = { ok: 0, tries: 1, ms: null, reason: 'тайм-аут' };
const SITES = H.map((host) => ({ host, baseline: { ok: false, reason: 'тайм-аут' } }));
const MINE = { name: 'мой (сейчас)', mine: true, skip: null, opened: 1, ms: 271, changes: [], warnings: 0, profiles: [], per: { 'rutracker.org': ok(271), 'youtube.com': no, 'discord.com': no, 'x.com': no } };
const C1 = { name: 'Конфиг 1', skip: 'Нет файлов: /opt/etc/nfqws2/lists/strict-direct.list', opened: 0, ms: null, changes: Array(23).fill('путь'), warnings: 6, profiles: [], per: {} };
const C2 = { name: 'Конфиг 2', skip: null, opened: 1, ms: 254, changes: [], warnings: 0, profiles: [['--filter-tcp=443', '--lua-desync=fake']], text: 'NFQWS_ARGS_CUSTOM=""', per: { 'rutracker.org': ok(254), 'youtube.com': no, 'discord.com': no, 'x.com': no } };
const C3 = { name: 'Конфиг 3', skip: 'Не проверяется: кроме переменных в нём есть команды (echo checked) — такой конфиг выполнял бы их на роутере.', opened: 0, ms: null, changes: [], warnings: 0, profiles: [], per: {} };
const RES = { state: 'done', finished: 1796838356, sites: SITES, configs: [MINE, C1, C2, C3] };
const BETTER = { ...RES, configs: [MINE, C1, { ...C2, opened: 3, per: { ...C2.per, 'youtube.com': ok(300), 'x.com': ok(320) } }, C3] };
const RUN = { state: 'running', done: 10, total: 12, current: 'Конфиг 2: discord.com', sites: SITES, configs: [MINE, C1, { ...C2, ms: null, per: { 'rutracker.org': ok(254), 'youtube.com': no } }, C3] };

const clean = async (page, tag) => {
  for (const mode of ['dark', 'light']) {
    await page.evaluate((m) => { document.documentElement.dataset.mode = m; }, mode);
    await page.waitForTimeout(150);
    expect(await auditLayout(page), `раскладка, ${tag}, ${mode}`).toEqual([]);
    expect(await contrastReport(page), `контраст, ${tag}, ${mode}`).toEqual([]);
  }
};
// text (by its own text range) and controls keep 12 px from the card sides and 8 px from top and bottom; no page side scroll
const geometry = (page) => page.evaluate(() => {
  const bad = [];
  for (const box of document.querySelectorAll('main :is(.zy-box, .dg-vd, .dg-k)')) {
    const B = box.getBoundingClientRect();
    for (const e of box.querySelectorAll('*')) {
      if (e.matches('td, th') || e.closest('.cf-scr') || !e.checkVisibility()) continue;
      const texts = [...e.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim());
      const ctl = e.matches('input, button, .cf-tc > i, .zlamp, .sw');
      if (!texts.length && !ctl) continue;
      let r;
      if (ctl) r = e.getBoundingClientRect();
      else { const rg = document.createRange(); rg.setStartBefore(texts[0]); rg.setEndAfter(texts[texts.length - 1]); r = rg.getBoundingClientRect(); }
      if (!r.width || !r.height) continue;
      const g = [r.left - B.left, B.right - r.right, r.top - B.top, B.bottom - r.bottom].map(Math.round);
      if (g[0] < 12 || g[1] < 12 || g[2] < 8 || g[3] < 8) bad.push(`у края: «${e.textContent.trim().slice(0, 24)}» ${g}`);
    }
  }
  const px = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  if (px > 0) bad.push(`страница шире окна на ${px}`);
  const untipped = [...document.querySelectorAll('main :is(.cf-tc > i, .cf-mx td.c > span)')].filter((e) => !e.title && !e.dataset.tip).length;
  if (untipped) bad.push(`без подсказки: ${untipped}`);
  return bad;
});
const open = async (app, page, st) => {
  await app.mock((b) => b.cmd === 'cfg_get' ? st : undefined);
  await page.goto('about:blank');
  await app.open('#/tests/configs', { variant: 'z' });
  await expect(page.locator('main .dg-vd')).toBeVisible();
};
const tileB = (page) => page.locator('main .dg-k b');

for (const [w, hgt] of [[390, 844], [1366, 900]]) {
  test(`Z, Чужой конфиг: до проверки плитки показывают, что запустится, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    await open(app, page, { state: 'idle' });
    const vd = page.locator('main .dg-vd');
    await expect(vd.locator('.dg-title')).toHaveText('Конфиги ещё не проверялись');
    await expect(page.locator('main .dg-k small')).toHaveText(['Конфигов к проверке', 'Лучший из чужих', 'Ваш текущий', 'Сайтов']);
    await expect(tileB(page).first()).toHaveText('0');
    await expect(page.locator('main .dg-k').first().locator('span').first()).toHaveText('добавьте текстом, ссылкой или файлом');
    await page.locator('main .cf-box .btn', { hasText: 'Текстом' }).click();
    await page.locator('.modal textarea').fill('NFQWS_ARGS_CUSTOM=""');
    await page.locator('.modal input').fill('из чата');
    await page.locator('.modal .btn', { hasText: 'Добавить' }).click();
    await expect(page.locator('main .cf-item')).toHaveText(['из чата×']);
    await expect(tileB(page).first()).toHaveText('1');
    await expect(page.locator('main .dg-k').first().locator('.cf-tc > i.wait')).toHaveCount(1);
    await expect(page.locator('main .dg-k').nth(2).locator('span').first()).toHaveText('проверится для сравнения');
    await page.locator('main .cf-sw .sw').click();
    await expect(page.locator('main .dg-k').nth(2).locator('span').first()).toHaveText('не сравнивается');
    await page.locator('main .cf-sw .sw').click();
    await page.locator('main input[aria-label="Сайты для проверки"]').fill('a.com, b.com, c.com');
    await expect(tileB(page).nth(3)).toHaveText('3');
    await expect(page.locator('main .dg-k').nth(3).locator('.cf-tc > i.wait')).toHaveCount(3);
    await expect(page.locator('main .cf-mx')).toHaveCount(0);
    await page.waitForTimeout(200);
    expect(await geometry(page)).toEqual([]);
    await clean(page, 'до проверки');
    await page.evaluate(() => CFG_DRAFT.splice(0));
  });

  test(`Z, Чужой конфиг: идёт проверка — клетки заполняются, кнопок у недопроверенного нет, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    await open(app, page, RUN);
    const vd = page.locator('main .dg-vd');
    await expect(vd.locator('.dg-eye')).toHaveText('Проверка, 10 из 12');
    await expect(vd.locator('.dg-acts .btn')).toHaveText('Остановить');
    await expect(tileB(page)).toHaveText(['0 из 3', '1 из 4', '1 из 4', '4']);
    const best = page.locator('main .dg-k').nth(1);
    await expect(best.locator('span').first()).toHaveText('Конфиг 2, ещё проверяется');
    expect(await best.locator('.cf-tc > i').evaluateAll((a) => a.map((i) => i.className))).toEqual(['ok', 'bad', 'wait', 'wait']);
    const foot = page.locator('main .cf-mx tfoot td');
    await expect(foot.nth(3)).toContainText('проверяется, 2 из 4');
    await expect(foot.nth(3).locator('.btn')).toHaveCount(0);
    await expect(page.locator('main .cf-legend')).toContainText('ещё не проверен');
    await page.waitForTimeout(200);
    expect(await geometry(page)).toEqual([]);
  });

  test(`Z, Чужой конфиг: итог — таблица сайт × конфиг, колонка «Сайт» стоит, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    await open(app, page, RES);
    const vd = page.locator('main .dg-vd');
    await expect(vd).toHaveClass(/\bskip\b/);
    await expect(vd.locator('.dg-title')).toHaveText('Ни один не лучше вашего');
    await expect(tileB(page)).toHaveText(['1 из 3', '1 из 4', '1 из 4', '4']);
    await expect(page.locator('main .cf-mx thead th b')).toHaveText(['Ваш текущий', 'Конфиг 2', 'Конфиг 1', 'Конфиг 3']);
    await expect(page.locator('main .cf-mx tbody tr')).toHaveCount(4);
    const foot = page.locator('main .cf-mx tfoot td');
    await expect(foot.nth(3).locator('.btn')).toHaveText(['Применить', 'Профили…']);
    await expect(foot.nth(4)).toContainText('не проверяется');
    await expect(foot.nth(4).locator('.cf-fix')).toHaveCount(0);
    const cell = page.locator('main .cf-mx tbody tr').first().locator('td.c').nth(1).locator('span');
    await expect(cell).toHaveAttribute('title', 'rutracker.org: открылся 3 из 3, 271 мс');
    const sc = page.locator('main .cf-scr > .scroll');
    const wide = await sc.evaluate((s) => s.scrollWidth > s.clientWidth);
    if (wide) {
      await sc.evaluate((s) => { s.scrollLeft = s.scrollWidth; });
      await page.waitForTimeout(150);
      const pos = await page.evaluate(() => {
        const s = document.querySelector('main .cf-scr > .scroll'), td = s.querySelector('tbody td');
        return [Math.round(td.getBoundingClientRect().left - s.getBoundingClientRect().left), s.parentElement.classList.contains('at-l'), s.parentElement.classList.contains('more-r')];
      });
      expect(pos, 'колонка «Сайт» на месте, тень у неё, справа больше ничего').toEqual([0, true, false]);
      await sc.evaluate((s) => { s.scrollLeft = 0; });
    }
    if (w < 600) expect(wide, 'на телефоне таблица листается внутри').toBe(true);
    await page.waitForTimeout(200);
    expect(await geometry(page)).toEqual([]);
    await clean(page, 'итог');
  });
}

test('Z, Чужой конфиг: чужой лучше вашего, занято, ошибка; K прежняя', async ({ app, page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await open(app, page, BETTER);
  await expect(page.locator('main .dg-vd')).toHaveClass(/\bok\b/);
  await expect(page.locator('main .dg-vd .dg-title')).toHaveText('«Конфиг 2» лучше вашего: 3 из 4 против 1');
  await expect(page.locator('main .cf-mx thead th').nth(3)).toHaveClass(/\bbest\b/);
  await expect(page.locator('main .cf-mx thead th').nth(3).locator('.cf-tag')).toHaveText('лучше вашего');
  await expect(page.locator('main .cf-mx tfoot td').nth(3).locator('.btn.primary')).toHaveText('Применить');
  await open(app, page, { state: 'idle', busy: true });
  await expect(page.locator('main .dg-vd .dg-title')).toHaveText('Сейчас идёт подбор или другая проверка');
  await open(app, page, { state: 'error', error: 'nfqws2 не запустился' });
  await expect(page.locator('main .dg-vd')).toHaveClass(/\bbad\b/);
  await expect(page.locator('main .dg-vd .dg-desc')).toHaveText('nfqws2 не запустился');
  await app.mock((b) => b.cmd === 'cfg_get' ? RES : undefined);
  await page.goto('about:blank');
  await app.open('#/tests/configs', { variant: 'k' });
  await expect(page.locator('main .cfg-card').first()).toBeVisible();
  await expect(page.locator('main .cf-mx, main .dg-vd')).toHaveCount(0);
});
