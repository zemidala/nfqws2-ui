import { test, expect } from '../fixtures.mjs';
import { auditLayout } from 'pw-lib/layout.mjs';
import { contrastReport } from 'pw-lib/contrast.mjs';

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

const T = Math.floor(Date.now() / 1000);
const HOSTS = ['rutracker.org', 'youtube.com', 'discord.com', 'instagram.com', 'github.com', 'gemini.google.com', 'claude.ai', 'chatgpt.com', 'rr2---sn-oj5hn5-55.googlevideo.com', 'rr3---sn-oj5hn5-50.googlevideo.com'];
const watch = (down = {}, last = {}) => HOSTS.map((host) => ({ host, down: down[host] || 0, was: true, checked: true, last: last[host] || 0 }));
const BASE = { settings: { enabled: false, apply: false, fails: 2, pause: 12 }, monitor: { enabled: true, sites: 10, interval: 10 }, tg: true, offers: [], queue: [], log: [], running: null, watch: watch() };
const LOG = [
  { ts: T - 90000, host: 'gemini.google.com', kind: 'skip', text: 'Пропущен: не открывается больше половины сайтов мониторинга — похоже на обрыв связи, а не на блокировку.' },
  { ts: T - 176000, host: 'discord.com', kind: 'applied', text: 'Сайт добавлен в user.list: теперь идёт через профиль #5 со стратегией fake. Сайт открывается, перезапуск не понадобился.' },
  { ts: T - 176200, host: 'discord.com', kind: 'found', text: 'Найдена рабочая стратегия: fake — она уже стоит в профиле #5, достаточно добавить сайт в user.list.' },
  { ts: T - 176700, host: 'discord.com', kind: 'start', text: 'Перестал открываться — запущен подбор стратегии.' },
  { ts: T - 350000, host: 'instagram.com', kind: 'rolled', text: 'Применено и откачено: перестал открываться youtube.com. Конфиг возвращён как был, nfqws2 работает.' },
  { ts: T - 350300, host: 'instagram.com', kind: 'found', text: 'Найдена рабочая стратегия: fake tls_mod=rnd.' },
  { ts: T - 350900, host: 'instagram.com', kind: 'start', text: 'Перестал открываться — запущен подбор стратегии.' },
  { ts: T - 520000, host: 'x.com', kind: 'none', text: 'Ни одна стратегия не помогла (16 проверено).' },
  { ts: T - 520700, host: 'x.com', kind: 'start', text: 'Перестал открываться — запущен подбор стратегии.' },
];
const ON = { ...BASE, settings: { ...BASE.settings, enabled: true } };
const WATCH = { ...ON, log: LOG, watch: watch({ 'rutracker.org': 1 }, { 'discord.com': T - 3600 }) };
const RT = [{ ts: T - 7200, host: 'rutracker.org', kind: 'found', text: 'Найдена рабочая стратегия: multisplit seqovl=568 STUN.' }, { ts: T - 7560, host: 'rutracker.org', kind: 'start', text: 'Перестал открываться — запущен подбор стратегии.' }];
const OFFER = { ...ON, log: [...RT, ...LOG], watch: watch({ 'rutracker.org': 4 }, { 'rutracker.org': T - 7560 }),
  offers: [{ host: 'rutracker.org', ts: T - 7200, name: 'multisplit seqovl=568 STUN', from: 'стандартный набор', steps: ['--lua-desync=multisplit:pos=1,midsld:seqovl=568'] }] };
const RUN = { ...ON, log: [RT[1], ...LOG], running: 'rutracker.org', watch: watch({ 'rutracker.org': 2 }, { 'rutracker.org': T - 7560 }) };

const clean = async (page, tag) => {
  for (const mode of ['dark', 'light']) {
    await page.evaluate((m) => { document.documentElement.dataset.mode = m; }, mode);
    await page.waitForTimeout(150);
    expect(await auditLayout(page), `раскладка, ${tag}, ${mode}`).toEqual([]);
    expect(await contrastReport(page), `контраст, ${tag}, ${mode}`).toEqual([]);
  }
};
// text (by its own text range) and controls keep 12 px from the card sides and 8 px from top and bottom; no page side scroll;
// every cell and lamp has a tooltip
const geometry = (page) => page.evaluate(() => {
  const bad = [];
  for (const box of document.querySelectorAll('main :is(.zy-box, .dg-vd, .dg-k)')) {
    const B = box.getBoundingClientRect();
    for (const e of box.querySelectorAll('*')) {
      if (!e.checkVisibility()) continue;
      const sc = e.closest(".scroll"); if (sc && box.contains(sc)) { const S = sc.getBoundingClientRect(), q = e.getBoundingClientRect(); if (q.top < S.top - 0.5 || q.bottom > S.bottom + 0.5) continue; }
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
  const untipped = [...document.querySelectorAll('main :is(.cf-tc > i, .ph-lamp)')].filter((e) => !e.title && !e.dataset.tipText).length;
  if (untipped) bad.push(`без подсказки: ${untipped}`);
  const frac = [...document.querySelectorAll('main .cf-tc > i, main .au-tbl tr')].filter((e) => { const r = e.getBoundingClientRect(); return Math.abs(r.top - Math.round(r.top)) > 0.02 || Math.abs(r.height - Math.round(r.height)) > 0.02; }).length;
  if (frac) bad.push(`не на целых пикселях: ${frac}`);
  return bad;
});
const sets = [];
const open = async (app, page, st) => {
  await app.mock((b) => {
    if (b.cmd === 'auto_get') return st;
    if (b.cmd === 'auto_set') { sets.push(b); return { ok: true }; }
    return undefined;
  });
  await page.goto('about:blank');
  await app.open('#/tests/auto', { variant: 'z' });
  await expect(page.locator('main .dg-vd')).toBeVisible();
};
const tile = (page, i) => page.locator('main .dg-k').nth(i);

for (const [w, hgt] of [[390, 844], [1366, 900]]) {
  test(`Z, Автоподбор: выключен — плитки с клетками, «Включить» в итоге, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    await open(app, page, BASE);
    const vd = page.locator('main .dg-vd');
    await expect(vd).toHaveClass(/\bskip\b/);
    await expect(vd.locator('.dg-title')).toHaveText('Автоподбор выключен');
    await expect(page.locator('main .dg-k small')).toHaveText(['Под наблюдением', 'Поломка', 'Подборы', 'Найдено']);
    await expect(page.locator('main .dg-k b')).toHaveText(['10 сайтов', '2 проверки подряд', '0', '0']);
    await expect(tile(page, 0).locator('.cf-tc > i.ok')).toHaveCount(10);
    await expect(tile(page, 1).locator('.cf-tc > i.wait')).toHaveCount(2);
    await expect(tile(page, 2).locator('.cf-tc > i.wait')).toHaveCount(1);
    await expect(tile(page, 3).locator('span').first()).toHaveText('только предлагает');
    await expect(page.locator('main .au-tbl')).toHaveCount(0);
    await expect(page.locator('main .cf-sw .sw')).toHaveCount(2);
    await page.waitForTimeout(200);
    expect(await geometry(page)).toEqual([]);
    await clean(page, 'выключен');
    sets.length = 0;
    await vd.locator('.btn', { hasText: 'Включить' }).click();
    await expect.poll(() => sets.length).toBeGreaterThan(0);
    expect(sets[0]).toMatchObject({ enabled: true, apply: false, fails: 2, pause: 12 });
  });

  test(`Z, Автоподбор: следит — сайт упал раз, журнал таблицей, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    await open(app, page, WATCH);
    const vd = page.locator('main .dg-vd');
    await expect(vd).toHaveClass(/\bwarn\b/);
    await expect(vd.locator('.dg-title')).toHaveText('rutracker.org не открывается');
    await expect(page.locator('main .dg-k b')).toHaveText(['10 сайтов', '2 проверки подряд', '3', '2']);
    await expect(tile(page, 0).locator('.cf-tc > i').first()).toHaveClass('warn');
    await expect(tile(page, 0).locator('.cf-tc > i').first()).toHaveAttribute('title', 'rutracker.org: не открылся 1 из 2 проверок подряд — перепроверка через 10 минут');
    await expect(tile(page, 0).locator('.cf-tc > i').nth(2)).toHaveAttribute('title', /^discord\.com: открывается; автоподбор для него снова не раньше /);
    await expect(tile(page, 1).locator('span').first()).toHaveText('rutracker.org: 1 из 2');
    await expect(tile(page, 2).locator('span').first()).toHaveText(/^последний .+, пропусков 1$/);
    expect(await tile(page, 2).locator('.cf-tc > i').evaluateAll((a) => a.map((i) => i.className))).toEqual(['bad', 'warn', 'ok', 'skip']);
    await expect(tile(page, 3).locator('span').first()).toHaveText('применено 1, только предлагает');
    const rows = page.locator('main .au-tbl tbody tr');
    await expect(rows).toHaveCount(LOG.length);
    await expect(rows.first().locator('.what b')).toHaveText('Пропущен');
    await expect(rows.first().locator('.what span')).toHaveText('не открывается больше половины сайтов мониторинга — похоже на обрыв связи, а не на блокировку.');
    await expect(rows.nth(1).locator('.what span')).toHaveText(LOG[1].text);
    await expect(rows.nth(3).locator('.what span')).toHaveCount(0);
    await expect(page.locator('main .zy-h h2', { hasText: 'Журнал' })).toHaveText('Журнал, 9');
    await page.waitForTimeout(200);
    expect(await geometry(page)).toEqual([]);
    await clean(page, 'следит');
  });

  test(`Z, Автоподбор: нашёл — ждёт решения, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    await open(app, page, OFFER);
    const vd = page.locator('main .dg-vd');
    await expect(vd).toHaveClass(/\bok\b/);
    await expect(vd.locator('.dg-title')).toHaveText('Для rutracker.org нашлась стратегия — ждёт решения');
    await expect(vd.locator('.dg-acts .btn')).toHaveText(['Применить', 'Отклонить']);
    await expect(tile(page, 1)).toHaveClass(/\bbad\b/);
    await expect(tile(page, 3).locator('span').first()).toHaveText('1 ждёт решения, только предлагает');
    const card = page.locator('main .au-offer');
    await expect(card.locator('.body > b')).toHaveText('rutracker.org');
    await expect(card.locator('.acts .btn')).toHaveText(['Применить', 'История', 'Отклонить']);
    await page.waitForTimeout(200);
    expect(await geometry(page)).toEqual([]);
    await clean(page, 'нашёл');
  });
}

test('Z, Автоподбор: идёт подбор, мониторинг выключен; K прежняя', async ({ app, page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await open(app, page, RUN);
  await expect(page.locator('main .dg-vd .dg-title')).toHaveText('rutracker.org перестал открываться — подбираю стратегию');
  await expect(page.locator('main .dg-vd .dg-acts .btn')).toHaveText('Открыть');
  await expect(tile(page, 0).locator('.cf-tc > i').first()).toHaveClass('now');
  await expect(tile(page, 2).locator('.cf-tc > i').last()).toHaveAttribute('title', /^rutracker\.org, .+: идёт подбор$/);
  await open(app, page, { ...ON, monitor: { enabled: false, sites: 10, interval: 10 } });
  await expect(page.locator('main .dg-vd')).toHaveClass(/\bwarn\b/);
  await expect(page.locator('main .dg-vd .dg-title')).toHaveText('Мониторинг выключен или пуст');
  await app.mock((b) => b.cmd === 'auto_get' ? WATCH : undefined);
  await page.goto('about:blank');
  await app.open('#/tests/auto', { variant: 'k' });
  await expect(page.locator('main .panel').first()).toBeVisible();
  await expect(page.locator('main #au-on')).toHaveCount(1);
  await expect(page.locator('main .dg-vd, main .au-tbl')).toHaveCount(0);
});
