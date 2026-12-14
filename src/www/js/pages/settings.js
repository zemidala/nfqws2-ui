'use strict';
// Interface: page: settings frame and profile list.
// A plain script, loaded by index.html in a fixed order (see the list there); its names are shared by all.

// ============ Настройки ============

async function viewSettings(main, r) {
  await Promise.all([loadCatalog(), loadConf()]);
  if (!r.arg) { zViewProfiles(main); return; }
  const pane = r.arg;
  const content = h('div', { class: 'stack' });
  const m = pane.match(/^p(\d+)$/);
  main.append(content);
  if (m) return viewProfile(content, Number(m[1]), r);
  // остальные страницы настроек открываются из меню или вкладок «Система»
  const panes = { basic: zPaneBasic, base: zPaneBase, raw: paneRaw, backup: (c, x) => zPaneRollback(c, x, 'snaps'), hist: (c, x) => zPaneRollback(c, x, 'edits'), look: paneLook, about: paneAbout, report: paneReport, readme: (c) => paneDoc(c, 'readme'), changelog: (c) => paneDoc(c, 'changelog') };
  await (panes[pane] || panes.basic)(content, r);
}


// Профиль одним куском для чата: подпись + параметры
function shareProfile(index, args) {
  const st = S.state;
  const prov = h('input', { class: 'input grow', value: st.ui.provider || '', placeholder: 'название провайдера', 'aria-label': 'Провайдер' });
  const ta = h('textarea', { class: 'input mono', rows: 7, readonly: true, style: 'width:100%;resize:vertical' });
  const draw = () => { ta.value = `# nfqws2 ${st.version ? 'v' + st.version : ''} · ${prov.value.trim() || 'провайдер не указан'} · ${st.ui.platform}\n${args.join(' ')}`; };
  prov.addEventListener('input', draw);
  const keep = () => { if (prov.value.trim() !== (st.ui.provider || '')) api('provider_set', { provider: prov.value.trim() }).then((r) => { st.ui.provider = r.provider; }).catch(() => {}); };
  draw();
  modal(`Профиль #${index} — для чата`, h('div', { class: 'stack modal-b' },
    h('div', { class: 'row' }, h('span', { class: 'sm muted', text: 'Провайдер' }), prov,
      btn('Определить', async () => { const r = await guarded(() => api('provider_detect')); if (r) { prov.value = r.provider; draw(); keep(); } }, 'small', 'search', { title: 'Роутер спросит у RIPEstat, чьей сети принадлежит ваш внешний адрес. Сам адрес в текст не попадает.' })),
    ta, h('p', { class: 'sm faint', text: 'В тексте только параметры профиля и подпись. Пути к спискам остаются как у вас — получателю их поправит «Вставить чужой».' })),
    btn('Скопировать', () => { keep(); copyText(ta.value); }, 'primary', 'copy'));
}

// Чужой профиль из чата: разбираем текст, отбрасываем лишнее, проверяем у nfqws2, даём испытать на сайте
function pasteProfile(text) {
  const ta = h('textarea', { class: 'input mono', rows: 6, style: 'width:100%;resize:vertical', placeholder: '--filter-tcp=443 --filter-l7=tls --lua-desync=fake:blob=tls_clienthello:tcp_md5 …', spellcheck: 'false' });
  if (typeof text === 'string') ta.value = text;   // профиль из «Чужого конфига»; из меню приходит событие клика
  const out = h('div', { class: 'stack' });
  const site = h('input', { class: 'input mono', placeholder: 'сайт для проверки, например rutracker.org', style: 'max-width:300px', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Сайт для проверки' });
  let res = null;
  // строки-подписи и комментарии убираем; кавычки, обратные косые и переносы — тоже
  const parse = () => ta.value.split('\n').filter((l) => !/^\s*#/.test(l)).join(' ').replace(/["'`\\]/g, ' ').replace(/^[A-Z_]+=/, '').split(/\s+/).filter(Boolean);
  const check = async () => {
    const parts = splitParts(parse()).filter((x) => x.length);
    if (!parts.length) { toast('Вставьте текст профиля', { err: true }); return; }
    res = await guarded(() => api('profile_check', { tokens: parts[0] }));
    if (!res) return;
    const bad = res.missing.length || !res.steps.length || (res.dry_run && !res.dry_run.ok);
    out.replaceChildren(
      parts.length > 1 ? notice('info', `В тексте ${plural(parts.length, 'профиль', 'профиля', 'профилей')} — взят первый`, 'Остальные вставьте по одному.') : null,
      res.tokens.length ? copyBox(h('pre', { class: 'box', style: 'white-space:pre-wrap;word-break:break-all', text: res.tokens.join('\n') })) : null,
      res.rejected.length ? notice('warn', 'Отброшено', res.rejected.map((x) => `${x.tok} — ${x.why}`).join('; ')) : null,
      res.fixed.length ? notice('info', 'Пути к спискам поправлены под этот роутер', res.fixed.map((x) => `${x.from} → ${x.to}`).join('; ')) : null,
      res.missing.length ? notice('bad', 'Нет файлов, на которые ссылается профиль', res.missing.join(', ') + ' — создайте такие списки или уберите эти параметры из текста.') : null,
      res.dry_run && !res.dry_run.ok ? notice('bad', 'nfqws2 не принимает такой профиль', res.dry_run.message) : null,
      !res.steps.length ? notice('bad', res.tokens.length ? 'В профиле не осталось стратегии' : 'Параметров профиля в тексте не нашлось', res.tokens.length ? 'Без шагов --lua-desync профиль ничего не делает.' : '') : null,
      !bad ? notice('ok', 'nfqws2 принимает этот профиль', 'Можно испытать его стратегию на сайте или сразу добавить.') : null,
      !bad ? h('div', { class: 'row' },
        res.steps.length ? [site, btn('Проверить на сайте', test, 'small', 'play', { title: 'Стратегия профиля прогоняется отдельным nfqws2 на проверочных соединениях роутера — ваш трафик не затрагивается' })] : null,
        h('span', { class: 'grow' }), btn('Добавить профилем', add, 'small primary', 'ok')) : null);
  };
  const test = async () => {
    if (!site.value.trim()) { toast('Укажите сайт', { err: true }); return; }
    if (!await guarded(() => api('test_start', { host: site.value.trim(), sets: [], steps: res.steps, repeats: 3 }))) return;
    const host = site.value.trim().replace(/^[a-z]+:\/\//i, '').replace(/[/?#].*$/, '');
    bg.close();
    go(pickHref(host));
  };
  const add = async () => {
    await loadConf();
    const cur = S.conf.vars.NFQWS_ARGS_CUSTOM.trim() ? splitParts(tokensOf(S.conf.vars.NFQWS_ARGS_CUSTOM)) : [];
    if (!await ask('Добавить профиль первым в «свои профили»?\n\nОн будет проверяться раньше остальных; порядок потом можно поменять перетаскиванием. После сохранения nfqws2 перезапустится с проверкой и откатит изменения, если вы их не подтвердите.', 'Добавить профиль')) return;
    if (!await saveVars({ NFQWS_ARGS_CUSTOM: joinParts([res.tokens, ...cur]) }, 'вставлен чужой профиль')) return;
    bg.close();
    await safeRestart();
    go('#/settings/p1');
  };
  const bg = modal('Вставить чужой профиль', h('div', { class: 'stack modal-b' },
    h('p', { class: 'sm muted', text: 'Вставьте текст профиля из чата как есть — подписи, кавычки и переносы уберутся сами. Останутся только параметры, которые знает nfqws2 на этом роутере.' }),
    ta, h('div', { class: 'row' }, btn('Разобрать и проверить', check, 'primary small')), out));
  if (ta.value) check();
}

async function moveCustom(from, to, stay) {
  if (!from || from === to) return;
  const parts = splitParts(tokensOf(S.conf.vars.NFQWS_ARGS_CUSTOM));
  if (to < 1 || to > parts.length) return;
  const [moved] = parts.splice(from - 1, 1);
  parts.splice(to - 1, 0, moved);
  if (await saveVars({ NFQWS_ARGS_CUSTOM: joinParts(parts) }, `порядок своих профилей: ${from} → ${to}`)) {
    toast('Порядок изменён. Перезапустите nfqws2, чтобы применить.');
    if (stay) route(); else go('#/settings/p' + to);
  }
}

async function addCustomProfile() {
  const parts = S.conf.vars.NFQWS_ARGS_CUSTOM.trim() ? splitParts(tokensOf(S.conf.vars.NFQWS_ARGS_CUSTOM)) : [];
  parts.push(['--filter-tcp=443', '--filter-l7=tls', '--payload=tls_client_hello', '--lua-desync=multisplit:pos=1,midsld']);
  if (await saveVars({ NFQWS_ARGS_CUSTOM: joinParts(parts) }, 'добавлен свой профиль ' + parts.length)) {
    toast('Профиль добавлен в конец своих профилей');
    go('#/settings/p' + parts.length);
  }
}
