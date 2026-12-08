import { test, expect } from '../fixtures.mjs';
import { auditLayout } from 'pw-lib/layout.mjs';
import { contrastReport } from 'pw-lib/contrast.mjs';

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

const now = Math.floor(Date.now() / 1000);
const LONG = 'hostfakesplit: send fake host=ozon.ru:midhost=host-2:seqovl=sniext+3:seqovl_pattern=tls_clienthello:badsum:tcp_md5:tcp_ts_up';
const SETUP = ['nfqws2 started', 'loading lua /opt/share/nfqws-ui/nfqws-ui.lua', 'queue 301 ready'];
const WORK = (acts) => ['packet: id=1 len=60 mark=00000000', "desync profile search for tcp ip=203.0.113.5 port=443 hostname=''", 'desync profile 0 (no_action) matches',
  'packet: id=2 len=517', "desync profile 1 (noname) matches hostname='kinozal.guru'", ...acts.map((a) => 'LUA: ' + a)];
const ACTS = [
  "automate: host record key 'autostate.learn_1_1.kinozal.guru'", 'learn: restored learn_1_1 kinozal.guru', "plan_instance_execute: calling 'hostfakesplit_1_3'", LONG,
  ...Array.from({ length: 5 }, () => ["automate: host record key 'autostate.learn_1_1.kinozal.guru'", "plan_instance_execute: not calling 'hostfakesplit_1_3' because of voluntary cutoff"]).flat(),
];
const done = (x) => ({ state: 'done', type: 'trace', host: 'kinozal.guru', proto: 'https', started: now - 8, finished: now, done: 1, total: 1, ...x });
const OK = done({ result: { ok: true, code: 302, ms: 342, ttfb: 339, reason: null }, trace: [...SETUP, ...WORK(ACTS)] });
const BAD = done({ host: 'rutracker.org', result: { ok: false, code: 0, ms: 7002, reason: 'тайм-аут' }, trace: [...SETUP, ...WORK([...ACTS.slice(0, 3), 'hostfakesplit: host not found in payload'])] });
const QUIC = done({ host: 'www.youtube.com', proto: 'quic', result: { ok: false, ms: null, reason: 'нет ответа', code: 0 }, trace: [...SETUP, 'packet: id=1 len=1228', 'desync profile 0 (no_action) matches'] });
const RUN = { state: 'running', type: 'trace', host: 'rutracker.org', proto: 'https', started: now - 2, done: 0, total: 1, current: 'rutracker.org' };

const clean = async (page, tag) => {
  for (const mode of ['dark', 'light']) {
    await page.evaluate((m) => { document.documentElement.dataset.mode = m; }, mode);
    await page.waitForTimeout(150);
    expect(await auditLayout(page), `раскладка, ${tag}, ${mode}`).toEqual([]);
    expect(await contrastReport(page), `контраст, ${tag}, ${mode}`).toEqual([]);
  }
};

for (const [w, hgt] of [[390, 844], [1366, 900]]) {
  test(`Z, трассировка: не запускали, идёт, открылся, не открылся, QUIC, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    let st = { state: 'idle' };
    let sent = null;
    await app.mock((b) => b.cmd === 'test_status' ? st : b.cmd === 'trace_start' ? (sent = b, { ok: true }) : undefined);
    await app.open('#/tests/trace', { variant: 'z' });
    const vd = page.locator('main .dg-vd');
    await expect(page.locator('main .zy-box .zf-form #t-host')).toBeVisible();
    await expect(vd.locator('.dg-title')).toHaveText('Трассировка ещё не запускалась');
    await clean(page, 'не запускали');

    await page.locator('#t-host').fill('rutracker.org');
    st = RUN;
    await page.getByRole('button', { name: 'Запустить трассировку' }).click();
    await expect.poll(() => sent?.host).toBe('rutracker.org');
    await expect(vd).toHaveClass(/\bnow\b/);
    await expect(vd.locator('.dg-title')).toHaveText('Открываю rutracker.org с журналом nfqws2');
    await expect(vd.locator('.dg-eye')).toHaveText('Трассировка, 0 из 1');
    await expect(vd.getByRole('button', { name: 'Остановить' })).toBeVisible();

    st = OK;
    await expect(vd).toHaveClass(/\bok\b/, { timeout: 10_000 });
    await expect(vd.locator('.dg-title')).toHaveText('Открылся через текущую конфигурацию');
    await expect(vd.locator('.dg-desc')).toHaveText('HTTP 302, 342 мс.');
    const tiles = page.locator('main .dg-kpi .dg-k');
    await expect(tiles).toHaveText([/^Имя сайтаkinozal\.guruпо SNI\/Host$/, /^Профиль#1.*взял соединение$/, /^Действия стратегии14разных 5$/, /^Предупреждения lua0нет$/]);
    await expect(tiles.nth(1).getByRole('link')).toHaveAttribute('href', '#/settings/p1');
    await expect(tiles.nth(3)).toHaveClass(/\bok\b/);
    const rows = page.locator('main .zt-box .zt-a');
    await expect(rows).toHaveCount(5);
    await expect(rows.first()).toContainText('× 6');
    await expect(rows.nth(3)).toHaveClass(/\bonce\b/);
    await expect(rows.nth(4)).toContainText('× 5');
    await expect(page.locator('main .zt-box .zy-h > span')).toHaveText('5 разных из 14, в порядке первого появления');
    const long = await rows.nth(3).evaluate((r) => [r.getBoundingClientRect().right, r.closest('.zy-box').getBoundingClientRect().right, r.querySelector('code').scrollWidth <= r.querySelector('code').clientWidth]);
    expect(long[0], 'длинное действие не шире рамки').toBeLessThanOrEqual(long[1] + 0.5);
    expect(long[2], 'длинное действие переносится').toBe(true);
    const log = page.locator('main .zy-box', { hasText: 'Журнал обработки' });
    await expect(log.locator('.zy-h')).toContainText('19 строк');
    await log.getByRole('textbox', { name: 'Фильтр журнала' }).fill('voluntary');
    await expect(log.locator('pre.logv').first().locator('.lg')).toHaveCount(5);
    await expect(log.locator('details summary')).toHaveText('запуск nfqws2 (3 строк)');
    await clean(page, 'открылся');

    st = BAD;
    await page.reload();
    await expect(vd).toHaveClass(/\bbad\b/);
    await expect(vd.locator('.dg-title')).toHaveText('Не открылся через текущую конфигурацию');
    await expect(vd.locator('.dg-desc')).toHaveText('Тайм-аут.');
    await expect(tiles.nth(3)).toHaveClass(/\bwarn\b/);
    await expect(page.locator('main .zt-a.warn')).toHaveText(['hostfakesplit: host not found in payload']);
    await clean(page, 'не открылся');

    st = QUIC;
    await page.reload();
    await expect(vd.locator('.dg-title')).toHaveText('Не ответил по QUIC через текущую конфигурацию');
    await expect(vd.locator('.dg-desc')).toContainText('Нет ответа. Сам сайт при этом может открываться');
    await expect(tiles.nth(0)).toContainText('не определено');
    await expect(tiles.nth(1)).toContainText('соединение прошло без обработки');
    await expect(page.locator('main .zt-none')).toHaveText('Стратегия к этому соединению ничего не применила.');
    await clean(page, 'QUIC');
  });
}

test('K: трассировка — прежний вид', async ({ app, page }) => {
  await app.mock((b) => b.cmd === 'test_status' ? OK : undefined);
  await app.open('#/tests/trace', { variant: 'k' });
  await expect(page.locator('main .notice.ok', { hasText: 'Открылся через текущую конфигурацию: HTTP 302, 342 мс' })).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('main ol.trace-acts li')).toHaveCount(14);
  await expect(page.locator('main section.panel', { hasText: 'Что произошло' })).toBeVisible();
  await expect(page.locator('main .dg-vd, main .zt-a')).toHaveCount(0);
});
