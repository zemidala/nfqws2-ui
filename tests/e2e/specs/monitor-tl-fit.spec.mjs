// «Мониторинг» → «Шкала времени»: the chart stays inside its box in K and Z at every width
import { test, expect } from '../fixtures.mjs';

for (const variant of ['k', 'z']) for (const width of [1697, 1366, 1100, 390]) {
  test(`шкала времени не выходит за край, ${variant}, ${width}px`, async ({ app }) => {
    await app.page.setViewportSize({ width, height: 922 });
    await app.open('#/tests/monitor', { variant });
    const b = app.page.getByRole('button', { name: 'Шкала времени' }).first();
    await b.waitFor({ timeout: 20000 });
    await b.click();
    await app.page.locator('.mtl').first().waitFor({ timeout: 20000 });
    await app.page.waitForTimeout(500);
    const r = await app.page.evaluate(() => {
      const t = document.querySelector('.mtl'), r0 = t.getBoundingClientRect();
      const over = [...t.querySelectorAll('*')].filter((e) => { const q = e.getBoundingClientRect(); return q.width && q.right > r0.right + 0.5; })
        .map((e) => `${e.tagName.toLowerCase()}.${[...e.classList].join('.')}`);
      const wide = [];
      for (let e = t; e && e !== document.body; e = e.parentElement) if (e.scrollWidth > e.clientWidth) wide.push(`${e.tagName.toLowerCase()}.${[...e.classList].join('.')}`);
      return { over: over.slice(0, 5), wide };
    });
    expect(r.over, 'за правым краем шкалы').toEqual([]);
    expect(r.wide, 'прокрутка вбок').toEqual([]);
  });
}
