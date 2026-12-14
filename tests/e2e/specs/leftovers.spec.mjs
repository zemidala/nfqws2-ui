import { test, expect } from '../fixtures.mjs';
import { auditLayout } from 'pw-lib/layout.mjs';
import { contrastReport } from 'pw-lib/contrast.mjs';

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

const T = Math.floor(Date.now() / 1000);
const LONG = 'интерфейс · YouTube: стратегия multidisorder:pos=1,sniext+1,host+2,midsld-1,endhost-3:repeats=4:tcp_ts=-1000';
const HIST = { items: [
  ...Array.from({ length: 14 }, (_, i) => ({ id: 'h' + i, kind: 'history', mtime: T - i * 86400, source: i % 3 ? 'вне интерфейса' : 'интерфейс', name: i % 3 ? '' : LONG })),
  { id: 'tpl', kind: 'template', mtime: 0, source: '', name: 'nfqws2.conf.apk-new' },
] };
const LEFT = { items: [{ name: 'nfqws2.conf.apk-new', base: 'nfqws2.conf', mtime: 0, size: 6815, own: true, same: false }, { name: 'lists/auto.list.apk-new', base: 'auto.list', mtime: 0, size: 0, own: true, same: false }] };

const open = async (app, page, variant) => {
  const st = await app.api('state');
  st.leftovers = LEFT.items.map((x) => x.name);
  st.problems_hide = {};
  await app.mock((b) => b.cmd === 'state' ? st : b.cmd === 'leftovers' ? LEFT : b.cmd === 'history' ? HIST
    : b.cmd === 'history_get' ? { content: b.id === 'tpl' ? 'A=1\nB=2\n' : 'A=1\nB=3\n' } : b.cmd === 'conf_get' ? { content: 'A=1\nB=3\n' } : undefined);
  await app.open('#/', { variant, overview: 'tiles' });
  const all = page.getByRole('button', { name: /^Показать все/ });
  if (await all.count()) await all.first().click();
  await page.getByRole('button', { name: 'Посмотреть' }).first().click();
  const list = page.locator('.modal').last();
  await expect(list.locator('.modal-h h2')).toHaveText('Файлы от обновления nfqws2');
  await expect(list.locator('.item').first()).toContainText('7 КБ · отличается от вашего');
  await expect(list.locator('.item').first()).not.toContainText('—');
  return list;
};

const versionsFit = (page) => page.locator('.modal').last().evaluate((m) => {
  const v = m.querySelector('.versions'), vr = v.getBoundingClientRect(), out = [];
  if (v.scrollWidth > v.clientWidth + 1) out.push(`прокрутка вбок: ${v.scrollWidth} в ${v.clientWidth}`);
  for (const e of v.querySelectorAll('.version, .version *')) { const r = e.getBoundingClientRect(); if (r.right > vr.right + 0.5 || r.left < vr.left - 0.5) out.push(`${e.tagName}.${e.className} ${Math.round(r.left)}–${Math.round(r.right)} вне ${Math.round(vr.left)}–${Math.round(vr.right)}`); }
  for (const e of m.querySelectorAll('*')) { const cs = getComputedStyle(e); if (/auto|scroll/.test(cs.overflowX) && e.scrollWidth > e.clientWidth + 1 && !e.closest('.diff, pre')) out.push(`прокрутка вбок: ${e.className}`); }
  return [...new Set(out)].slice(0, 6);
});

for (const variant of ['z', 'k']) for (const [w, hgt] of [[1697, 922], [390, 844]]) {
  test(`файлы от обновления → «Сравнить»: шаблон выбран, список версий без прокрутки вбок, ${variant}, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    const list = await open(app, page, variant);
    if (variant === 'z') {
      for (const mode of ['dark', 'light']) {
        await page.evaluate((m) => { document.documentElement.dataset.mode = m; }, mode);
        const b = await list.evaluate((m) => getComputedStyle(m).borderTopWidth);
        expect(b, `у окна рамка, ${mode}`).toBe('1px');
      }
    }
    await list.getByRole('button', { name: 'Сравнить' }).first().click();
    const hist = page.locator('.modal').last();
    await expect(hist.locator('.modal-h h2')).toHaveText('История: nfqws2.conf');
    const on = hist.locator('.version.on');
    await expect(on).toHaveText('Шаблон пакетаnfqws2.conf.apk-new');
    await expect(on).toBeInViewport();
    await expect(hist.locator('.hist > .stack > p')).toHaveText('Красным — как в шаблоне, зелёным — как в вашем файле сейчас.');
    await expect(hist.getByRole('button', { name: 'Удалить шаблон' })).toBeVisible();
    for (const mode of ['dark', 'light']) {
      await page.evaluate((m) => { document.documentElement.dataset.mode = m; }, mode);
      await page.waitForTimeout(150);
      expect(await versionsFit(page), `список версий, ${mode}`).toEqual([]);
      expect(await auditLayout(page), `раскладка, ${mode}`).toEqual([]);
      expect(await contrastReport(page), `контраст, ${mode}`).toEqual([]);
    }
  });
}
