import { test, expect } from '../fixtures.mjs';
import { auditLayout } from 'pw-lib/layout.mjs';
import { contrastReport } from 'pw-lib/contrast.mjs';

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

const doh = [{ name: 'Яндекс', ok: true }, { name: 'Google', ok: true }];
const CASES = {
  'rutracker.org': {
    dns: { host: 'rutracker.org', status: 'differs', system: ['103.31.4.10', '103.31.4.20'], ref: ['172.67.182.196', '104.21.32.39'], doh, doh_answered: 2, podkop: false, ips: ['103.31.4.10'], alt: [] },
    tcp: { results: [{ ip: '103.31.4.10', ok: true, ms: 113 }] },
    direct: { ok: false, kind: 'timeout', error: 'timeout', isp_page: false },
    sni: { by_name: true, foreign_name: { reached: true } },
    http: { ok: false, kind: 'timeout', code: 0 },
    via: { ok: true, code: 301, ms: 629, profile: 7, running: true },
    quic: { direct: { ok: false, reason: 'нет ответа' }, via: { ok: true, ms: 119 }, profile: 16, h3: true, running: true },
    verdict: { code: 'fixed', pick: false, profile: 7 },
  },
  'linkedin.com': {
    dns: { host: 'linkedin.com', status: 'ok', system: ['130.211.32.14'], ref: ['130.211.32.14'], doh, doh_answered: 2, podkop: false, ips: ['130.211.32.14'], alt: [] },
    tcp: { results: [{ ip: '130.211.32.14', ok: true, ms: 34 }] },
    direct: { ok: false, kind: 'timeout', error: 'timeout', isp_page: false },
    sni: { by_name: false, foreign_name: { reached: false } },
    http: { ok: false, kind: 'timeout', code: 0 },
    via: { ok: true, code: 200, ms: 202, profile: 7, running: true },
    quic: { direct: { ok: false, reason: 'нет ответа' }, via: { ok: false }, profile: null, h3: true, running: true },
    verdict: { code: 'fixed', pick: false, profile: 7 },
  },
  'youtube.com': {
    dns: { host: 'youtube.com', status: 'podkop', system: ['198.18.0.20'], ref: ['209.85.233.136', '209.85.233.91'], doh, doh_answered: 2, podkop: true, ips: ['209.85.233.136'], alt: [] },
    tcp: { results: [{ ip: '209.85.233.136', ok: true, ms: 39 }] },
    direct: { ok: false, kind: 'timeout', error: 'timeout', isp_page: false },
    sni: { by_name: true, foreign_name: { reached: true } },
    http: { ok: true, code: 301, redirect: 'https://youtube.com/' },
    via: { ok: true, code: 301, ms: 405, profile: null, running: true },
    verdict: { code: 'podkop_ok', pick: false, profile: null },
  },
  '203.0.113.5': {
    tcp: { results: [{ ip: '203.0.113.5', ok: true, ms: 41 }] },
    direct: { ok: false, kind: 'reset', error: 'reset', ip: '203.0.113.5', isp_page: false },
    http: { ok: false, kind: 'timeout', code: 0 },
    via: { ok: false, reason: 'соединение сброшено', profile: null, running: true },
    verdict: { code: 'tls_block', pick: false, profile: null },
  },
};
const mockCase = (app, host, hold) => app.mock(async (b) => {
  if (b.cmd !== 'diag') return undefined;
  if (hold && b.step === hold) await new Promise((r) => setTimeout(r, 60_000));
  return CASES[host][b.step];
});
const tiles = (page) => page.locator('main .dg-k');
const clean = async (page, tag) => {
  for (const mode of ['dark', 'light']) {
    await page.evaluate((m) => { document.documentElement.dataset.mode = m; }, mode);
    await page.waitForTimeout(150);
    expect(await auditLayout(page), `раскладка, ${tag}, ${mode}`).toEqual([]);
    expect(await contrastReport(page), `контраст, ${tag}, ${mode}`).toEqual([]);
  }
};

for (const [w, hgt] of [[390, 844], [1366, 900]]) {
  test(`Z, диагноз: заблокирован, nfqws2 справляется, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    await mockCase(app, 'rutracker.org');
    await app.open('#/diag?host=rutracker.org', { variant: 'z' });
    const vd = page.locator('main .dg-vd');
    await expect(vd).toHaveClass(/\bok\b/, { timeout: 30_000 });
    await expect(vd.locator('.dg-title')).toHaveText('Заблокирован, но nfqws2 справляется');
    await expect(vd.getByRole('link', { name: 'Профиль #7' })).toBeVisible();
    await expect(vd).not.toContainText('Подобрать для QUIC');
    await expect(tiles(page)).toHaveText([/Блокировкапо имени \(SNI\)с именем ya\.ru/, /Где рвётсяпри шифровании/, /Обычный HTTPSчерез профиль #7HTTP 301, 629 мс/, /QUIC \(HTTP\/3\)через профиль #16без обхода режут, 119 мс/]);
    const rows = page.locator('main .dg-steps:not(.dg-first) .dg-row');
    await expect(rows).toHaveCount(7);
    await expect(page.locator('main .dg-first')).toBeHidden();
    await expect(rows.nth(1).locator('.vl')).toHaveText('113 мс, адрес открыт');
    await expect(rows.nth(2)).toHaveClass(/open/);
    await expect(rows.nth(2).locator('.dg-more')).toHaveText('Не открывается: нет ответа при установке шифрования.');
    await rows.nth(0).locator('.dg-st').click();
    await expect(rows.nth(0).locator('.dg-more')).toContainText('У больших сетей ответы различаются');
    await expect(page.locator('main .dg-adv')).toContainText('Если на устройстве всё равно не открывается');
    await expect(page.locator('main form .btn.primary svg')).toHaveCount(0);
    await clean(page, 'rutracker');
    await page.screenshot({ path: test.info().outputPath(`zdiag-rt-${w}.png`), fullPage: true });
    await expect(page.locator('main .dg-hrow.on')).toContainText('rutracker.org');
  });

  test(`Z, диагноз: первый раз, история, сохранённый итог и «было», ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    await mockCase(app, 'rutracker.org');
    await app.open('#/diag', { variant: 'z' });
    const first = page.locator('main .dg-first');
    await expect(first).toBeVisible();
    await expect(first.locator('.dg-row')).toHaveCount(7);
    await expect(first.locator('.dg-row').nth(3)).toContainText('режут по имени сайта или по адресу');
    await expect(page.locator('main .dg-hist')).toHaveCount(0);
    await clean(page, 'первый раз');

    await page.fill('#d-host', 'rutracker.org');
    await page.locator('main form .btn.primary').click();
    await expect(page.locator('main .dg-vd.ok')).toBeVisible({ timeout: 30_000 });
    await expect(first).toBeHidden();
    await expect(page).toHaveURL(/#\/diag\?host=rutracker\.org&saved=1$/);
    const asked = [];
    page.on('request', (q) => { if (q.method() === 'POST' && q.url().includes('api.php') && /"cmd":"diag"/.test(q.postData() || '')) asked.push(q.postData()); });
    await page.reload();
    await expect(page.locator('main .dg-vd .dg-eye')).toContainText('проверено сегодня');
    await page.waitForTimeout(1000);
    expect(asked, 'перезагрузка не запускает диагноз заново').toEqual([]);
    await page.fill('#d-host', '');
    await expect(page).toHaveURL(/#\/diag$/);
    await page.reload();
    await expect(page.locator('#d-host')).toHaveValue('');
    await expect(page.locator('main .dg-vd')).toHaveCount(0);
    expect(asked, 'пустое поле после перезагрузки — без диагноза').toEqual([]);
    await expect(first).toBeHidden();
    const row = page.locator('main .dg-hrow');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('rutracker.org');
    await expect(row).toContainText('Заблокирован, но nfqws2 справляется');
    if (w > 760) {
      await expect(row.locator('.dg-mini .zlamp')).toHaveCount(4);
      const mid = (loc) => loc.evaluateAll((els) => els.map((e) => { const b = e.getBoundingClientRect(); return Math.round(b.left + b.width / 2); }));
      const cols = await mid(page.locator('main .dg-cols > span')), lamps = await mid(row.locator('.dg-mini .zlamp'));
      cols.forEach((x, i) => expect(Math.abs(x - lamps[i]), `колонка ${i + 1} над своей лампочкой`).toBeLessThanOrEqual(1));
    }
    await clean(page, 'история');

    await row.click();
    const vd = page.locator('main .dg-vd');
    await expect(vd.locator('.dg-eye')).toContainText(/Итог, проверено сегодня в \d\d:\d\d/);
    await expect(page.locator('main .dg-k').nth(2)).toContainText('через профиль #7');
    await expect(page.locator('main .dg-row').nth(2)).toHaveClass(/open/);
    await expect(page.locator('main .dg-adv')).toBeVisible();
    await clean(page, 'сохранённый итог');

    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await app.mock((b) => b.cmd !== 'diag' ? undefined : b.step === 'via' ? { ok: false, reason: 'нет ответа (тайм-аут)', profile: 7, running: true }
      : b.step === 'verdict' ? { code: 'sni_block', pick: true, profile: 7 } : CASES['rutracker.org'][b.step]);
    await vd.getByRole('button', { name: 'Ещё раз' }).click();
    await expect(vd.locator('.dg-title')).toHaveText('Блокировка по имени сайта (DPI)', { timeout: 30_000 });
    await expect(page.locator('main .dg-k').nth(2).locator('b')).toHaveText('не открывается');
    await expect(page.locator('main .dg-k').nth(2).locator('.was')).toHaveText('было: через профиль #7');
    await expect(page.locator('main .dg-k').nth(1).locator('.was')).toHaveCount(0);
    await clean(page, 'было');
  });

  test(`Z, диагноз: QUIC не отвечает и podkop, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    await mockCase(app, 'linkedin.com');
    await app.open('#/diag?host=linkedin.com', { variant: 'z' });
    const vd = page.locator('main .dg-vd');
    await expect(vd.getByRole('button', { name: 'Подобрать для QUIC' })).toBeVisible({ timeout: 30_000 });
    await expect(tiles(page).nth(0)).toContainText('не показательно');
    await expect(tiles(page).nth(3)).toHaveClass(/\bbad\b/);
    await expect(tiles(page).nth(3)).toContainText('QUIC-профиля для сайта нет');
    await expect(page.locator('main .dg-row').nth(6).locator('.vl')).toHaveText('не отвечает, профиля нет');
    await expect(page.locator('main .dg-adv')).toContainText('По QUIC (HTTP/3) сайт не отвечает');
    await clean(page, 'linkedin');

    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await mockCase(app, 'youtube.com');
    await app.open('#/diag?host=youtube.com', { variant: 'z' });
    await expect(vd.locator('.dg-title')).toHaveText('Сайт идёт через podkop и открывается', { timeout: 30_000 });
    await expect(vd).toHaveClass(/\binfo\b/);
    await expect(tiles(page).nth(2)).toContainText('через podkop');
    await expect(tiles(page).nth(3)).toContainText('не проверялся');
    await expect(page.locator('main .dg-row').nth(0).locator('.vl')).toHaveText('адрес podkop');
    await clean(page, 'youtube');
  });

  test(`Z, диагноз по IPv4-адресу: без DNS, SNI и QUIC, без подбора, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    const steps = [];
    await app.mock((b) => { if (b.cmd !== 'diag') return undefined; steps.push(b.step); return CASES['203.0.113.5'][b.step]; });
    await app.open('#/diag', { variant: 'z' });
    await expect(page.locator('#d-host')).toHaveAttribute('placeholder', 'rutracker.org или 1.2.3.4');
    await expect(page.locator('main p.sm', { hasText: 'Можно ввести и IPv4-адрес' })).toBeVisible();
    await page.fill('#d-host', '203.0.113.5:443');
    await page.locator('main form .btn.primary').click();
    const vd = page.locator('main .dg-vd');
    await expect(vd.locator('.dg-title')).toHaveText('Соединение рвётся при установке шифрования', { timeout: 30_000 });
    await expect(page.locator('#d-host')).toHaveValue('203.0.113.5');
    expect(steps).toEqual(['tcp', 'direct', 'http', 'via', 'verdict']);
    await expect(vd.locator('.dg-desc')).toContainText('Подбор стратегии по адресу пока не умеет');
    await expect(vd.getByRole('button', { name: 'Подобрать стратегию' })).toHaveCount(0);
    await expect(vd.getByRole('button', { name: 'Подобрать для QUIC' })).toHaveCount(0);
    const rows = page.locator('main .dg-steps:not(.dg-first) .dg-row');
    await expect(rows.nth(0).locator('.vl')).toHaveText('не нужно: адрес');
    await expect(rows.nth(3).locator('.vl')).toHaveText('не нужно: адрес');
    await expect(rows.nth(6).locator('.vl')).toHaveText('нужно имя сайта');
    await expect(tiles(page).nth(3)).toContainText('нужно имя сайта');
    await expect(page.locator('main .dg-hrow.on')).toContainText('203.0.113.5');
    await clean(page, 'адрес');
  });

  test(`Z, диагноз: идёт проверка, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    await mockCase(app, 'rutracker.org', 'sni');
    await app.open('#/diag?host=rutracker.org', { variant: 'z' });
    const vd = page.locator('main .dg-vd.now');
    await expect(vd).toContainText('Шаг 4 из 7', { timeout: 30_000 });
    await expect(vd.locator('.dg-title')).toHaveText('Проверяю rutracker.org');
    await expect(page.locator('main .dg-row').nth(3).locator('.spin')).toHaveCount(1);
    await expect(tiles(page).nth(1)).toContainText('при шифровании');
    await expect(tiles(page).nth(2)).toContainText('ждёт');
    await clean(page, 'идёт');
  });
}

test('K: диагноз остаётся прежним — плашка итога и строки шагов', async ({ app, page }) => {
  await mockCase(app, 'rutracker.org');
  await app.open('#/diag?host=rutracker.org', { variant: 'k' });
  await expect(page.locator('main .notice.ok')).toContainText('Заблокирован, но nfqws2 справляется', { timeout: 30_000 });
  await expect(page.locator('main .dstep')).toHaveCount(7);
  await expect(page.locator('main .dg-k, main .dg-vd')).toHaveCount(0);
  await expect(page.locator('main .diag-next')).toBeVisible();
});
