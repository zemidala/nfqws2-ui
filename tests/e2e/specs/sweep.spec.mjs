import { test, expect } from '../fixtures.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import * as C from '../checks.mjs';
import { watchShifts } from 'pw-lib/rules-states.mjs';

const PAGES = ['#/', '#/diag', '#/tests', '#/tests/freeze', '#/tests/dns', '#/tests/conns', '#/tests/voice', '#/tests/youtube', '#/tests/configs', '#/tests/pick',
  '#/tests/trace', '#/tests/history', '#/tests/phist', '#/tests/community', '#/tests/monitor', '#/tests/auto', '#/tests/learn', '#/tests/notify',
  '#/settings', '#/settings/p1', '#/settings/p3', '#/sites', '#/sites/user.list', '#/devices', '#/asn', '#/settings/basic', '#/settings/base',
  '#/settings/raw', '#/settings/backup', '#/settings/hist', '#/log', '#/settings/report', '#/settings/look', '#/settings/about']
  .filter(() => !process.env.PW_PAGES).concat(process.env.PW_PAGES ? process.env.PW_PAGES.split(',') : []);
const OUT = path.join(import.meta.dirname, '..', 'test-results', 'sweep');

const zk = (c) => c.variant === 'z' || c.variant === 'k';
const CHECKS = [
  ['вёрстка', C.layout, () => true],
  ['отступы по сетке', C.spacing, (c) => c.w <= 1366],
  ['плашки', C.plaques, (c) => c.w <= 1366],
  ['коробки и пояснения', C.boxes, (c) => c.w <= 1366],
  ['без размытия', C.noblur, (c) => zk(c) && c.w <= 1366],
  ['текст в полях по центру', C.fields, (c) => zk(c) && c.w === 1366],
  ['значки и ряды ровные', C.even, (c) => c.variant === 'z' && c.w <= 1366],
  ['свод вёрстки', C.rules, (c) => zk(c) && c.w <= 1366],
  ['начертания и поверхности', C.design, (c) => zk(c) && c.w <= 1366],
  ['свои полосы прокрутки', C.bars, zk],
  ['столбцы и страница при переключателях', C.shifts, zk],
];

const RUNS = [
  ...['z', 'k', 'a', 'b', 'c'].flatMap((variant) => [[390, 844], [1366, 900]].map(([w, h]) => ({ variant, w, h }))),
  ...[[900, 1000], [1920, 1080], [2560, 1440]].map(([w, h]) => ({ variant: 'k', w, h })),
  ...['z', 'k'].map((variant) => ({ variant, w: 1697, h: 922 })),
];

test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

for (const run of RUNS) {
  test.describe(`обход ${run.variant} ${run.w}`, () => {
    test.use({ viewport: { width: run.w, height: run.h }, isMobile: run.w < 700, hasTouch: run.w < 700 });
    test(`все страницы, стиль ${run.variant}, ${run.w} px`, async ({ app, page }) => {
      test.setTimeout(30 * 60_000);
      await page.context().unroute(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//);
      const ctx = { ...run };
      const checks = CHECKS.filter(([, , when]) => when(ctx));
      const found = Object.fromEntries(checks.map(([name]) => [name, []]));
      if (checks.some(([, fn]) => fn === C.shifts)) await watchShifts(page);
      for (const [i, hash] of PAGES.entries()) {
        try {
          if (i === 0) {
            await app.open(hash, { variant: run.variant, mode: 'dark' });
            const fonts = await page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family); });
            expect(fonts.length, `шрифты страницы не загрузились: замеры шли бы запасным шрифтом`).toBeGreaterThan(0);
          }
          else {
            await page.evaluate((h) => { location.hash = h; }, hash);
            await expect(page.locator('main h1').first()).toBeVisible();
          }
          await page.waitForFunction(() => S.shownHash === location.hash, null, { timeout: 30_000 });
          await page.evaluate(() => { scrollTo(0, 0); const m = document.querySelector('main'); if (m) m.scrollTop = 0; });
          await app.settle();
        } catch (e) {
          for (const name of Object.keys(found)) found[name].push(`${hash} страница не открылась: ${String(e.message).split('\n')[0].slice(0, 120)}`);
          continue;
        }
        for (const [name, fn] of checks) {
          try {
            for (const x of await fn(page, ctx)) found[name].push(`${hash} ${x}`);
          } catch (e) {
            found[name].push(`${hash} проверка упала: ${String(e.message).split('\n')[0].slice(0, 120)}`);
          }
        }
      }
      for (const name of Object.keys(found)) found[name] = [...new Set(found[name])];
      mkdirSync(OUT, { recursive: true });
      writeFileSync(path.join(OUT, `${test.info().project.name}-${run.variant}-${run.w}.json`), JSON.stringify(found, null, 1));
      if (found['плашки'] && PAGES.length > 3) expect.soft(ctx.notices || 0, 'плашек на страницах не нашлось — проверять нечего').toBeGreaterThan(0);
      for (const [name, list] of Object.entries(found)) expect.soft(list, `${name}: стиль ${run.variant}, ${run.w} px`).toEqual([]);
    });
  });
}
