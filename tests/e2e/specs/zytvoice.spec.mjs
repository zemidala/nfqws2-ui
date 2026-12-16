import { test, expect } from '../fixtures.mjs';
import { auditLayout } from 'pw-lib/layout.mjs';
import { contrastReport } from 'pw-lib/contrast.mjs';

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

const TLS = 'нет ответа на приветствие TLS';
const no = { ok: false, ms: null, reason: TLS };
const targets = [['www.youtube.com', '142.251.150.4'], ['redirector.googlevideo.com', '64.233.162.102'], ['i.ytimg.com', '142.251.149.6']]
  .map(([host, ip]) => ({ host, ip, from: 'fixed', base: no, conf: no, tcp: true }));
const ok = (name, steps, ms, kb = 936) => ({ name, steps: ['--payload=tls_client_hello', ...steps.map((s) => '--lua-desync=' + s)], slow: false, ok: true, ms: 150, reason: null, speed: { ok: true, kb, ms, reason: null } });
const bad = (name, steps) => ({ name, steps: ['--payload=tls_client_hello', ...steps.map((s) => '--lua-desync=' + s)], slow: false, ok: false, ms: null, reason: TLS });
const results = [ok('multidisorder pos=midsld', ['multidisorder:pos=midsld'], 937), bad('multisplit pos=1,midsld', ['multisplit:pos=1,midsld']), bad('multisplit pos=2', ['multisplit:pos=2']),
  ok('multidisorder pos=1,midsld', ['multidisorder:pos=1,midsld'], 777), bad('multisplit с seqovl', ['multisplit:pos=1:seqovl=1:seqovl_pattern=tls_clienthello']),
  ok('fake tcp_md5 + multisplit', ['fake:blob=tls_clienthello:tcp_md5', 'multisplit:pos=1,midsld'], 730)];
const ytBase = { type: 'youtube', state: 'done', started: 1796319835, finished: 1796319891, foreign: null, stale: [], unreach: [], harm: false, recorded: { nodes: [], recorded: null, device: null }, listed: [], manual: null, targets };
const YT = {
  blocked: { ...ytBase, pick: false, results: [], blocked: targets.map((t) => t.ip), verdict: 'blocked' },
  found: { ...ytBase, pick: true, results, blocked: targets.map((t) => t.ip), verdict: 'found',
    best: { ...results[0], confirm_speed: { ok: true, kb: 936, ms: 983, reason: null } },
    profile: { tokens: ['--name=YouTube-узлы', '--filter-tcp=443', '--ipset=/opt/etc/nfqws2/lists/youtube-nodes.list', '--payload=tls_client_hello', '--lua-desync=multidisorder:pos=midsld'], list: '/opt/etc/nfqws2/lists/youtube-nodes.list', ips: targets.map((t) => t.ip) } },
  run: { ...ytBase, state: 'running', pick: true, phase: 'pick', done: 3, total: 6, current: 'multisplit pos=2', results: results.slice(0, 2), verdict: null },
  tunnel: { type: 'youtube', state: 'done', results: [], pick: true, foreign: null, verdict: 'tunnel', recorded: { nodes: [] }, listed: [], manual: null },
};
const ports = (p443) => Object.fromEntries([443, 2053, 2083, 2087, 2096, 8443].map((p) => [p, p === 443 ? p443 : { base: true, covered: false, conf: true }]));
const vBase = { type: 'voice', state: 'done', results: [], server: '104.29.136.182:19296', default_server: '104.29.136.182:19296',
  baseline: { sent: 160, got: 12, kb: 1, ms: 52, secs: 8, ok: false, reason: 'замер через 0,6 с, после 12 ответов', froze_ms: 599 },
  config: { sent: 160, got: 159, kb: 16, ms: 88, secs: 8, ok: true, reason: null }, udp_need: false, harm: false };
const tcpTried = [{ name: 'multisplit pos=1,midsld', ok: false }, { name: 'multisplit pos=2', ok: false }, { name: 'multidisorder pos=1,midsld', ok: false },
  { name: 'multisplit с seqovl', steps: ['--lua-desync=multisplit:pos=1:seqovl=1:seqovl_pattern=tls_clienthello'], ok: true }];
const VC = {
  tcp: { ...vBase, tcp: { ip: '162.159.128.235', ports: ports({ base: false, covered: true, conf: false }), closed: [443] }, tcp_need: true, verdict: 'tcp_blocked' },
  found: { ...vBase, pick: true, tcp: { ip: '162.159.128.235', ports: ports({ base: false, covered: true, conf: false }), closed: [443], results: tcpTried, best: { name: 'multisplit с seqovl', steps: tcpTried[3].steps } }, tcp_need: true, verdict: 'found' },
  works: { ...vBase, config: { ...vBase.config, got: 160 }, tcp: { ip: '103.31.4.10', ports: ports({ base: false, covered: true, conf: true }), closed: [] }, tcp_need: false, verdict: 'works' },
  run: { ...vBase, state: 'running', phase: 'config', done: 2, total: 5, current: 'голос через ваш конфиг', config: null, tcp: null, verdict: null },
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

for (const [w, hgt] of [[390, 844], [1366, 900]]) {
  test(`Z, YouTube: не открывается, подбор, нашлась, туннель, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    let st = YT.blocked;
    await app.mock((b) => b.cmd === 'yt_get' ? st : undefined);
    await app.open('#/tests/youtube', { variant: 'z' });
    const vd = page.locator('main .dg-vd');
    await expect(vd.locator('.dg-title')).toHaveText('YouTube сейчас не открывается');
    await expect(vd).toHaveClass(/\bbad\b/);
    await expect(vd.getByRole('button', { name: 'Подобрать настройку' })).toBeVisible();
    await expect(tiles(page)).toHaveText([/Без обхода0 из 3 адресов/, /Через ваш конфиг0 из 3 адресов/, /не подбиралась/, /не проверялась/]);
    const rows = page.locator('main .zy-a:not(.h)');
    await expect(rows).toHaveCount(3);
    await expect(rows.first()).toContainText('www.youtube.com');
    await expect(rows.first()).toContainText('142.251.150.4');
    await expect(rows.first().locator('.zy-c.bad')).toHaveCount(2);
    await expect(page.locator('main .zy-foot')).toContainText('запишите соединения устройства');
    await expect(page.locator('main .zy-tried')).toHaveCount(0);
    await clean(page, 'не открывается');

    st = YT.found;
    await page.reload();
    await expect(vd.locator('.dg-title')).toHaveText('YouTube сейчас не открывается');
    await expect(vd).toHaveClass(/\bwarn\b/);
    await expect(vd.locator('.dg-note')).toContainText('Добавится профиль «YouTube-узлы» первым');
    await expect(vd.getByRole('button', { name: 'Включить для YouTube' })).toBeVisible();
    await expect(tiles(page).nth(2)).toContainText('multidisorder pos=midsld');
    await expect(tiles(page).nth(2)).toContainText('подошли 3 из 6');
    await expect(tiles(page).nth(3)).toContainText('936 КБ за 0,98 с');
    const tried = page.locator('main .zy-t');
    await expect(tried).toHaveCount(6);
    await expect(tried.first()).toHaveClass(/best/);
    await expect(tried.first().locator('.zy-v')).toHaveText('0,94 с, 936 КБ');
    await expect(tried.nth(1).locator('.zy-v.bad')).toHaveText(TLS);
    const widths = await tried.locator('.zy-bar > i').evaluateAll((els) => els.map((e) => e.style.width));
    expect(widths).toEqual(['100%', '83%', '78%']);
    await clean(page, 'нашлась');

    st = YT.run;
    await page.reload();
    await expect(page.locator('main .dg-vd.now .dg-title')).toHaveText('Подбираю настройку для YouTube');
    await expect(page.locator('main .dg-vd.now .dg-eye')).toContainText('Подбор, 3 из 6');
    await expect(tiles(page).nth(2)).toContainText('пробую 3 из 6');
    await expect(tiles(page).nth(3)).toContainText('с первой подошедшей');
    await clean(page, 'подбор');

    st = YT.tunnel;
    await page.reload();
    await expect(vd.locator('.dg-title')).toHaveText('YouTube идёт через туннель');
    await expect(vd).toHaveClass(/\binfo\b/);
    await expect(page.locator('main .zy-c.skip').first()).toHaveText('через туннель');
    await expect(page.locator('main .zy-foot')).toHaveCount(0);
    await clean(page, 'туннель');
  });

  test(`Z, голос Discord: закрыт TCP, нашлась, работает, проверка, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    let st = VC.tcp;
    await app.mock((b) => b.cmd === 'voice_get' ? st : undefined);
    await app.open('#/tests/voice', { variant: 'z' });
    const vd = page.locator('main .dg-vd');
    await expect(vd.locator('.dg-title')).toHaveText('Закрыто подключение к голосовому серверу');
    await expect(vd).toHaveClass(/\bbad\b/);
    await expect(tiles(page)).toHaveText([/замирает через 0,6 спосле 12 ответов из 160/, /проходит 8 с159 ответов из 160/, /443 закрыт/, /не подбиралась/]);
    const rowsV = page.locator('main .zv-row');
    await expect(rowsV).toHaveCount(2);
    await expect(rowsV.first().locator('em')).toHaveText('дальше тишина');
    expect(await rowsV.first().locator('.zv-track > i').evaluate((e) => e.style.width)).toBe('7.5%');
    expect(await rowsV.nth(1).locator('.zv-track > i').evaluate((e) => e.style.width)).toBe('100%');
    await expect(page.locator('main .zv-axis > div > span')).toHaveText(['0', '2', '4', '6', '8 с']);
    const cells = page.locator('main .zv-pc');
    await expect(cells).toHaveCount(6);
    await expect(cells.first()).toHaveClass(/\bbad\b/);
    await expect(page.locator('main details.own-st')).toHaveCount(2);
    await clean(page, 'закрыт TCP');

    st = VC.found;
    await page.reload();
    await expect(vd.locator('.dg-title')).toHaveText('Нашлась настройка для подключения');
    await expect(vd.getByRole('button', { name: 'Включить для голоса Discord' })).toBeVisible();
    await expect(tiles(page).nth(3)).toContainText('Настройка для TCP 443');
    await expect(tiles(page).nth(3)).toContainText('multisplit с seqovl');
    await expect(tiles(page).nth(3)).toContainText('подошла 4-я из 4');
    await expect(page.locator('main .zv-pc').first()).toContainText('с настройкой');
    await clean(page, 'нашлась');

    st = VC.works;
    await page.reload();
    await expect(vd.locator('.dg-title')).toHaveText('Голос проходит через ваш конфиг');
    await expect(vd).toHaveClass(/\bok\b/);
    await expect(tiles(page).nth(2)).toContainText('443 открывается через ваш конфиг');
    await clean(page, 'работает');

    st = VC.run;
    await page.reload();
    await expect(page.locator('main .dg-vd.now .dg-title')).toHaveText('Проверяю голос Discord');
    await expect(tiles(page).nth(1).locator('.spin')).toHaveCount(1);
    await expect(page.locator('main .zv-row').nth(1)).toContainText('проверяю…');
    await clean(page, 'проверка');
  });
}

test('Z, YouTube: настройка открыла часть адресов, но не прошла повторную проверку — «ненадёжна»', async ({ app, page }) => {
  const partial = targets.map((t, i) => ({ ...t, conf: i === 0 ? { ok: true, ms: 120, reason: null } : no }));
  await app.mock((b) => b.cmd === 'yt_get' ? { ...ytBase, pick: true, verdict: 'unstable', targets: partial, blocked: [targets[1].ip, targets[2].ip],
    speed: { conf: { ok: false, kb: 0, ms: null, reason: TLS, nohs: true } },
    results: [{ ...results[0], opened: [targets[1].ip], all: false }],
    unstable: { name: results[0].name, opened: 1, total: 2, why: 'redirector.googlevideo.com (64.233.162.102) не ответил' } } : undefined);
  await app.open('#/tests/youtube', { variant: 'z' });
  const vd = page.locator('main .dg-vd');
  await expect(vd.locator('.dg-title')).toHaveText('Часть адресов YouTube не открывается, и надёжной настройки нет');
  await expect(vd).toHaveClass(/\bbad\b/);
  await expect(tiles(page).nth(2)).toHaveText(/Настройка для YouTubeненадёжнаmultidisorder pos=midsld: 1 из 2, повторно — нет/);
  await expect(tiles(page).nth(3)).toHaveText(/Страница YouTubeто отвечает, то нетчерез ваш конфиг/);
  await expect(page.locator('main')).not.toContainText('не помогла');
  await clean(page, 'ненадёжна');
});

test('K: YouTube и голос — прежний вид', async ({ app, page }) => {
  await app.mock((b) => b.cmd === 'yt_get' ? YT.found : b.cmd === 'voice_get' ? VC.tcp : undefined);
  await app.open('#/tests/youtube', { variant: 'k' });
  await expect(page.locator('main ul.vc-checks').first()).toBeVisible();
  await expect(page.locator('main .dg-vd, main .dg-k')).toHaveCount(0);
  await app.open('#/tests/voice', { variant: 'k' });
  await expect(page.locator('main ul.vc-checks').first()).toBeVisible();
  await expect(page.locator('main .dg-vd, main .zv-row')).toHaveCount(0);
});
