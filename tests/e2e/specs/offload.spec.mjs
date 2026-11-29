import { test, expect, ssh } from '../fixtures.mjs';

const O = (x) => ({ fw: 'fw4', sw: false, hw: false, ours: false, since: null, n: 16, acct: true, hw_off_by_us: null, ...x });
const TITLE = 'Ускорение потоков отключает обход для устройств';
const STATES = {
  off: [O({}), ['Разгрузка потоков', 'выключена', 'Разгрузка потоков выключена — делать ничего не нужно.'], null],
  sw: [O({ sw: true }), ['программная, включена в межсетевом экране', 'не работает: соединения уходят в ускорение раньше', 'Самого роутера', 'первые 15 пакетов каждого соединения идут мимо ускорения'], 'Ускорять после первых пакетов'],
  ours: [O({ sw: true, ours: true, since: 1795984131 }), ['Обход и ускорение работают вместе.', 'работает: первые 15 пакетов каждого соединения идут через nfqws2', 'Правило интерфейса', 'стоит с '], 'Вернуть как было'],
  noacct: [O({ sw: true, ours: true, acct: false }), ['Обход работает, ускорения нет.', 'nf_conntrack_acct = 0'], 'Вернуть как было'],
  hw: [O({ sw: true, hw: true }), ['программная и аппаратная, включены в межсетевом экране', 'предлагает только выключить разгрузку'], 'Выключить разгрузку'],
  hwoff: [O({ hw_off_by_us: { sw: true, hw: true, at: 1795984144 } }), ['выключена интерфейсом', 'была программная и аппаратная', 'Включит программную и аппаратную разгрузку обратно.'], 'Вернуть как было'],
  fw3: [O({ fw: 'fw3', sw: true }), ['(firewall3)', 'Выключите разгрузку сами: LuCI'], null],
  oursNoOffload: [O({ ours: true }), ['стоит, но без разгрузки оно не нужно', 'правило интерфейса можно убрать'], 'Вернуть как было'],
  hwoffStale: [O({ sw: true, hw: true, hw_off_by_us: { sw: true, hw: true, at: 1795984144 } }), ['программная и аппаратная, включены в межсетевом экране'], 'Выключить разгрузку'],
  notOpenwrt: [{ fw: null }, ['проверяется только на OpenWrt', 'На этом роутере интерфейс разгрузку не проверяет.'], null],
};

const devices = (offload) => (b) => b.cmd === 'devices_get' ? { keenetic: false, new_on: true, items: [], active: false, ok: null, running: true, offload } : undefined;

for (const [name, [offload, texts, button]] of Object.entries(STATES)) {
  test(`блок «Ускорение потоков»: ${name}`, async ({ app, page }) => {
    await app.mock(devices(offload));
    await app.open('#/devices');
    const panel = page.locator('main .panel', { has: page.locator('h2', { hasText: 'Ускорение потоков' }) });
    await expect(panel).toBeVisible();
    for (const t of texts) await expect(panel).toContainText(t);
    if (['sw', 'hw', 'fw3', 'hwoffStale'].includes(name)) await expect(panel).toContainText(TITLE);
    const acts = panel.locator('.vc-act .btn');
    if (button) await expect(acts).toHaveText([button]);
    else await expect(acts).toHaveCount(0);
  });
}

test('блок на Keenetic: «пока не проверено»', async ({ app, page }) => {
  await app.mock((b) => b.cmd === 'devices_get' ? { keenetic: true, new_on: true, items: [], active: false, ok: null, running: true, offload: { fw: 'keenetic', sw: true, hw: true } } : undefined);
  await app.open('#/devices');
  const panel = page.locator('main .panel', { has: page.locator('h2', { hasText: 'Ускорение потоков' }) });
  await expect(panel).toContainText('программное и аппаратное (PPE) включены');
  await expect(panel).toContainText('На Keenetic пока не проверено.');
  await expect(panel.locator('.vc-act')).toHaveCount(0);
});

test('без данных о разгрузке блока нет', async ({ app, page }) => {
  await app.mock(devices(null));
  await app.open('#/devices');
  await expect(page.locator('main h2', { hasText: 'Ускорение потоков' })).toHaveCount(0);
});

test('кнопка спрашивает подтверждение и шлёт команду', async ({ app, page }) => {
  const sent = [];
  let on = false;
  await app.mock((b) => {
    if (b.cmd === 'offload_on') { sent.push(b.cmd); on = true; return { ok: true, offload: O({ sw: true, ours: true }) }; }
    return devices(O({ sw: true, ours: on }))(b);
  });
  await app.open('#/devices');
  const panel = () => page.locator('main .panel', { has: page.locator('h2', { hasText: 'Ускорение потоков' }) });
  await panel().locator('.btn', { hasText: 'Ускорять после первых пакетов' }).click();
  const dlg = page.locator('.modal');
  await expect(dlg).toContainText('Добавить правило в межсетевой экран?');
  await expect(dlg).toContainText('Первые 15 пакетов каждого соединения пойдут мимо ускорения');
  await dlg.locator('.btn', { hasText: 'Отмена' }).click();
  expect(sent).toEqual([]);
  await panel().locator('.btn', { hasText: 'Ускорять после первых пакетов' }).click();
  await page.locator('.modal .btn', { hasText: 'Ускорять после первых пакетов' }).click();
  await expect(panel()).toContainText('Обход и ускорение работают вместе.');
  expect(sent).toEqual(['offload_on']);
});

const withState = (page, patch) => page.route('**/api.php*', async (route) => {
  let body = {};
  try { body = JSON.parse(route.request().postData() || '{}'); } catch { body = {}; }
  if (body.cmd !== 'state') return route.continue();
  const res = await route.fetch();
  const j = await res.json();
  Object.assign(j.data || j, patch);
  return route.fulfill({ response: res, json: j });
});

for (const [hw, what] of [[false, 'Включена программная разгрузка'], [true, 'Включена программная и аппаратная разгрузка']]) {
  test(`пункт в «Проблемах»${hw ? ' (с аппаратной)' : ''}`, async ({ app, page }) => {
    await withState(page, { running: true, offload: O({ sw: true, hw }) });
    await app.open('#/', { variant: 'k' });
    const item = page.locator('.problem', { hasText: TITLE }).first();
    await expect(item).toContainText(what);
    await expect(item.locator('a.problem-link')).toHaveAttribute('href', '#/devices');
  });
}

for (const [name, patch] of [['разгрузка выключена', { running: true, offload: O({}) }], ['правило стоит', { running: true, offload: O({ sw: true, ours: true }) }], ['nfqws2 остановлен', { running: false, offload: O({ sw: true }) }]]) {
  test(`в «Проблемах» пункта нет: ${name}`, async ({ app, page }) => {
    await withState(page, patch);
    await app.open('#/', { variant: 'k' });
    await expect(page.locator('.problem', { hasText: 'Ускорение потоков' })).toHaveCount(0);
  });
}

const CONNS = (offload) => ({ running: false, ip: '192.168.1.50', secs: 60, started: 1793480000, finished: 1793480062, elapsed: 60, offload,
  flows: [{ proto: 'tcp', dst: '198.51.100.20', dport: 443, op: 30, ob: 4000, rp: 28, rb: 90000, stall: 0, n: 1, noans: 0, stalled: 0, first: 0, seen: true }] });
const connsMock = (offload) => (b) => b.cmd === 'conns_get' ? CONNS(offload) : b.cmd === 'conns_devices' ? { items: [{ ip: '192.168.1.50', name: 'phone', flows: 1 }] } : undefined;

test('плашка на «Соединениях устройства» при стоящем правиле — только про счётчики', async ({ app, page }) => {
  await app.mock(connsMock('ours'));
  await app.open('#/tests/conns');
  await expect(page.locator('.notice.info', { hasText: 'Включено ускорение потоков' })).toContainText('Обход для устройства при этом работает');
  await expect(page.locator('.notice', { hasText: TITLE })).toHaveCount(0);
});

test('плашка на «Соединениях устройства»', async ({ app, page }) => {
  await app.mock(connsMock('hw'));
  await app.open('#/tests/conns');
  const n = page.locator('.notice.bad', { hasText: TITLE });
  await expect(n).toContainText('Включена программная и аппаратная разгрузка потоков');
  await n.locator('.btn', { hasText: 'Открыть «Устройства»' }).click();
  await expect(page.locator('main h1')).toHaveText('Устройства');
});

test('на стенде: правило ставится и убирается, межсетевой экран как был', async ({ app, page, target }) => {
  const st = await app.page.request.post('api.php', { data: { cmd: 'devices_get' } }).catch(() => null);
  test.skip(!st, 'нет ответа');
  const d = await st.json();
  const o = (d.data || d).offload;
  test.skip(!o || o.fw !== 'fw4' || !o.sw || o.hw || o.ours, 'нужна программная разгрузка fw4 без нашего правила (стенд)');
  const before = ssh(target, 'cat /etc/config/firewall; nft list chain inet fw4 forward | grep -v "^\\s*$"');
  await app.open('#/devices');
  const panel = () => page.locator('main .panel', { has: page.locator('h2', { hasText: 'Ускорение потоков' }) });
  await panel().locator('.btn', { hasText: 'Ускорять после первых пакетов' }).click();
  await page.locator('.modal .btn', { hasText: 'Ускорять после первых пакетов' }).click();
  await expect(panel()).toContainText('Обход и ускорение работают вместе.', { timeout: 90_000 });
  expect(ssh(target, 'nft list chain inet fw4 forward')).toContain('nfqws2-ui: first packets go to nfqws2');
  await panel().locator('.btn', { hasText: 'Вернуть как было' }).click();
  await page.locator('.modal .btn', { hasText: 'Вернуть как было' }).click();
  await expect(panel()).toContainText(TITLE, { timeout: 90_000 });
  expect(ssh(target, 'cat /etc/config/firewall; nft list chain inet fw4 forward | grep -v "^\\s*$"')).toBe(before);
});
