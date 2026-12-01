import { test, expect } from '../fixtures.mjs';

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

const now = Math.floor(Date.now() / 1000);
const LONG = 'hostfakesplit: send fake host=ozon.ru:midhost=host-2:seqovl=sniext+3:seqovl_pattern=tls_clienthello:badsum:tcp_md5:tcp_ts_up';
const DONE = (n) => ({ state: 'done', type: 'trace', host: 'aternos.org', proto: 'https', started: now - 5, finished: now, done: 1, total: 1,
  result: { ok: true, ms: 420, reason: null, code: 200 }, trace_total: n + 2,
  trace: ['nfqws2 started', 'packet: id=1 len=517', "desync profile 7 (noname) matches hostname='aternos.org'", ...Array.from({ length: n }, (_, i) => `LUA: ${i % 6 === 0 ? 'hostfakesplit: resolved pos 7' : LONG}`)] });

for (const n of [12, 120]) {
  for (const [w, hgt] of [[390, 844], [1366, 900]]) {
    for (const variant of ['z', 'k', 'a']) {
      test(`«Действия»: номера в своей колонке, строки переносятся — ${n} шт., ${variant}, ${w}px`, async ({ app, page }) => {
        await page.setViewportSize({ width: w, height: hgt });
        let sent = false;
        await app.mock((b) => {
          if (b.cmd === 'trace_start') { sent = true; return { ok: true }; }
          if (b.cmd === 'test_status') return sent ? DONE(n) : { state: 'idle' };
          return undefined;
        });
        await app.open('#/tests/trace', { variant });
        await page.locator('#t-host').fill('aternos.org');
        await page.getByRole('button', { name: 'Запустить трассировку' }).click();
        const ol = page.locator('main ol.trace-acts');
        await expect(ol.locator('li')).toHaveCount(n, { timeout: 15_000 });
        const m = await ol.evaluate((el) => {
          const panel = el.closest('.panel').getBoundingClientRect();
          const box = el.getBoundingClientRect();
          return [...el.children].map((li) => {
            const b = li.getBoundingClientRect();
            const before = getComputedStyle(li, '::before');
            const r = document.createRange();
            r.selectNodeContents(li);
            const t = r.getBoundingClientRect();
            return { left: b.left, right: b.right, tl: t.left, tr: t.right, olL: box.left, olR: box.right, pL: panel.left, pR: panel.right, align: before.textAlign,
              marker: getComputedStyle(li).listStyleType, num: before.content };
          });
        });
        const starts = new Set(m.map((x) => Math.round(x.tl)));
        for (const x of m) {
          expect(x.left, 'номер не левее списка').toBeGreaterThanOrEqual(x.olL - 0.5);
          expect(x.right, 'строка не шире списка').toBeLessThanOrEqual(x.olR + 0.5);
          expect(x.tr, 'текст не вылезает за блок').toBeLessThanOrEqual(x.pR + 0.5);
          expect(x.align).toBe('right');
          expect(x.marker, 'внешний маркер списка не рисуется').toBe('none');
          expect(x.num, 'номер стоит внутри строки').toContain('counter(act)');
          expect(x.tl - x.left, 'колонка номера помещает самый длинный номер').toBeGreaterThanOrEqual(String(n).length * 7);
        }
        expect(starts.size, `текст всех строк начинается с одной линии: ${[...starts]}`).toBe(1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      });
    }
  }
}
