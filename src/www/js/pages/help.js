'use strict';
// Interface: page: help.
// A plain script, loaded by index.html in a fixed order (see the list there); its names are shared by all.

const HELP = '#/settings/readme';
const HELP_HITS = 40;
const helpPhone = matchMedia('(max-width: 759px)');
let helpDoc = null;

helpPhone.addEventListener('change', () => { if (parseRoute().arg === 'readme') route(); });

function helpParse(text) {
  const groups = [], topics = [], intro = [], anchors = new Map(), seen = {};
  const goTo = (id) => { const a = anchors.get(id); if (a) go(helpHref(a.topic, a.sub)); };
  const slug = (t) => { const s = mdSlug(t), n = seen[s] = (seen[s] ?? -1) + 1; return n ? `${s}-${n}` : s; };
  let topic = null;
  for (const e of [...md(text, goTo).children]) {
    const t = e.textContent;
    if (e.tagName === 'H2') { slug(t); continue; }
    if (e.tagName === 'H3') {
      groups.push({ title: t, topics: [] });
      const id = slug(t);
      topic = null;
      anchors.set(id, null);
      groups.at(-1).id = id;
    } else if (e.tagName === 'H4') {
      topic = { title: t, id: slug(t), subs: [], nodes: [] };
      if (!groups.length) groups.push({ title: '', topics: [] });
      const g = groups.at(-1);
      g.topics.push(topic);
      topics.push(topic);
      anchors.set(topic.id, { topic });
      if (g.id && !anchors.get(g.id)) anchors.set(g.id, { topic });
    } else if (e.tagName === 'H5' && topic) {
      const sub = { title: t, id: slug(t), node: h('h3', { text: t }) };
      topic.subs.push(sub);
      topic.nodes.push(sub.node);
      anchors.set(sub.id, { topic, sub });
    } else (topic ? topic.nodes : intro).push(e);
  }
  topics[0]?.nodes.unshift(...intro);
  return { groups, topics, anchors };
}

const helpHref = (topic, sub) => `${HELP}/${encodeURIComponent(topic.id)}${sub ? '?hl=' + encodeURIComponent(sub.id) : ''}`;

async function paneHelp(content, r) {
  if (helpDoc?.v !== S.state.ui?.version) helpDoc = { v: S.state.ui?.version, ...helpParse((await api('doc', { name: 'readme' })).text) };
  const now = parseRoute();
  if (!content.isConnected || now.arg !== 'readme' || now.sub !== r.sub) return;
  const { groups, topics, anchors } = helpDoc;
  const phone = helpPhone.matches;
  const at = anchors.get(r.sub);
  if (at?.sub) { history.replaceState(null, '', helpHref(at.topic, at.sub)); r.q.set('hl', at.sub.id); }
  const cur = at?.topic || (phone ? null : topics[0]);
  const mark = anchors.get(r.q.get('hl')), sub = mark?.topic === cur ? mark?.sub : null;
  if (S.helpQ?.hash !== location.hash || (phone && cur)) S.helpQ = null;

  const jump = (s) => window.scrollTo(0, s.node.getBoundingClientRect().top + scrollY - parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--top-h')) - 16);
  const link = (topic, s, cls, ...kids) => h('a', { href: helpHref(topic, s), class: cls, onclick: (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || location.hash !== helpHref(topic, s)) return;
    e.preventDefault();
    if (S.helpQ) { S.helpQ = null; q.value = ''; draw(); }
    if (s) jump(s); else window.scrollTo(0, 0);
  } }, ...kids);
  const crumb = (href, text) => h('div', { class: 'pf-crumb' }, h('a', { href }, icon('back'), text));

  const q = h('input', { class: 'input', type: 'search', placeholder: 'Найти в справке', 'aria-label': 'Найти в справке', value: S.helpQ?.q || '', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
  const list = h('nav', { class: 'hp-list', 'aria-label': 'Разделы справки' });
  const right = h('div', { class: 'hp-main' });

  const drawTopics = () => list.replaceChildren(...groups.flatMap((g) => [g.title ? h('div', { class: 'hp-g', text: g.title }) : null, ...g.topics.flatMap((t) => {
    const on = t === cur && !S.helpQ;
    const a = link(t, null, 'hp-i' + (on ? ' on' : ''), t.title);
    if (on) a.setAttribute('aria-current', 'page');
    return [a, on && !phone && t.subs.length ? h('div', { class: 'hp-subs' }, t.subs.map((s) => link(t, s, 'hp-s', s.title))) : null];
  })]).filter(Boolean));

  const page = () => {
    const n = topics.indexOf(cur), prev = topics[n - 1], next = topics[n + 1];
    return h('section', { class: 'zy-box' }, h('div', { class: 'hp-doc md' }, h(phone ? 'h1' : 'h2', { text: cur.title }), cur.nodes,
      h('div', { class: 'hp-next' }, prev ? link(prev, null, null, 'Назад: ' + prev.title) : h('span'), next ? link(next, null, null, 'Дальше: ' + next.title) : null)));
  };

  const found = () => {
    const word = S.helpQ.q.toLowerCase(), hits = [];
    for (const t of topics) {
      let s = null;
      const hit = (el) => {
        const text = (el.matches('tr') ? [...el.cells].map((c) => c.textContent).join(', ') : el.textContent).replace(/\s+/g, ' ').trim(), k = text.toLowerCase().indexOf(word);
        if (k < 0) return;
        const a = Math.max(0, k - 60), z = Math.min(text.length, k + word.length + 90);
        hits.push([t, s, (a ? '…' : '') + text.slice(a, k), text.slice(k, k + word.length), text.slice(k + word.length, z) + (z < text.length ? '…' : '')]);
      };
      if (t.title.toLowerCase().includes(word)) hits.push([t, null, '', '', '']);
      for (const e of t.nodes) {
        const own = t.subs.find((x) => x.node === e);
        if (own) { s = own; if (own.title.toLowerCase().includes(word)) hits.push([t, s, '', '', '']); continue; }
        const parts = e.matches('ul, ol') ? [...e.children] : e.querySelector('tr') ? [...e.querySelectorAll('tr')] : e.querySelector('pre') ? [e.querySelector('pre')] : [e];
        parts.forEach(hit);
      }
    }
    return h('section', { class: 'zy-box' }, h('div', { class: 'hp-doc' }, h('h2', { role: 'status', text: hits.length ? `Найдено: ${hits.length}` : 'Ничего не найдено' }),
      hits.length ? hits.slice(0, HELP_HITS).map(([t, s, a, m, z]) => link(t, s, 'hp-r', h('b', { text: t.title + (s ? ', ' + s.title : '') }), m ? h('span', {}, a, h('mark', { text: m }), z) : null))
        : h('p', { text: 'Попробуйте другое слово или его часть.' }),
      hits.length > HELP_HITS ? h('p', { class: 'muted', text: `Показаны первые ${HELP_HITS}. Уточните запрос.` }) : null));
  };

  const draw = () => {
    drawTopics();
    list.hidden = phone && !!S.helpQ;
    right.replaceChildren(...[S.helpQ ? found() : cur ? page() : null].filter(Boolean));
  };
  q.addEventListener('input', () => {
    const v = q.value.trim();
    S.helpQ = v.length > 1 ? { q: v, hash: location.hash } : null;
    draw();
    window.scrollTo(0, 0);
  });
  list.addEventListener('scroll', () => { if (list.isConnected) S.helpTop = list.scrollTop; });

  const git = h('a', { class: 'sm', href: `${REPO}/blob/main/docs/guide.md${cur ? '#' + encodeURIComponent(cur.id) : ''}`, target: '_blank', rel: 'noopener', text: 'на GitHub' });
  const nav = h('section', { class: 'zy-box hp-nav' }, h('div', { class: 'hp-q' }, q), list);
  const head = [crumb('#/settings/about', 'О программе'), h('div', { class: 'vh' }, h('h1', { text: 'Справка' }), h('span', { class: 'grow' }), git)];
  draw();
  if (phone && cur) content.append(h('div', { class: 'ls-page' }, crumb(HELP, 'Справка'), right));
  else if (phone) content.append(h('div', { class: 'ls-page' }, head, nav, right));
  else content.append(h('div', { class: 'ls-page' }, head, h('div', { class: 'hp-split' }, nav, right)));

  if (!phone) {
    list.scrollTop = S.helpTop || 0;
    const on = list.querySelector('.on'), last = on?.nextElementSibling?.matches('.hp-subs') ? on.nextElementSibling : on;
    if (on) {
      const box = list.getBoundingClientRect(), a = on.getBoundingClientRect(), z = last.getBoundingClientRect();
      if (z.bottom > box.bottom) list.scrollTop += Math.min(z.bottom - box.bottom + 8, a.top - box.top - 8);
      else if (a.top < box.top) list.scrollTop -= box.top - a.top + 8;
    }
  }
  if (sub && cur && S.shownHash !== location.hash) jump(sub);
}
