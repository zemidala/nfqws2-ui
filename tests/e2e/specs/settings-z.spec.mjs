import { test, expect } from '../fixtures.mjs';
import { auditLayout } from 'pw-lib/layout.mjs';
import { auditAlign } from 'pw-lib/design.mjs';
import { contrastReport } from 'pw-lib/contrast.mjs';

const SIZES = [[1697, 922], [1366, 768], [1100, 800], [390, 844]];
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const KNOWN = [
  /: div\.dg-k/, /: div\.svc-cell/, /: section\.dg-vd\.now/, /ЗАКРЕПЛЕНО div\.st-save/, /ЦВЕТОВ ТЕКСТА/, /ЖИРНОЕ \d+ h\d/,
  /ПОВЕРХНОСТЬ НЕ ОТДЕЛЯЕТСЯ (div\.dg-k|section\.zy-box|section\.blk|section\.dg-vd|div\.st-save|td|table)/, /ФОН ПОЧТИ ЧЁРНЫЙ/,
  /СТРОКА ТАБЛИЦЫ.*td\.mono.*«[^»]*».*\/ td(\.mono)?\.c-hide/, /НЕ ПОСЕРЕДИНЕ \(в рамке\/на фоне\).*: td/, /ТЕКСТ НЕ ПО ЦЕНТРУ button\.st-opt/,
  /ЦИФРЫ БЕЗ tabular-nums b/, /АНИМАЦИЯ ПО КРУГУ/, /ЛЕВЫЙ КРАЙ ТЕКСТА.*div\.zf-form «--/,
];
async function audit(page) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity), null, { timeout: 5000 }).catch(() => {});
  const out = [...await auditLayout(page, { ignore: ['span.tk-', 'span.iss'] })];
  for (const x of await auditAlign(page, { root: 'main' })) out.push('align: ' + x);
  for (const x of await contrastReport(page, { root: 'main' })) out.push('contrast: ' + x);
  out.push(...await rowsEven(page));
  out.push(...await tablesFit(page));
  out.push(...await labelBaselines(page));
  return out.filter((s) => !KNOWN.some((re) => re.test(s)));
}

async function labelBaselines(page) {
  return page.evaluate(() => [...document.querySelectorAll('main .st-tabs a')].flatMap((a) => {
    const n = a.querySelector('.st-tab-n');
    if (!n) return [];
    const mk = () => Object.assign(document.createElement('i'), { style: 'display:inline-block;width:0;height:0;vertical-align:baseline' });
    const m1 = mk(), m2 = mk();
    a.insertBefore(m1, a.firstChild.nextSibling); n.append(m2);
    const d = m2.getBoundingClientRect().top - m1.getBoundingClientRect().top;
    m1.remove(); m2.remove();
    return Math.abs(d) > 0.5 ? [`ЧИСЛО НЕ НА ЛИНИИ ТЕКСТА «${a.textContent}»: ${d.toFixed(1)} px`] : [];
  }));
}

async function tablesFit(page) {
  return page.evaluate(() => [...document.querySelectorAll('main .scroll')].flatMap((sc) => {
    const t = sc.querySelector(':scope > table');
    if (!t || !sc.offsetParent) return [];
    const box = sc.closest('.zy-box, section') || sc;
    return t.scrollWidth > sc.clientWidth + 1 ? [`ТАБЛИЦА ШИРЕ КОРОБКИ ${t.scrollWidth} > ${sc.clientWidth}: «${(box.querySelector('h2')?.textContent || '').slice(0, 30)}»`] : [];
  }));
}

async function rowsEven(page) {
  return page.evaluate(() => {
    const bad = [];
    for (const tr of document.querySelectorAll('main .st-page tr.has-btn')) {
      const b = tr.querySelector('td.c-act .btn');
      const t = [...tr.querySelectorAll('td:not(.c-act)')].find((x) => x.textContent.trim());
      if (!b || !t) continue;
      const rg = document.createRange(); rg.selectNodeContents(t);
      const r = rg.getClientRects()[0], br = b.getBoundingClientRect();
      if (r && br.top < r.bottom && Math.abs((r.top + r.bottom) / 2 - (br.top + br.bottom) / 2) > 1.5) bad.push(`СТРОКА «${t.textContent.slice(0, 24)}»: текст ${((r.top + r.bottom) / 2).toFixed(1)}, кнопка ${((br.top + br.bottom) / 2).toFixed(1)}`);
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

for (const [w, hh] of SIZES) for (const mode of ['dark', 'light']) {
  test(`Параметры запуска, ${mode}, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hh });
    await app.open('#/settings/base', { variant: 'z', mode });
    await expect(page.locator('main .st-page h1')).toHaveText('Параметры запуска');
    await expect(page.locator('main .dg-vd.ok .dg-title')).toHaveText('Скрипты и блобы на месте');
    await expect(page.locator('main .zy-box .zy-h h2').first()).toContainText('Lua-скрипты');
    expect(await wide(page)).toBe(0);
    expect(await audit(page)).toEqual([]);

    const ta = page.locator('main .st-page textarea').first();
    const text = await ta.inputValue();
    const dir = text.match(/--lua-init=@(\S+)\/[^/\s]+\.lua/)[1];
    await ta.fill(text + `\n--lua-init=@${dir}/nope-test.lua`);
    await expect(page.locator('main .dg-vd.bad .dg-title')).toHaveText('Нет файла nope-test.lua');
    await expect(page.locator('main .st-save b')).toHaveText('Изменено: параметры запуска');
    expect(await audit(page)).toEqual([]);
    await page.locator('main .dg-vd .btn', { hasText: 'Убрать строку' }).click();
    await expect(page.locator('main .dg-vd.ok')).toHaveCount(1);
    await expect(page.locator('main .st-save')).toHaveCount(0);
  });
}

for (const [w, hh] of SIZES) for (const mode of ['dark', 'light']) {
  test(`Конфиг целиком, ${mode}, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hh });
    await app.open('#/settings/raw', { variant: 'z', mode });
    await expect(page.locator('main .st-page h1')).toHaveText('Конфиг целиком');
    await expect(page.locator('main .dg-vd')).toHaveCount(1);
    await expect(page.locator('main .st-raw .zy-box .zy-h h2.st-cfg-path')).toHaveCount(1);
    await expect(page.locator('main .st-ed-foot .btn', { hasText: 'Сохранить' })).toBeDisabled();
    if (w >= 1697) await expect(page.locator('main .st-ol-box .st-outline button').first()).toBeVisible();
    expect(await wide(page)).toBe(0);
    expect(await audit(page)).toEqual([]);

    if (w >= 1100) {
      await page.locator('main .st-tools .cfg-fs').click();
      await expect(page.locator('body > .cfg.full .cfg-tools')).toBeVisible();
      await expect(page.locator('body > .cfg.full .cfg-status .btn', { hasText: 'Сохранить' })).toHaveCount(1);
      await page.keyboard.press('Escape');
      await expect(page.locator('body > .cfg.full')).toHaveCount(0);
      await expect(page.locator('main .st-raw .st-tools .cfg-fs')).toBeVisible();
      await expect(page.locator('main .st-ed-foot .btn', { hasText: 'Сохранить' })).toHaveCount(1);
    }
    const ta = page.locator('main .st-page textarea').first();
    await ta.press('End');
    await ta.type(' ');
    await expect(page.locator('main .st-ed-foot .btn', { hasText: 'Сохранить' })).toBeEnabled();
  });
}

for (const [w, hh] of SIZES) for (const mode of ['dark', 'light']) {
  test(`Откат и копии, ${mode}, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hh });
    await app.open('#/settings/hist', { variant: 'z', mode });
    await expect(page.locator('main .st-page h1')).toHaveText('Откат и копии');
    await expect(page.locator('main .st-way')).toHaveCount(4);
    await expect(page.locator('main .st-tabs [role=tab][aria-selected=true]')).toContainText('Правки');
    const days = await page.locator('main .st-day td').allTextContents();
    expect(days.length).toBeGreaterThan(0);
    expect(new Set(days).size, 'каждый день — одной группой').toBe(days.length);
    expect(await wide(page)).toBe(0);
    expect(await audit(page)).toEqual([]);

    await page.locator('main .st-tabs [role=tab]', { hasText: 'Снимки' }).click();
    await expect(page).toHaveURL(/#\/settings\/backup$/);
    await expect(page.locator('main .zy-box .zy-h h2', { hasText: /^Снимки/ })).toHaveCount(1);
    expect(await audit(page)).toEqual([]);
    const more = page.locator('main .st-t tr.has-btn .menu > .btn').first();
    if (await more.count()) {
      await more.scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await more.click();
      await expect(page.locator('main .menu-list:not([hidden]) [role=menuitem]').first()).toHaveText('Скачать');
      await page.keyboard.press('Escape');
      await page.mouse.click(5, 5);
    }

    const nas = page.locator('main .zy-box', { has: page.locator('h2', { hasText: 'Копии на NAS' }) });
    await nas.locator('.zy-foot .btn', { hasText: /Изменить|Подключить NAS/ }).click();
    await expect(nas.locator('.st-nas input').first()).toBeVisible();
    expect(await audit(page)).toEqual([]);
  });
}

test('Откат и копии: старый адрес копий открывает снимки, меню без «Истории изменений»', async ({ app, page }) => {
  await app.open('#/settings/backup', { variant: 'z' });
  await expect(page.locator('main .st-tabs [role=tab][aria-selected=true]')).toContainText('Снимки');
  await expect(page.locator('.zn-row .nm', { hasText: 'История изменений' })).toHaveCount(0);
  await expect(page.locator('.zn-row.on .nm')).toHaveText('Откат и копии');
});

async function mockLog(page, { debug, keenetic }) {
  await page.route('**/api.php*', async (route) => {
    let b = {};
    try { b = JSON.parse(route.request().postData() || '{}'); } catch { b = {}; }
    if (b.cmd !== 'conf_get' && b.cmd !== 'log') return route.continue();
    const r = await route.fetch();
    const j = await r.json();
    if (b.cmd === 'conf_get' && debug) j.vars.LOG_LEVEL = '1';
    if (b.cmd === 'log') {
      j.syslog = keenetic ? null : debug ? Array.from({ length: 40 }, (_, i) => `Dec 13 10:${String(i).padStart(2, '0')}:01 router daemon.err nfqws2[812]: profile 7: tls_client_hello example.org -> multisplit, a rather long line to see how the log card wraps on a phone`) : j.syslog;
      if (debug) j.files = [{ name: 'nfqws2.log', size: 2516582, tail: Array.from({ length: 30 }, (_, i) => `packet ${i}: desync profile 3 example.com`).join('\n') }];
    }
    return route.fulfill({ response: r, json: j });
  });
}
test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

for (const [w, hh] of SIZES) for (const mode of ['dark', 'light']) {
  test(`Журнал, ${mode}, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hh });
    await app.open('#/log', { variant: 'z', mode });
    await expect(page.locator('main .st-page h1')).toHaveText('Журнал');
    await expect(page.locator('main .dg-vd')).toHaveCount(1);
    await expect(page.locator('main .dg-kpi .dg-k')).toHaveCount(4);
    await expect(page.locator('main .zy-box .zy-h h2', { hasText: 'Трафик в очередь nfqws2' })).toHaveCount(1);
    expect(await wide(page)).toBe(0);
    expect(await audit(page)).toEqual([]);
  });
  test(`Журнал с отладкой, ${mode}, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hh });
    await mockLog(page, { debug: true });
    await app.open('#/log', { variant: 'z', mode });
    await expect(page.locator('main .dg-vd.warn .dg-title')).toHaveText('Отладочный журнал включён');
    await expect(page.locator('main .dg-vd .btn', { hasText: 'Выключить' })).toHaveCount(1);
    await expect(page.locator('main pre.st-log')).toHaveCount(2);
    await page.locator('#log-filter').fill('10:05');
    await expect(page.locator('main pre.st-log').first().locator('.lg')).toHaveCount(1);
    expect(await wide(page)).toBe(0);
    expect(await audit(page)).toEqual([]);
  });
}

for (const [w, hh] of SIZES) for (const mode of ['dark', 'light']) {
  test(`Отчёт для помощи, ${mode}, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hh });
    await app.open('#/settings/report', { variant: 'z', mode });
    await expect(page.locator('main .st-page h1')).toHaveText('Отчёт для помощи');
    await expect(page.locator('main .dg-vd.info')).toHaveCount(1);
    await expect(page.locator('main .st-links a')).toHaveCount(2);
    expect(await wide(page)).toBe(0);
    expect(await audit(page)).toEqual([]);

    await page.locator('main .st-page [role=switch]').click();
    await page.locator('main .zf-foot .btn', { hasText: 'Собрать отчёт' }).click();
    await expect(page.locator('main .dg-vd.ok .dg-title')).toContainText('Отчёт готов', { timeout: 60000 });
    await expect(page.locator('main .pk-step')).toHaveCount(3);
    await expect(page.locator('main pre.st-rep')).toContainText('== Профили');
    expect(await wide(page)).toBe(0);
    expect(await audit(page)).toEqual([]);
  });
}

for (const [w, hh] of SIZES) for (const mode of ['dark', 'light']) {
  test(`Оформление, ${mode}, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hh });
    await app.open('#/settings/look', { variant: 'z', mode });
    await expect(page.locator('main .st-page h1')).toHaveText('Оформление');
    await expect(page.locator('main .st-looks input[name=look]:checked')).toHaveValue('z');
    await expect(page.locator('main .st-sw')).toHaveCount(5);
    expect(await wide(page)).toBe(0);
    expect(await audit(page)).toEqual([]);
    const anim = page.locator('main .st-sw', { hasText: 'Анимации' }).locator('[role=switch]');
    await expect(anim).toHaveAttribute('aria-checked', 'true');
    await anim.click();
    await expect(anim).toHaveAttribute('aria-checked', 'false');
    expect(await page.evaluate(() => getLook().noanim)).toBe(true);
    await anim.click();
  });
  test(`Оформление с закреплёнными, ${mode}, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hh });
    await app.open('#/settings/look', { variant: 'z', mode, pins: ['log', 'diag', 'raw'] });
    const box = page.locator('main .zy-box', { has: page.locator('h2', { hasText: 'Закреплённые в меню' }) });
    await expect(box.locator('tr')).toHaveCount(3);
    expect(await audit(page)).toEqual([]);
    await box.locator('tr').nth(1).locator('.btn[aria-label^="Выше"]').click();
    expect(await page.evaluate(() => menuPins())).toEqual(['diag', 'log', 'raw']);
  });
}

for (const [w, hh] of SIZES) for (const mode of ['dark', 'light']) for (const upd of [false, true]) {
  test(`О программе${upd ? ', вышла версия' : ''}, ${mode}, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hh });
    if (upd) await page.route('**/api.php*', async (route) => {
      let b = {};
      try { b = JSON.parse(route.request().postData() || '{}'); } catch { b = {}; }
      if (b.cmd !== 'state') return route.continue();
      const r = await route.fetch();
      const j = await r.json();
      if (j.ui) j.ui.update = { ...(j.ui.update || {}), available: true, latest: '9.9.0', can_update: true, checked: j.now };
      return route.fulfill({ response: r, json: j });
    });
    await app.open('#/settings/about', { variant: 'z', mode });
    await expect(page.locator('main .st-page h1')).toHaveText('О программе');
    await expect(page.locator('main .dg-kpi .dg-k')).toHaveCount(4);
    await expect(page.locator('main .st-links a')).toHaveCount(6);
    await expect(page.locator('main .st-brand svg.zd')).toHaveCount(1);
    if (upd) await expect(page.locator('main .dg-vd .btn', { hasText: 'Обновить до 9.9.0' })).toHaveCount(1);
    expect(await wide(page)).toBe(0);
    expect(await audit(page)).toEqual([]);
  });
}

for (const [w, hh] of SIZES) for (const mode of ['dark', 'light']) for (const variant of ['z', 'k']) {
  test(`Скрытые замечания, ${variant}, ${mode}, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hh });
    const msg = (n) => `Профиль #${n}: fake маскируется только через tcp_ts — это действует на устройствах с временными метками TCP. В Windows они по умолчанию выключены: там такой шаг не сработает, хотя подбор с роутера показывает, что сайт открывается. Включить в Windows — командная строка от имени администратора: netsh int…`;
    await page.route('**/api.php*', async (route) => {
      let b = {};
      try { b = JSON.parse(route.request().postData() || '{}'); } catch { b = {}; }
      if (b.cmd !== 'state') return route.continue();
      const r = await route.fetch();
      const j = await r.json();
      j.lint = { ...(j.lint || {}), hidden: { a1: msg(1), a3: msg(3), a5: msg(5) } };
      return route.fulfill({ response: r, json: j });
    });
    await app.open('#/settings/raw', { variant, mode });
    await page.locator('main button.chip', { hasText: /Скрыт/ }).first().click();
    const dlg = page.locator('.modal[aria-label="Скрытые замечания"]');
    await expect(dlg.locator('.hid-row')).toHaveCount(3);
    await expect(dlg.locator('.hid-t b').first()).toHaveText('Профиль #1');
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))));
    const gap = await dlg.evaluate((m) => {
      const mr = m.getBoundingClientRect(), h2 = m.querySelector('.modal-h h2').getBoundingClientRect();
      const p = m.querySelector('.modal-b > p').getBoundingClientRect(), b = m.querySelector('.hid-row .btn').getBoundingClientRect();
      return { textLeft: Math.round(p.left - h2.left), right: Math.round(mr.right - b.right) };
    });
    expect(gap.textLeft, 'текст на одной линии с заголовком окна').toBe(0);
    expect(gap.right, 'кнопка не у самого края').toBeGreaterThanOrEqual(12);
    const out = [...await auditLayout(page, { ignore: ['span.tk-', 'span.iss'] })];
    for (const x of await auditAlign(page, { root: '.modal' })) out.push('align: ' + x);
    for (const x of await contrastReport(page, { root: '.modal' })) out.push('contrast: ' + x);
    expect(out.filter((s) => !KNOWN.some((re) => re.test(s)))).toEqual([]);
  });
}

test('Журнал на Keenetic: системный журнал в прошивке', async ({ app, page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockLog(page, { keenetic: true });
  await app.open('#/log', { variant: 'z' });
  await expect(page.locator('main .dg-k').first()).toContainText('в прошивке');
  await expect(page.locator('main .zy-box').first()).toContainText('раздел «Диагностика»');
  expect(await audit(page)).toEqual([]);
});

test('стиль K не изменился', async ({ app, page }) => {
  await app.open('#/settings/basic');
  await expect(page.locator('main .st-page')).toHaveCount(0);
  await expect(page.locator('main #f-mode')).toHaveCount(1);
  await page.goto('about:blank');
  await app.open('#/settings/base');
  await expect(page.locator('main .st-page')).toHaveCount(0);
  await expect(page.locator('main .base-add')).toHaveCount(1);
  await page.goto('about:blank');
  await app.open('#/settings/raw');
  await expect(page.locator('main .st-page')).toHaveCount(0);
  await expect(page.locator('main .cfg .cfg-tools .btn', { hasText: 'Сохранить' })).toHaveCount(1);
  await expect(page.locator('main .cfg .outline')).toHaveCount(1);
  await page.goto('about:blank');
  await app.open('#/log');
  await expect(page.locator('main .st-page')).toHaveCount(0);
  await expect(page.locator('main .panel h2', { hasText: 'Трафик в очередь nfqws2' })).toHaveCount(1);
  for (const [hash, sel] of [['#/settings/look', 'main .panel fieldset.looks'], ['#/settings/about', 'main .about-brand'], ['#/settings/report', 'main #rep-hide'], ['#/settings/hist', 'main .panel']]) {
    await page.goto('about:blank');
    await app.open(hash);
    await expect(page.locator('main .st-page')).toHaveCount(0);
    await expect(page.locator(sel).first()).toBeVisible();
  }
});
