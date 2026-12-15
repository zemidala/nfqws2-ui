// DNS page: a real run is started and stopped on the device — the page never changes DNS settings, so it is safe
// anywhere. The page on mocked results is in zdns.
import { test, expect } from '../fixtures.mjs';

test('настоящая проверка: запуск и остановка на устройстве', async ({ app, page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1366, height: 900 });
  await app.open('#/tests/dns');
  const [q, x] = [await app.api('dns_get'), await app.api('dnsx_get')];
  test.skip(q.running || x.running, 'на устройстве уже идёт проверка DNS');
  const start = page.locator('main .zf-form .btn.primary');
  await start.click();
  const prog = page.locator('main .dg-vd.now');
  await expect(prog).toBeVisible({ timeout: 15_000 });
  await expect(start).toBeDisabled();
  // stop stops the quick part too: wait for its first public server, or the tiles have nothing to show (a race, not a bug)
  await expect.poll(async () => ((await app.api('dns_get')).servers || []).some((s) => s.kind === 'public'), { timeout: 30_000 }).toBe(true);
  // the verdict's own «Остановить» — the one in the top bar stops nfqws2
  await prog.getByRole('button', { name: 'Остановить' }).click();
  await expect.poll(async () => (await app.api('dns_get')).running || (await app.api('dnsx_get')).running, { timeout: 90_000 }).toBe(false);
  await expect(start).toBeEnabled({ timeout: 10_000 });
  await expect(page.locator('main .dg-kpi').first()).toBeVisible();
});
