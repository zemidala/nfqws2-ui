import { test, expect } from '../fixtures.mjs';
import { auditLayout } from 'pw-lib/layout.mjs';
import { contrastReport } from 'pw-lib/contrast.mjs';

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

const FRZ = 'соединение зависает на объёме (после ~16–20 КБ)';
const SF = ['--lua-desync=hostfakesplit:host=NAME:tcp_ts=-1000:tcp_md5:repeats=4'];
const NAMES = ['ya.ru', '300.ya.ru', 'hcaptcha.com', 'ad.adriver.ru', 'vk.com', 'gosuslugi.ru', 'ozon.ru', 'www.google.com'];
const net = ([label, host, asn, base, ms, found, fms, tried, works]) => {
  const n = { label, host, asn, ip: host, path: '/', no_tcp: false, stall: base === 'stall', freeze: ['frz', 'stall'].includes(base), found: null, tried: [],
    baseline: base === 'ok' ? { ok: true, code: 200, ms, reason: null } : { ok: false, code: 0, ms, reason: base === 'frz' ? FRZ : 'тайм-аут' } };
  if (tried) n.tried = NAMES.slice(0, tried).map((name, i) => ({ name, steps: SF.map((s) => s.replace('NAME', name)), ok: found && i === tried - 1 ? 3 : 0, tries: 3, ms: null }));
  if (found) {
    n.found = { name: found, steps: SF.map((s) => s.replace('NAME', found)), strategy: 'hostfakesplit ×4 tcp_ts,tcp_md5', ms: fms };
    n.in_conf = { profiles: works ? [7] : [], route: 7, why: '', join: null };
  }
  return n;
};
const ROUTER = [
  ['OVH', 'proof.ovh.net', 16276, 'ok', 352],
  ['Linode (Akamai)', 'speedtest.frankfurt.linode.com', 63949, 'stall', 7000, 'ya.ru', 382, 1, 1],
  ['Vultr', 'fra-de-ping.vultr.com', 20473, 'frz', 7001, 'ya.ru', 243, 1, 1],
  ['Cloudflare', 'speed.cloudflare.com', 13335, 'ok', 241],
  ['Hetzner', '91.98.156.82', 24940, 'frz', 388, 'ya.ru', 741, 1, 1],
  ['Contabo', '173.249.28.198', 51167, 'frz', 416, null, null, 8],
  ['Akamai', '23.222.76.4', 20940, 'frz', 1023, 'ya.ru', 2879, 1, 1],
  ['Melbicom', '109.122.201.147', 8849, 'frz', 302, 'ad.adriver.ru', 908, 4, 0],
  ['FranTech (BuyVM)', '107.189.29.143', 53667, 'frz', 339, null, null, 8],
].map(net);
const STAND = [
  ['OVH', 'proof.ovh.net', 16276, 'stall', 4003, null, null, 6],
  ['Linode (Akamai)', 'speedtest.frankfurt.linode.com', 63949, 'to', 4002],
  ['Vultr', 'fra-de-ping.vultr.com', 20473, 'frz', 7002],
  ['Cloudflare', 'speed.cloudflare.com', 13335, 'ok', 196],
  ['Hetzner', '91.98.156.82', 24940, 'frz', 444],
].map(net);
const ST = {
  idle: { type: 'freeze', state: 'idle' },
  router: { type: 'freeze', state: 'done', started: 1791547222, finished: 1791547777, nets: ROUTER },
  stand: { type: 'freeze', state: 'stopped', started: 1794336114, finished: 1794336322, nets: STAND },
  run: { type: 'freeze', state: 'running', phase: 'nets', done: 4, total: 20, current: 'Hetzner, 91.98.156.82', nets: STAND.slice(0, 4).map((n) => ({ ...n, tried: [] })) },
  none: { type: 'freeze', state: 'done', finished: 1791547777, nets: [{ label: '203.0.113.5:8443', host: '203.0.113.5', asn: null, own: true, pad: { ip: '203.0.113.5', port: 8443 },
    baseline: { ok: false, code: 0, ms: 0, reason: 'нет соединения' }, no_tcp: true, freeze: false, stall: false, found: null, tried: [] }, ...ROUTER.filter((n) => n.baseline.ok)] },
};

const clean = async (page, tag) => {
  for (const mode of ['dark', 'light']) {
    await page.evaluate((m) => { document.documentElement.dataset.mode = m; }, mode);
    await page.waitForTimeout(150);
    expect(await auditLayout(page), `раскладка, ${tag}, ${mode}`).toEqual([]);
    expect(await contrastReport(page), `контраст, ${tag}, ${mode}`).toEqual([]);
  }
};
const tiles = (page) => page.locator('main .dg-k');
const box = (page, title) => page.locator('main .zy-box', { has: page.locator('h2', { hasText: title }) });

for (const [w, hgt] of [[390, 844], [1366, 900]]) {
  test(`Z, обрыв на 16 КБ: итог по делу, остановлена, идёт, без обрыва, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    let st = ST.idle;
    await app.mock((b) => b.cmd === 'freeze_get' ? st : undefined);
    await app.open('#/tests/freeze', { variant: 'z' });
    const vd = page.locator('main .dg-vd');
    await expect(vd.locator('.dg-title')).toHaveText('Проба ещё не запускалась');
    await expect(page.locator('main .zf-form .btn', { hasText: 'Запустить пробу' })).toBeEnabled();
    await expect(page.locator('main .frz-row, main .notice')).toHaveCount(0);
    await clean(page, 'не запускалась');

    st = ST.router;
    await page.reload();
    await expect(vd.locator('.dg-title')).toHaveText('Обрыв есть в 7 сетях из 9');
    await expect(vd).toHaveClass(/\bwarn\b/);
    await expect(vd.locator('.dg-desc')).toHaveText('Для 5 из них имя нашлось — его можно применить для всей сети. В 4 сетях эта стратегия уже работает в вашем конфиге.');
    await expect(tiles(page)).toHaveText([/Обрыва нет2 сети/, /Уже работает4 сети/, /Нужно применить1 сетьMelbicom, имя ad\.adriver\.ru/, /Не снялось2 сетиContabo, FranTech \(BuyVM\): 8 имён/]);
    await expect(page.locator('main .zy-box h2')).toHaveText(['Нужно применить, 1', 'Обрыв не снялся, 2', 'Уже работает, 4', 'Обрыва не видно, 2']);
    const apply = box(page, 'Нужно применить');
    await expect(apply.locator('.zf-r')).toContainText('Melbicom');
    await expect(apply.locator('.zf-c code')).toHaveText('ad.adriver.ru');
    await expect(apply.getByRole('button', { name: 'Применить для сети' })).toBeVisible();
    const bad = box(page, 'Обрыв не снялся');
    await expect(bad.locator('.zf-r').first().locator('.zf-names code')).toHaveCount(8);
    await expect(bad.locator('.zf-bfoot')).toContainText('Опорные адреса самой компании-хостинга');
    await expect(box(page, 'Уже работает').locator('.zy-h span')).toContainText('обрыв снимает ya.ru, стратегия есть в профиле #7');
    await expect(box(page, 'Уже работает').locator('.zf-cl.ok')).toHaveCount(4);
    await expect(box(page, 'Уже работает').getByRole('button')).toHaveCount(0);
    await expect(box(page, 'Обрыва не видно').locator('.zf-cl').first()).toContainText('открылась, 352 мс');
    await clean(page, 'роутер');

    st = ST.stand;
    await page.reload();
    await expect(vd.locator('.dg-eye')).toHaveText('Итог, проба остановлена');
    await expect(vd).toHaveClass(/\bbad\b/);
    await expect(vd.locator('.dg-desc')).toHaveText('Ни одно имя обрыв не сняло.');
    await expect(box(page, 'Обрыв есть, имени нет').locator('.zy-h span')).toHaveText('до 2 сетей подбор не дошёл');
    await expect(box(page, 'Обрыв есть, имени нет').locator('.zf-bfoot p')).toHaveCount(2);
    await expect(box(page, 'Обрыва не видно').locator('.zf-cl').first()).toContainText('не проверить, тайм-аут');
    await expect(tiles(page).nth(3)).toContainText('до остальных не дошло');
    await clean(page, 'остановлена');

    st = ST.run;
    await page.reload();
    await expect(page.locator('main .dg-vd.now .dg-title')).toHaveText('Проверяю сети без обхода');
    await expect(page.locator('main .dg-vd.now .dg-eye')).toHaveText('Проверка сетей, 4 из 20');
    await expect(page.locator('main .dg-vd.now').getByRole('button', { name: 'Остановить' })).toBeVisible();
    await expect(page.locator('main .zf-form .btn', { hasText: 'Запустить пробу' })).toBeDisabled();
    await expect(box(page, 'Обрыв есть, имени нет').locator('.zy-h span')).toHaveText('имена подберутся после проверки всех сетей');
    await expect(page.locator('main .zf-bfoot')).toHaveCount(0);
    await clean(page, 'идёт');

    st = ST.none;
    await page.reload();
    await expect(vd.locator('.dg-title')).toHaveText('Обрыва на 16 КБ не видно');
    await expect(vd).toHaveClass(/\bok\b/);
    await expect(page.locator('main .zy-box h2')).toHaveText(['Нет соединения, 1', 'Обрыва не видно, 2']);
    await expect(box(page, 'Нет соединения').locator('.zf-c')).toContainText('нет соединения с адресом');
    await expect(tiles(page).first()).toContainText('и 1 без соединения');
    await expect(tiles(page).nth(3)).toContainText('нет');
    await clean(page, 'без обрыва');
  });
}

for (const [w, hgt] of [[1100, 900], [1366, 900], [1697, 922]]) {
  test(`Z, обрыв на 16 КБ: длинный список имён не сжимает столбец сети, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    const twice = (n) => ({ ...n, tried: [...n.tried, ...n.tried.map((t) => ({ ...t, steps: [...t.steps, '--lua-desync=multisplit'] }))] });
    const nets = [
      twice(net(['Selectel — Россия, для сравнения', 'speedtest.selectel.ru', 49505, 'stall', 4003, null, null, 8])),
      twice(net(['Linode (Akamai)', 'speedtest.frankfurt.linode.com', 63949, 'stall', 7000, null, null, 8])),
      ...ROUTER.filter((n) => ['Contabo', 'FranTech (BuyVM)'].includes(n.label)),
    ];
    await app.mock((b) => b.cmd === 'freeze_get' ? { type: 'freeze', state: 'done', finished: 1791547777, nets } : undefined);
    await app.open('#/tests/freeze', { variant: 'z' });
    const rows = box(page, 'Обрыв не снялся').locator('.zf-r');
    await expect(rows).toHaveCount(4);
    const geo = await rows.evaluateAll((rs) => rs.map((r) => ({ net: r.querySelector('.zf-net').getBoundingClientRect().width,
      base: r.querySelector('.zf-c').getBoundingClientRect().width, over: r.scrollWidth - r.clientWidth })));
    console.log(`геометрия ${w}: ${JSON.stringify(geo)}`);
    for (const g of geo) {
      expect.soft(g.net, 'столбец сети').toBeGreaterThanOrEqual(120);
      expect.soft(g.base, 'столбец итога').toBeGreaterThanOrEqual(150);
      expect.soft(g.over, 'строка за краем').toBeLessThanOrEqual(0);
    }
    expect.soft(new Set(geo.map((g) => Math.round(g.net))).size, 'столбец сети одной ширины во всех строках').toBe(1);
    for (let i = 0; i < 4; i++) await expect(rows.nth(i).locator('.zf-names code')).toHaveCount(8);
    await expect(tiles(page).nth(3)).toContainText(': 8 имён');
    await clean(page, `длинный список, ${w}`);
  });
}

test('K: обрыв на 16 КБ — прежний вид', async ({ app, page }) => {
  await app.mock((b) => b.cmd === 'freeze_get' ? ST.router : undefined);
  await app.open('#/tests/freeze', { variant: 'k' });
  await expect(page.locator('main .frz-row')).toHaveCount(ROUTER.length);
  await expect(page.locator('main .notice', { hasText: 'Обрыв есть' })).toBeVisible();
  await expect(page.locator('main .dg-vd, main .dg-k, main .zf-form')).toHaveCount(0);
});
