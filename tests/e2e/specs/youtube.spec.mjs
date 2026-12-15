import { test, expect } from '../fixtures.mjs';

const hs = (ok, ms = 120) => ok ? { ok: true, ms, reason: null } : { ok: false, ms: null, reason: 'нет ответа на приветствие TLS' };
const T = (host, ip, from, base, conf, tcp) => ({ host, ip, from, base: hs(base), conf: hs(conf), ...(tcp === undefined ? {} : { tcp }) });
const DONE = { state: 'done', type: 'youtube', started: 1794068000, finished: 1794068060, pick: true, recorded: { nodes: [] }, listed: [], foreign: null, manual: null };
const OWN = { index: 1, name: 'YouTube-узлы', skip: false };

async function open(app, page, yt, profiles = []) {
  await page.route('**/api.php*', async (route) => {
    let body = {};
    try { body = JSON.parse(route.request().postData() || '{}'); } catch { /* not JSON */ }
    if (body.cmd === 'yt_get') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(yt) });
    if (body.cmd === 'state') {
      const resp = await route.fetch();
      const json = await resp.json();
      json.profiles = [...profiles, ...(json.profiles || []).filter((p) => p.name !== 'YouTube-узлы')];
      return route.fulfill({ response: resp, json });
    }
    return route.continue();
  });
  await app.open('#/tests/youtube', { mode: 'dark' });
  await page.waitForTimeout(800);
  return page.locator('main');
}

test('YouTube: пропала связь — не советует туннель', async ({ app, page }) => {
  const main = await open(app, page, { ...DONE, verdict: 'offline', targets: YT_ALL_DOWN() });
  await expect(main).toContainText('Во время проверки пропала связь с интернетом');
  await expect(main.locator('.dg-k', { hasText: 'Настройка для YouTube' })).toContainText(/не подбиралась\s*пропала связь/);
  await expect(main).not.toContainText(/туннель|podkop|VPN/);
});

test('YouTube: профиль задан вручную в NFQWS_ARGS — ничего не включает сам', async ({ app, page }) => {
  const main = await open(app, page, { ...DONE, verdict: 'blocked', manual: 'NFQWS_ARGS', targets: [T('www.youtube.com', '203.0.113.1', 'fixed', false, false)], blocked: ['203.0.113.1'] }, [OWN]);
  await expect(main).toContainText('Профиль «YouTube-узлы» настроен вручную');
  await expect(main).toContainText('Он задан в NFQWS_ARGS');
  await expect(main.locator('.dg-k', { hasText: 'Настройка для YouTube' })).toContainText(/не подбирается\s*профиль настроен вручную/);
  for (const name of ['Включить для YouTube', 'Добавить адреса в список', 'Подобрать настройку', 'Убрать профиль']) {
    await expect(main.getByRole('button', { name })).toHaveCount(0);
  }
});

test('YouTube: профиль читает чужой список — называет его', async ({ app, page }) => {
  const main = await open(app, page, { ...DONE, verdict: 'blocked', manual: 'список my-yt.list', targets: [T('www.youtube.com', '203.0.113.1', 'fixed', false, false)], blocked: ['203.0.113.1'] }, [OWN]);
  await expect(main).toContainText('в NFQWS_ARGS_CUSTOM, но читает my-yt.list, а не youtube-nodes.list');
  await expect(main.getByRole('button', { name: 'Добавить адреса в список' })).toHaveCount(0);
});

test('YouTube: профиль без списка адресов — так и пишет', async ({ app, page }) => {
  const main = await open(app, page, { ...DONE, verdict: 'blocked', manual: 'список не задан', targets: [T('www.youtube.com', '203.0.113.1', 'fixed', false, false)], blocked: ['203.0.113.1'] }, [OWN]);
  await expect(main).toContainText('в NFQWS_ARGS_CUSTOM без списка адресов (--ipset)');
  await expect(main).not.toContainText('читает не задан');
});

test('YouTube: вручную, но конфиг справляется — обычный ответ без «Убрать профиль»', async ({ app, page }) => {
  const main = await open(app, page, { ...DONE, verdict: 'works', manual: 'NFQWS_ARGS', targets: [T('www.youtube.com', '203.0.113.1', 'fixed', false, true)] }, [OWN]);
  await expect(main).toContainText('YouTube открывается');
  await expect(main).not.toContainText('настроен вручную');
  await expect(main.getByRole('button', { name: 'Убрать профиль' })).toHaveCount(0);
});

test('YouTube: настройка профиля найдена, но профиля нет в состоянии — строка и кнопка говорят одно', async ({ app, page }) => {
  const best = { name: 'настройка профиля «YouTube-узлы»', steps: ['--lua-desync=multisplit:pos=1'], slow: false, current: true, ok: true, speed: { ok: true, kb: 950, ms: 500 } };
  const main = await open(app, page, { ...DONE, verdict: 'found', best, targets: [T('www.youtube.com', '203.0.113.1', 'fixed', false, false)], blocked: ['203.0.113.1'],
    profile: { tokens: ['--name=YouTube-узлы'], list: 'youtube-nodes.list', ips: ['203.0.113.1'] } });
  await expect(main.getByRole('button', { name: 'Включить для YouTube' })).toBeVisible();
  await expect(main).not.toContainText('менять её не нужно');
});

test('YouTube: недоступные постоянные адреса — без слов «из записи»', async ({ app, page }) => {
  const best = { name: 'multidisorder pos=midsld', steps: ['--lua-desync=multidisorder:pos=midsld'], slow: false, ok: true, speed: { ok: true, kb: 950, ms: 500 } };
  const main = await open(app, page, { ...DONE, verdict: 'found', best, unreach: ['203.0.113.3'],
    targets: [T('www.youtube.com', '203.0.113.1', 'fixed', false, false), T('i.ytimg.com', '203.0.113.3', 'fixed', false, false, false)], blocked: ['203.0.113.1'],
    profile: { tokens: ['--name=YouTube-узлы'], list: 'youtube-nodes.list', ips: ['203.0.113.1'] } });
  await expect(main).toContainText('Ещё 1 адрес недоступен даже по TCP');
  await expect(main).not.toContainText('из записи недоступны');
});

const WSS = { name: 'wssize + multidisorder pos=midsld', steps: ['--lua-desync=wssize:wsize=1:scale=1', '--payload=tls_client_hello', '--lua-desync=multidisorder:pos=midsld'], slow: true };
const PARTIAL = () => [T('www.youtube.com', '203.0.113.1', 'fixed', false, true), T('redirector.googlevideo.com', '203.0.113.2', 'fixed', false, false), T('rr1---sn-x.googlevideo.com', '203.0.113.4', 'record', false, false)];

test('YouTube: настройка открыла часть адресов, но не прошла повторную проверку — не «ни одна не помогла»', async ({ app, page }) => {
  const main = await open(app, page, { ...DONE, verdict: 'unstable', targets: PARTIAL(), blocked: ['203.0.113.2', '203.0.113.4'],
    speed: { conf: { ok: false, kb: 0, ms: null, reason: 'нет ответа на приветствие TLS', nohs: true } },
    results: [{ ...WSS, ok: true, opened: ['203.0.113.2'], all: false, ms: 300, speed: { ok: true, kb: 942, ms: 14200 } }],
    unstable: { name: WSS.name, opened: 1, total: 2, why: 'redirector.googlevideo.com (203.0.113.2) не ответил' } });
  await expect(main).toContainText('Часть адресов YouTube не открывается, и надёжной настройки нет');
  await expect(main.locator('.dg-k', { hasText: 'Настройка для YouTube' })).toContainText('wssize + multidisorder pos=midsld: 1 из 2, повторно — нет');
  await expect(main).toContainText('при подборе открыла 1 адрес из 2, а при повторной проверке redirector.googlevideo.com (203.0.113.2) не ответил');
  await expect(main.locator('.dg-k', { hasText: 'Страница YouTube' })).toContainText(/то отвечает, то нет\s*через ваш конфиг/);
  await expect(main).not.toContainText('не помогла');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  const over = await page.evaluate(() => [...document.querySelectorAll('main .dg-k, main .dg-k > *')].filter((el) => el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().right > innerWidth).length);
  expect(over).toBe(0);
});

test('YouTube: wssize не уложилась в 15 с — медленно, а не отказ', async ({ app, page }) => {
  const slowSpeed = { ok: false, kb: 870, ms: 15000, reason: 'за 15 с пришло только 870 КБ', slow: true };
  const best = { ...WSS, ok: true, opened: ['203.0.113.2', '203.0.113.4'], all: true, ms: 300, speed: slowSpeed, confirm_speed: slowSpeed };
  const main = await open(app, page, { ...DONE, verdict: 'found', best, targets: PARTIAL(), blocked: ['203.0.113.2', '203.0.113.4'], missed: [],
    results: [best], profile: { tokens: ['--name=YouTube-узлы'], list: 'youtube-nodes.list', ips: ['203.0.113.2', '203.0.113.4'] } });
  await expect(main).toContainText('YouTube откроется, но медленно');
  await expect(main.locator('.dg-k', { hasText: 'Страница YouTube' })).toContainText(/медленно\s*с этой настройкой: за 15 с пришло только 870 КБ/);
  await expect(main.locator('.zy-box', { hasText: 'Что пробовали' })).toContainText('wssize + multidisorder pos=midsld');
  await expect(main.getByRole('button', { name: 'Всё равно включить' })).toBeVisible();
});

function YT_ALL_DOWN() {
  return [T('www.youtube.com', '203.0.113.1', 'fixed', false, false, false), T('redirector.googlevideo.com', '203.0.113.2', 'fixed', false, false, false), T('i.ytimg.com', '203.0.113.3', 'fixed', false, false, false)];
}
