import { test, expect } from '../fixtures.mjs';
import { auditLayout } from 'pw-lib/layout.mjs';
import { auditAlign } from 'pw-lib/design.mjs';
import { contrastReport } from 'pw-lib/contrast.mjs';

const SIZES = [[1697, 922], [1100, 800], [390, 844]];
const NOW = Math.floor(Date.now() / 1000);
const ITEMS = [
  { asn: 24940, holder: 'HETZNER-AS Hetzner Online GmbH', list: 'ipset_as24940.list', auto: true, last: NOW - 3 * 3600, count: 94, error: null },
  { asn: 13335, holder: 'CLOUDFLARENET Cloudflare, Inc.', list: 'ipset_as13335.list', auto: false, last: NOW - 5 * 86400, count: 2626, error: null },
  { asn: 16509, holder: 'AMAZON-02 Amazon.com, Inc.', list: 'ipset_as16509.list', auto: true, last: NOW - 2 * 86400, count: 9857, error: 'RIPEstat не ответил за 20 секунд' },
];
const PFX = Array.from({ length: 12 }, (_, i) => `103.${21 + i}.244.0/22`);
const FULL = {
  24940: { asn: 24940, holder: 'HETZNER-AS Hetzner Online GmbH', count: 94, sample: PFX, v6: false, via: null, name: 'ipset_as24940.list', exists: false },
  13335: { asn: 13335, holder: 'CLOUDFLARENET Cloudflare, Inc.', count: 2626, sample: PFX, v6: false, via: null, name: 'ipset_as13335.list', exists: false },
  16509: { asn: 16509, holder: 'AMAZON-02 Amazon.com, Inc.', count: 9857, sample: PFX, v6: false, via: null, name: 'ipset_as16509.list', exists: false },
};
const ok = (body) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, ...body }) });
const nope = (error) => ({ status: 400, contentType: 'application/json', body: JSON.stringify({ ok: false, error }) });

async function mock(page, { items = [], delay = 0, failIp = false, writes = [] } = {}) {
  await page.route('**/api.php*', async (route) => {
    const b = JSON.parse(route.request().postData() || '{}');
    const wait = () => new Promise((r) => setTimeout(r, delay));
    if (b.cmd === 'asn_get') return route.fulfill(ok({ items }));
    if (b.cmd === 'asn_create' || b.cmd === 'asn_set') { writes.push(b); return route.fulfill(ok({ name: `ipset_as${b.asn}.list`, count: 1 })); }
    if (b.cmd === 'asn_lookup') {
      await wait();
      if (b.step === 'ip') return route.fulfill(failIp ? nope('Не удалось узнать адрес kinozal.tv: DNS роутера не ответил') : ok({ host: 'rutracker.org', ip: '103.31.4.10' }));
      if (b.step === 'net') return route.fulfill(ok({ asn: 13335, prefix: '103.31.4.0/24' }));
      const n = Number(String(b.q).replace(/\D/g, ''));
      return route.fulfill(ok(FULL[n] || { ...FULL[24940], asn: n, count: 0, sample: [] }));
    }
    return route.fallback();
  });
}

const align = async (page) => (await auditAlign(page, { root: 'main' }))
  .filter((s) => !(s.startsWith('НЕ ПОСЕРЕДИНЕ') && /: (div|button)\.dg-k|: div\.pk-step|: section\.dg-vd\.now|: div\.svc-cell|: (div\.scroll|table\.tbl)/.test(s)));

async function rows(page) {
  return page.evaluate(() => {
    const mid = (r) => (r.top + r.bottom) / 2;
    const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const bad = [];
    for (const tr of document.querySelectorAll('main table.as-t tbody tr')) {
      const a = tr.querySelector('.as-nm > a'), lamp = tr.querySelector('.ph-lamp');
      const rg = document.createRange(); rg.selectNodeContents(a);
      const t = mid(rg.getClientRects()[0]);
      if (Math.abs(t - mid(lamp.getBoundingClientRect())) > 1) bad.push(`СТРОКА ${a.textContent}: имя ${t.toFixed(1)}, лампа ${mid(lamp.getBoundingClientRect()).toFixed(1)}`);
      for (const x of tr.querySelectorAll('td.c-act .btn')) if (vis(x) && Math.abs(t - mid(x.getBoundingClientRect())) > 1) bad.push(`СТРОКА ${a.textContent}: имя ${t.toFixed(1)}, кнопка ${mid(x.getBoundingClientRect()).toFixed(1)}`);
      for (const td of tr.querySelectorAll('td.num, td.mut, td.c-prof')) {
        if (!vis(td)) continue;
        const r2 = document.createRange(); r2.selectNodeContents(td);
        const first = r2.getClientRects()[0];
        if (first && Math.abs(mid(first) - t) > 1.5) bad.push(`СТРОКА ${a.textContent}: ${td.className} ${mid(first).toFixed(1)} против ${t.toFixed(1)}`);
      }
    }
    const cells = [...document.querySelectorAll('main .pk-step')].map((e) => e.getBoundingClientRect());
    const byTop = {};
    cells.forEach((r) => (byTop[Math.round(r.top)] ||= []).push(Math.round(r.height)));
    for (const [top, hs] of Object.entries(byTop)) if (new Set(hs).size > 1) bad.push(`ЯЧЕЙКИ ЭТАПОВ на ${top}: высоты ${hs.join('/')}`);
    const btns = [...document.querySelectorAll('main .as-form > *')].map((e) => e.getBoundingClientRect());
    if (btns.length === 2 && (Math.abs(btns[0].top - btns[1].top) > 0.5 || Math.abs(btns[0].height - btns[1].height) > 0.5)) bad.push('ПОЛЕ И «НАЙТИ» разные коробки');
    return bad;
  });
}
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const [w, hh] of SIZES) for (const mode of ['dark', 'light']) {
  test(`пусто и списки, ${mode}, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hh });
    await mock(page, { items: [] });
    await app.open('#/asn', { variant: 'z', mode });
    await expect(page.locator('main .dg-vd.info .dg-title')).toHaveText('Списков по сетям пока нет');
    await expect(page.locator('main .dg-kpi')).toHaveCount(0);
    await expect(page.locator('main .as-find .chip')).toHaveCount(8);
    expect(await wide(page)).toBe(0);
    expect(await auditLayout(page)).toEqual([]);
    expect(await align(page)).toEqual([]);
    expect(await rows(page)).toEqual([]);

    await page.unrouteAll();
    await page.goto('about:blank');
    await mock(page, { items: ITEMS });
    await app.open('#/asn', { variant: 'z', mode });
    await expect(page.locator('main .dg-vd.warn .dg-title')).toContainText('ipset_as16509.list');
    await expect(page.locator('main .dg-kpi .dg-k')).toHaveCount(4);
    await expect(page.locator('main table.as-t tbody tr')).toHaveCount(3);
    await page.waitForTimeout(1200);
    expect(await wide(page)).toBe(0);
    expect(await auditLayout(page)).toEqual([]);
    expect(await align(page)).toEqual([]);
    expect(await rows(page)).toEqual([]);
    expect(await contrastReport(page)).toEqual([]);
  });

  test(`поиск по сайту по шагам, ${mode}, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hh });
    await mock(page, { delay: 1200 });
    await app.open('#/asn', { variant: 'z', mode });
    await page.locator('main .as-form .input').fill('rutracker.org');
    await page.locator('main .as-form .btn').click();
    await expect(page.locator('main .dg-vd.now .dg-eye')).toHaveText('Шаг 1 из 3');
    await expect(page.locator('main .as-form .btn')).toBeDisabled();
    await expect(page.locator('main .as-res .pk-step.now b')).toHaveText('узнаю');
    expect(await auditLayout(page)).toEqual([]);
    expect(await rows(page)).toEqual([]);
    await expect(page.locator('main .dg-vd.now .dg-eye')).toHaveText('Шаг 2 из 3');
    await expect(page.locator('main .as-res .pk-step.ok b').first()).toHaveText('103.31.4.10');
    await expect(page.locator('main .dg-vd.now .dg-eye')).toHaveText('Шаг 3 из 3');
    await expect(page.locator('main .as-res .pk-step.now span')).toContainText('RIPEstat, идёт');
    expect(await align(page)).toEqual([]);
    await expect(page.locator('main .as-res h2')).toHaveText('AS13335 · CLOUDFLARENET Cloudflare, Inc.');
    await expect(page.locator('main .as-res .pk-step.ok b')).toHaveText(['103.31.4.10', 'AS13335', '2626']);
    await expect(page.locator('main .dg-vd.now')).toHaveCount(0);
    await expect(page.locator('main .as-form .btn')).toBeEnabled();
    expect(await wide(page)).toBe(0);
    expect(await auditLayout(page)).toEqual([]);
    expect(await align(page)).toEqual([]);
    expect(await rows(page)).toEqual([]);
  });
}

for (const [w, hh] of SIZES) {
  test(`по номеру, большая сеть, ошибка, создать, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hh });
    const writes = [];
    await mock(page, { writes });
    await app.open('#/asn', { variant: 'z', mode: 'dark' });
    await page.locator('main .as-pre .chip', { hasText: 'Amazon AWS' }).click();
    await expect(page.locator('main .as-res .pk-step.warn b')).toHaveText('9857');
    await expect(page.locator('main .as-res .pk-step').first().locator('b')).toHaveText('не нужно');
    await expect(page.locator('main .as-res .as-x b')).toHaveText('Очень большая сеть.');
    expect(await auditLayout(page)).toEqual([]);
    expect(await align(page)).toEqual([]);
    expect(await rows(page)).toEqual([]);
    await page.locator('main .as-res .zy-foot .sw').click();
    await page.locator('main .as-res .zy-foot .btn').click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]).toMatchObject({ cmd: 'asn_create', asn: 16509, auto: false });

    await page.unrouteAll();
    await page.goto('about:blank');
    await mock(page, { failIp: true });
    await app.open('#/asn', { variant: 'z', mode: 'dark' });
    await page.locator('main .as-form .input').fill('kinozal.tv');
    await page.locator('main .as-form .btn').click();
    await expect(page.locator('main .as-res h2')).toHaveText('Сеть не найдена: kinozal.tv');
    await expect(page.locator('main .as-res .pk-step.bad b')).toHaveText('нет адреса');
    await expect(page.locator('main .as-res .pk-step.wait b')).toHaveText(['не дошло', 'не дошло']);
    expect(await auditLayout(page)).toEqual([]);
    expect(await align(page)).toEqual([]);
    expect(await rows(page)).toEqual([]);
  });
}

for (const [w, hh] of [[1697, 922], [390, 844]]) {
  test(`переключатель обновления в таблице, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hh });
    const writes = [];
    await mock(page, { items: ITEMS.map((x) => ({ ...x })), writes });
    await app.open('#/asn', { variant: 'z', mode: 'dark' });
    const sw = page.locator('main table.as-t tbody tr').nth(1).locator('.as-upd .sw').filter({ visible: true });
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    await sw.click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]).toMatchObject({ cmd: 'asn_set', asn: 13335, auto: true });
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    expect(await rows(page)).toEqual([]);
  });
}

test('стиль K не изменился', async ({ app, page }) => {
  await mock(page, { items: ITEMS });
  await app.open('#/asn', { variant: 'k', mode: 'dark' });
  await expect(page.locator('main h1')).toHaveText('Список по ASN');
  await expect(page.locator('main .pk-step, main .dg-vd')).toHaveCount(0);
  await expect(page.locator('main .panel h2', { hasText: 'Собранные списки' })).toHaveCount(1);
});
