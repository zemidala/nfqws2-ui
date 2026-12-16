import { test, expect } from '../fixtures.mjs';
import { auditLayout } from 'pw-lib/layout.mjs';
import { contrastReport } from 'pw-lib/contrast.mjs';
import { checkShares } from '../z-checks.mjs';

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

const fl = (x) => ({ proto: 'tcp', dport: 443, n: 1, noans: 0, stalled: 0, op: 10, ob: 4000, rp: 10, rb: 9000, stall: 0, seen: true, first: 0, ...x });
const BAD = {
  running: false, id: 'm', ip: '192.168.1.140', secs: 60, started: 1796735000, finished: 1796735062, elapsed: 60, names: true, capture: true, pcap: 1260158, noacct: false, offload: false,
  flows: [
    fl({ dst: '203.0.113.14', names: ['rr4---sn-ab5l6nrz.googlevideo.com'], as_name: 'GOOGLE', n: 5, stalled: 3, stall: 16384 }),
    fl({ dst: '198.51.100.7', names: ['gateway.discord.gg', 'discord.com'], as_name: 'CLOUDFLARENET', noans: 1, rp: 0, rb: 0 }),
    fl({ dst: '198.51.100.201', proto: 'udp', dport: 50007, as_name: 'DISCORD', noans: 1, rp: 0, rb: 0, seen: false }),
    fl({ dst: '203.0.113.80', dport: 80, names: ['example.com'], noans: 1, rp: 0, rb: 0 }),
    fl({ dst: '192.0.2.44', dport: 6112, stall: 16800, stalled: 1, seen: false }),
    fl({ dst: '203.0.113.46', names: ['www.youtube.com'], as_name: 'GOOGLE' }),
    fl({ dst: '203.0.113.8', proto: 'udp', dport: 19302, profile: 5, l7: 'discord' }),
    fl({ dst: '198.18.0.12', podkop: true, seen: undefined }),
  ],
};
const many = Array.from({ length: 14 }, (_, i) => fl({ dst: `198.51.100.${i + 1}`, names: i % 2 ? [`s${i}.example.com`] : undefined, as_name: i % 3 ? 'EXAMPLE-NET' : undefined }));
const OK = { ...BAD, ip: '192.168.1.115', flows: many, pcap: 0 };
const RUN = { running: true, id: 'r', ip: '192.168.1.140', secs: 60, started: 1796735000, elapsed: 12, flows: BAD.flows.slice(0, 3).map(({ seen, ...f }) => f) };
const DEV = { items: [{ ip: '192.168.1.140', name: 'Pixel-8', flows: 37 }, { ip: '192.168.1.115', name: 'DESKTOP', flows: 120 }], noacct: false, tcpdump: true };

const clean = async (page, tag) => {
  for (const mode of ['dark', 'light']) {
    await page.evaluate((m) => { document.documentElement.dataset.mode = m; }, mode);
    await page.waitForTimeout(150);
    expect(await auditLayout(page), `раскладка, ${tag}, ${mode}`).toEqual([]);
    expect(await contrastReport(page), `контраст, ${tag}, ${mode}`).toEqual([]);
  }
};

for (const [w, hgt] of [[390, 844], [1366, 900]]) {
  test(`Z, соединения: не записывали, проблемы, фильтр, всё отвечает, идёт запись, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    let st = {};
    await app.mock((b) => b.cmd === 'conns_get' ? st : b.cmd === 'conns_devices' ? DEV : undefined);
    await app.open('#/tests/conns', { variant: 'z' });
    const vd = page.locator('main .dg-vd');
    await expect(page.locator('main .zy-box .zf-form .conn-form')).toBeVisible();
    await expect(vd.locator('.dg-title')).toHaveText('Запись ещё не запускалась');
    await expect(page.locator('main .dg-kpi')).toHaveCount(0);
    await clean(page, 'не записывали');

    st = BAD;
    await page.reload();
    await expect(vd).toHaveClass(/\bbad\b/);
    await expect(vd.locator('.dg-title')).toHaveText('UDP без ответа');
    await expect(vd.locator('.dg-desc')).toContainText('198.51.100.201:50007');
    await expect(vd.locator('.dg-eye')).toContainText('запись 60 с');
    await expect(vd.locator('.dg-note')).toHaveText([/^Ещё: без ответа 2, замерли 2/, /^Порт мимо nfqws2\. .*UDP 50007, TCP 6112/]);
    await expect(vd.getByRole('button', { name: 'Основное' })).toBeVisible();
    const tiles = page.locator('main .zc-kpi .zc-f');
    await expect(tiles).toHaveText([/^Все направления8TCP 6, UDP 2, соединений 12$/, /^Без ответа3gateway\.discord\.gg, 198\.51\.100\.201 и ещё 1$/, /^Замерли2на 16 КБ$/, /^Мимо nfqws22UDP 50007, TCP 6112$/]);
    await expect(tiles.nth(0)).toHaveAttribute('aria-pressed', 'true');
    await expect(tiles.nth(1)).toHaveClass(/\bbad\b/);
    const want = [['Ответы8 направлений', ['отвечают 3', 'без ответа 3', 'замерли 2'], ['ok', 'bad', 'warn hatch']],
      ['Кто ведёт трафик', ['nfqws2 видит 5', 'через podkop 1', 'мимо nfqws2 2'], ['mid', 'info', 'warn']]];
    const around = await checkShares(page, expect, want, 'проблемы');
    expect(around.slice(1, 3),'полосы между итогом и плитками').toEqual([expect.stringMatching(/\bdg-vd\b/), expect.stringMatching(/\bzc-kpi\b/)]);
    if (w > 600) {
      for (const rw of [1101, 777, 555, 1366]) {
        await page.setViewportSize({ width: rw, height: hgt });
        await page.waitForTimeout(200);
        await checkShares(page, expect, want, `проблемы, окно ${rw}`);
      }
    }
    const box = page.locator('main .zc-box');
    await expect(box.locator('.zy-h h2')).toHaveText('Соединения Pixel-8, 8');
    const rows = w > 600 ? box.locator('.zc-tbl tbody tr') : box.locator('.zc-sr');
    await expect(w > 600 ? box.locator('.zc-tbl') : box.locator('.zc-list')).toBeVisible();
    await expect(w > 600 ? box.locator('.zc-list') : box.locator('.zc-tbl')).toBeHidden();
    await expect(rows).toHaveCount(8);
    await expect(rows.first()).toHaveClass(/\bprob\b/);
    await expect(box.getByRole('link', { name: 'Проверить YouTube' })).toHaveCount(2);
    await expect(box.getByRole('link', { name: 'Подобрать' })).toHaveCount(2);
    await expect(box.getByRole('link', { name: 'Подобрать' }).nth(1)).toHaveAttribute('href', /proto=http/);
    await expect(box.getByRole('link', { name: 'Проверить голос' })).toHaveAttribute('href', /server=198\.51\.100\.201:50007/);
    await expect(box.locator('.zc-foot summary')).toHaveText('Для опытных');
    if (w > 600) {
      const cells = await box.locator('.zc-tbl tbody tr.prob').first().evaluate((tr) => [tr.getBoundingClientRect().right, tr.lastElementChild.getBoundingClientRect().right]);
      expect(Math.abs(cells[0] - cells[1]), 'подкраска строки до края').toBeLessThan(1);
    }
    await clean(page, 'проблемы');

    await tiles.nth(1).click();
    await expect(tiles.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(rows).toHaveCount(3);
    await tiles.nth(3).click();
    await expect(rows).toHaveCount(2);
    await clean(page, 'фильтр');

    st = OK;
    await page.reload();
    await expect(vd).toHaveClass(/\bok\b/);
    await expect(vd.locator('.dg-title')).toHaveText('Все 14 направлений отвечают');
    await expect(tiles.nth(1)).toBeDisabled();
    await expect(tiles.nth(2)).toBeDisabled();
    await checkShares(page, expect, [['Ответы14 направлений', ['отвечают 14'], ['ok']], ['Кто ведёт трафик', ['nfqws2 видит 14'], ['mid']]], 'всё отвечает');
    await expect(rows).toHaveCount(12);
    await box.getByRole('button', { name: 'Ещё 2 направления' }).click();
    await expect(rows).toHaveCount(14);
    await expect(box.locator('.zc-more')).toHaveCount(0);
    await clean(page, 'всё отвечает');

    st = RUN;
    await page.reload();
    await expect(vd).toHaveClass(/\bnow\b/);
    await expect(vd.locator('.dg-eye')).toHaveText('Запись, 12 из 60 с');
    await expect(vd.locator('.dg-title')).toHaveText('Записываю соединения Pixel-8');
    await expect(vd.locator('.dg-prog')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Остановить запись' })).toBeVisible();
    await expect(tiles.nth(3)).toBeDisabled();
    await expect(tiles.nth(3).locator('.spin')).toHaveCount(1);
    await expect(box.locator('.zy-h > span')).toHaveText('запись идёт');
    await expect(page.locator('main .zs-box'), 'во время записи полос нет').toHaveCount(0);
  });
}

test('K: соединения — прежний вид', async ({ app, page }) => {
  await app.mock((b) => b.cmd === 'conns_get' ? BAD : b.cmd === 'conns_devices' ? DEV : undefined);
  await app.open('#/tests/conns', { variant: 'k' });
  await expect(page.locator('main .conn-tab')).toHaveCount(4);
  await expect(page.locator('main .notice.bad', { hasText: 'UDP без ответа' })).toBeVisible();
  await expect(page.locator('main .conn-b tbody tr')).toHaveCount(8);
  await expect(page.locator('main .dg-vd, main .zc-kpi, main .zc-box, main .zs-box')).toHaveCount(0);
});
