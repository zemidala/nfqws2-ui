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
    await expect(page.locator('main .zr-box'), 'без строк отправки линейки нет').toHaveCount(0);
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

const HEX = '16 03 01 02 00 01 00 01 FC 03 03 38 A7 45 8F 83 3C DA E9 5D B7 C5 31 07 09 8A BF 1D 68 98 6F EA ... ...........8.E..<..]..1.....h.o. ... ';
const pkt = (id, sport, seq, proto = 'tcp', len = 517) => [`packet: id=${id} len=${len + 52} mark=00000000 ifin=(0) ifout=eth3(11)`,
  `IP4: 192.168.1.191 => 172.67.182.196 proto=${proto} ttl=64 sport=${sport} dport=443 flags=AP` + (seq ? ` seq=${seq} ack_seq=77` : ''),
  `${proto === 'udp' ? 'UDP' : 'TCP'}: len=${len} : ${HEX}`, "desync profile 2 () matches hostname='rutracker.org'",
  `dpi desync src=192.168.1.191:${sport} dst=172.67.182.196:443 connection_proto=tls payload_type=${proto === 'udp' ? 'quic_initial' : 'tls_client_hello'}`];
const HFS = ["LUA: plan_instance_execute: calling 'hostfakesplit_2_4'", 'LUA: hostfakesplit: resolved host range: 153 165',
  `LUA: hostfakesplit: sending before_host part 0-152 len=153 : ${HEX}`,
  'LUA: hostfakesplit: sending fake host part (1) 153-165 len=13 : 77 31 78 71 73 34 75 2E 79 61 2E 72 75  w1xqs4u.ya.ru',
  'LUA: hostfakesplit: sending real host part 153-165 len=13 : 72 75 74 72 61 63 6B 65 72 2E 6F 72 67  rutracker.org',
  'LUA: hostfakesplit: sending fake host part (2) 153-165 len=13 : 77 31 78 71 73 34 75 2E 79 61 2E 72 75  w1xqs4u.ya.ru',
  `LUA: hostfakesplit: sending after_host part 166-516 len=351 : ${HEX}`, 'rawsend_dissect repeats=1 size=403 badsum=0 ifout=eth3'];
const MS = ['LUA: multisplit: split pos: 1,midsld', 'LUA: multisplit: resolved split pos: 1 160', 'LUA: multisplit: sending part 1 0-0 len=1 seqovl=0 : 16  .',
  `LUA: multisplit: sending part 2 1-159 len=159 seqovl=0 : ${HEX}`, `LUA: multisplit: sending part 3 160-516 len=357 seqovl=0 : ${HEX}`];
const QF = ['LUA: fake: C3 00 00 00 01 08 78 E7 98 46 BB F3 79 84 00 00 44 9E B2 E2 1B 4D 8B CC 2F C9 3E EF 81 49 95 4A ... ......x..F..y...D....M../.>..I.J ... '];
const RULER = [
  ['hostfakesplit, второе соединение — не повтор', done({ host: 'rutracker.org', result: { ok: true, code: 200, ms: 400 }, trace: [...SETUP, ...pkt(3, 40696, 1000), ...HFS, 'packet: id=3 drop', ...pkt(30, 40800, 5000), ...HFS] }),
    'ClientHello, 517 байт, hostfakesplit',
    [['real', '1', 'до имени', '0–152', 0, 153], ['fake', '2', 'ложное имяw1xqs4u.ya.ru', '153–165', 153, 13], ['host', '3', 'имя сайтаrutracker.org', '153–165', 153, 13],
      ['fake', '4', 'ложное имяw1xqs4u.ya.ru', '153–165', 153, 13], ['real', '5', 'после имени', '166–516', 166, 351]],
    'ClientHello ушёл 5 кусками. Имя сайта rutracker.org отправлено между двумя ложными именами w1xqs4u.ya.ru.', true],
  ['multisplit, ядро повторяло пакет', done({ host: 'www.youtube.com', result: { ok: false, code: 0, ms: 4002, reason: 'тайм-аут' }, trace: [...SETUP, ...[3, 4, 5].flatMap((id) => [...pkt(id, 40519, 2075914213), ...MS])] }),
    'ClientHello, 517 байт, multisplit',
    [['real', '1', 'кусок 1', '0', 0, 1], ['real', '2', 'кусок 2', '1–159', 1, 159], ['real', '3', 'кусок 3', '160–516', 160, 357]],
    'ClientHello ушёл 3 кусками, разрезы на байтах 1 и 160.\nЯдро отправляло этот пакет повторно ещё 2 раза: ответа не было.', false],
  ['multidisorder, перекрытие', done({ host: 'www.youtube.com', result: { ok: true, code: 200, ms: 300 }, trace: [...SETUP, ...pkt(3, 40520, 900),
    `LUA: multidisorder: sending part 3 160-516 len=357 seqovl=0 : ${HEX}`, `LUA: multidisorder: sending part 2 1-159 len=160 seqovl=1 : ${HEX}`, 'LUA: multidisorder: sending part 1 0-0 len=1 seqovl=0 : 16  .'] }),
    'ClientHello, 517 байт, multidisorder',
    [['real', '1', 'кусок 3', '160–516', 160, 357], ['real', '2', 'кусок 2', '1–159 +1', 1, 159], ['real', '3', 'кусок 1', '0', 0, 1]],
    'ClientHello ушёл 3 кусками в обратном порядке, разрезы на байтах 1 и 160.', false],
  ['QUIC, только fake', done({ host: 'www.youtube.com', proto: 'quic', result: { ok: false, ms: null, reason: 'нет ответа', code: 0 }, trace: [...SETUP, ...pkt(1, 5000, 0, 'udp', 1200), ...QF, ...pkt(2, 5000, 0, 'udp', 1200), ...QF] }),
    'QUIC Initial, 1200 байт, fake',
    [['fake', '1', 'ложный пакет', 'весь', 0, 1200], ['real', '2', 'сам пакет, целиком', '0–1199', 0, 1200]],
    'Перед пакетом ушёл ложный, сам QUIC Initial ушёл целиком.\nЯдро отправляло этот пакет повторно ещё раз: ответа не было.', false],
];

for (const [w, hgt] of [[390, 844], [1366, 900]]) {
  test(`Z, трассировка: линейка байтов первого пакета, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    let st = RULER[0][1];
    await app.mock((b) => b.cmd === 'test_status' ? st : undefined);
    await app.open('#/tests/trace', { variant: 'z' });
    for (const [tag, state, head, rows, sum, host] of RULER) {
      st = state;
      await page.reload();
      const box = page.locator('main .zr-box');
      await expect(box.locator('.zy-h > span'), tag).toHaveText(head, { timeout: 10_000 });
      const near = await box.evaluate((b) => [b.dataset.key, b.previousElementSibling?.dataset.key, b.nextElementSibling?.dataset.key]);
      expect(near, `${tag}: линейка между плитками и действиями`).toEqual(['ruler', 'tiles', 'acts']);
      const got = await box.locator('.zr-r').evaluateAll((rs) => rs.map((r) => {
        const t = r.querySelector('.zr-t').getBoundingClientRect(), i = r.querySelector('.zr-t > i').getBoundingClientRect();
        return { cls: r.className.replace('zr-r ', ''), n: r.querySelector('.zr-n').textContent, l: r.querySelector('.zr-l').textContent, b: r.querySelector('.zr-b').textContent, x: (i.left - t.left) / t.width, w: i.width / t.width, tw: t.width, iw: i.width };
      }));
      const len = Number(head.match(/(\d+) байт/)[1]);
      expect(got.map((g) => [g.cls, g.n, g.l, g.b]), tag).toEqual(rows.map((r) => r.slice(0, 4)));
      rows.forEach(([, , , , a, n], k) => {
        expect(got[k].x, `${tag}: начало куска ${k + 1}`).toBeCloseTo(a / len, 2);
        if (n / len * got[k].tw >= 4) expect(got[k].w, `${tag}: ширина куска ${k + 1}`).toBeCloseTo(n / len, 2);
        else expect(got[k].iw, `${tag}: короткий кусок виден`).toBeGreaterThanOrEqual(4);
      });
      await expect(box.locator('.zr-sum')).toHaveText(sum.replace('\n', ''));
      expect(await box.locator('.zr-sum').innerText()).toBe(sum);
      await expect(box.locator('.zr-rep .zlamp.warn')).toHaveCount(/повторно/.test(sum) ? 1 : 0);
      await expect(box.locator('.zr-ax em')).toHaveCount(host ? 1 : 0);
      if (host) {
        const [em, bar] = await Promise.all([box.locator('.zr-ax em'), box.locator('.zr-r.host .zr-t > i')].map((l) => l.evaluate((e) => { const q = e.getBoundingClientRect(); return q.left + q.width / 2; })));
        expect(Math.abs(em - bar), `${tag}: «имя» под куском с именем`).toBeLessThan(1);
      }
      const edge = await box.evaluate((b) => { const r = b.getBoundingClientRect().right; return [...b.querySelectorAll('*')].every((e) => e.getBoundingClientRect().right <= r + 0.5); });
      expect(edge, `${tag}: ничего не выходит за рамку`).toBe(true);
      await clean(page, tag);
    }
  });
}

test('K: трассировка — прежний вид', async ({ app, page }) => {
  await app.mock((b) => b.cmd === 'test_status' ? OK : undefined);
  await app.open('#/tests/trace', { variant: 'k' });
  await expect(page.locator('main .notice.ok', { hasText: 'Открылся через текущую конфигурацию: HTTP 302, 342 мс' })).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('main ol.trace-acts li')).toHaveCount(14);
  await expect(page.locator('main section.panel', { hasText: 'Что произошло' })).toBeVisible();
  await expect(page.locator('main .dg-vd, main .zt-a, main .zr-box')).toHaveCount(0);
});
