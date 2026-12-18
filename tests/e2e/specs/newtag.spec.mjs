import { test, expect } from '../fixtures.mjs';
import { auditContrast } from 'pw-lib/contrast.mjs';

function freshSeen(page) {
  return page.route('**/api.php*', async (route) => {
    let body = {};
    try { body = JSON.parse(route.request().postData() || '{}'); } catch { body = {}; }
    if (body.cmd === 'seen_mark') return route.fulfill({ json: { seen: { since: '1.0.0', open: [], told: '1.0.0' } } });
    if (body.cmd !== 'state') return route.continue().catch(() => {});
    try {
      const res = await route.fetch();
      const j = await res.json();
      const st = j.data || j;
      st.ui.seen = { since: '1.0.0', open: [], told: st.ui.version };
      await route.fulfill({ response: res, json: j });
    } catch {
      return undefined;
    }
  });
}

for (const [w, hgt] of [[390, 844], [1366, 900]]) {
  for (const variant of ['z', 'k', 'a', 'b', 'c']) {
    for (const mode of ['dark', 'light']) {
      test(`метка «новое»: ${variant} ${mode} ${w}px`, async ({ app, page }) => {
        await page.setViewportSize({ width: w, height: hgt });
        await freshSeen(page);
        // a page with a feature of the current release: older ones are not new any more (vage)
        await app.open('#/settings/backup', { variant, mode });
        const tags = page.locator('.tag.new:visible');
        const burger = page.locator('#burger:visible');
        if (!(await tags.count()) && (await burger.count())) await burger.click();
        await expect(tags.first()).toBeVisible();
        await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
        await page.waitForTimeout(300);
        const m = await tags.evaluateAll((list) => list.map((t) => {
          const b = t.getBoundingClientRect();
          const x = t.querySelector('.tag-t')?.getBoundingClientRect();
          const cs = getComputedStyle(t);
          return { h: b.height, w: b.width, top: b.top, dot: cs.fontSize === '0px', gap: x ? [x.top - b.top, b.bottom - x.bottom] : null, bg: cs.backgroundColor };
        }));
        for (const t of m) {
          expect(t.bg, 'залита').not.toBe('rgba(0, 0, 0, 0)');
          expect(Math.abs(t.top - Math.round(t.top)), `плашка на дробной координате ${t.top}`).toBeLessThan(0.02);
          if (t.dot) continue;
          expect(t.h, 'высота').toBe(18);
          expect(Math.abs(t.gap[0] - t.gap[1]), `текст не по центру ${t.gap}`).toBeLessThan(0.6);
        }
        const { items } = await auditContrast(page);
        const bad = items.filter((g) => !g.ok && /новое/.test(g.example || ''));
        expect(bad.map((g) => `Lc ${g.lc}/${g.need} ${g.txt} на ${g.bg}`), 'контраст метки').toEqual([]);
      });
    }
  }
}
