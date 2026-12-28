'use strict';
// Interface: page: the help report.
// A plain script, loaded by index.html in a fixed order (see the list there); its names are shared by all.

// ============ Отчёт для помощи ============

const repSection = (text, name) => {
  const m = text.split('\n== ').find((s) => s.startsWith(name + ' =='));
  return m ? m.split('\n').slice(1).filter((l) => l.trim()) : null;
};
const repDownload = (text) => { const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })), download: 'nfqws2-report.txt' }); document.body.append(a); a.click(); a.remove(); };

async function zPaneReport(content) {
  let hide = false, busy = false, text = '', sitesN = 0;
  const sites = h('input', { class: 'input mono', placeholder: 'до трёх сайтов через пробел — необязательно', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Сайты для проверки' });
  const vdBox = h('div', { class: 'st-vd' });
  const resBox = h('div', { class: 'st-col' });
  const hideBox = h('div', { class: 'row' });
  const make = btn('Собрать отчёт', () => run(), 'primary');
  const copyRep = () => copyBtn(() => text, 'Копировать', 'small primary');
  const drawHide = () => hideBox.replaceChildren(zsSw(hide, 'Заменить имена сайтов', () => { hide = !hide; drawHide(); }),
    h('span', { class: 'zf-hint', text: 'заменить на «сайт-1», «сайт-2»… — если не хотите показывать, какие сайты открываете' }));
  const draw = () => {
    const lines = text ? text.split('\n').length : 0;
    vdBox.replaceChildren(busy
      ? zCheckVerdict('now', 'отчёт для помощи', 'Собираю отчёт', (sitesN ? 'Проверяю сайты, это до 20 секунд. ' : '') + 'Отчёт собирается на роутере. Конфиг и списки не меняются.')
      : text
        ? zCheckVerdict('ok', 'отчёт собран', `Отчёт готов: ${plural(lines, 'строка', 'строки', 'строк')}`, 'Перечитайте перед отправкой: он никуда не уходит сам.' + (hide ? ' Имена сайтов заменены на «сайт-1», «сайт-2».' : ''), [copyRep()])
        : zCheckVerdict('info', 'отчёт для помощи', 'Отчёт собирается здесь и никуда не уходит сам', 'Это текст для вопроса в чате или в issue на GitHub: версии, состояние, замечания к конфигу, профили и проверка сайтов. Отправляете его вы.'));
    make.disabled = busy;
    if (!text) return resBox.replaceChildren(form);
    const prof = repSection(text, 'Профили (в порядке проверки)');
    const iss = repSection(text, 'Замечания к конфигу') || [];
    const issN = iss.filter((l) => !/^\s*(нет|замечаний нет)/i.test(l)).length;
    const chk = repSection(text, 'Проверка сайтов');
    const sitesAll = chk ? chk.filter((l) => /через текущий конфиг — /.test(l)).length : 0;
    const sitesOk = chk ? chk.filter((l) => /через текущий конфиг — открывается/.test(l)).length : 0;
    const step = (k, n, title, val, sub) => h('div', { class: 'pk-step ' + k }, h('small', {}, h('i', { class: 'zlamp ' + (k === 'warn' ? 'warn' : k === 'bad' ? 'bad' : 'ok') }), `${n} · ${title}`), h('b', { text: val }), h('span', { text: sub }));
    const steps = h('div', { class: 'pk-steps st-rep-steps' },
      step('ok', 1, 'Состояние', 'собрано', prof ? plural(prof.filter((l) => /^#\d/.test(l)).length, 'профиль', 'профиля', 'профилей') : 'версии, сервис'),
      step(issN ? 'warn' : 'ok', 2, 'Конфиг', issN ? plural(issN, 'замечание', 'замечания', 'замечаний') : 'замечаний нет', 'nfqws2 --dry-run'),
      step(chk && sitesOk < sitesAll ? 'bad' : 'ok', 3, 'Сайты', chk ? `${sitesOk} из ${sitesAll}` : 'пропущены', !chk ? 'сайты не указаны' : sitesOk < sitesAll ? 'открываются, остальные нет' : 'открываются'));
    resBox.replaceChildren(form, zsCard(`Отчёт, ${plural(lines, 'строка', 'строки', 'строк')}`, 'текст', steps, h('pre', { class: 'st-rep', text }),
      h('div', { class: 'zy-foot' }, copyRep(), btn('Скачать .txt', () => repDownload(text), 'small ghost', 'download'), h('span', { class: 'st-sub', text: 'Перечитайте перед отправкой.' }))));
  };
  const run = async () => {
    const list = sites.value.split(/[\s,]+/).filter(Boolean).slice(0, 3);
    sitesN = list.length; busy = true; draw();
    const r = await guarded(() => api('report', { sites: list, hide, build: BUILD.split('-').pop(), speed: openReport() }));
    busy = false;
    if (r) text = r.text;
    draw();
  };
  const form = zsCard('Собрать отчёт', null,
    h('div', { class: 'st-inc' }, ['Версии интерфейса и nfqws2', 'Состояние сервиса', 'Замечания к конфигу', 'Профили и стратегии', 'Скорость интерфейса', 'Проверка сайтов, если указаны'].map((t) => h('span', { class: 'chip', text: t }))),
    h('div', { class: 'zf-form' },
      zsLine(false, 'Проверить сайты', h('div', { class: 'zf-row' }, h('div', { class: 'row zf-in' }, sites))),
      zsLine(false, 'Имена сайтов', hideBox),
      h('div', { class: 'zf-foot' }, make, h('span', { text: 'Проверка сайтов занимает до 20 секунд.' }))));
  sites.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !busy) run(); });
  const goLink = (href, title, sub, em) => h('a', { href, target: '_blank', rel: 'noopener' }, h('b', { text: title }), h('span', { text: sub }), h('em', { text: em }));
  drawHide();
  draw();
  content.append(zsPage('Отчёт для помощи', vdBox, h('div', { class: 'st-wide' }, resBox,
    h('div', { class: 'st-col' }, zsCard('Куда отправить', null, h('div', { class: 'st-links' },
      goLink('https://t.me/nfqws2_ui', 'Чат в Telegram', 'быстрее всего: вопрос и отчёт одним сообщением', 't.me/nfqws2_ui'),
      goLink(REPO + '/issues/new/choose', 'Issue на GitHub', 'если это ошибка интерфейса', 'github.com')))))));
}

async function paneReport(content) {
  if (getLook().variant === 'z') return zPaneReport(content);
  const sites = h('input', { class: 'input mono grow', placeholder: 'до трёх сайтов через пробел — необязательно', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Сайты для проверки' });
  const hide = h('input', { type: 'checkbox', id: 'rep-hide' });
  const ta = h('textarea', { class: 'input mono', rows: 22, readonly: true, style: 'width:100%;resize:vertical;font-size:var(--fs-xs)', hidden: true });
  // the finished report is a block of its own: heading with two equal small buttons, a note, the text
  const acts = h('section', { class: 'panel', hidden: true },
    h('div', { class: 'panel-h' }, h('h2', { text: 'Отчёт' }), h('span', { class: 'grow' }),
      copyBtn(() => ta.value, 'Копировать', 'small'),
      btn('Скачать .txt', () => { const a = h('a', { href: URL.createObjectURL(new Blob([ta.value], { type: 'text/plain' })), download: 'nfqws2-report.txt' }); document.body.append(a); a.click(); a.remove(); }, 'small', 'download')),
    h('p', { class: 'sm muted', text: 'Перечитайте перед отправкой: отчёт никуда не уходит сам, его отправляете вы.' }));
  const make = btn('Собрать отчёт', async () => {
    make.disabled = true;
    const r = await guarded(() => api('report', { sites: sites.value.split(/[\s,]+/).filter(Boolean).slice(0, 3), hide: hide.checked, build: BUILD.split('-').pop(), speed: openReport() }));
    make.disabled = false;
    if (!r) return;
    ta.value = r.text; ta.hidden = false; acts.hidden = false;
    acts.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, 'primary', null);
  content.append(
    h('div', { class: 'vh' }, h('h1', { text: 'Отчёт для помощи' })),
    panel(null, null,
      h('p', { class: 'sm muted', text: 'Текст, который можно приложить к вопросу в чате или в issue: версии, состояние сервиса, замечания к конфигу, профили, названия списков, мониторинг, итоги подборов, скорость интерфейса. Паролей, токена Telegram, внешнего адреса и содержимого списков в нём нет.' }),
      h('div', { class: 'frow' }, h('span', { class: 'lbl', text: 'Проверить сайты' }), sites),
      h('div', { class: 'frow' }, h('span', { class: 'lbl', text: 'Имена сайтов' }), h('label', { class: 'chk' }, hide, 'заменить на «сайт-1», «сайт-2»…')),
      h('div', { class: 'row' }, make)),
    acts);
  acts.append(ta);
}
