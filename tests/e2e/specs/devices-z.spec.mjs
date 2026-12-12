import { test, expect } from '../fixtures.mjs';
import { auditLayout } from 'pw-lib/layout.mjs';
import { auditAlign } from 'pw-lib/design.mjs';

const SIZES = [[1697, 922], [1100, 800], [390, 844]];
const align = async (page) => (await auditAlign(page, { root: 'main' }))
  .filter((s) => !(s.startsWith('НЕ ПОСЕРЕДИНЕ') && /: (div|button)\.dg-k/.test(s))
    && !(s.startsWith('НЕ ПОСЕРЕДИНЕ') && /: (div\.scroll|table\.tbl)/.test(s)));
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function rows(page) {
  return page.evaluate(() => {
    const CTL = ':is(.chip, .btn, .input, .select, .dd-btn, .sw)';
    const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
    const mid = (r) => (r.top + r.bottom) / 2;
    const bad = [];
    for (const p of new Set([...document.querySelectorAll('main ' + CTL)].filter(vis).map((el) => el.parentElement))) {
      const lines = [];
      for (const k of [...p.children].filter((k) => k.matches(CTL) && !k.matches('.sw') && vis(k))) {
        const r = k.getBoundingClientRect(), c = mid(r);
        let ln = lines.find((l) => Math.abs(l.c - c) < 12);
        if (!ln) lines.push(ln = { c, items: [] });
        ln.items.push({ k, r });
      }
      for (const ln of lines) {
        if (ln.items.length < 2) continue;
        const t = ln.items.map((i) => i.r.top), hh = ln.items.map((i) => i.r.height);
        if (Math.max(...t) - Math.min(...t) > 0.5 || Math.max(...hh) - Math.min(...hh) > 0.5) bad.push('КОРОБКИ В РЯДУ: ' + ln.items.map((i) => `${i.k.className} «${(i.k.textContent || i.k.placeholder || '').trim().slice(0, 14)}» top ${i.r.top.toFixed(1)} h ${i.r.height.toFixed(1)}`).join(' / '));
      }
    }
    for (const tr of document.querySelectorAll('main table.dv-t tbody tr:not(.dv-grp)')) {
      const b = tr.querySelector('.dv-nm > b'), sw = tr.querySelector('.sw'), lamp = tr.querySelector('.ph-lamp'), x = tr.querySelector('td.c-act .btn');
      if (!b || !sw) continue;
      const rg = document.createRange(); rg.selectNodeContents(b);
      const t = mid(rg.getClientRects()[0]), name = b.textContent.slice(0, 20);
      if (Math.abs(t - mid(sw.getBoundingClientRect())) > 1) bad.push(`СТРОКА «${name}»: имя ${t.toFixed(1)}, переключатель ${mid(sw.getBoundingClientRect()).toFixed(1)}`);
      if (lamp && Math.abs(t - mid(lamp.getBoundingClientRect())) > 1) bad.push(`СТРОКА «${name}»: имя ${t.toFixed(1)}, лампа ${mid(lamp.getBoundingClientRect()).toFixed(1)}`);
      if (x && vis(x) && Math.abs(t - mid(x.getBoundingClientRect())) > 1) bad.push(`СТРОКА «${name}»: имя ${t.toFixed(1)}, «забыть» ${mid(x.getBoundingClientRect()).toFixed(1)}`);
      for (const td of tr.querySelectorAll('td.mono, td.mut')) {
        if (!vis(td)) continue;
        const r2 = document.createRange(); r2.selectNodeContents(td);
        const c = mid(r2.getClientRects()[0]);
        if (Math.abs(t - c) > 1) bad.push(`СТРОКА «${name}»: имя ${t.toFixed(1)}, ячейка «${td.textContent.slice(0, 12)}» ${c.toFixed(1)}`);
      }
    }
    const sc = document.querySelector('main .dv-box > .scroll');
    if (sc && sc.scrollHeight > sc.clientHeight + 1) {
      const th = sc.querySelector('thead').getBoundingClientRect().height;
      if (!sc.classList.contains('thd') || sc.style.getPropertyValue('--thead-h') !== Math.round(th) + 'px') bad.push(`ПОЛОСА ПРОКРУТКИ: не под шапкой (thd ${sc.classList.contains('thd')}, --thead-h ${sc.style.getPropertyValue('--thead-h')}, шапка ${th})`);
      const box = sc.closest('.zy-box').getBoundingClientRect();
      if (box.height > innerHeight) bad.push(`ТАБЛИЦА ВЫШЕ ЭКРАНА: ${box.height} > ${innerHeight}`);
    }
    return bad;
  });
}

const OFF = {
  broken: { fw: 'fw4', sw: true, hw: false, ours: false, n: 65, acct: true, luci: true, hw_off_by_us: null },
  hw: { fw: 'fw4', sw: true, hw: true, ours: false, n: 65, acct: true, luci: true, hw_off_by_us: null },
  rule: { fw: 'fw4', sw: true, hw: false, ours: true, since: 1765400000, n: 65, acct: true, luci: true, hw_off_by_us: null },
  restore: { fw: 'fw4', sw: false, hw: false, ours: false, n: 65, acct: true, luci: true, hw_off_by_us: { sw: true, hw: false, at: 1765400000 } },
  off: { fw: 'fw4', sw: false, hw: false, ours: false, n: 65, acct: true, luci: true, hw_off_by_us: null },
  noluci: { fw: 'fw4', sw: false, hw: false, ours: false, n: 65, acct: true, luci: false, hw_off_by_us: null },
};

const FAKE = Array.from({ length: 18 }, (_, i) => ({
  mac: '02:00:00:00:00:' + String(i + 10).padStart(2, '0'),
  name: i === 3 ? 'Очень длинное имя устройства в домашней сети для проверки переноса' : i % 5 === 4 ? '' : `Устройство ${i + 1}`,
  ip: i % 3 === 2 ? '' : `192.168.1.${100 + i}`, online: i % 3 !== 2, on: i % 6 !== 0, manual: i === 17,
}));
const withItems = (j) => ({ ...j, keenetic: false, items: j.items && j.items.length ? j.items : FAKE, active: j.keenetic ? true : j.active, ok: j.keenetic ? true : j.ok });

async function mock(page, patch, writes = []) {
  await page.route('**/api.php*', async (route) => {
    let b = {};
    try { b = JSON.parse(route.request().postData() || '{}'); } catch { b = {}; }
    if (/^(devices_set|offload_)/.test(b.cmd || '')) { writes.push(b); return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); }
    if (b.cmd === 'devices_get' && patch) {
      const r = await route.fetch();
      const j = await r.json();
      return route.fulfill({ response: r, json: patch(j) });
    }
    return route.continue();
  });
}

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

for (const mode of ['dark', 'light']) for (const [w, hgt] of SIZES) {
  test(`как у вас, ${mode}, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    await mock(page, null);
    await app.open('#/devices', { variant: 'z', mode });
    await expect(page.locator('main .dg-vd')).toHaveCount(1);
    const keen = await page.evaluate(() => !!document.querySelector('main .dv-wide') && !document.querySelector('main .dv-t') && !document.querySelector('main .dv-empty'));
    if (!keen) {
      await expect(page.locator('main .dg-k')).toHaveCount(4);
      const n = await page.evaluate(async () => (await api('devices_get')).items.length);
      await expect(page.locator('main table.dv-t tbody tr:not(.dv-grp)')).toHaveCount(n);
    }
    await expect(page.locator('#dv-off .dv-x p').first()).not.toBeEmpty();
    expect(await wide(page), 'страница не шире экрана').toBeLessThanOrEqual(0);
    expect(await auditLayout(page), 'раскладка').toEqual([]);
    expect(await align(page), 'ровность').toEqual([]);
    expect(await rows(page), 'ряды').toEqual([]);
  });
}

for (const [name, off] of Object.entries(OFF)) for (const [w, hgt] of SIZES) {
  test(`ускорение: ${name}, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    await mock(page, (j) => ({ ...withItems(j), offload: off }));
    await app.open('#/devices', { variant: 'z', mode: w === 1100 ? 'light' : 'dark' });
    const card = page.locator('#dv-off');
    await expect(card.locator('.dv-x p').first()).toContainText('Разгрузка потоков');
    const luci = card.locator('a.btn', { hasText: 'Открыть в LuCI' });
    await expect(luci).toHaveCount(off.luci ? 1 : 0);
    if (off.luci) expect(await luci.getAttribute('href')).toMatch(/^http:\/\/[^/]+\/cgi-bin\/luci\/admin\/network\/firewall$/);
    const acts = await card.locator('.dv-off-act button.btn').allTextContents();
    expect(acts.map((t) => t.trim())).toEqual({ broken: ['Ускорять после первых пакетов', 'Выключить разгрузку'], hw: ['Выключить разгрузку'], rule: ['Вернуть как было'], restore: ['Вернуть как было'], off: [], noluci: [] }[name]);
    if (name === 'broken') {
      await expect(page.locator('main .dg-vd.bad')).toHaveCount(1);
      await expect(page.locator('main .dg-vd .dg-acts .btn')).toHaveText('Ускорять после первых пакетов');
    }
    await page.locator('main button.dg-k.zc-f').click();
    await expect.poll(async () => Math.abs(await card.evaluate((c) => {
      const m = document.querySelector('main'), t = document.querySelector('header.top');
      const own = /(auto|scroll)/.test(getComputedStyle(m).overflowY) && m.scrollHeight > m.clientHeight;
      const sc = own ? m : document.scrollingElement;
      const top = own ? m.getBoundingClientRect().top : t && ['sticky', 'fixed'].includes(getComputedStyle(t).position) ? t.getBoundingClientRect().bottom : 0;
      const room = sc.scrollHeight - sc.clientHeight - sc.scrollTop;
      return room < 2 ? 0 : c.getBoundingClientRect().top - top - 16;
    }))).toBeLessThan(2);
    expect(await wide(page), 'страница не шире экрана').toBeLessThanOrEqual(0);
    expect(await auditLayout(page), 'раскладка').toEqual([]);
    expect(await align(page), 'ровность').toEqual([]);
    expect(await rows(page), 'ряды').toEqual([]);
  });
}

for (const [w, hgt] of SIZES) {
  test(`keenetic, нет устройств, выбор не действует, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    for (const [label, patch, sel] of [
      ['keenetic', (j) => ({ ...j, keenetic: true, offload: { fw: 'keenetic', sw: true, hw: false } }), 'main .dg-vd.info'],
      ['пусто', (j) => ({ ...j, keenetic: false, items: [] }), 'main .dv-empty'],
      ['не действует', (j) => ({ ...withItems(j), active: true, ok: false, running: true }), 'main .dg-vd.warn'],
      ['для всей сети', (j) => ({ ...withItems(j), items: FAKE.map((x) => ({ ...x, on: true })), active: false, offload: OFF.off }), 'main .dg-vd.ok'],
    ]) {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await page.goto('about:blank');
      await mock(page, patch);
      await app.open('#/devices', { variant: 'z', mode: 'dark' });
      await expect(page.locator(sel), label).toHaveCount(1);
      if (label === 'keenetic') await expect(page.locator('#dv-off a.btn')).toHaveCount(0);
      expect(await wide(page), label + ': не шире экрана').toBeLessThanOrEqual(0);
      expect(await auditLayout(page), label + ': раскладка').toEqual([]);
      expect(await align(page), label + ': ровность').toEqual([]);
      expect(await rows(page), label + ': ряды').toEqual([]);
    }
  });
}

for (const [w, hgt] of SIZES) {
  test(`переключить, найти, сохранить, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    const writes = [];
    await mock(page, withItems, writes);
    await app.open('#/devices', { variant: 'z', mode: 'dark' });
    const first = page.locator('main table.dv-t tbody tr:not(.dv-grp)').first();
    const mac = await first.getAttribute('data-mac');
    await first.locator('.sw').click();
    await expect(page.locator('main .savebar.dv-bar')).toBeVisible();
    await expect(page.locator('main .savebar.dv-bar > span')).toHaveText('Изменён выбор устройств: 1');
    await expect(page.locator(`main tr[data-mac="${mac}"] .dv-chg`)).toHaveCount(1);
    expect(await page.evaluate(() => document.activeElement?.closest('tr')?.dataset.mac)).toBe(mac);
    expect(await auditLayout(page), 'с плашкой: раскладка').toEqual([]);
    expect(await rows(page), 'с плашкой: ряды').toEqual([]);
    if (w >= 760) {
      await page.locator('main .ph-tools .input').fill(mac.slice(-5));
      await expect(page.locator('main table.dv-t tbody tr:not(.dv-grp)')).toHaveCount(1);
      await page.locator('main .ph-tools .input').fill('');
    }
    await page.locator('main .savebar.dv-bar .btn.primary').click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0].cmd).toBe('devices_set');
    expect(Object.keys(writes[0].list)).toContain(mac);
  });
}

test('стиль K не изменился', async ({ app, page }) => {
  await page.setViewportSize({ width: 1697, height: 922 });
  await mock(page, withItems);
  await app.open('#/devices', { variant: 'k', mode: 'dark' });
  await expect(page.locator('main table.devs')).toHaveCount(1);
  await expect(page.locator('main .dv-t, main .dv-wide')).toHaveCount(0);
});
