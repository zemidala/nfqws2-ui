import { test, expect } from '../fixtures.mjs';

for (const variant of ['z', 'k', 'a', 'b', 'c']) {
  for (const hash of ['#/settings/basic', '#/settings/raw', '#/tests/community']) {
    test(`свёрнутое меню: всплывающий список поверх страницы — ${variant}, ${hash}`, async ({ app, page }) => {
      await page.setViewportSize({ width: 1366, height: 900 });
      await app.open(hash, { variant, layout: 'menu', navmini: true });
      const grp = page.locator('#side .mgrp').filter({ has: page.locator('.mlinks') });
      const n = await grp.count();
      expect(n, 'группы меню со списком').toBeGreaterThan(0);
      for (let i = 0; i < n; i++) {
        await grp.nth(i).locator('.nav-h').hover();
        const fly = grp.nth(i).locator('.mlinks');
        await expect(fly).toBeVisible();
        const covered = await fly.evaluate((el) => {
          const b = el.getBoundingClientRect();
          const out = [];
          for (let y = b.top + 4; y < Math.min(b.bottom, innerHeight) - 2; y += 6) {
            for (let x = b.left + 4; x < b.right - 2; x += 12) {
              const top = document.elementFromPoint(x, y);
              if (top && !el.contains(top)) out.push(`${Math.round(x)},${Math.round(y)} ${top.tagName}.${top.className}`);
            }
          }
          return out.slice(0, 5);
        });
        expect(covered, `поверх списка группы ${i + 1} что-то лежит`).toEqual([]);
      }
    });
  }
}
