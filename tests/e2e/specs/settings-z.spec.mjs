import { test, expect } from '../fixtures.mjs';
import { auditLayout } from 'pw-lib/layout.mjs';
import { auditAlign } from 'pw-lib/design.mjs';
import { contrastReport } from 'pw-lib/contrast.mjs';

const SIZES = [[1697, 922], [1100, 800], [390, 844]];
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const KNOWN = [
  /: div\.dg-k/, /: div\.svc-cell/, /: section\.dg-vd\.now/, /ЗАКРЕПЛЕНО div\.st-save/, /ЦВЕТОВ ТЕКСТА/, /ЖИРНОЕ \d+ h\d/,
  /ПОВЕРХНОСТЬ НЕ ОТДЕЛЯЕТСЯ (div\.dg-k|section\.zy-box|section\.blk|section\.dg-vd|div\.st-save|td|table)/, /ФОН ПОЧТИ ЧЁРНЫЙ/,
  /СТРОКА ТАБЛИЦЫ.*td\.mono.*«[^»]*».*\/ td(\.mono)?\.c-hide/, /НЕ ПОСЕРЕДИНЕ \(в рамке\/на фоне\).*: td/, /ТЕКСТ НЕ ПО ЦЕНТРУ button\.st-opt/,
  /ЦИФРЫ БЕЗ tabular-nums b/, /АНИМАЦИЯ ПО КРУГУ/,
];
async function audit(page) {
  const out = [...await auditLayout(page)];
  for (const x of await auditAlign(page, { root: 'main' })) out.push('align: ' + x);
  for (const x of await contrastReport(page, { root: 'main' })) out.push('contrast: ' + x);
  out.push(...await rowsEven(page));
  return out.filter((s) => !KNOWN.some((re) => re.test(s)));
}

async function rowsEven(page) {
  return page.evaluate(() => {
    const bad = [];
    for (const tr of document.querySelectorAll('main .st-page tr.has-btn')) {
      const b = tr.querySelector('td.c-act .btn');
      const t = tr.querySelector('td:not(.c-act)');
      if (!b || !t) continue;
      const rg = document.createRange(); rg.selectNodeContents(t);
      const r = rg.getClientRects()[0], br = b.getBoundingClientRect();
      if (r && Math.abs((r.top + r.bottom) / 2 - (br.top + br.bottom) / 2) > 1.5) bad.push(`СТРОКА «${t.textContent.slice(0, 24)}»: текст ${((r.top + r.bottom) / 2).toFixed(1)}, кнопка ${((br.top + br.bottom) / 2).toFixed(1)}`);
    }
    return bad;
  });
}

for (const [w, hh] of SIZES) for (const mode of ['dark', 'light']) {
  test(`Основное, ${mode}, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hh });
    await app.open('#/settings/basic', { variant: 'z', mode });
    await expect(page.locator('main .st-page h1')).toHaveText('Основное');
    await expect(page.locator('main .dg-vd')).toHaveCount(1);
    await expect(page.locator('main .dg-kpi .dg-k')).toHaveCount(4);
    await expect(page.locator('main .st-opt')).toHaveCount(3);
    await expect(page.locator('main .st-save')).toHaveCount(0);
    expect(await wide(page)).toBe(0);
    expect(await audit(page)).toEqual([]);

    await page.locator('main .st-opt:not(.on)').first().click();
    await expect(page.locator('main .st-save b')).toContainText('для каких сайтов обход');
    expect(await audit(page)).toEqual([]);
    await page.locator('main .st-save .btn', { hasText: 'Отменить' }).click();
    await expect(page.locator('main .st-save')).toHaveCount(0);
  });
}

test('Основное: стиль K не изменился', async ({ app, page }) => {
  await app.open('#/settings/basic');
  await expect(page.locator('main .st-page')).toHaveCount(0);
  await expect(page.locator('main #f-mode')).toHaveCount(1);
});
