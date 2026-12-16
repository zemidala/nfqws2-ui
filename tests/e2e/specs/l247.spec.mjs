// NFQ-L247: «Устройства» on Keenetic says first what the page is for, as on OpenWrt — the how-to alone left the
// question «what is this page for?». Keenetic only (the stand); elsewhere the OpenWrt line is checked to stay.
import { test, expect } from '../fixtures.mjs';
import { auditLayout } from 'pw-lib/layout.mjs';
import { contrastReport } from 'pw-lib/contrast.mjs';
import { Z_ACCEPTED } from '../z-palette.mjs';

for (const [w, mode, variant] of [[1366, 'dark', 'z'], [390, 'light', 'z'], [1366, 'light', 'k'], [390, 'dark', 'k']]) {
  test(`L247: зачем страница «Устройства», ${variant}, ${w} px, ${mode}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: 900 });
    await app.open('#/devices', { variant, mode });
    // Z says it in the verdict under the title (mockup «Устройства» В): on Keenetic where the choice is made, elsewhere
    // who goes through nfqws2 now; K in a lead line above the panel
    const lead = page.locator(variant === 'z' ? 'main .dg-vd' : 'main p.dev-lead');
    await expect(lead).toBeVisible({ timeout: 20_000 });
    const keenetic = await page.locator('main h2', { hasText: 'Как выбрать устройства на Keenetic' }).count() > 0;
    await expect(lead).toContainText(variant !== 'z' ? /^Кто в домашней сети идёт через nfqws2/
      : keenetic ? 'Кто идёт через nfqws2, а кто напрямую' : /через nfqws2|для всей сети|не видит устройств/);
    await page.waitForTimeout(1000);   // blocks fade in: measured mid-way they look pale
    expect(await auditLayout(page), 'вёрстка').toEqual([]);
    expect(await contrastReport(page, { ignore: Z_ACCEPTED }), 'контраст').toEqual([]);
    // nothing on a fraction of a pixel: the line sits right above the panel
    const frac = await page.evaluate(() => [...document.querySelectorAll('main p.dev-lead, main section.panel, main .dg-vd, main section.zy-box')].map((e) => e.getBoundingClientRect())
      .filter((r) => Math.abs(r.top - Math.round(r.top)) > 0.02 || Math.abs(r.height - Math.round(r.height)) > 0.02).length);
    expect(frac).toBe(0);
  });
}
