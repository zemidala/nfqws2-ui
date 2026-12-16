import { test, expect } from '../fixtures.mjs';
import { auditLayout } from 'pw-lib/layout.mjs';
import { contrastReport } from 'pw-lib/contrast.mjs';
import { checkShares } from '../z-checks.mjs';

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

const RIPN = { who: '193.232.93.50', asn: 43832, as_name: 'RIPN-NS5-RU-MSK Join-stock company' };
const srv = (name, ip, host, { dot = 12, doh = 30, udp = 10, ic = null, bad = 0 } = {}) => ({ name, ip, host, dot_name: host, doh_url: `https://${host}/dns-query`,
  dot: dot ? { ok: true, ms: dot, q: true } : { ok: false, why: 'syn' }, doh: doh ? { ok: true, ms: doh } : { ok: false, why: 'tls' },
  udp: ic ? { ok: true, ms: udp, ...RIPN, intercept: 'ripn' } : { ok: true, ms: udp, who: ip, asn: 1, as_name: name.toUpperCase() }, sub: ic ? null : { bad, of: 5 } });
const PUB = [
  srv('Alibaba #2', '223.6.6.6', 'dns.alidns.com', { dot: null, doh: null, udp: 11 }),
  srv('Alibaba', '223.5.5.5', 'dns.alidns.com', { dot: 14, doh: 40, udp: 12 }),
  srv('Cloudflare (защита)', '1.1.1.2', 'security.cloudflare-dns.com', { udp: 13 }),
  srv('Cloudflare', '1.1.1.1', 'cloudflare-dns.com', { ic: true }),
  srv('Google', '8.8.8.8', 'dns.google', { ic: true }),
  srv('Comss.one', '83.220.169.155', 'dns.comss.one', { udp: 60, bad: 3 }),
  srv('Quad9', '9.9.9.9', 'dns.quad9.net', { dot: null, udp: 40 }),
];
const quick = (fakeSite) => ({ running: false, started: 1796687358, finished: 1796687379, step: 'sites', own_servers: [], own_only: false,
  servers: [{ name: 'DNS роутера', ip: '127.0.0.1', kind: 'router', udp: { st: 'ok', ms: 124, who: '172.68.167.37', asn: 13335, as_name: 'CLOUDFLARENET' } },
    { name: 'DNS провайдера', ip: '185.23.80.3', kind: 'isp', udp: { st: 'ok', ms: 20, ...RIPN } },
    { name: 'Cloudflare', ip: '1.1.1.1', host: 'cloudflare-dns.com', kind: 'public', udp: { st: 'intercepted', ms: 2, ...RIPN, why: 'other' }, dot: { ok: true, ms: 12 }, doh: { ok: true, ms: 108 } },
    { name: 'Quad9', ip: '9.9.9.9', host: 'dns.quad9.net', kind: 'public', udp: { st: 'ok', ms: 2, who: '9.9.9.9', asn: 19281, as_name: 'QUAD9' }, dot: { ok: true, ms: 15 }, doh: { ok: true, ms: 137 } }],
  sites: [{ host: 'rutracker.org', ref: ['104.21.32.39'], router: fakeSite ? { st: 'fake', ips: ['195.208.4.1'] } : { st: 'ok', ips: ['104.21.32.39'] } },
    { host: 'x.com', ref: ['172.66.0.227'], router: { st: 'other', ips: ['162.159.140.229'] } },
    { host: 'youtube.com', ref: ['173.194.221.93'], router: { st: 'podkop', ips: ['198.18.0.12'] } },
    { host: 'discord.com', ref: ['162.159.138.232'], router: { st: 'ok', ips: ['162.159.138.232'] } }],
  upstreams: { hosts: [], ips: [] } });
const ext = { running: false, started: 1796687380, finished: 1796687433, total: PUB.length, done: PUB.length, servers: PUB };
const ST = {
  idle: { q: { own_servers: [], own_only: false }, x: {} },
  ok: { q: quick(false), x: ext },
  fake: { q: quick(true), x: ext },
  run: { q: quick(false), x: { running: true, started: 1796687380, total: 55, done: 20, step: 'udp', servers: PUB.slice(0, 3).map((s) => ({ ...s, dot: null, doh: null, wait: { dot: true, doh: true } })) } },
};
const INFO = { kind: 'openwrt', why: 'podkop', current: [], installed: null };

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
  test(`Z, DNS-серверы: менять не нужно, подмена, идёт, не запускалась, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    let st = ST.ok;
    await app.mock((b) => b.cmd === 'dns_get' ? st.q : b.cmd === 'dnsx_get' ? st.x : b.cmd === 'dns_set_info' ? INFO : undefined);
    await app.open('#/tests/dns', { variant: 'z' });
    const vd = page.locator('main .dg-vd');
    await expect(vd.locator('.dg-title')).toHaveText('Менять ничего не нужно');
    await expect(vd).toHaveClass(/\bok\b/);
    await expect(vd.locator('.dg-desc')).toHaveText('Роутер получает настоящие адреса. Обычный DNS к чужим серверам перехвачен, но роутер уже спрашивает по защищённому каналу.');
    await expect(vd.locator('.dg-eye')).toContainText('заняло 75 с');
    await expect(tiles(page)).toHaveText([/DNS роутераОтдаёт настоящие адреса/, /Обычный DNS, порт 53Перехвачен/, /Защищённый DNSРаботает у 6 из 7Закрыты: Alibaba #2/, /Чистые серверы4 из 7перехвачено 2, подменяют 1/]);
    const srvShare = ['Публичные серверы7 серверов', ['чистые 4', 'перехвачены 2', 'подменяют сами 1'], ['ok', 'bad', 'bad2']];
    const around = await checkShares(page, expect, [srvShare, ['Сайты через DNS роутера4 сайта', ['верно 2', 'другой адрес 1', 'podkop 1'], ['ok', 'warn', 'info']]], 'менять не нужно');
    expect(around.slice(1, 3),'полосы между итогом и плитками').toEqual([expect.stringMatching(/\bdg-vd\b/), expect.stringMatching(/\bdg-kpi\b/)]);
    const best = box(page, 'Быстрее всех у вас');
    await expect(best.locator('.zd-bc')).toHaveCount(3);
    await expect(best.locator('.zd-bc').first()).toHaveText(/Alibaba #211 мсUDP 53, 223\.6\.6\.6/);
    await expect(best.locator('.zd-bc.first').getByRole('button', { name: 'Поставить в роутер' })).toBeVisible();
    await expect(best.locator('.zd-bc.first'), 'лучшая карточка не прилипает к верху поверх шапки').toHaveCSS('position', 'static');
    await expect(best.locator('.zd-foot')).toContainText('DNS роутера ведёт podkop');
    const sites = box(page, 'Сайты через DNS роутера');
    await expect(sites.locator('.zy-h span')).toHaveText('подмены нет');
    await expect(sites.locator('.zd-sc')).toHaveCount(4);
    await expect(sites.locator('.zd-foot')).toContainText('«Другой адрес» — нормально');
    const srvBox = box(page, 'Серверы,');
    await expect(srvBox.locator('.zy-h')).toHaveText(/Серверы, 9DNS роутера, провайдера и 7 публичных/);
    await expect(srvBox.locator('.dnsx-legend')).toBeVisible();
    if (w < 700) {
      await expect(srvBox.locator('.scroll')).toBeHidden();
      const best1 = srvBox.locator('.zd-sr.best');
      await expect(best1).toHaveText(/Alibaba #211 мсUDP 53223\.6\.6\.6DoH TLS DROP, DoT закрыт, обычный DNS 11 мс, подмены нет/);
      await expect(srvBox.locator('.zd-sr', { hasText: 'Google' })).toContainText('обычный DNS перехвачен: отвечает RIPN-NS5-RU-MSK');
    } else {
      await expect(srvBox.locator('.zd-list')).toBeHidden();
      await expect(srvBox.locator('table.dnsx-tbl tbody tr.best td').first()).toHaveCSS('display', 'table-cell');
      const [rowBg, cellBg] = await page.evaluate(() => [getComputedStyle(document.querySelector('main .zd-srv tr.best td')).backgroundColor, getComputedStyle(document.querySelector('main .zd-bc.first')).backgroundColor]);
      expect(rowBg, 'лучший сервер в таблице — того же цвета, что его клетка «Быстрее всех»').toBe(cellBg);
      await expect(srvBox.locator('table.dnsx-tbl thead th')).toHaveCount(7);
    }
    await expect(page.locator('main .dns-tiles, main .dns-adv')).toHaveCount(0);
    await clean(page, 'менять не нужно');

    st = ST.fake;
    await page.reload();
    await expect(vd.locator('.dg-title')).toHaveText('DNS роутера подменяет адреса');
    await expect(vd).toHaveClass(/\bbad\b/);
    await expect(vd.locator('.dg-desc')).toContainText('быстрее всех у вас отвечают серверы ниже');
    await expect(tiles(page).first()).toHaveText(/DNS роутераПодменяет 1 сайт из 4rutracker\.org/);
    await expect(box(page, 'Быстрее всех у вас').locator('.zy-h span')).toContainText('поставьте один из них в роутер');
    await expect(sites.locator('.zy-h span')).toHaveText('1 с проблемой');
    await checkShares(page, expect, [srvShare, ['Сайты через DNS роутера4 сайта', ['верно 1', 'другой адрес 1', 'podkop 1', 'заглушка 1'], ['ok', 'warn', 'info', 'bad']]], 'подмена');
    await expect(sites.locator('.zd-sc.bad').first()).toContainText('DNS роутера: 195.208.4.1; настоящий: 104.21.32.39');
    await clean(page, 'подмена');

    st = ST.run;
    await page.reload();
    await expect(page.locator('main .dg-vd.now .dg-title')).toHaveText('Проверяю DNS-серверы');
    await expect(page.locator('main .dg-vd.now .dg-desc')).toHaveText('Обычный DNS: 20 из 55');
    await expect(page.locator('main .dg-vd.now').getByRole('button', { name: 'Остановить' })).toBeVisible();
    await expect(tiles(page).nth(2).locator('.spin')).toHaveCount(1);
    await expect(page.locator('main .zf-form .btn', { hasText: 'Проверяю…' })).toBeDisabled();
    await expect(page.locator('main .zs-box'), 'во время проверки полос нет').toHaveCount(0);
    await clean(page, 'идёт');

    st = ST.idle;
    await page.reload();
    await expect(vd.locator('.dg-title')).toHaveText('Проверка ещё не запускалась');
    await expect(tiles(page)).toHaveCount(0);
    await clean(page, 'не запускалась');
  });
}

test('K: DNS-серверы — прежний вид', async ({ app, page }) => {
  await app.mock((b) => b.cmd === 'dns_get' ? ST.ok.q : b.cmd === 'dnsx_get' ? ST.ok.x : b.cmd === 'dns_set_info' ? INFO : undefined);
  await app.open('#/tests/dns', { variant: 'k' });
  await expect(page.locator('main .dns-tiles .dns-tile')).toHaveCount(3);
  await expect(page.locator('main .dns-adv h2')).toHaveText('Менять ничего не нужно');
  await expect(page.locator('main .dg-vd, main .dg-k, main .zd-best, main .zd-list, main .zs-box')).toHaveCount(0);
});
