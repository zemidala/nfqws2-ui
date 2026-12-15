// A redraw of the same address keeps the page where it was; another address starts from the top.
import { test, expect } from '../fixtures.mjs';

test('«Оформление»: смена темы не прокручивает страницу наверх', async ({ app, page }) => {
  await page.setViewportSize({ width: 1366, height: 500 });
  await app.open('#/settings/look');
  const themes = page.locator('main [role="radiogroup"][aria-label="Тема"]').getByRole('radio');
  await expect(themes.first()).toBeVisible();
  await themes.nth(1).scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 80));
  const was = await page.evaluate(() => Math.round(window.scrollY));
  expect(was).toBeGreaterThan(0);
  for (const i of [1, 2, 0]) {
    // a click during a view transition hits its picture: Playwright would scroll around to reach the radio
    await page.waitForFunction(() => !document.documentElement.matches(':active-view-transition'));
    await page.locator('main [role="radiogroup"][aria-label="Тема"]').getByRole('radio').nth(i).click();
    // a slow device is still rebuilding the page for a moment: the place comes back when it is done
    await expect.poll(() => page.evaluate(() => Math.round(window.scrollY)), { timeout: 10_000 }).toBe(was);
  }
});

test('другой адрес открывается сверху', async ({ app, page }) => {
  await page.setViewportSize({ width: 1366, height: 500 });
  await app.open('#/settings/look');
  await page.evaluate(() => window.scrollTo(0, 400));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await page.evaluate(() => { location.hash = '#/settings/basic'; });
  await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 10_000 }).toBeLessThan(2);
});
