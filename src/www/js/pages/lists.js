'use strict';
// Interface: page: lists of sites and addresses.
// A plain script, loaded by index.html in a fixed order (see the list there); its names are shared by all.

// ============ Сайты: менеджер списков ============


const LIST_GROUPS = [['kind', 'Сайты и IP'], ['profile', 'По профилям'], ['none', 'Без групп']];
const LIST_SORTS = [['name', 'По имени'], ['n', 'По записям'], ['own', 'Свой']];
const listSortOf = () => (['n', 'own'].includes(getLook().listSort) ? getLook().listSort : 'name');
const listGroupOf = () => (['kind', 'profile', 'none'].includes(getLook().listGroup) ? getLook().listGroup : 'kind');
function listSorted(arr, order = listSortOf()) {
  const own = S.state.list_order || [];
  const pos = (n) => { const i = own.indexOf(n); return i < 0 ? own.length : i; };
  const byName = (a, b) => a.name.localeCompare(b.name);
  const cmp = order === 'n' ? (a, b) => (b.entries || 0) - (a.entries || 0) || byName(a, b) : order === 'own' ? (a, b) => pos(a.name) - pos(b.name) || byName(a, b) : byName;
  return [...arr].sort(cmp);
}
const listNameHit = (l, q) => (l.name + ' ' + (LIST_NAMES[l.name] || '')).toLowerCase().includes(q);
const listShown = (q) => { const L = S.state.lists; return q && L.some((l) => listNameHit(l, q)) ? L.filter((l) => listNameHit(l, q)) : L; };
async function listOrderMove(name, target, after, redraw) {
  const sort = listSortOf();
  const cur = listSorted(S.state.lists, sort).map((l) => l.name);
  const order = cur.filter((n) => n !== name);
  order.splice(order.indexOf(target) + (after ? 1 : 0), 0, name);
  if (order.join('\n') === cur.join('\n')) return;
  const was = S.state.list_order;
  S.state.list_order = order;
  if (sort !== 'own') setLook({ listSort: 'own' });
  redraw();
  try { S.state.list_order = (await api('list_order', { order })).list_order; } catch (e) { S.state.list_order = was; if (sort !== 'own') setLook({ listSort: sort }); redraw(); toast('Порядок не сохранён: ' + e.message, { err: true }); }
}
function listOrderBind(box, redraw) {
  let from = null;
  const items = () => [...box.querySelectorAll('[data-lo]')];
  const target = (e) => { const t = e.target.closest('[data-lo]'); return t && from && t.dataset.lo !== from.dataset.lo && t.dataset.seg === from.dataset.seg ? t : null; };
  const clear = () => box.querySelectorAll('.drop-before, .drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after'));
  const below = (t, e) => { const r = t.getBoundingClientRect(); return e.clientY > r.top + r.height / 2; };
  box.addEventListener('dragstart', (e) => { from = e.target.closest?.('[data-lo][draggable="true"]'); if (!from) return; from.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', from.dataset.lo); });
  box.addEventListener('dragend', () => { from?.classList.remove('dragging'); from = null; clear(); });
  box.addEventListener('dragover', (e) => { const t = target(e); clear(); if (!t) return; e.preventDefault(); t.classList.add(below(t, e) ? 'drop-after' : 'drop-before'); });
  box.addEventListener('drop', (e) => { const t = target(e); clear(); if (!t) return; e.preventDefault(); listOrderMove(from.dataset.lo, t.dataset.lo, below(t, e), redraw); });
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-mv]');
    if (!b) return;
    e.preventDefault();
    const it = b.closest('[data-lo]'), seg = items().filter((x) => x.dataset.seg === it.dataset.seg), i = seg.indexOf(it), j = i + Number(b.dataset.mv);
    if (j < 0 || j >= seg.length) return;
    listOrderMove(it.dataset.lo, seg[j].dataset.lo, j > i, () => { redraw(); (box.isConnected ? box : document).querySelector(`[data-lo="${CSS.escape(it.dataset.lo)}"] [data-mv="${b.dataset.mv}"]`)?.focus(); });
  });
}
const listMoveBtns = () => [btn('', null, 'small icon ghost', 'up', { title: 'Выше', 'aria-label': 'Выше', 'data-mv': '-1' }), btn('', null, 'small icon ghost', 'down', { title: 'Ниже', 'aria-label': 'Ниже', 'data-mv': '1' })];
function listOrderCtl(phone, onEdit) {
  const own = listSortOf() === 'own', g = listGroupOf();
  if (own && g === 'profile') return h('p', { class: 'lo-hint', text: 'Свой порядок меняют в группах «Сайты и IP» или «Без групп»' });
  if (g === 'profile' || !phone) return null;
  return S.lnavEd ? h('div', { class: 'lo-ed' }, h('span', { text: 'Стрелками поднимите или опустите список' }), btn('Готово', () => { S.lnavEd = false; onEdit(); }, 'small'))
    : h('div', { class: 'lo-ed' }, btn('Изменить порядок', () => { S.lnavEd = true; onEdit(); }, 'small'));
}


async function createList(initial = '') {
  const name = await askText('Новый список', { value: initial, ok: 'Создать', hint: 'Имя: латиница, цифры, _ и -.' });
  if (!name) return null;
  const r = await guarded(() => api('list_create', { name: name.trim() }));
  if (!r) return null;
  await loadState();
  if (!initial) go('#/sites/' + encodeURIComponent(r.name));
  return r.name;
}

async function importListFile(file) {
  if (!file) return;
  if (file.size > 5 * 1048576) { toast('Файл больше 5 МБ', { err: true }); return; }
  const text = await file.text();
  const name = await createList(file.name.replace(/\.(list|txt)$/i, '').replace(/[^A-Za-z0-9_-]/g, '_'));
  if (!name) return;
  if (await guarded(() => api('list_save', { name, content: text, note: 'импорт из файла ' + file.name }), 'Список импортирован')) {
    await loadState();
    go('#/sites/' + encodeURIComponent(name));
  }
}

// Одинаковые записи в нескольких списках, конфликты «включено и исключено», записи, покрытые доменом из другого списка
async function viewDups(content, r) {
  content.replaceChildren(spinner('Ищу повторы по всем спискам…'));
  const data = await api('dup_scan');
  const onlyUsed = r.q.get('all') !== '1';
  const items = data.items.filter((x) => !onlyUsed || (x.kind === 'covered' ? x.used >= 2 : x.used >= 2 || x.kind === 'conflict'));
  const kinds = {
    conflict: ['Конфликт', 'bad', 'Сайт одновременно в списке для обхода и в исключениях: исключение побеждает, обход для него не работает.'],
    dup: ['Повтор', 'warn', 'Одна и та же запись в нескольких списках.'],
    covered: ['Лишняя', '', 'Запись уже покрыта доменом из другого списка — поддомены учитываются автоматически.'],
  };
  const counts = { conflict: 0, dup: 0, covered: 0 };
  items.forEach((x) => counts[x.kind]++);
  const remove = async (list, entry) => {
    if (!await guarded(() => api('list_remove', { name: list, items: [entry] }))) return;
    toast(`Убрано из ${listName(list)}: ${entry}`, { undo: () => undoLast(false) });
    await loadState().catch(() => {});
    viewDups(content, r);
  };
  const role = (ln) => {
    const m = data.lists[ln];
    if (!m?.used) return 'не используется';
    return m.roles.includes('exclude') ? 'исключения' : 'обход';
  };
  const listChip = (ln, entry) => h('span', { class: 'chip ' + (data.lists[ln]?.roles.includes('exclude') ? 'warn' : data.lists[ln]?.used ? 'accent' : '') },
    h('a', { href: '#/sites/' + encodeURIComponent(ln), style: 'color:inherit', text: `${listName(ln)} · ${role(ln)}` }),
    h('button', { class: 'x', type: 'button', text: '×', title: `Убрать «${entry}» из ${ln}`, 'aria-label': `Убрать из ${ln}`, onclick: () => remove(ln, entry) }));
  // Массовое действие: убрать лишние записи (покрытые доменом из другого списка) разом по каждому списку
  const coveredByList = {};
  for (const x of items) if (x.kind === 'covered') for (const [ln, entry] of Object.entries(x.where)) (coveredByList[ln] ||= []).push(entry);
  content.replaceChildren(
    h('div', { class: 'vh' }, h('h1', { text: 'Дубликаты и конфликты' }),
      counts.conflict ? chip(plural(counts.conflict, 'конфликт', 'конфликта', 'конфликтов'), 'bad') : null,
      counts.dup ? chip(plural(counts.dup, 'повтор', 'повтора', 'повторов'), 'warn') : null,
      counts.covered ? chip(plural(counts.covered, 'лишняя', 'лишние', 'лишних')) : null,
      h('span', { class: 'grow' }),
      h('label', { class: 'row sm' }, h('input', { type: 'checkbox', checked: !onlyUsed, onchange: (e) => go('#/sites/~dups' + (e.target.checked ? '?all=1' : '')) }), 'включая неиспользуемые списки')),
    h('p', { class: 'sm muted', text: 'Поиск по всем спискам сайтов. Повторы внутри одного списка показывает сам список («Исправить автоматически»). Каждое удаление можно отменить.' }),
    Object.keys(coveredByList).length ? h('div', { class: 'row' }, h('span', { class: 'sm muted', text: 'Лишние записи:' }),
      Object.entries(coveredByList).map(([ln, entries]) => btn(`убрать ${entries.length} из ${listName(ln)}`, async () => {
        if (!await ask(`Убрать из ${ln} ${plural(entries.length, 'запись', 'записи', 'записей')}, которые уже покрыты доменами из других списков?`, 'Убрать', 'danger')) return;
        if (!await guarded(() => api('list_remove', { name: ln, items: entries }))) return;
        toast(`Убрано из ${listName(ln)}: ${entries.length}`, { undo: () => undoLast(false) });
        await loadState().catch(() => {});
        viewDups(content, r);
      }, 'small', 'wand'))) : null,
    items.length ? panel(null, null, h('div', { class: 'scroll' }, h('table', { class: 'tbl' },
      h('thead', {}, h('tr', {}, h('th', { text: 'Сайт' }), h('th', { text: 'Что' }), h('th', { text: 'Где (× — убрать оттуда)' }))),
      h('tbody', {}, items.slice(0, 400).map((x) => h('tr', {},
        h('td', {}, h('button', { class: 'btn ghost small mono', type: 'button', text: x.domain, title: 'Проверить сайт', onclick: () => checkHost(x.domain) })),
        h('td', {}, chip(kinds[x.kind][0], kinds[x.kind][1]), h('div', { class: 'sm muted', text: x.kind === 'covered' ? `покрыт «${x.parent}» из ${x.parent_in.map(listName).join(', ')}` : kinds[x.kind][2] })),
        h('td', {}, h('div', { class: 'chips' }, Object.entries(x.where).map(([ln, entry]) => listChip(ln, entry))))))))),
      items.length > 400 ? h('p', { class: 'sm muted', text: `Показаны первые 400 из ${items.length}.` }) : null)
      : notice('ok', 'Повторов и конфликтов нет', onlyUsed ? 'Среди используемых списков всё чисто.' : 'Во всех списках всё чисто.'));
}

async function importListUrl() {
  const url = await askText('Список по ссылке', { value: 'https://', ok: 'Дальше', hint: 'Ссылка на список сайтов или IP. Он будет обновляться по ней раз в сутки.' });
  if (!url || url === 'https://') return;
  const guess = (url.split('/').pop() || 'imported').replace(/\.(list|txt|lst)$/i, '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 40);
  const name = await createList(guess);
  if (!name) return;
  if (!await guarded(() => api('sub_set', { list: name, url }))) return;
  toast('Скачиваю…');
  const r = await guarded(() => api('sub_run', { list: name }));
  if (r?.result?.status !== 'ok') toast('Не скачалось: ' + (r?.result?.error || ''), { err: true });
  await loadState();
  go('#/sites/' + encodeURIComponent(name));
}

async function drawList(content, name, opts = {}) {
  let dups = opts.dups;
  let meta = S.state.lists.find((l) => l.name === name);
  if (!meta || !meta.exists) { content.replaceChildren(notice('bad', 'Списка нет', name)); return; }
  let data = await api('list_get', { name });
  const isIp = meta.kind === 'ip';
  let raw = !!getLook().listText;   // «Списком» / «Текстом» — как выбирали в прошлый раз в этом браузере
  let filter = opts.hl || '';
  let sortMode = 'file';
  const selected = new Set();

  // переключатель «Списком / Текстом» и число записей рисует draw()
  const viewSlot = h('span', { class: 'row' });
  const moreList = h('div', { class: 'menu-list', hidden: true, role: 'menu', style: 'right:0;left:auto' });
  const more = h('span', { class: 'menu' }, btn('', () => { moreList.hidden = !moreList.hidden; }, 'small icon', 'down', { 'aria-haspopup': 'menu', title: 'Ещё: переименовать, копия, очистить, удалить', 'aria-label': 'Ещё' }), moreList);
  const moreItem = (label, fn, attrs = {}) => h('button', { type: 'button', role: 'menuitem', text: label, onclick: () => { moreList.hidden = true; fn(); }, ...attrs });
  // недоступный пункт — серый, причина прямо в нём: подсказку при наведении на телефоне не увидеть
  const offItem = (label, why) => h('button', { type: 'button', role: 'menuitem', disabled: true },
    h('span', { class: 'stack lines' }, label, h('span', { class: 'sm faint', style: 'white-space:normal', text: why })));
  const STOCK_WHY = 'Стандартный список nfqws2-keenetic: на него ссылается стандартный конфиг, без файла nfqws2 не запустится. Очистить можно';
  moreList.append(meta.stock ? offItem('Переименовать', 'Стандартный список — сделайте копию под новым именем') : moreItem('Переименовать', () => renameList()),
    moreItem('Сделать копию', () => copyList()),
    moreItem('Очистить список', () => clearList()),
    meta.removable ? moreItem('Удалить список', () => deleteList())
      : offItem('Удалить список', meta.stock ? STOCK_WHY : 'Список читают профили — сначала отключите его от них'));
  // Full screen, as in «Конфиг целиком»: the list with its bar on the whole browser window; Esc or the same button —
  // back. Not on a phone (there the list already spans the width). While full, the panel lives in <body>: inside main
  // (a size container) a fixed box may be held by main's frame. Survives a redraw; leaving the page ends it (router).
  const fsBtn = h('button', { type: 'button', class: 'btn small icon lst-fs', onclick: () => setFull(!panelEl.classList.contains('full')) });
  const topSave = h('span', { class: 'lfs-only' });   // «Сохранить» in the bar while full, in the text view

  async function runSub() {
    const r = await guarded(() => api('sub_run', { list: name }));
    if (!r) return;
    const s = r.result;
    if (s?.status === 'ok') toast(s.changed ? `Обновлено: +${s.changed.added} −${s.changed.removed}` : 'Список уже актуален');
    else toast('Не обновлено: ' + (s?.error || 'неизвестная ошибка'), { err: true });
    await loadState();
    route();
  }
  const zTop = h('div', { class: 'ls-cards' });
  const zCount = h('h2');
  const zHint = h('span', { text: isIp ? 'адрес или подсеть на строку' : 'домен на строку, поддомены входят сами' });
  const zSide = h('div', { class: 'ls-cards' });
  const zyH = h('div', { class: 'zy-h' }, zCount, zHint, h('span', { class: 'grow' }), topSave, fsBtn);
  const panelEl = h('section', { class: 'zy-box ph-box ls-box z-fit lpanel' }, zyH);
  const body = { replaceChildren: (...kids) => panelEl.replaceChildren(zyH, ...kids.flat().filter(Boolean)) };
  const zHead = h('div', { class: 'pf-head' }, h(opts.h1 ? 'h1' : 'h2', {}, listName(name), h('span', { class: 'ls-file', text: name })), h('span', { class: 'grow' }),
    h('div', { class: 'acts' }, btn('История', () => openHistory(name, reload), 'small', 'history'), more, viewSlot));
  content.replaceChildren(zHead, zTop, h('div', { class: 'ls-cards' }, panelEl, zSide));
  function drawZSide() {
    const sub = (S.state.subs || []).find((x) => x.list === name);
    const setUrl = async (url) => { if (!await guarded(() => api('sub_set', { list: name, url }))) return false; await loadState(); return true; };
    const subCard = h('section', { class: 'zy-box' }, h('div', { class: 'zy-h' }, h('h2', { text: 'Обновление' }), h('span', { text: sub ? 'по ссылке, раз в сутки' : 'вручную' })),
      h('div', { class: 'ls-x' }, sub
        ? [h('p', {}, h('a', { class: 'mono', href: sub.url, target: '_blank', rel: 'noopener', text: sub.url })),
          h('p', { class: sub.status === 'error' ? 'bad-t' : null, text: sub.last ? `${fmtDate(sub.last)}: ` + (sub.status === 'ok' ? plural(sub.count || 0, 'запись', 'записи', 'записей') + (sub.changed ? ` (+${sub.changed.added} −${sub.changed.removed})` : ', без изменений') : sub.error || '') : 'Ещё не обновлялся.' })]
        : h('p', { text: 'Список правится только здесь. Можно подключить ссылку: роутер будет скачивать список по ней раз в сутки, в 04:05.' })),
      h('div', { class: 'zy-foot' }, sub
        ? [btn('Обновить сейчас', runSub, 'small', 'refresh'),
          btn('Изменить', async () => { const url = await askText('Ссылка на список', { value: sub.url, ok: 'Сохранить', hint: 'Список обновляется по ней раз в сутки, в 04:05.' }); if (url && url !== sub.url && await setUrl(url)) route(); }, 'small ghost'),
          btn('Отключить', async () => { if (await ask('Больше не обновлять список по ссылке? Сами записи останутся.', 'Отключить') && await setUrl('')) route(); }, 'small ghost')]
        : btn('Обновлять по ссылке', async () => {
          const url = await askText('Обновлять по ссылке', { value: 'https://', ok: 'Подключить', hint: 'Ссылка на список. Он будет обновляться по ней раз в сутки, в 04:05.' });
          if (!url || url === 'https://') return;
          if (await setUrl(url)) { toast('Скачиваю…'); await runSub(); }
        }, 'small', 'download')));
    zSide.replaceChildren(zlWhoCard(meta), subCard, zlHelpCard(isIp));
  }
  drawZSide();
  const spot = document.createComment('list');
  function setFull(on) {
    S.listFull = on ? name : null;
    if (on && panelEl.parentNode !== document.body) { panelEl.replaceWith(spot); document.body.append(panelEl); }
    if (!on && spot.parentNode) spot.replaceWith(panelEl);
    panelEl.classList.toggle('full', on);
    document.documentElement.classList.toggle('cfg-fs', on);   // the page behind does not scroll (no second scrollbar)
    fsLook(on);
    panelEl.querySelector('.ed-ta, #add-entry')?.focus();
  }
  function fsLook(on) {
    fsBtn.replaceChildren(icon(on ? 'shrink' : 'expand'));
    fsBtn.setAttribute('aria-label', on ? 'Обычный размер' : 'Во весь экран');
    fsBtn.dataset.tip = on ? 'Обычный размер (Esc)' : 'Во весь экран — список на всё окно браузера, выход по Esc';
  }
  fsLook(false);
  if (S.listFull === name) queueMicrotask(() => setFull(true));   // was full before the redraw
  // capture phase: runs before a dropdown, menu or dialog closes itself on the same Esc — then full screen stays
  document.addEventListener('keydown', function onEsc(e) {
    if (!panelEl.isConnected) { document.removeEventListener('keydown', onEsc, true); return; }
    if (e.key !== 'Escape' || !panelEl.classList.contains('full') || document.querySelector('.modal-bg, .dd-pop, .more-pop:not([hidden]), .menu-list:not([hidden])')) return;
    e.preventDefault();
    setFull(false);
  }, true);

  async function reload() {
    data = await api('list_get', { name });
    await loadState().catch(() => {});
    meta = S.state.lists.find((l) => l.name === name) || meta;
    dups = await zlDups();
    opts.refreshNav?.();
    drawZSide();
    draw();
  }
  async function renameList() {
    const to = await askText('Переименовать список', { value: name.replace(/\.list$/, ''), ok: 'Переименовать', hint: 'Имя: латиница, цифры, _ и -. Ссылки в конфиге обновятся сами.' });
    if (!to || to === name.replace(/\.list$/, '')) return;
    const r = await guarded(() => api('list_rename', { name, to }));
    if (!r) return;
    toast(r.conf_changed ? 'Переименовано, ссылки в конфиге обновлены — перезапустите nfqws2' : 'Переименовано');
    await loadState();
    go('#/sites/' + encodeURIComponent(r.name));
  }
  async function copyList() {
    const to = await askText('Копия списка', { value: name.replace(/\.list$/, '') + '-copy', ok: 'Создать копию', hint: 'Имя копии: латиница, цифры, _ и -.' });
    if (!to) return;
    const r = await guarded(() => api('list_copy', { name, to }), 'Копия создана');
    if (r) { await loadState(); go('#/sites/' + encodeURIComponent(r.name)); }
  }
  // очистить: файл остаётся (на стандартные ссылается конфиг nfqws2-keenetic), записи уходят
  async function clearList() {
    if (!data.content.trim()) { toast('Список и так пуст'); return; }
    if (!await ask(`Очистить ${name}? Файл останется пустым.` + (meta.used.length ? ' Профили, которые его читают, перестанут учитывать его записи сразу, без перезапуска.' : '')
      + ' Перед этим делается снимок, вернуть записи можно из «Истории».', 'Очистить', 'danger', 'trash')) return;
    if (await guarded(() => api('list_save', { name, content: '', note: 'список очищен' }), 'Список очищен')) { await loadState(); reload(); }
  }
  async function deleteList() {
    if (!await ask(`Удалить ${name}? Перед удалением делается снимок, вернуть можно из истории.`, 'Удалить', 'danger', 'trash')) return;
    if (await guarded(() => api('list_delete', { name }), 'Список удалён')) { await loadState(); go('#/sites'); }
  }

  function draw() {
    const all = data.content.split('\n');
    if (all[all.length - 1] === '') all.pop();
    const byLine = {};
    for (const x of data.issues) (byLine[x.line] ||= []).push(x);
    const fixable = data.issues.filter((x) => 'fix' in x).length;
    const nEnt = all.filter((l) => l.trim() && !/^\s*#/.test(l)).length;
    zCount.textContent = `Записи, ${fmtNum(nEnt)}`;
    viewSlot.replaceChildren(
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Вид' },
        h('button', { type: 'button', class: raw ? '' : 'on', text: 'Списком', onclick: () => { raw = false; setLook({ listText: false }); draw(); } }),
        h('button', { type: 'button', class: raw ? 'on' : '', text: 'Текстом', onclick: () => { raw = true; setLook({ listText: true }); draw(); } })), newTag('lists:text'));
    // замечания к списку — плашкой с кнопкой исправления
    const prNow = S.state.lists.find((l) => l.name === name)?.problems || {};
    const prText = [prNow.error && plural(prNow.error, 'ошибка', 'ошибки', 'ошибок'), prNow.warning && plural(prNow.warning, 'повтор', 'повтора', 'повторов'), prNow.info && plural(prNow.info, 'лишняя запись', 'лишние записи', 'лишних записей')].filter(Boolean).join(', ');
    const fixIt = async () => {
      const r = await guarded(() => api('list_fix', { name }));
      if (r) { toast(`Исправлено: ${r.fixed}`, { undo: () => undoLast(false) }); await reload(); }
    };
    zTop.replaceChildren(zlListVerdict(meta, prNow, prText, fixable ? btn(`Исправить (${fixable})`, fixIt, '', 'wand') : null, dups), zlListTiles(meta, all, byLine, dups));

    if (raw) {
      const issBox = h('div', {});
      const ed = codeEditor({ value: data.content, mode: 'list', maxHeight: 0, gutter: true, onInput: (v) => { setDirty(v !== data.content); relint(v); } });
      ed.ta.style.height = '62vh';
      const showIss = (list) => {
        ed.setIssues(list);
        issBox.replaceChildren(issuesListEl(list, (x) => {
          const lines = ed.ta.value.split('\n');
          const start = lines.slice(0, x.line).reduce((a, l) => a + l.length + 1, 0);
          ed.select(start, start + lines[x.line].length);
        }, (x) => 'строка ' + (x.line + 1)));
      };
      // большой список роутер проверяет секундами — тогда только при сохранении
      const relint = debounce(async (v) => { if (v.length > ED_PLAIN_CHARS) return; const r = await api('list_lint', { name, content: v }).catch(() => null); if (r) showIss(r.issues); }, 500);
      showIss(data.issues);
      const saveText = async () => {
        if (await guarded(() => api('list_save', { name, content: ed.ta.value }), 'Сохранено')) { setDirty(false); await reload(); }
      };
      ed.ta.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveText(); } });
      topSave.replaceChildren(btn('Сохранить', saveText, 'primary small', null, { title: 'Ctrl+S' }));
      body.replaceChildren(h('div', { class: 'ls-ed' }, ed.el, issBox), h('div', { class: 'zy-foot lfs-hide' },
        h('p', { class: 'sm', text: 'Одна запись на строку, # в начале — комментарий (Ctrl+/ ставит и снимает). Поддомены учитываются автоматически, ^домен — без поддоменов, «*» не поддерживается.' }), h('span', { class: 'grow' }),
        copyBtn(() => ed.ta.value, 'Копировать', 'small'), btn('Сохранить', saveText, 'primary small', null, { title: 'Ctrl+S' })));
      return;
    }

    topSave.replaceChildren();   // the list view saves each change at once
    const addInput = h('input', { class: 'input grow', id: 'add-entry', placeholder: isIp ? 'Добавить: 1.2.3.0/24, можно несколько через пробел' : 'Добавить: example.com, можно несколько через пробел', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Добавить записи' });
    const add = async () => {
      const items = addInput.value.split(/[\s,]+/).filter(Boolean);
      if (!items.length) return;
      const r = await guarded(() => api('list_add', { name, items }));
      if (!r) return;
      toast(r.changed ? `Добавлено: ${r.changed}` : 'Уже есть в списке');
      addInput.value = '';
      await reload();
    };
    addInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
    const search = h('input', { class: 'input list-search', id: 'list-filter', placeholder: 'Поиск в списке', value: filter, autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Поиск в списке' });
    const sortSel = h('select', { class: 'select', 'aria-label': 'Порядок', onchange: (e) => { sortMode = e.target.value; drawEntries(); } },
      [['file', 'Как в файле'], ['az', 'По алфавиту'], ['issues', 'Сначала с замечаниями']].map(([v, t]) => h('option', { value: v, text: t, selected: v === sortMode })));
    const bulk = h('div', { class: 'ls-bulk', hidden: true });
    const listBox = h('tbody');

    const drawBulk = () => {
      bulk.hidden = selected.size === 0;
      if (!selected.size) return;
      // выбор — по номерам строк, чтобы из повторов отмечался и удалялся только один
      const picked = [...selected].sort((a, b) => a - b);
      const items = [...new Set(picked.map((i) => all[i].trim()))];
      bulk.replaceChildren(h('b', { text: 'Выбрано: ' + picked.length }),
        targetMenu('Переместить в…', (to) => moveTo(items, to, false)),
        targetMenu('Копировать в…', (to) => moveTo(items, to, true)),
        btn('Удалить', () => removeLines(picked), 'small danger', 'trash'),
        h('span', { class: 'grow' }), btn('Снять выделение', () => { selected.clear(); drawEntries(); drawBulk(); }, 'small ghost'));
    };
    const removeLines = async (idx) => {
      const r = await guarded(() => api('list_remove_lines', { name, lines: idx.map((i) => ({ n: i, t: all[i] })) }));
      if (!r) return;
      selected.clear();
      toast(idx.length === 1 ? `Удалено: ${all[idx[0]].trim()}` : `Удалено: ${idx.length}`, { undo: () => undoLast(false) });
      reload();
    };
    const moveTo = async (items, to, copy) => {
      if (!to) return;
      const r = await guarded(() => api('list_move', { name, to, items, copy }));
      if (!r) return;
      toast(`${copy ? 'Скопировано' : 'Перенесено'} в ${to}: ${items.length}`);
      selected.clear();
      reload();
    };
    let dragFrom = null;
    const drawEntries = () => {
      const q = filter.trim().toLowerCase();
      let shown = all.map((l, i) => [l, i]).filter(([l]) => l.trim() && (!q || l.toLowerCase().includes(q)));
      if (sortMode === 'az') shown.sort((a, b) => a[0].trim().localeCompare(b[0].trim()));
      if (sortMode === 'issues') shown.sort((a, b) => (LEVEL_RANK[worst(byLine[b[1]])] || 0) - (LEVEL_RANK[worst(byLine[a[1]])] || 0));
      const canDrag = sortMode === 'file' && !q;
      const LIMIT = 500;
      const zMsg = (text) => h('tr', { class: 'cm' }, h('td', { colspan: '5', class: 'c-n', text }));
      listBox.replaceChildren(
        shown.slice(0, LIMIT).map(([l, i]) => {
          const t = l.trim();
          const isComment = t.startsWith('#');
          const iss = byLine[i];
          const lvl = worst(iss);
          const row = h('tr', { class: (isComment ? 'cm' : '') + (selected.has(i) ? ' sel-on' : '') + (opts.hl && t.replace(/^\^/, '') === opts.hl ? ' new' : ''), draggable: canDrag ? 'true' : null });
          if (canDrag) {
            row.addEventListener('dragstart', (e) => { dragFrom = i; row.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; });
            row.addEventListener('dragend', () => row.classList.remove('dragging'));
            row.addEventListener('dragover', (e) => { e.preventDefault(); row.classList.add('drop'); });
            row.addEventListener('dragleave', () => row.classList.remove('drop'));
            row.addEventListener('drop', (e) => { e.preventDefault(); row.classList.remove('drop'); reorder(dragFrom, i); });
          }
          const ck = isComment ? null : h('input', { type: 'checkbox', checked: selected.has(i), 'aria-label': 'Выбрать ' + t, onchange: (e) => { e.target.checked ? selected.add(i) : selected.delete(i); row.classList.toggle('sel-on', e.target.checked); drawBulk(); } });
          const host = t.replace(/^\^/, '').replace(/^\*\./, '');
          const cn = isComment || iss ? null : zlCross(dups, name, t);
          const note = isComment ? 'комментарий' : iss ? h('span', { class: lvl === 'error' ? 'bad-t' : 'warn-t', text: iss[0].msg, title: iss.map((x) => x.msg).join('\n') })
            : cn ? h('span', { class: cn[0] === 'warn' ? 'warn-t' : null }, cn[1]) : isIp ? '' : t.startsWith('^') ? 'без поддоменов' : 'и поддомены';
          row.append(h('td', { class: 'c-ck' }, ck), h('td', { class: 'c-g' }, canDrag ? h('span', { class: 'grip', title: 'Перетащите, чтобы изменить порядок' }, icon('grip')) : null),
            h('td', { class: 'c-e', text: t }), h('td', { class: 'c-n' }, note),
            h('td', { class: 'c-act' }, isComment ? null : h('div', { class: 'ph-acts' },
              isIp ? null : btn('Проверить', () => checkHost(host), 'small ghost', null, { title: 'Открывается ли сайт и каким профилем он пойдёт' }),
              btn('', () => removeLines([i]), 'small icon ghost', 'x', { title: 'Удалить', 'aria-label': 'Удалить ' + t }))));
          return row;
        }),
        shown.length > LIMIT ? zMsg(`Показаны первые ${LIMIT} из ${shown.length} — уточните поиск.`) : null,
        !shown.length ? zMsg(q ? 'Ничего не найдено' : 'Список пуст') : null);
    };
    const reorder = async (from, to) => {
      if (from == null || from === to) return;
      const lines = [...all];
      const [moved] = lines.splice(from, 1);
      lines.splice(to > from ? to - 1 : to, 0, moved);
      if (await guarded(() => api('list_save', { name, content: lines.join('\n'), note: 'порядок записей' }))) reload();
    };
    search.addEventListener('input', () => { filter = search.value; drawEntries(); });
    drawEntries();
    drawBulk();
    body.replaceChildren(h('div', { class: 'ls-add' }, addInput, btn('Добавить', add, 'primary', 'plus')),
      h('div', { class: 'ph-tools' }, search, h('span', { class: 'grow' }), sortSel), bulk,
      h('div', { class: 'scroll' }, h('table', { class: 'tbl ls-ent' }, h('thead', {}, h('tr', {}, h('th'), h('th'), h('th', { text: 'Запись' }), h('th', { text: 'Что ловит и где ещё' }), h('th'))), listBox)),
      h('div', { class: 'zy-foot' }, h('p', { class: 'sm', text: 'Порядок меняется перетаскиванием за ⋮⋮. nfqws2 перечитывает списки сам — перезапуск не нужен.' })));
    if (opts.hl) requestAnimationFrame(() => listBox.querySelector('tr.new')?.scrollIntoView({ block: 'center' }));
  }
  draw();

  function targetMenu(label, onPick) {
    const wrap = h('span', { class: 'menu' });
    const list = h('div', { class: 'menu-list', hidden: true, role: 'menu' });
    const others = S.state.lists.filter((l) => l.name !== name && l.editable && l.kind === meta.kind);
    const item = (l) => h('button', { type: 'button', role: 'menuitem', onclick: () => { list.hidden = true; onPick(l.name); } }, h('span', { text: listName(l.name) }), h('span', { class: 'faint mono sm', text: l.name }));
    list.append(h('div', { class: 'nav-h', text: 'Используемые' }), others.filter((l) => l.used.length).map(item),
      h('div', { class: 'nav-h', text: 'Другие' }), others.filter((l) => !l.used.length).map(item),
      h('button', { type: 'button', role: 'menuitem', text: '+ Новый список…', onclick: async () => { list.hidden = true; const n = await createList('new-list'); if (n) onPick(n); } }));
    const b = btn(label, () => { list.hidden = !list.hidden; b.setAttribute('aria-expanded', String(!list.hidden)); }, 'small', null, { 'aria-haspopup': 'menu', 'aria-expanded': 'false' });
    wrap.append(b, list);
    return wrap;
  }
}

// Подключение списка к профилю из менеджера списков
function attachMenu(meta) {
  const wrap = h('span', { class: 'menu' });
  const list = h('div', { class: 'menu-list', hidden: true, role: 'menu' });
  const profiles = S.state.conf_profiles.filter((p) => p.source && !meta.used.some((u) => u.profile === p.index));
  const opt = meta.kind === 'ip' ? 'ipset' : 'hostlist';
  for (const p of profiles) {
    for (const exclude of [false, true]) {
      list.append(h('button', { type: 'button', role: 'menuitem', onclick: async () => {
        list.hidden = true;
        await attachListToProfile(p, (exclude ? opt + '-exclude' : opt), meta.path);
      } }, h('span', { text: `#${p.index} ${profName(p)}` }), h('span', { class: 'faint sm', text: exclude ? 'как исключение' : 'как ' + (opt === 'ipset' ? 'IP' : 'сайты') })));
    }
  }
  const b = h('button', { class: 'chip add', type: 'button', text: '+ подключить к профилю', 'aria-haspopup': 'menu', onclick: () => { list.hidden = !list.hidden; } });
  wrap.append(b, list);
  return wrap;
}

async function attachListToProfile(p, opt, path) {
  await loadConf();
  const target = listTargetVar(p, opt);
  const toks = target.tokens();
  toks.splice(target.insertAt(toks), 0, `--${opt}=${path}`);
  const vars = target.build(toks);
  if (target.shared && !await ask('Подключить список?\n\n' + target.shared, 'Подключить')) return;
  if (await saveVars(vars, `список ${base(path)} подключён к профилю #${p.index}`)) {
    toast('Подключено. Перезапустите nfqws2, чтобы применить.');
    route(true);
  }
}

// Куда в конфиге дописывать списки профиля
function listTargetVar(p, opt) {
  const s = p.source;
  const v = S.conf.vars;
  if (s.source === 'NFQWS_ARGS_CUSTOM') {
    const parts = splitParts(tokensOf(v.NFQWS_ARGS_CUSTOM));
    return {
      tokens: () => [...parts[s.part - 1]],
      insertAt: (t) => t.findIndex((x) => /^--(payload|lua-desync|out-range|in-range)=/.test(x)) >= 0 ? t.findIndex((x) => /^--(payload|lua-desync|out-range|in-range)=/.test(x)) : t.length,
      build: (t) => { parts[s.part - 1] = t; return { NFQWS_ARGS_CUSTOM: joinParts(parts) }; },
    };
  }
  if (s.with === 'NFQWS_ARGS_IPSET' && opt.startsWith('ipset')) {
    return { tokens: () => tokensOf(v.NFQWS_ARGS_IPSET), insertAt: (t) => t.length, build: (t) => ({ NFQWS_ARGS_IPSET: t.join('\n') }), shared: 'IP-списки общие для профилей «QUIC по IP» и «HTTP/HTTPS по IP».' };
  }
  if (s.with === 'NFQWS_EXTRA_ARGS' && opt.startsWith('hostlist')) {
    const key = opt === 'hostlist-exclude' ? 'MODE_ALL' : 'MODE_LIST';
    return { tokens: () => tokensOf(v[key]), insertAt: (t) => t.length, build: (t) => ({ [key]: t.join('\n') }), shared: 'Списки сайтов общие для профилей «QUIC по сайтам» и «HTTP/HTTPS по сайтам».' };
  }
  const key = s.source;
  return {
    tokens: () => tokensOf(v[key]),
    insertAt: (t) => t.findIndex((x) => /^--(payload|lua-desync|out-range|in-range)=/.test(x)) >= 0 ? t.findIndex((x) => /^--(payload|lua-desync|out-range|in-range)=/.test(x)) : t.length,
    build: (t) => ({ [key]: t.join('\n') }),
    shared: key === 'NFQWS_ARGS' || key === 'NFQWS_ARGS_QUIC' ? `Переменная ${key} общая для двух профилей — список добавится в оба.` : null,
  };
}
