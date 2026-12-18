// The common sweep: every page once per style and width, all page checks on it (checks.mjs). It replaces the separate
// sweeps of layout, spacing, noblur, plaques, boxes and z-even, each of which opened every page again for itself.
// Pages are switched by their address inside one tab, without reloading. Read-only. Remarks of each check fail the
// test separately (soft); all of them also go to test-results/sweep/<style>-<width>.json.
// PW_PAGES=#/a,#/b — only the pages touched.
import { test, expect } from '../fixtures.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import * as C from '../checks.mjs';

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
];

const RUNS = [
  ...['z', 'k', 'a', 'b', 'c'].flatMap((variant) => [[390, 844], [1366, 900]].map(([w, h]) => ({ variant, w, h }))),
  // the wide screens and a tablet: the layout only, in the default style
  ...[[900, 1000], [1920, 1080], [2560, 1440]].map(([w, h]) => ({ variant: 'k', w, h })),
];

for (const run of RUNS) {
  test.describe(`обход ${run.variant} ${run.w}`, () => {
    test.use({ viewport: { width: run.w, height: run.h }, isMobile: run.w < 700, hasTouch: run.w < 700 });
    test(`все страницы, стиль ${run.variant}, ${run.w} px`, async ({ app, page }) => {
      test.setTimeout(30 * 60_000);
      const ctx = { ...run };
      const checks = CHECKS.filter(([, , when]) => when(ctx));
      const found = Object.fromEntries(checks.map(([name]) => [name, []]));
      for (const [i, hash] of PAGES.entries()) {
        try {
          if (i === 0) await app.open(hash, { variant: run.variant, mode: 'dark' });
          else {
            await page.evaluate((h) => { location.hash = h; }, hash);
            await expect(page.locator('main h1').first()).toBeVisible();
          }
          await page.waitForFunction(() => S.shownHash === location.hash, null, { timeout: 30_000 });
          await page.evaluate(() => { scrollTo(0, 0); const m = document.querySelector('main'); if (m) m.scrollTop = 0; });
          await page.waitForTimeout(1200);   // part of the blocks is drawn after the router answers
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
