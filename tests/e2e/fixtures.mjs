// Общее для сценариев: временная сессия на роутере (по ssh), страница с cookie и выбранным оформлением,
// сбор ошибок JS. Сессия создаётся на время прогона и удаляется — пароль не нужен и нигде не хранится.
import { test as base, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { TARGETS } from './playwright.config.mjs';

export { expect };

// Команда на роутере; вывод без предупреждений ssh
export function ssh(target, cmd) {
  return execFileSync('ssh', [...TARGETS[target].ssh, cmd], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 120_000 });
}

export const test = base.extend({
  target: ['router', { option: true, scope: 'worker' }],

  // одна сессия на прогон (воркер один)
  sid: [async ({ target }, use) => {
    const sid = 'e2e' + randomBytes(12).toString('hex');
    ssh(target, `mkdir -p /tmp/nfqws-ui-sess && printf 'auth|b:1;' > /tmp/nfqws-ui-sess/sess_${sid} && chmod 600 /tmp/nfqws-ui-sess/sess_${sid}`);
    await use(sid);
    ssh(target, `rm -f /tmp/nfqws-ui-sess/sess_${sid}`);
  }, { scope: 'worker' }],

  // ошибки JS на странице — сценарий падает, если они были
  errors: async ({ page }, use) => {
    const list = [];
    page.on('pageerror', (e) => list.push(String(e.message || e)));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) list.push(m.text()); });
    await use(list);
    expect(list, 'ошибки JS на странице').toEqual([]);
  },

  // открыть страницу интерфейса: app.open('#/diag', { layout: 'tabs', variant: 'a' })
  app: async ({ page, context, sid, baseURL, errors }, use) => {
    await context.addCookies([{ name: 'PHPSESSID', value: sid, url: baseURL }]);
    // шрифты Google: сценарии не зависят от интернета (2026-10-23 fonts.gstatic.com висел ~20 с, и каждый тест шёл 40 с)
    // PW_FONTS=1 — the real web fonts, as people see them: what is measured for looks must be measured with them
    if (!process.env.PW_FONTS) await context.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (r) => r.abort());
    const inflight = new Set();
    let lastNet = Date.now();
    const isApi = (q) => q.url().includes('api.php') && !/"cmd":"state"/.test(q.postData() || '');
    const started = new Map();
    page.on('request', (q) => { if (q.isNavigationRequest() && q.frame() === page.mainFrame()) { inflight.clear(); started.clear(); } if (isApi(q)) { inflight.add(q); started.set(q, Date.now()); lastNet = Date.now(); } });
    const done = (q) => { started.delete(q); if (inflight.delete(q)) lastNet = Date.now(); };
    const busy = () => { for (const q of inflight) if (Date.now() - started.get(q) > 5000) inflight.delete(q); return inflight.size > 0; };
    page.on('requestfinished', done);
    page.on('requestfailed', done);
    const app = {
      page,
      errors,
      async open(hash = '#/', look = {}) {
        await page.addInitScript((lk) => {
          try {
            localStorage.setItem('nfqws-ui-look', JSON.stringify({ variant: 'k', ...lk }));
            localStorage.setItem('nfqws-ui-layout-note', '1');   // подсказка «вид изменился» не нужна
          } catch { /* нет хранилища */ }
        }, look);
        await page.goto(baseURL + hash);
        await expect(page.locator('main h1').first()).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
      },
      async settle({ quiet = 250, max = 8000, p = page } = {}) {
        const end = Date.now() + max;
        await p.waitForFunction(() => typeof S === 'undefined' || S.shownHash === location.hash, null, { timeout: max }).catch(() => {});
        let prev = '';
        while (Date.now() < end) {
          const sig = await p.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => {
            const m = document.querySelector('main');
            ok((m ? m.querySelectorAll('*').length + ':' + [...m.children].map((c) => { const r = c.getBoundingClientRect(); return Math.round(r.top) + ',' + Math.round(r.height); }).join(';') : '') + ':' + document.documentElement.scrollHeight);
          }))));
          if (sig === prev && !busy() && Date.now() - lastNet >= quiet) break;
          prev = sig;
          await p.waitForTimeout(100);
        }
        await p.evaluate(() => document.fonts.ready);      },
      // подменить ответы роутера: fn(запрос) возвращает объект-ответ или undefined (тогда идёт на роутер)
      async mock(fn) {
        await page.route('**/api.php*', async (route) => {
          let body = {};
          try { body = JSON.parse(route.request().postData() || '{}'); } catch { /* не JSON (загрузка файла) */ }
          const r = await fn(body);
          if (r === undefined) return route.continue();
          if (r && r.__status) return route.fulfill({ status: r.__status, contentType: 'application/json', body: JSON.stringify(r.body || {}) });
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(r) });
        });
      },
      // вызов API интерфейса из браузера (с той же сессией)
      // (запросом Playwright: cookie та же, открытая страница не нужна, подмены ответов на него не действуют)
      api: async (cmd, data = {}) => {
        const post = () => page.request.post(baseURL + 'api.php', { data: { cmd, ...data } });
        try { return (await post()).json(); } catch (e) {
          if (!/ECONNRESET|socket hang up/.test(String(e))) throw e;
          await page.waitForTimeout(1000);
          return (await post()).json();
        }
      },
      // own confirm window of the interface (ask()): wait for it, return its text and press the main button
      async yes() {
        const m = page.locator('.modal.ask').last();
        await expect(m).toBeVisible();
        const text = await m.innerText();
        await m.locator('.modal-f .btn').last().click();
        await expect(m).toHaveCount(0);
        return text;
      },
    };
    await use(app);
  },
});
