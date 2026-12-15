import { test, expect } from '../fixtures.mjs';

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

const now = Math.floor(Date.now() / 1000);
const LONG = 'hostfakesplit: send fake host=ozon.ru:midhost=host-2:seqovl=sniext+3:seqovl_pattern=tls_clienthello:badsum:tcp_md5:tcp_ts_up';
const DONE = (n) => ({ state: 'done', type: 'trace', host: 'aternos.org', proto: 'https', started: now - 5, finished: now, done: 1, total: 1,
  result: { ok: true, ms: 420, reason: null, code: 200 }, trace_total: n + 2,
  trace: ['nfqws2 started', 'packet: id=1 len=517', "desync profile 7 (noname) matches hostname='aternos.org'", ...Array.from({ length: n }, (_, i) => `LUA: ${i % 6 === 0 ? 'hostfakesplit: resolved pos 7' : LONG}`)] });

for (const n of [12, 120]) {
  for (const [w, hgt] of [[390, 844], [1366, 900]]) {
    test(`«Действия»: строки переносятся и не выходят за рамку — ${n} шт., ${w}px`, async ({ app, page }) => {
      await page.setViewportSize({ width: w, height: hgt });
      let sent = false;
      await app.mock((b) => {
        if (b.cmd === 'trace_start') { sent = true; return { ok: true }; }
        if (b.cmd === 'test_status') return sent ? DONE(n) : { state: 'idle' };
        return undefined;
      });
      await app.open('#/tests/trace');
      await page.locator('#t-host').fill('aternos.org');
      await page.getByRole('button', { name: 'Запустить трассировку' }).click();
      const rows = page.locator('main .zt-box .zt-a');
      await expect(rows.first()).toBeVisible({ timeout: 15_000 });
      const over = await page.evaluate(() => [...document.querySelectorAll('main .zt-box .zt-a')].flatMap((row) => {
        const box = row.closest('.zt-box').getBoundingClientRect();
        const r = row.getBoundingClientRect(), c = row.querySelector('code').getBoundingClientRect();
        return r.right > box.right + 0.5 || c.right > box.right + 0.5 || r.left < box.left - 0.5 ? [row.textContent.slice(0, 40)] : [];
      }));
      expect(over, 'строки действий в своей рамке').toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    });
  }
}
