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
  await app.open('#/tests/youtube', { variant: 'k', mode: 'dark' });
  await page.waitForTimeout(800);
  return page.locator('main');
}

test('YouTube: пропала связь — не советует туннель', async ({ app, page }) => {
  const main = await open(app, page, { ...DONE, verdict: 'offline', targets: YT_ALL_DOWN() });
  await expect(main).toContainText('Во время проверки пропала связь с интернетом');
  await expect(main).toContainText('не подбиралась: пропала связь');
  await expect(main).not.toContainText(/туннель|podkop|VPN/);
});

test('YouTube: профиль задан вручную в NFQWS_ARGS — ничего не включает сам', async ({ app, page }) => {
  const main = await open(app, page, { ...DONE, verdict: 'blocked', manual: 'NFQWS_ARGS', targets: [T('www.youtube.com', '203.0.113.1', 'fixed', false, false)], blocked: ['203.0.113.1'] }, [OWN]);
  await expect(main).toContainText('Профиль «YouTube-узлы» настроен вручную');
  await expect(main).toContainText('Он задан в NFQWS_ARGS');
  await expect(main).toContainText('не подбирается: профиль «YouTube-узлы» настроен вручную');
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

function YT_ALL_DOWN() {
  return [T('www.youtube.com', '203.0.113.1', 'fixed', false, false, false), T('redirector.googlevideo.com', '203.0.113.2', 'fixed', false, false, false), T('i.ytimg.com', '203.0.113.3', 'fixed', false, false, false)];
}
