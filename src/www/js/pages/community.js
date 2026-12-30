'use strict';
// Interface: page: community strategies.
// A plain script, loaded by index.html in a fixed order (see the list there); its names are shared by all.

// ============ Стратегии сообщества: что сработало у абонентов того же провайдера ============
// База — отдельный репозиторий на GitHub. Поделиться — заполненная форма issue (токен на роутере не нужен);
// присланное проверяет GitHub Action. Из базы ничего не применяется без проверки подбором на этом роутере.

// Открыла сайт каждый раз (у записи истории — tries нет, там только такие)
const pickFull = (x) => x.ok > 0 && x.ok === (x.tries ?? x.ok);

// «Поделиться» у стратегии, открывшей сайт каждый раз; у взятой из базы — «Подтвердить» или «Не сработала»
function shareBtn(x, s, labelled = false) {
  if (s.proto === 'quic') return null;   // база сообщества пока принимает только TLS и HTTP
  const mode = !x.community ? 'share' : pickFull(x) ? 'confirm' : 'fail';
  const [text, ic, title] = {
    share: ['Поделиться', 'share', 'Отправить стратегию в базу сообщества: её будут пробовать абоненты вашего провайдера'],
    confirm: ['Подтвердить', 'ok', 'Стратегия из базы сообщества сработала и у вас — подтвердите, это поднимет её для других'],
    fail: ['Не сработала', 'bad', 'Стратегия из базы сообщества у вас не открыла сайт — отметьте, роутеры будут пробовать её позже других'],
  }[mode];
  const done = SHARED.get(shareKey(x, s));
  if (done) return chip(done, 'ok');
  const shown = labelled || mode !== 'share';
  const el = btn(shown ? text : '', () => shareStrategy(x, s, el), 'small' + (shown && mode !== 'fail' ? '' : ' ghost'), ic, { title, 'aria-label': text });
  return el;
}

// sent through the relay on this page load: the button gives way to a mark (pages redraw on polling)
const SHARED = new Map();
const shareKey = (x, s) => (s.host || '') + '|' + x.steps.join(' ');

// Что подбор взял из базы сообщества — одна строка под результатами; база пуста, а найдено рабочее — приглашение поделиться
function communityNote(s, best) {
  const c = s.community;
  if (!c || (s.state && ['running', 'starting'].includes(s.state))) return null;
  if (c.error) return h('p', { class: 'sm muted' }, 'Стратегии сообщества не проверялись: ' + c.error + '. ', h('a', { href: PAGES.comm[0], text: 'Подробнее' }));
  if (c.count) return null;
  if (best) {
    return h('div', { class: 'notice info' }, icon('share'), h('div', { class: 'grow' }, h('b', { text: `У вашего провайдера (AS${c.asn}) в базе пока 0 стратегий — ваша будет первой` }),
      h('div', { class: 't', text: 'Поделитесь найденной: её будут пробовать абоненты вашего провайдера. Перед отправкой видно всё, что уйдёт.' })),
      h('div', { class: 'notice-actions' }, shareBtn(best, s, true)));
  }
  return h('p', { class: 'sm muted' }, `Для вашего провайдера (AS${c.asn}) в базе сообщества стратегий пока нет. `, h('a', { href: PAGES.comm[0], text: 'Как поделиться своей' }));
}

// «Поделиться»: with the relay set up — straight into the base (what goes is shown in full); otherwise, or if the
// relay does not answer, the GitHub form as before. el — the button: it gives way to a mark after sending
async function shareStrategy(x, s, el) {
  const fail = !!x.community && !pickFull(x);
  const title = fail ? 'Стратегия не сработала' : x.community ? 'Подтвердить стратегию' : 'Отправить стратегию в общую базу?';
  const body = h('div', { class: 'stack modal-b' }, spinner('Определяю провайдера и сеть сайта…'));
  const send = btn('Отправить', null, 'primary', 'share', { disabled: true });
  const bg = modal(title, body, send);
  const info = await api('share_info', { host: s.host || '' }).catch((e) => ({ error: e.message }));
  if (s.asn) info.target_asn = s.asn;   // находка для целой сети, без сайта
  if (info.relay && info.asn) { shareRelayDialog(x, s, el, info, { fail, body, send, bg }); return; }
  shareGithub(x, s, info, { fail, body, send, bg });
}

// through the relay: provider, strategy, the site's network; the name only of a known site (the base's known.txt)
function shareRelayDialog(x, s, el, info, { fail, body, send, bg }) {
  const proto = s.proto === 'http' ? 'http' : 'tls';
  const kind = fail ? 'fails' : x.community ? 'works' : 'share';
  const name = h('input', { class: 'input', value: info.name || '', placeholder: 'аноним', maxlength: 24, style: 'max-width:220px', 'aria-label': 'Подпись в базе' });
  const auto = h('input', { type: 'checkbox', checked: !!info.auto });
  const site = s.host && info.host_known ? `сайт ${s.host}` : info.target_asn ? `сеть сайта — AS${info.target_asn}` : 'сайт не указывается';
  const err = h('div');
  send.disabled = false;
  send.onclick = async () => {
    if (info.hosting && !await ask(`Отправить под AS${info.asn}?\n\nЭто сеть хостинга «${info.provider}», а не провайдер: похоже, роутер ходит в интернет через VPN или туннель. Находка попадёт в базу для этой сети, и абоненты вашего провайдера её не увидят.\n\nЛучше сначала указать провайдера вручную на странице «Стратегии сообщества».`, 'Всё равно отправить', '')) return;
    send.disabled = true;
    err.replaceChildren();
    try {
      if (name.value.trim() !== (info.name || '') || auto.checked !== !!info.auto) await api('share_set', { name: name.value.trim(), auto: auto.checked });
      await api('share_send', { kind, steps: x.steps, proto, host: s.host || '', net: info.target_asn || null });
    } catch (e) {
      // the relay did not take it: the GitHub form is the way that still works
      err.replaceChildren(notice('warn', 'Не отправилось', e.message, btn('Через GitHub', () => { bg.close(); shareGithub(x, s, info, null); }, 'small', 'github')));
      send.disabled = false;
      return;
    }
    const mark = kind === 'share' ? 'отправлена · ждёт второго подтверждения' : 'учтено';
    SHARED.set(shareKey(x, s), mark);
    el?.replaceWith(chip(mark, 'ok'));
    toast(kind === 'share' ? 'Стратегия отправлена в базу' : 'Отметка отправлена');
    bg.close();
  };
  body.replaceChildren(
    h('p', { class: 'sm' }, 'Уйдёт: провайдер ', h('b', { text: `AS${info.asn}` }), info.provider ? ` (${info.provider})` : '', ', стратегия ',
      h('span', { class: 'mono', text: strategyLabel(x) }), `, ${site}.`, s.host && !info.host_known ? ' Имя сайта не уходит: его нет в списке известных.' : ''),
    h('pre', { class: 'box', style: 'white-space:pre-wrap;word-break:break-all', text: x.steps.join('\n') }),
    h('p', { class: 'sm muted', text: kind === 'share' ? 'Стратегия попадёт в подбор у других, когда её подтвердит второй роутер. Ваш адрес, устройства и списки не отправляются.'
      : kind === 'works' ? 'Подтверждение поднимает стратегию для абонентов вашего провайдера.' : 'Если стратегия не сработала у многих, роутеры будут пробовать её последней.' }),
    h('div', { class: 'row' }, h('span', { class: 'sm', text: 'Подпись' }), name, h('span', { class: 'sm muted', text: 'необязательно — так стратегия будет подписана в базе' })),
    info.auto ? null : h('label', { class: 'chk' }, auto, h('span', {}, h('b', { text: 'Дальше помогать базе самому' }), h('br'),
      h('span', { class: 'sm muted', text: 'раз в сутки — уверенно выученное обучением и отметки «сработала» для стратегий из базы' }))),
    err);
}

// Окно «Поделиться» через GitHub: что уйдёт в публичный issue — видно целиком; отправляет сам человек.
// ui — уже открытое окно (из shareStrategy); null — открыть своё (после неудачи приёмника)
function shareGithub(x, s, info, ui) {
  const proto = s.proto === 'http' ? 'http' : 'tls';
  const fail = !!x.community && !pickFull(x);
  const body = ui?.body || h('div', { class: 'stack modal-b' });
  const send = ui?.send || btn('Открыть форму', null, 'primary', 'ext');
  send.replaceChildren(icon('ext'), h('btn-l', {}, 'Открыть форму'));
  send.disabled = true;
  const bg = ui?.bg || modal(fail ? 'Стратегия не сработала' : x.community ? 'Подтвердить стратегию' : 'Поделиться стратегией', body, send);
  const asn = h('input', { class: 'input mono', value: info.asn || '', placeholder: '12389', style: 'max-width:120px', 'aria-label': 'AS провайдера' });
  const prov = h('input', { class: 'input grow', value: info.provider || '', placeholder: 'название провайдера', 'aria-label': 'Провайдер' });
  const withHost = h('input', { type: 'checkbox', checked: true });
  const pre = h('pre', { class: 'box', style: 'white-space:pre-wrap;word-break:break-all' });
  const tries = fail ? Math.max(x.tries || 1, x.ok + 1) : x.ok;
  const result = `${x.ok}/${tries}`;
  const fields = () => ({
    outcome: fail ? 'fails' : 'works', asn: asn.value.trim().replace(/^AS/i, ''), provider: prov.value.trim(), proto, target_host: withHost.checked ? s.host : '',
    target_asn: info.target_asn ? String(info.target_asn) : '', strategy: x.steps.join('\n'), result, nfqws2: info.nfqws2 || '', ui: info.ui || '',
  });
  const draw = () => {
    const f = fields();
    pre.textContent = [`AS провайдера: ${f.asn || '—'}${f.provider ? ' · ' + f.provider : ''}`, `Протокол: ${proto}`,
      `Сайт: ${f.target_host || 'не указан'}${f.target_asn ? ' · сеть AS' + f.target_asn : ''}`, `Результат: открылся ${x.ok} из ${tries}${fail ? ' — не сработала' : ''}`, '', f.strategy].join('\n');
    send.disabled = !/^\d{1,10}$/.test(f.asn);
  };
  [asn, prov].forEach((e) => e.addEventListener('input', draw));
  withHost.addEventListener('change', draw);
  send.onclick = () => {
    const f = fields();
    // AS и название провайдера запоминаем: в следующий раз и в подборе они уже будут
    if (f.asn !== String(info.asn || '') || f.provider !== (info.provider || '')) api('provider_set', { provider: f.provider, asn: f.asn }).then((r) => { if (S.state?.ui) S.state.ui.provider = r.provider; }).catch(() => {});
    const what = [`AS${f.asn}`, proto, f.target_host || strategyLabel(x)].join(' · ');
    const q = new URLSearchParams({ template: 'strategy.yml', title: (fail ? 'Не сработала · ' : x.community ? 'Подтверждаю · ' : '') + what, ...f });
    window.open(`${info.repo}/issues/new?${q}`, '_blank', 'noopener');
    bg.close();
  };
  body.replaceChildren(
    info.error ? notice('warn', 'Не всё удалось определить', info.error) : null,
    h('div', { class: 'row' }, h('span', { class: 'sm muted', text: 'Провайдер' }), asn, prov),
    !info.asn ? h('p', { class: 'sm muted', text: 'Номер AS провайдера определить не удалось — впишите его (узнать можно на bgp.he.net по своему адресу).' }) : null,
    s.host ? h('label', { class: 'chk' }, withHost, `указать сайт ${s.host}`) : null,
    pre,
    h('p', { class: 'sm faint' }, 'Откроется форма в ', h('a', { href: info.repo || '#', target: '_blank', rel: 'noopener', text: 'базе стратегий' }),
      ' на GitHub, уже заполненная, — проверьте и нажмите Create (нужен аккаунт GitHub). Issue публичный: в нём только то, что выше. Ваш IP-адрес не отправляется. ',
      fail ? 'Если стратегия не сработала у многих, роутеры будут пробовать её последней, а потом и вовсе перестанут. Если позже она у вас заработает — «Подтвердить» отменит эту отметку.'
        : x.community ? 'Подтверждение поднимает стратегию для других абонентов вашего провайдера.' : 'Стратегию проверит GitHub Action и добавит в базу; nfqws2-ui у абонентов вашего провайдера будет пробовать её при подборе.'));
  draw();
}

// «Ваш вклад» (mockup local/design/share.html, variant A): what this router gave the base, «help the base», the signature
function contribPanel(sh) {
  const st = sh.stats || { live: 0, waiting: 0, confirmed: 0, providers: 0 };
  const num = (n, label) => h('div', { class: 'contrib-n' }, h('b', { text: String(n) }), h('span', { text: label }));
  const auto = h('input', { type: 'checkbox', checked: !!sh.auto });
  const name = h('input', { class: 'input', value: sh.name || '', placeholder: 'аноним', maxlength: 24, style: 'max-width:220px', 'aria-label': 'Подпись в базе' });
  const save = cmShareSave(sh);
  auto.addEventListener('change', async () => {
    auto.disabled = true;
    await save({ auto: auto.checked }, auto.checked ? 'Роутер будет помогать базе' : 'Помощь базе выключена');
    auto.checked = !!sh.auto;
    auto.disabled = false;
  });
  name.addEventListener('change', () => save({ name: name.value.trim() }, 'Подпись сохранена'));
  const last = sh.last ? (sh.last.error ? `${fmtDate(sh.last.t)} · не отправилось: ${sh.last.error}`
    : `${fmtDate(sh.last.t)} · ${plural(sh.last.learned || 0, 'стратегия', 'стратегии', 'стратегий')}, ${plural(sh.last.works || 0, 'отметка', 'отметки', 'отметок')}`) : 'ещё не было';
  return panel('Ваш вклад', newTag('comm:share'),
    h('div', { class: 'contrib' }, num(st.live + st.waiting, plural(st.live + st.waiting, 'стратегия отправлена', 'стратегии отправлено', 'стратегий отправлено').replace(/^\d+\s/, '')),
      num(st.confirmed, plural(st.confirmed, 'роутер подтвердил', 'роутера подтвердили', 'роутеров подтвердили').replace(/^\d+\s/, '')), num(st.providers, plural(st.providers, 'провайдер', 'провайдера', 'провайдеров').replace(/^\d+\s/, ''))),
    st.waiting ? h('p', { class: 'sm muted', text: `${plural(st.waiting, 'стратегия ждёт', 'стратегии ждут', 'стратегий ждут')} второго подтверждения: в подбор у других они попадут, когда их подтвердит ещё один роутер.` }) : null,
    h('label', { class: 'chk' }, auto, h('span', {}, h('b', { text: 'Помогать базе' }), h('br'),
      h('span', { class: 'sm muted', text: 'Раз в сутки роутер отправляет стратегии, которые обучение уверенно выучило, и отметки «сработала» для стратегий из базы.' }))),
    h('dl', { class: 'contrib-dl' },
      h('dt', { text: 'Уходит' }), h('dd', { text: 'провайдер, стратегия, сеть сайта; имя сайта — только известных (YouTube, Discord и подобных)' }),
      h('dt', { text: 'Не уходит' }), h('dd', { text: 'адреса, устройства, ваши списки, остальные сайты' }),
      h('dt', { text: 'Последняя' }), h('dd', { text: last + (sh.queued ? ` · в очереди ${sh.queued}` : '') }),
      // what learn has learned well enough — it goes with the next daily send (only with the tick)
      sh.ready?.length ? [h('dt', { text: 'Готово' }), h('dd', {}, sh.ready.slice(0, 5).map((r) => h('div', { class: 'mono', text: `${r.host}${r.known ? '' : ' (имя не уйдёт, только сеть)'} · ${r.name}` })),
        sh.ready.length > 5 ? h('div', { text: `и ещё ${sh.ready.length - 5}` }) : null,
        h('div', { text: sh.auto ? 'уйдёт с ближайшей ночной отправкой' : 'уйдёт, если включить «Помогать базе»' }))] : null),
    h('div', { class: 'row' }, h('span', { class: 'sm', text: 'Подпись в базе' }), name, h('span', { class: 'sm muted', text: 'необязательно · до 24 знаков' })));
}

const strategyLabel = (x) => x.name || x.steps.map((t) => t.replace('--lua-desync=', '').split(':')[0]).join(' + ');

function asnEditor(cur, saved, detect, cancel) {
  const input = h('input', { class: 'input mono', value: cur ? String(cur) : '', placeholder: '12389', inputmode: 'numeric', style: 'max-width:120px', 'aria-label': 'Номер AS провайдера' });
  const found = h('div', { style: 'display:contents' });
  let ok = null;
  let seq = 0;
  const save = btn('Сохранить', async () => {
    if (!ok) return;
    save.disabled = true;
    const r = await guarded(() => api('provider_set', { asn: String(ok), lookup: true }));
    save.disabled = false;
    if (!r) return;
    if (S.state?.ui) S.state.ui.provider = r.provider;
    saved();
  }, 'small primary', null, { disabled: true });
  const check = async () => {
    const v = input.value.trim().replace(/^AS/i, '');
    const my = ++seq;
    ok = null;
    save.disabled = true;
    if (!/^\d{1,10}$/.test(v)) { found.replaceChildren(); return; }
    const r = await api('provider_asn', { asn: v }).catch(() => null);
    if (my !== seq) return;
    if (r?.name) {
      ok = r.asn;
      save.disabled = false;
      found.replaceChildren(h('div', { class: 'row sm' }, levelIcon('ok'), h('span', {}, `AS${r.asn} — `, h('b', { text: r.name }))));
    } else if (r) {
      found.replaceChildren(notice('warn', `Сети AS${v} нет`, 'Проверьте номер — возможно, ошибка в одной цифре.'));
    } else {
      found.replaceChildren(notice('warn', 'Не удалось проверить номер', 'RIPEstat не ответил — попробуйте ещё раз.'));
    }
  };
  let t = null;
  input.addEventListener('input', () => { clearTimeout(t); ok = null; seq++; save.disabled = true; t = setTimeout(check, 400); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { clearTimeout(t); check().then(() => save.click()); } else if (e.key === 'Escape') cancel(); });
  setTimeout(() => { input.focus(); if (input.value) check(); }, 0);
  return [h('div', { class: 'row' }, h('span', { class: 'sm muted', text: 'AS' }), input, save,
    btn('Определить', detect, 'small ghost', 'wand'), btn('Отмена', cancel, 'small ghost')),
  found,
  h('p', { class: 'sm muted', text: 'Нужен только номер — название сети подставится само. Номер видно на bgp.he.net или 2ip.ru, если открыть их с телефона или компьютера дома без VPN. Он сохранится на роутере и пойдёт в подбор и в базу вместо найденного.' })];
}

const CM_REPO = 'https://github.com/zemidala/nfqws2-strategies';

const cmWait = () => h('div', { class: 'cm-wait' }, spinner('Загружаю базу стратегий…'), skel(2, 5));
function cmWaitShare(make) {
  let box = null;
  try { box = make(JSON.parse(localStorage.getItem('nfqws-ui-comm-share')) || { auto: true }); } catch { box = make({ auto: true }); }
  box.classList.add('cm-wait-share');
  box.firstElementChild.append(h('span', { class: 'spin' }));
  box.inert = true;
  return box;
}

function cmPlace(body, keep, nodes) {
  const list = nodes.filter(Boolean);
  if (keep?.parentNode !== body) return body.replaceChildren(...list);
  [...body.children].forEach((e) => { if (e !== keep) e.remove(); });
  const at = list.indexOf(keep);
  keep.before(...list.slice(0, at));
  keep.after(...list.slice(at + 1));
}

let cmSaves = 0;
const cmShareSave = (sh) => async (data, ok) => { cmSaves++; if (await guarded(() => api('share_set', data), ok)) Object.assign(sh, data); };
const cmAsnInput = () => document.querySelector('main input[aria-label="Номер AS провайдера"]');
const cmNameEdited = (sh) => {
  const el = document.querySelector('main .stack > :not(.cm-wait-share) input[aria-label="Подпись в базе"]');
  return !!el && el.value.trim() !== (sh?.name || '');
};
const cmShareShape = (sh) => ({ relay: true, auto: !!sh.auto, stats: sh.stats || null, queued: sh.queued ? 1 : 0,
  last: sh.last ? { t: sh.last.t, learned: sh.last.learned || 0, works: sh.last.works || 0 } : null,
  ready: (sh.ready || []).slice(0, 6).map(() => ({ host: 'example.org', known: true, name: 'fake + multisplit' })) });
function cmLoader({ wait, draw, share }) {
  const stop = new AbortController();
  const { signal } = stop;
  let seq = 0, sh, shown = null;
  window.addEventListener('hashchange', () => stop.abort(), { once: true });
  const load = async (opts = {}) => {
    const my = ++seq, saves = cmSaves, editor = cmAsnInput();
    const late = () => my !== seq || signal.aborted;
    const base = api('community_get', opts, { signal }).catch((e) => ({ error: e.message, items: [] }));
    const mine = api('share_get', { force: !!opts.force }, { signal }).catch(() => null);
    const list = async () => {
      const d = await base;
      if (late() || (shown && cmAsnInput() && cmAsnInput() !== editor)) return;
      shown = d;
      draw(d, sh);
    };
    const contrib = async () => {
      const got = await mine;
      if (late() || (sh !== undefined && (saves !== cmSaves || cmNameEdited(sh) || JSON.stringify(got) === JSON.stringify(sh)))) return;
      sh = got;
      try { if (sh?.relay) localStorage.setItem('nfqws-ui-comm-share', JSON.stringify(cmShareShape(sh))); } catch {}
      share(shown || {}, sh);
    };
    await Promise.all([list(), contrib()]);
  };
  const open = async () => {
    const again = S.shownPageId === 'comm' && S.shownHash === location.hash;
    if (!again) wait();
    const first = load().catch((e) => { console.error(e); if (!signal.aborted) wait(e); });
    if (again) await first;
  };
  return { load, open };
}

const cmHowK = (sh, repo) => panel('Как это устроено', null, h('ul', { class: 'sm', style: 'margin:0;padding-left:18px;display:grid;gap:var(--sp-1)' },
    h('li', { text: 'DPI у провайдеров разный, поэтому стратегии собраны по номеру AS провайдера: здесь только те, что сработали у абонентов вашего.' }),
    h('li', { text: 'Подбор пробует их вместе с остальными (галочка «стратегии сообщества») — и автоподбор при поломке тоже. Применяется только то, что открыло сайт на вашем роутере.' }),
    h('li', { text: 'Поделиться: после подбора у стратегии, открывшей сайт каждый раз, — кнопка «Поделиться» (в результатах и в «Истории подборов»). У стратегии из базы, которая сработала и у вас, — «Подтвердить», которая не сработала, — «Не сработала».' + (sh === undefined || sh?.relay ? ' Аккаунт GitHub не нужен: роутер отправляет сам, а новая стратегия попадает в подбор у других после второго подтверждения.' : '') }),
    h('li', { text: 'Порядок: сначала подтверждённые за последние 60 дней; среди них — открывавшие тот же сайт, затем ту же сеть, затем по числу «подтвердили» за вычетом «не сработала». Стратегию, которая не сработала у большинства (и хотя бы у двоих), подбор не пробует.' }),
    h('li', {}, 'База — открытый репозиторий ', h('a', { href: repo, target: '_blank', rel: 'noopener', text: 'zemidala/nfqws2-strategies' }), '. Присланное проверяет GitHub Action: принимаются только шаги --lua-desync без путей к файлам.')));

async function viewCommunity(main) {
  if (getLook().variant === 'z') return zViewCommunity(main);
  const site = h('input', { class: 'input mono grow', placeholder: 'сайт для проверки, например rutracker.org', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Сайт для проверки', style: 'max-width:320px' });
  const body = h('div', { class: 'stack' }, spinner('Загружаю базу стратегий…'));
  main.append(h('div', { class: 'vh' }, h('h1', { text: 'Стратегии сообщества' })), body);
  const host = () => site.value.trim().replace(/^[a-z]+:\/\//i, '').replace(/[/?#].*$/, '');
  // проверка — обычным подбором, только по выбранному: отдельный nfqws2, трафик не затрагивается
  const test = async (steps, h0) => {
    const hh = host() || h0;
    if (!hh) { toast('Укажите сайт для проверки', { err: true }); site.focus(); return; }
    if (!await guarded(() => api('test_start', steps ? { host: hh, sets: [], steps, repeats: 3 } : { host: hh, sets: ['community'], repeats: 3 }))) return;
    go(pickHref(hh));
  };
  let shBox = null, howBox = null;
  const shWait = () => cmWaitShare(contribPanel);
  const wait = (e) => {
    shBox = shWait();
    howBox = cmHowK(undefined, CM_REPO);
    body.replaceChildren(...(e ? [notice('bad', 'Ошибка', e.message)] : [shBox, cmWait()]), howBox);
  };
  const share = (d, sh) => {
    if (!howBox) return;
    const next = sh?.relay ? contribPanel(sh) : h('i', { hidden: true });
    shBox?.replaceWith(next);
    shBox = next;
    const nextHow = cmHowK(sh, d.repo || CM_REPO);
    howBox.replaceWith(nextHow);
    howBox = nextHow;
  };
  const draw = (d, sh) => {
    const http = d.items.filter((x) => x.proto === 'http');
    const tls = d.items.filter((x) => x.proto === 'tls');
    const table = (items) => h('div', { class: 'scroll' }, h('table', { class: 'tbl' },
      h('thead', {}, h('tr', {}, h('th', { text: 'Стратегия' }), h('th', { class: 'wide', text: 'Где работала' }), h('th', { class: 'num', text: 'Подтвердили' }), h('th', { class: 'num', text: 'Не сработала' }), h('th', { text: 'Последний раз' }), h('th'))),
      h('tbody', {}, items.map((x) => h('tr', { class: x.skipped ? 'dim' : null },
        h('td', { style: 'min-width:150px' }, h('div', {}, x.name, x.skipped ? [' ', chip('подбор не пробует', 'bad')] : !x.fresh ? [' ', chip('давно не подтверждалась', 'warn')] : null), h('code', { class: 'sm muted', style: 'word-break:break-all', text: x.steps.map((t) => t.replace('--lua-desync=', '')).join('  ') })),
        h('td', { class: 'sm' }, x.targets.length ? x.targets.slice(0, 6).map((t) => h('div', { class: 'mono', text: [t.host, t.asn ? 'AS' + t.asn : null].filter(Boolean).join(' · ') })) : h('span', { class: 'muted', text: 'сайт не указан' }),
          x.targets.length > 6 ? h('div', { class: 'muted', text: `и ещё ${x.targets.length - 6}` }) : null),
        h('td', { class: 'num', text: x.reports }),
        h('td', { class: 'num', text: x.fails || '—', title: x.fails ? 'последний раз ' + x.last_fail : null }),
        h('td', { class: 'date', text: x.last || '—' }),
        h('td', {}, h('div', { class: 'row acts-row' },
          btn('Проверить', () => test(x.steps, x.targets.find((t) => t.host)?.host), 'small', 'play', { title: 'Прогнать эту стратегию на сайте из поля выше (или на сайте, где она работала)' }),
          btn('', () => copyText(x.steps.join('\n')), 'small ghost', 'copy', { title: 'Копировать', 'aria-label': 'Копировать' }))))))));
    const headBox = h('div', { style: 'display:contents' });
    const edit = () => headBox.replaceChildren(...asnEditor(d.asn, () => load({ force: true }), () => load({ redetect: true }), () => headBox.replaceChildren(...view())));
    const view = () => [!d.asn
      ? notice('warn', 'Провайдер не определён', 'Стратегии в базе разложены по провайдерам (номер AS). Роутер может узнать его по своему адресу у провайдера или через RIPEstat — сам адрес никуда не сохраняется. Или впишите номер сами.',
        h('div', { class: 'vc-act' }, btn('Определить', () => load({ detect: true }), 'small', 'wand'), btn('Указать', edit, 'small ghost', 'edit')))
      : h('div', { class: 'row' }, h('b', { text: `AS${d.asn}` }), d.provider ? h('span', { class: 'muted', text: d.provider }) : null, h('span', { class: 'grow' }),
        h('span', { class: 'sm muted', text: d.fetched ? 'база загружена ' + fmtDate(d.fetched) : '' }),
        btn('Изменить', edit, 'small ghost', 'edit'), newTag('comm:asn'),
        btn('Обновить', () => load({ force: true }), 'small', 'refresh')),
      d.asn && d.hosting ? notice('warn', 'Похоже, это не провайдер, а VPN или туннель', 'Запросы роутера уходят в интернет через сеть хостинга, поэтому здесь показаны стратегии для неё, а не для вашего провайдера, и ваши находки ушли бы в базу под этой сетью. Укажите номер AS вашего провайдера — название подставится само.',
        h('div', { class: 'vc-act' }, btn('Указать', edit, 'small', 'edit'))) : null];
    headBox.replaceChildren(...view());
    const head = headBox;
    const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener', text });
    const whole = d.page ? h('p', { class: 'sm muted' }, d.total ? `Во всей базе ${plural(d.total, 'стратегия', 'стратегии', 'стратегий')} для ${plural(d.providers || 0, 'провайдера', 'провайдеров', 'провайдеров')}. ` : '',
      d.mine ? [link(d.mine, `AS${d.asn} на GitHub`), ' · '] : null, link(d.page, 'все провайдеры')) : null;
    cmPlace(body, shBox, [
      shBox ??= sh === undefined ? shWait() : sh?.relay ? contribPanel(sh) : h('i', { hidden: true }),
      panel(null, null, head,
        d.error ? notice('warn', 'База не загрузилась', d.error + ' — попробуйте позже.') : null,
        // проверять нечего — поле и кнопку не показываем: серая кнопка без объяснения выглядит как поломка
        d.asn && !d.error && d.items.length ? h('div', { class: 'row' }, site, btn('Проверить', () => test(null), 'primary', 'play'),
          h('span', { class: 'sm muted grow note-wide', text: 'Подбор только по стратегиям из базы — до восьми, сначала открывавшие этот сайт или его сеть. Ваш трафик не затрагивается.' })) : null,
        whole),
      d.asn && !d.error && !d.items.length ? panel(null, null, h('p', { class: 'muted', text: `Для AS${d.asn} в базе пока ничего нет${d.total ? ` (всего в базе ${plural(d.total, 'стратегия', 'стратегии', 'стратегий')})` : ''}. Станьте первым: после удачного подбора нажмите «Поделиться».` })) : null,
      tls.length ? panel('HTTPS (TLS)', h('span', { class: 'sm muted num', text: plural(tls.length, 'стратегия', 'стратегии', 'стратегий') }), table(tls)) : null,
      http.length ? panel('HTTP', h('span', { class: 'sm muted num', text: plural(http.length, 'стратегия', 'стратегии', 'стратегий') }), table(http)) : null,
      howBox = cmHowK(sh, d.repo || CM_REPO)]);
  };
  const { load, open } = cmLoader({ wait, draw, share });
  await open();
}

// ============ Z: Стратегии сообщества ============

const cmDay = (s) => s ? `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}` : '—';
const cmLamp = (x) => x.skipped ? ['bad', 'Не сработала у большинства роутеров, подбор её не пробует']
  : !x.fresh ? ['warn', 'Давно не подтверждалась: последний раз больше 60 дней назад, подбор пробует её после свежих']
  : ['ok', 'Подтверждена за последние 60 дней: подбор пробует её среди первых'];
const cmCells = (x) => {
  const ok = Math.min(x.reports, 12), bad = Math.min(x.fails || 0, 12 - ok);
  const tip = `${plural(x.reports, 'роутер подтвердил', 'роутера подтвердили', 'роутеров подтвердили')}, что она открыла сайт` + (x.fails ? `\n${x.fails} — что не сработала, последний раз ${cmDay(x.last_fail)}` : '') + (x.first ? `\nВ базе с ${cmDay(x.first)}` : '');
  return h('div', { class: 'cm-marks' }, h('span', { class: 'cm-cells', title: tip }, Array.from({ length: ok }, () => h('i', { class: 'ok' })), Array.from({ length: bad }, () => h('i', { class: 'bad' }))),
    h('span', { text: `${x.reports} подтвердили` + (x.fails ? `, ${x.fails} не сработала` : '') }));
};
function cmWhere(x) {
  if (!x.targets.length) return h('span', { class: 'muted sm', text: 'сайт не указан' });
  const named = x.targets.filter((t) => t.host), rest = [...named.slice(5), ...x.targets.filter((t) => !t.host)];
  return h('div', { class: 'cm-where' }, named.slice(0, 5).map((t) => h('span', {}, t.host, t.asn ? [' ', h('small', { text: 'AS' + t.asn })] : null)),
    rest.length ? h('em', { title: 'Ещё сайты и сети, где она открывала:\n' + rest.map((t) => t.host ? `${t.host}, AS${t.asn}` : `сеть AS${t.asn}`).join('\n'), text: `и ещё ${rest.length}` }) : null);
}

function zContrib(sh) {
  const st = sh.stats || { live: 0, waiting: 0, confirmed: 0, providers: 0 };
  const sent = st.live + st.waiting;
  const save = cmShareSave(sh);
  const sw = h('button', { class: 'sw', type: 'button', role: 'switch', 'aria-checked': String(!!sh.auto), 'aria-label': 'Помогать базе', onclick: async () => {
    const on = !sh.auto;
    sw.disabled = true;
    await save({ auto: on }, on ? 'Роутер будет помогать базе' : 'Помощь базе выключена');
    sw.setAttribute('aria-checked', String(!!sh.auto));
    swText.textContent = sh.auto ? 'включено' : 'выключено';
    sw.disabled = false;
  } });
  const swText = h('span', { text: sh.auto ? 'включено' : 'выключено' });
  const name = h('input', { class: 'input', value: sh.name || '', placeholder: 'аноним', maxlength: 24, 'aria-label': 'Подпись в базе' });
  name.addEventListener('change', () => save({ name: name.value.trim() }, 'Подпись сохранена'));
  const last = sh.last ? (sh.last.error ? `${fmtDate(sh.last.t)}: не отправилось, ${sh.last.error}`
    : `${fmtDate(sh.last.t)}: ${plural(sh.last.learned || 0, 'стратегия', 'стратегии', 'стратегий')}, ${plural(sh.last.works || 0, 'отметка', 'отметки', 'отметок')}`) : 'ещё не было';
  const word = (n, a, b, c) => plural(n, a, b, c).replace(/^\d+\s/, '');
  const cells = [...Array(st.live).fill(['ok', 'в базе, подтверждена']), ...Array(st.waiting).fill(['warn', 'ждёт второго подтверждения'])];
  const stat = (label, n, sub, tc) => h('div', { class: 'cb-stat' }, h('small', { text: label }), h('b', { text: String(n) }), h('span', { text: sub }), tc);
  const line = (label, ...kids) => h('div', { class: 'cf-line cf-top' }, h('span', { class: 'cf-lbl au', text: label }), h('div', { class: 'au-set grow' }, ...kids));
  const list = (cls, ic, items) => h('ul', { class: cls }, items.map((t) => h('li', {}, icon(ic), h('span', { text: t }))));
  return h('section', { class: 'zy-box cm-box' }, h('div', { class: 'zy-h' }, h('h2', { text: 'Ваш вклад' }), newTag('comm:share')),
    h('div', { class: 'cb-stats' },
      stat('Отправлено', sent, sent ? (st.waiting ? `ждёт второго подтверждения: ${st.waiting}` : 'все в базе') : 'стратегий ещё не было',
        h('span', { class: 'cf-tc' }, cells.length ? cells.map(([k, t]) => h('i', { class: k, title: t })) : h('i', { class: 'wait', title: 'ещё ничего не отправлено' }))),
      stat('Подтвердили', st.confirmed, st.confirmed ? word(st.confirmed, 'роутер', 'роутера', 'роутеров') + ' отметили «сработала»' : 'других роутеров пока не было'),
      stat('Провайдеров', st.providers, st.providers ? 'под ними ваши находки в базе' : 'находок в базе нет')),
    h('div', { class: 'zf-form' },
      line('Помогать базе', h('div', { class: 'cb-sw' }, sw, swText),
        h('small', { text: 'Раз в сутки роутер отправляет стратегии, которые обучение уверенно выучило, и отметки «сработала» для стратегий из базы.' })),
      line('Последняя отправка', h('span', { class: 'cb-val' + (sh.last?.error ? ' bad' : ''), text: last + (sh.queued ? `, в очереди ${sh.queued}` : '') })),
      sh.ready?.length ? line('Готово к отправке', h('div', { class: 'cb-ready' },
        sh.ready.slice(0, 5).map((r) => h('div', { class: 'mono', text: `${r.host}${r.known ? '' : ' (имя не уйдёт, только сеть)'}: ${r.name}` })),
        sh.ready.length > 5 ? h('div', { text: `и ещё ${sh.ready.length - 5}` }) : null,
        h('small', { class: 'muted', text: sh.auto ? 'уйдёт с ближайшей ночной отправкой' : 'уйдёт, если включить «Помогать базе»' }))) : null,
      line('Что видит база', h('div', { class: 'cb-goes' },
        h('div', {}, h('small', { text: 'Уходит' }), list('yes', 'check', ['провайдер', 'стратегия', 'сеть сайта', 'имя сайта — только известных (YouTube, Discord и подобных)'])),
        h('div', {}, h('small', { text: 'Не уходит' }), list('no', 'x', ['адреса', 'устройства', 'ваши списки', 'остальные сайты'])))),
      line('Подпись', h('div', { class: 'cb-sig' }, name), h('small', { text: 'Необязательно, до 24 знаков.' }))));
}

function cmHowZ(d, sh) {
  const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener', text });
  return h('section', { class: 'zy-box cm-box' }, h('div', { class: 'zy-h' }, h('h2', { text: 'Как это устроено' })), h('ul', { class: 'hw' },
    h('li', { text: 'DPI у провайдеров разный, поэтому стратегии собраны по номеру AS провайдера: здесь только те, что сработали у абонентов вашего.' }),
    h('li', { text: 'Подбор пробует их вместе с остальными (галочка «стратегии сообщества») — и автоподбор при поломке тоже. Применяется только то, что открыло сайт на вашем роутере.' }),
    h('li', { text: 'Поделиться: после подбора у стратегии, открывшей сайт каждый раз, — кнопка «Поделиться» (в результатах и в «Истории подборов»). У стратегии из базы, которая сработала и у вас, — «Подтвердить», которая не сработала, — «Не сработала».' + (sh === undefined || sh?.relay ? ' Аккаунт GitHub не нужен: роутер отправляет сам, а новая стратегия попадает в подбор у других после второго подтверждения.' : '') }),
    h('li', { text: 'Порядок: сначала подтверждённые за последние 60 дней; среди них — открывавшие тот же сайт, затем ту же сеть, затем по числу «подтвердили» за вычетом «не сработала». Стратегию, которая не сработала у большинства (и хотя бы у двоих), подбор не пробует.' }),
    h('li', {}, 'База — открытый репозиторий ', link(d.repo || CM_REPO, 'zemidala/nfqws2-strategies'),
      d.mine && d.asn ? [', ', link(d.mine, `AS${d.asn} на GitHub`)] : null, d.page ? [', ', link(d.page, 'все провайдеры')] : null,
      '. Присланное проверяет GitHub Action: принимаются только шаги --lua-desync без путей к файлам.')));
}

async function zViewCommunity(main) {
  const body = h('div', { class: 'stack' }, spinner('Загружаю базу стратегий…'));
  main.append(h('div', { class: 'vh' }, h('h1', { text: 'Стратегии сообщества' })), body);
  const site = h('input', { class: 'input mono', placeholder: 'сайт для проверки, например rutracker.org', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Сайт для проверки' });
  const host = () => site.value.trim().replace(/^[a-z]+:\/\//i, '').replace(/[/?#].*$/, '');
  const test = async (steps, h0) => {
    const hh = host() || h0;
    if (!hh) { toast('Укажите сайт для проверки', { err: true }); site.focus(); return; }
    if (!await guarded(() => api('test_start', steps ? { host: hh, sets: [], steps, repeats: 3 } : { host: hh, sets: ['community'], repeats: 3 }))) return;
    go(pickHref(hh));
  };
  let shBox = null, howBox = null;
  const shWait = () => cmWaitShare(zContrib);
  const wait = (e) => {
    shBox = shWait();
    howBox = cmHowZ({});
    body.replaceChildren(...(e ? [notice('bad', 'Ошибка', e.message)] : [cmWait(), shBox]), howBox);
  };
  const share = (d, sh) => {
    if (!howBox) return;
    const next = sh?.relay ? zContrib(sh) : h('i', { hidden: true });
    shBox?.replaceWith(next);
    shBox = next;
    const nextHow = cmHowZ(d, sh);
    howBox.replaceWith(nextHow);
    howBox = nextHow;
  };
  const draw = (d, sh) => {
    const items = d.items || [];
    const based = d.fetched ? ` База загружена ${fmtDate(d.fetched)}.` : '';
    const head = d.asn ? `AS${d.asn}${d.provider ? ', ' + d.provider : ''}` : 'База сообщества';
    const vdBox = h('div', { style: 'display:contents' });
    const edit = () => vdBox.replaceChildren(zCheckVerdict('skip', head, 'Номер AS вашего провайдера', null, null,
      ...asnEditor(d.asn, () => load({ force: true }), () => load({ redetect: true }), () => vdBox.replaceChildren(verdict()))));
    const tools = () => [btn('Обновить', () => load({ force: true }), '', 'refresh'), btn('Изменить', edit, 'ghost', 'edit'), newTag('comm:asn')].filter(Boolean);
    const verdict = () => {
      if (!d.asn) return zCheckVerdict('warn', head, 'Провайдер не определён', 'Стратегии в базе разложены по провайдерам (номер AS). Роутер может узнать его по своему адресу у провайдера или через RIPEstat — сам адрес никуда не сохраняется. Или впишите номер сами.',
        [btn('Определить', () => load({ detect: true }), 'primary', 'wand'), btn('Указать', edit, '', 'edit')]);
      if (d.error) return zCheckVerdict('bad', head, 'База не загрузилась', `${d.error} — попробуйте позже.`, tools());
      if (d.hosting) return zCheckVerdict('warn', head, 'Похоже, это не провайдер, а VPN или туннель', 'Запросы роутера уходят в интернет через сеть хостинга, поэтому здесь показаны стратегии для неё, а не для вашего провайдера, и ваши находки ушли бы в базу под этой сетью. Укажите номер AS вашего провайдера — название подставится само.',
        [btn('Указать', edit, 'primary', 'edit'), btn('Обновить', () => load({ force: true }), '', 'refresh')]);
      if (!items.length) return zCheckVerdict('skip', head, `Для AS${d.asn} в базе пока ничего нет`, `${d.total ? `Всего в базе ${plural(d.total, 'стратегия', 'стратегии', 'стратегий')}. ` : ''}Станьте первым: после удачного подбора нажмите «Поделиться».${based}`, tools());
      const fresh = items.filter((x) => x.fresh && !x.skipped).length;
      return zCheckVerdict(fresh ? 'ok' : 'warn', head, `Для вашего провайдера ${plural(items.length, 'стратегия', 'стратегии', 'стратегий')}`,
        `${fresh === items.length ? (items.length === 1 ? 'Подтверждена' : 'Все подтверждены') + ' за последние 60 дней.' : `Свежих — ${fresh}.`} Подбор пробует их вместе с остальными, применяется только то, что открыло сайт у вас.${based}`, tools());
    };
    vdBox.replaceChildren(verdict());
    const ok = d.asn && !d.error;
    const rep = items.reduce((s, x) => s + x.reports, 0), fail = items.reduce((s, x) => s + (x.fails || 0), 0);
    const tls = items.filter((x) => x.proto === 'tls'), http = items.filter((x) => x.proto === 'http');
    const tiles = ok ? zCheckTiles([
      [items.length ? 'ok' : 'skip', 'Для вашего провайдера', String(items.length), `${tls.length} для HTTPS, ${http.length} для HTTP`],
      ['', 'Подтвердили', String(rep), 'отметок «сработала» от роутеров'],
      [fail ? 'bad' : 'skip', 'Не сработала', String(fail), fail ? 'отметок от роутеров' : 'жалоб не было'],
      ['', 'Во всей базе', String(d.total || 0), 'для ' + plural(d.providers || 0, 'провайдера', 'провайдеров', 'провайдеров')],
    ]) : null;
    const check = ok && items.length ? h('section', { class: 'zy-box cm-box' }, h('div', { class: 'zy-h' }, h('h2', { text: 'Проверить на своём сайте' })),
      h('div', { class: 'cm-row' }, site, btn('Проверить', () => test(null), 'primary', 'play')),
      h('p', { class: 'cm-note', text: 'Подбор только по стратегиям из базы — до восьми, сначала открывавшие этот сайт или его сеть. Ваш трафик не затрагивается.' })) : null;
    const table = (title, list) => h('section', { class: 'zy-box cm-box z-fit' }, h('div', { class: 'zy-h' }, h('h2', { text: `${title}, ${list.length}` })),
      h('div', { class: 'scroll' }, h('table', { class: 'tbl cm-tbl' },
        h('thead', {}, h('tr', {}, h('th'), h('th', { text: 'Стратегия' }), h('th', { class: 'wide', text: 'Где работала' }), h('th', { text: 'Отметки' }), h('th', { text: 'Последний раз' }), h('th'))),
        h('tbody', {}, list.map((x) => {
          const [k, tip] = cmLamp(x);
          return h('tr', {},
            h('td', {}, phLamp(k, tip)),
            h('td', {}, h('div', { class: 'cm-name' }, h('span', {}, strategyLabel(x),
              x.skipped ? phChip('подбор не пробует', 'Не сработала у большинства роутеров') : !x.fresh ? phChip('давно не подтверждалась', 'Последнее подтверждение больше 60 дней назад') : null),
              h('code', { text: x.steps.map((t) => t.replace('--lua-desync=', '')).join('  ') }))),
            h('td', {}, cmWhere(x)),
            h('td', {}, cmCells(x)),
            h('td', { class: 'date', text: cmDay(x.last) }),
            h('td', {}, h('div', { class: 'cm-acts' },
              btn('Проверить', () => test(x.steps, x.targets.find((t) => t.host)?.host), 'small', 'play', { title: 'Прогнать эту стратегию на сайте из поля выше или на сайте, где она работала' }),
              btn('', () => copyText(x.steps.join('\n')), 'small ghost', 'copy', { title: 'Копировать', 'aria-label': 'Копировать' }))));
        })))));
    cmPlace(body, shBox, [vdBox, tiles, check,
      ok && tls.length ? table('HTTPS (TLS)', tls) : null,
      ok && http.length ? table('HTTP', http) : null,
      shBox ??= sh === undefined ? shWait() : sh?.relay ? zContrib(sh) : h('i', { hidden: true }),
      howBox = cmHowZ(d, sh)]);
  };
  const { load, open } = cmLoader({ wait, draw, share });
  await open();
}
