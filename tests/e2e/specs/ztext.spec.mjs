// «Текст» профиля в стиле Z: раскраска параметров шагов (макет local/design/text-v1.html, вариант А) и подсказки
// у курсора (local/design/suggest-v1.html, вариант Б). Данные — снимок с роутера владельца; сохранение перехвачено.
import { test, expect } from '../fixtures.mjs';
import { readFileSync } from 'node:fs';
import { auditLayout } from 'pw-lib/layout.mjs';
import { contrastReport } from 'pw-lib/contrast.mjs';

const SNAP = JSON.parse(readFileSync(new URL('../../../local/design/visual/prof_api.json', import.meta.url), 'utf8'));
const SIZES = [[1697, 922], [1100, 800], [390, 844]];

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

async function mock(page) {
  await page.route('**/api.php*', async (route) => {
    let b = {};
    try { b = JSON.parse(route.request().postData() || '{}'); } catch { /* not JSON */ }
    if (b.cmd === 'state') {
      const r = await route.fetch();
      const st = await r.json();
      return route.fulfill({ response: r, body: JSON.stringify({ ...st, ...SNAP.state, ui: st.ui, version: st.version }) });
    }
    if (b.cmd === 'conf_get') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(SNAP.conf_get) });
    if (b.cmd === 'catalog') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(SNAP.catalog) });
    if (/^conf_save/.test(b.cmd || '')) return route.fulfill({ status: 200, contentType: 'application/json', body: '{"error":"не в проверке"}' });
    if (b.cmd === 'lint') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(SNAP.state.lint) });
    return route.continue();
  });
}

async function openText(app, page, variant, mode) {
  await mock(page);
  await app.open('#/settings/p18', { variant, mode });
  await page.locator('main .seg button', { hasText: 'Текст' }).click();
  await page.locator('main .ed-ta').waitFor();
  await page.evaluate(() => document.fonts.ready);
}

async function typeAtEnd(page, text) {
  const ta = page.locator('main .ed-ta');
  await ta.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type(text);
}

const popInfo = (page) => page.evaluate(async () => {
  const pop = document.querySelector('.ac-pop');
  if (!pop || pop.hidden) return null;
  await Promise.all(pop.getAnimations().map((a) => a.finished));
  const ta = document.querySelector('main .ed-ta');
  const pr = pop.getBoundingClientRect();
  const pos = ta.selectionStart; let st = pos; while (st > 0 && !/\s/.test(ta.value[st - 1])) st--;
  const cs = getComputedStyle(ta), tr = ta.getBoundingClientRect();
  const probe = document.createElement('span'); probe.textContent = 'x'.repeat(100); probe.style.cssText = `font:${cs.font};position:absolute;white-space:pre`; document.body.append(probe);
  const ch = probe.getBoundingClientRect().width / 100; probe.remove();
  const before = ta.value.slice(0, st).split('\n');
  const wordX = tr.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft) + before.at(-1).length * ch - ta.scrollLeft;
  const lineBottom = tr.top + parseFloat(cs.borderTopWidth) + parseFloat(cs.paddingTop) + before.length * parseFloat(cs.lineHeight) - ta.scrollTop;
  const n = pop.querySelector('.dd-o .ac-n b');
  const rg = document.createRange(); rg.selectNodeContents(n);
  const rows = [...pop.querySelectorAll('.dd-o')];
  return {
    names: rows.map((r) => r.textContent), act: pop.querySelector('.dd-o.act')?.textContent, doc: pop.querySelector('.ac-doc')?.textContent,
    dx: rg.getBoundingClientRect().left - wordX, gap: pr.top - lineBottom, above: pr.bottom <= lineBottom - parseFloat(cs.lineHeight),
    inView: pr.left >= 0 && pr.top >= 0 && pr.right <= innerWidth && pr.bottom <= innerHeight, frac: pr.left % 1 || pr.top % 1,
    heights: [...new Set(rows.map((r) => r.getBoundingClientRect().height))], roles: rows.map((r) => r.dataset.role || r.dataset.fam || ''),
  };
});

for (const mode of ['dark', 'light']) for (const [w, hgt] of SIZES) {
  test(`раскраска и подсказки, ${mode}, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    await openText(app, page, 'z', mode);
    const paint = await page.evaluate(() => {
      const hl = document.querySelector('main .ed-hl'), ta = document.querySelector('main .ed-ta');
      const key = hl.querySelector('.tk-key.kr-cut'), fn = hl.querySelector('.tk-fn.kf-fake, .tk-fn.kf-cut');
      return {
        same: hl.textContent.startsWith(ta.value), bg: getComputedStyle(hl).backgroundColor, page: getComputedStyle(document.body).backgroundColor,
        keyBg: key && getComputedStyle(key).backgroundColor, keyLine: key && getComputedStyle(key).boxShadow, fnLine: fn && getComputedStyle(fn).boxShadow,
        legend: [...document.querySelectorAll('main .tx-lg span')].map((s) => s.textContent),
      };
    });
    expect(paint.same, 'подсветка совпадает с текстом').toBe(true);
    expect(paint.bg, 'фон редактора — фон страницы').toBe(paint.page);
    expect(paint.keyBg, 'у ключа подложка цвета группы').not.toBe('rgba(0, 0, 0, 0)');
    expect(paint.keyLine, 'у ключа черта снизу').toContain('inset');
    expect(paint.fnLine, 'имя функции подчёркнуто').toContain('inset');
    expect(paint.legend).toHaveLength(4);
    expect((await auditLayout(page)).filter((s) => !/^ЗА КРАЕМ span\.tk-/.test(s)), 'раскладка (строки за правым краем поля обрезает само поле)').toEqual([]);
    expect((await contrastReport(page)).filter((s) => !/ed-ta|textarea/.test(s)), 'контраст').toEqual([]);

    await typeAtEnd(page, '--lua-desync=multisplit:se');
    if (w < 640) {
      expect(await popInfo(page), 'на телефоне списка у курсора нет').toBeNull();
      await expect(page.locator('main .suggest button')).toHaveText(['seqovl', 'seqovl_pattern']);
      const hs = await page.locator('main .suggest button').evaluateAll((bs) => [...new Set(bs.map((b) => b.getBoundingClientRect().height))]);
      expect(hs, 'кнопки строки подсказок одной высоты').toEqual([36]);
      await page.keyboard.press('Tab');
      await expect(page.locator('main .ed-ta')).toHaveValue(/multisplit:seqovl=$/);
      return;
    }
    let p = await popInfo(page);
    expect(p, 'список у курсора').not.toBeNull();
    expect(p.names).toEqual(['seqovl', 'seqovl_pattern']);
    expect(p.roles).toEqual(['cut', 'fake']);
    expect(Math.abs(p.dx), 'имена под набранным словом').toBeLessThanOrEqual(0.5);
    expect(p.above || (p.gap >= 0 && p.gap <= 6), 'список не закрывает строку курсора').toBe(true);
    expect(p.inView, 'список в окне').toBe(true);
    expect(p.frac, 'целые пиксели').toBe(0);
    expect(p.heights, 'строки одной высоты').toEqual([36]);
    expect(p.doc, 'пояснение к выбранному').toContain('seqovl=N');
    expect((await contrastReport(page)).filter((s) => /ac-|dd-o|kbd/.test(s)), 'контраст списка').toEqual([]);
    await page.keyboard.press('ArrowDown');
    p = await popInfo(page);
    expect(p.act).toBe('seqovl_pattern');
    expect(p.doc).toContain('seqovl_pattern');
    await page.keyboard.press('Enter');
    await expect(page.locator('main .ed-ta')).toHaveValue(/multisplit:seqovl_pattern=$/);
    p = await popInfo(page);
    expect(p, 'после «=» список блобов').not.toBeNull();
    expect(p.names).toContain('fake_default_tls');
    await page.keyboard.press('Escape');
    expect(await popInfo(page), 'Esc закрыл').toBeNull();
    await page.keyboard.type('f');
    expect(await popInfo(page), 'ввод открыл снова').not.toBeNull();
    await page.locator('.ac-pop .dd-o', { hasText: 'fake_default_tls' }).click();
    await expect(page.locator('main .ed-ta')).toHaveValue(/seqovl_pattern=fake_default_tls$/);
    await page.keyboard.press('Enter');
    await expect(page.locator('main .ed-ta')).toHaveValue(/fake_default_tls\n$/);
    await page.keyboard.type('--fi');
    p = await popInfo(page);
    expect(p.names.every((x) => x.startsWith('--fi'))).toBe(true);
    await page.locator('main h1').click();
    expect(await popInfo(page), 'ушёл из редактора — список закрыт').toBeNull();
  });
}

test('стиль K: строка подсказок под редактором, без списка у курсора', async ({ app, page }) => {
  await page.setViewportSize({ width: 1697, height: 922 });
  await openText(app, page, 'k', 'dark');
  await typeAtEnd(page, '--lua-desync=multisplit:se');
  expect(await popInfo(page)).toBeNull();
  await expect(page.locator('main .suggest')).toContainText('Подсказки:');
  await expect(page.locator('main .suggest button')).toHaveText(['--lua-desync=multisplit:seqovl=', '--lua-desync=multisplit:seqovl_pattern=']);
  await page.keyboard.press('Tab');
  await expect(page.locator('main .ed-ta')).toHaveValue(/multisplit:seqovl=$/);
  const bg = await page.evaluate(() => getComputedStyle(document.querySelector('main .tk-key')).backgroundColor);
  expect(bg, 'в K ключ без подложки').toBe('rgba(0, 0, 0, 0)');
});

for (const [hash, name] of [['#/settings/raw', 'Конфиг целиком'], ['#/settings/base', 'Параметры запуска']]) test(`${name}: список у курсора и раскраска`, async ({ app, page }) => {
  await page.setViewportSize({ width: 1697, height: 922 });
  await mock(page);
  await app.open(hash, { variant: 'z', mode: 'dark' });
  await page.locator('main .ed-ta').waitFor();
  await page.evaluate(() => document.fonts.ready);
  await typeAtEnd(page, '--lua-desync=fake:bl');
  const p = await popInfo(page);
  expect(p, 'список у курсора').not.toBeNull();
  expect(p.names).toContain('blob');
  expect(Math.abs(p.dx)).toBeLessThanOrEqual(0.5);
  expect(p.inView).toBe(true);
  expect(p.above || (p.gap >= 0 && p.gap <= 6)).toBe(true);
  await page.keyboard.press('Tab');
  await expect(page.locator('main .ed-ta')).toHaveValue(/fake:blob=\s*$/);
  const bg = await page.evaluate(() => [getComputedStyle(document.querySelector('main .ed-hl')).backgroundColor, getComputedStyle(document.body).backgroundColor]);
  expect(bg[0]).toBe(bg[1]);
});
