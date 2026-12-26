/* Digital Crate Digger: everything on screen. The list itself lives in the owner's Google Sheet. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = v => Crate.text(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k, or) { try { const v = localStorage.getItem('dcd-' + k); return v ? JSON.parse(v) : or; } catch (e) { return or; } },
    set(k, v) { try { localStorage.setItem('dcd-' + k, JSON.stringify(v)); } catch (e) { /* private window or full: carry on without it */ } },
    clear() { try { Object.keys(localStorage).filter(k => k.startsWith('dcd-')).forEach(k => localStorage.removeItem(k)); } catch (e) { /* nothing stored */ } },
  };
  const PREVIEW = !!window.CRATE_PREVIEW;

  const TABS = { listen: 'Listen', shazam: 'To Shazam', wish: 'Unreleased' };
  const STATUS = { new: 'Not started', doing: 'In progress', done: 'Finished' };
  const WISH = { new: 'Looking', doing: 'Out now', done: 'Got it' };
  const FACETS = { type: 'Type', platform: 'Where to listen', genre: 'Genre' };
  const PAGE = 48;

  const S = {
    cfg: PREVIEW ? null : store.get('connection', null),
    items: new Map(), outbox: PREVIEW ? {} : store.get('outbox', {}),
    tab: store.get('tab', 'listen'), q: '', shown: PAGE,
    status: { listen: 'all', shazam: 'find', wish: 'all' },
    f: { type: [], platform: [], genre: [] }, sort: store.get('sort', 'new'),
    deck: [], deckKey: '', back: null, loaded: false, left: 0, offline: false,
  };
  if (!TABS[S.tab]) S.tab = 'listen';
  Object.assign(S.f, store.get('filters', {}));

  /* ---------- the list ---------- */
  const all = () => [...S.items.values()].filter(i => !i.removed);
  const inTab = (i, t) => i.lists.includes(t);
  const platformName = i => Crate.PLATFORMS[i.platform] || 'the web';
  const fallback = i => (i.type === 'Post' ? `${platformName(i)} post` : i.type ? `${i.type} on ${platformName(i)}` : `${platformName(i)} link`);
  const nameOf = i => i.title || i.artist || fallback(i);
  const whoOf = i => (i.title && i.artist && Crate.squash(i.artist) !== Crate.squash(i.title) ? i.artist : '');
  const metaOf = i => {
    const first = !i.title && !i.artist ? '' : i.type ? `${i.type} on ${platformName(i)}` : platformName(i);
    return [first, i.genres.join(', ')].filter(Boolean).join(', ');
  };
  const canSeek = i => !!i.link && Crate.canSeek(i.link);
  const openUrl = i => (i.link ? Crate.linkAt(i.link, i.status === 'doing' ? i.leftOff : 0) : Crate.searchUrl(i.platform, [i.artist, i.title].join(' ')));
  const values = { type: i => [i.type || 'none'], platform: i => [i.platform || 'none'], genre: i => (i.genres.length ? i.genres : ['none']) };
  const valueName = (facet, v) => (v === 'none' ? { type: 'No type yet', genre: 'No genre yet', platform: 'No link' }[facet] : facet === 'platform' ? Crate.PLATFORMS[v] || v : v);

  const matchText = i => {
    if (!S.q) return true;
    const hay = Crate.squash([i.title, i.artist, i.type, platformName(i), i.genres.join(' '), i.notes, i.cues.map(c => c.name || '').join(' ')].join(' '));
    return Crate.squash(S.q).split(' ').every(w => hay.includes(w));
  };
  const matchFacets = (i, skip) => Object.keys(FACETS).every(k => k === skip || !S.f[k].length || values[k](i).some(v => S.f[k].includes(v)));
  const matchStatus = (i, s = S.status[S.tab]) => (S.tab === 'shazam' ? (s === 'all' || (s === 'found') === !!i.found) : s === 'all' || i.status === s);
  const useFacets = () => S.tab !== 'wish';

  function visible() {
    const list = all().filter(i => inTab(i, S.tab) && matchText(i) && (!useFacets() || matchFacets(i)) && matchStatus(i));
    const by = { new: (a, b) => b.order - a.order, old: (a, b) => a.order - b.order,
      title: (a, b) => nameOf(a).localeCompare(nameOf(b)), artist: (a, b) => (a.artist || '\uffff').localeCompare(b.artist || '\uffff') }[S.sort] || ((a, b) => b.order - a.order);
    const last = i => (S.tab === 'shazam' ? +!!i.found : i.status === 'done' ? 1 : 0);
    return list.sort((a, b) => last(a) - last(b) || by(a, b));
  }

  /* ---------- saving ---------- */
  let flushing = null, timer = 0;
  function keep() {
    if (PREVIEW) return;
    store.set('items', [...S.items.values()]); store.set('outbox', S.outbox);
  }
  function change(id, set, isNew) {
    const item = S.items.get(id) || { id, lists: [], genres: [], cues: [], status: 'new', title: '', artist: '', type: '', notes: '', leftOff: 0, order: Date.now() };
    if ('status' in set && set.status !== item.status) set.finished = set.status === 'done' ? new Date().toISOString() : '';
    S.items.set(id, Object.assign({}, item, set));
    if (PREVIEW) return;
    S.outbox[id] = Object.assign({}, S.outbox[id], isNew ? S.items.get(id) : set);
    keep();
    clearTimeout(timer); timer = setTimeout(flush, 700);
  }
  async function api(action, more) {
    const r = await fetch(S.cfg.url, { method: 'POST', credentials: 'omit', redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ key: S.cfg.key, action }, more)) });
    const out = await r.json();
    if (out.error) throw Object.assign(new Error(out.detail || out.error), { code: out.error });
    return out;
  }
  async function flush() {
    if (!S.cfg || flushing) return flushing;
    const sent = JSON.parse(JSON.stringify(S.outbox)), ids = Object.keys(sent);
    if (!ids.length) return null;
    flushing = (async () => {
      let again = false;
      try {
        await api('save', { patches: ids.map(id => ({ id, set: sent[id] })) });
        S.offline = false;
        ids.forEach(id => {
          const now = S.outbox[id] || {};
          Object.keys(sent[id]).forEach(k => { if (JSON.stringify(now[k]) === JSON.stringify(sent[id][k])) delete now[k]; });
          if (!Object.keys(now).length) delete S.outbox[id];
        });
        keep(); again = Object.keys(S.outbox).length > 0;
      } catch (e) { S.offline = true; }
      flushing = null; drawSync();
      if (again) flush();
    })();
    return flushing;
  }
  function take(items, replace) {
    if (replace) S.items = new Map();
    items.forEach(i => {
      const row = Object.assign({ lists: [], genres: [], cues: [] }, i, S.outbox[i.id]);
      if (row.removed) S.items.delete(i.id); else S.items.set(i.id, row);
    });
    // Anything added here that has not reached the sheet yet stays on screen.
    if (replace) Object.keys(S.outbox).forEach(id => { if (!S.items.has(id) && S.outbox[id].key && !S.outbox[id].removed) S.items.set(id, Object.assign({ id }, S.outbox[id])); });
  }
  let loading = false;
  async function load() {
    if (!S.cfg || loading) return;
    loading = true;
    try {
      await flush();
      const { items } = await api('list');
      take(items, true); S.offline = false; S.loaded = true; keep();
      draw(); lookUp();
    } catch (e) {
      S.offline = true;
      if (e.code === 'wrong-key' || e.code === 'not-set-up') S.problem = e.code;
      draw();
    }
    loading = false;
  }
  let looking = false;
  async function lookUp() {
    const waiting = () => all().filter(i => i.link && !inTab(i, 'wish') && (!i.lookup || i.lookup === 'retry')).length;
    S.left = waiting();
    if (looking || !S.left) { drawSync(); return; }
    looking = true; drawSync();
    let errors = 0;
    while (S.left && errors < 3 && S.cfg) {
      try {
        const r = await api('lookup');
        take(r.items); S.left = r.left; keep(); errors = 0;
        if (!$('sheet').open && !document.hidden) draw(); else drawSync();
        if (r.slow) await new Promise(ok => setTimeout(ok, 45000));
      } catch (e) { errors++; await new Promise(ok => setTimeout(ok, 4000)); }
    }
    looking = false; S.left = 0; draw();
  }

  /* ---------- pieces ---------- */
  function cover(i, big) {
    const yt = i.platform === 'youtube' && (i.link.match(/[?&]v=([\w-]+)/) || [])[1];
    const src = i.cover || (yt ? `https://i.ytimg.com/vi/${yt}/mqdefault.jpg` : '');
    const img = src && !PREVIEW && /^https:\/\//.test(src) ? `<img src="${esc(src)}" alt="" loading="${big ? 'eager' : 'lazy'}" decoding="async" referrerpolicy="no-referrer">` : '';
    return Art.sleeve(i.key || i.id, i.artist || nameOf(i)) + img;
  }
  const DISC = {
    new: '<circle cx="12" cy="12" r="10"/>',
    doing: '<circle cx="12" cy="12" r="10"/><path d="M12 2a10 10 0 0 1 0 20z" fill="#d93a17" stroke="none"/><circle cx="12" cy="12" r="10"/>',
    done: '<circle cx="12" cy="12" r="11" fill="#000" stroke="none"/><path d="m7.2 12.4 3.3 3.3 6.4-7" stroke="#fff" stroke-width="2.6" stroke-linejoin="round"/>',
  };
  const NEXT = { new: 'doing', doing: 'done', done: 'new' };
  const disc = i => `<button class="disc" data-act="cycle" data-id="${i.id}" title="${STATUS[i.status]}" aria-label="${esc(nameOf(i))}: ${STATUS[i.status]}. Change to ${STATUS[NEXT[i.status]]}"><svg viewBox="0 0 24 24">${DISC[i.status]}</svg></button>`;
  const editBtn = i => `<button class="icon" data-act="edit" data-id="${i.id}" aria-label="Details for ${esc(nameOf(i))}" title="Details"><svg viewBox="0 0 24 24"><path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="4"/></svg></button>`;
  const go = (i, inner, cls) => `<a class="${cls || ''}" href="${esc(openUrl(i))}" target="_blank" rel="noopener" data-act="open" data-id="${i.id}">${inner}</a>`;
  const resume = i => (i.status === 'doing' && i.leftOff ? `<p class="resume">Stopped at ${Crate.formatTime(i.leftOff)}</p>` : '');
  const dead = i => (i.lookup === 'gone' ? '<p class="warn">This link looks dead</p>' : '');

  const card = i => `<article class="card ${i.status}" data-card="${i.id}">
    <a class="cover" href="${esc(openUrl(i))}" target="_blank" rel="noopener" data-act="open" data-id="${i.id}" tabindex="-1" aria-hidden="true">${cover(i)}</a>
    <div><h3>${go(i, esc(nameOf(i)))}</h3>${whoOf(i) ? `<p class="who">${esc(whoOf(i))}</p>` : ''}<p class="meta">${esc(metaOf(i))}</p>${resume(i)}${dead(i)}</div>
    <div class="ctl">${disc(i)}${editBtn(i)}</div></article>`;

  const PLAY = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 1l9 5-9 5z"/></svg>';
  const cueLink = (i, c, n) => {
    const inner = `${canSeek(i) ? PLAY : ''}${Crate.formatTime(c.t)}${c.name ? `<span>${esc(c.name)}</span>` : c.note ? `<span>${esc(c.note)}</span>` : ''}`;
    return `<a class="cue ${c.name ? 'named' : ''}" href="${esc(Crate.linkAt(i.link, c.t))}" target="_blank" rel="noopener" data-act="cue" data-id="${i.id}" data-n="${n}" aria-label="Play at ${Crate.formatTime(c.t)}${c.name ? ', ' + esc(c.name) : ''}">${inner}</a>`;
  };
  const setRow = i => `<article class="set" data-card="${i.id}">
    <a class="cover" href="${esc(openUrl(i))}" target="_blank" rel="noopener" data-act="open" data-id="${i.id}" tabindex="-1" aria-hidden="true">${cover(i)}</a>
    <div><h3>${go(i, esc(nameOf(i)))}</h3>${whoOf(i) ? `<p class="who">${esc(whoOf(i))}</p>` : ''}<p class="meta">${esc(metaOf(i))}</p>
      ${i.wholeSet ? '<p class="meta">You want every song in this one</p>' : ''}${dead(i)}</div>
    <div class="ctl">${editBtn(i)}</div>
    <div class="cues">${i.cues.map((c, n) => cueLink(i, c, n)).join('')}
      ${Crate.findUrl(i.tracklist) ? `<a class="btn small" href="${esc(Crate.findUrl(i.tracklist))}" target="_blank" rel="noopener">Open tracklist</a>`
        : i.wholeSet || !i.cues.length ? `<a class="btn small" href="${esc(Crate.searchUrl('tracklists', i.title || i.artist + ' dj set'))}" target="_blank" rel="noopener">Search for a tracklist</a>` : ''}
      <button class="btn small" data-act="edit" data-id="${i.id}">${i.cues.length ? 'Name tracks' : 'Add times'}</button>
      <button class="btn small ${i.found ? 'dark' : ''}" data-act="found" data-id="${i.id}" aria-pressed="${!!i.found}">${i.found ? 'All found ✓' : 'Mark all found'}</button></div></article>`;

  const wishRow = i => {
    const words = [i.artist, i.title].filter(Boolean).join(' ');
    const at = (p, name) => `<a href="${esc(Crate.searchUrl(p, words))}" target="_blank" rel="noopener">${name}</a>`;
    return `<article class="wish ${i.status}" data-card="${i.id}">
      <div><h3><button data-act="edit" data-id="${i.id}">${esc(i.title || (i.link ? `Track from ${platformName(i)}` : 'Untitled'))}</button></h3>${i.artist ? `<p>${esc(i.artist)}</p>` : ''}</div>
      <select class="${i.status}" data-act="wish-status" data-id="${i.id}" aria-label="Status of ${esc(nameOf(i))}">${Object.keys(WISH).map(s => `<option value="${s}" ${s === i.status ? 'selected' : ''}>${WISH[s]}</option>`).join('')}</select>
      <div class="find">${words ? `<span>Check</span>${at('spotify', 'Spotify')}${at('beatport', 'Beatport')}${at('soundcloud', 'SoundCloud')}${at('youtube', 'YouTube')}` : ''}${i.link ? `<a href="${esc(i.link)}" target="_blank" rel="noopener">Where I heard it</a>` : ''}</div></article>`;
  };

  /* ---------- the crate at the top ---------- */
  function deckFor() {
    const key = JSON.stringify([S.f, S.q]);
    if (S.deckKey === key && S.deck.length) return;
    S.deckKey = key;
    const pool = all().filter(i => inTab(i, 'listen') && matchText(i) && matchFacets(i));
    const doing = pool.filter(i => i.status === 'doing').sort((a, b) => Crate.text(b.updated).localeCompare(Crate.text(a.updated)));
    const fresh = pool.filter(i => i.status === 'new');
    for (let n = fresh.length - 1; n > 0; n--) { const j = Math.floor(Math.random() * (n + 1)); [fresh[n], fresh[j]] = [fresh[j], fresh[n]]; }
    S.deck = doing.concat(fresh).map(i => i.id);
  }
  function drawHero(flip) {
    const box = $('hero');
    if (S.tab !== 'listen' || !S.items.size) { box.innerHTML = ''; return; }
    deckFor();
    S.deck = S.deck.filter(id => S.items.has(id) && !S.items.get(id).removed && S.items.get(id).status !== 'done');
    const top = S.deck.slice(0, 5).map(id => S.items.get(id));
    if (!top.length) { box.innerHTML = ''; return; }
    const i = top[0], filtered = S.q || Object.values(S.f).some(v => v.length);
    box.innerHTML = `<section class="crate" aria-label="Next record">
      <div class="stack ${flip ? 'flip' : ''}">${top.map((x, n) => (n ? `<span class="cover" style="--n:${n};z-index:${5 - n}" aria-hidden="true">${cover(x, true)}</span>` : go(x, cover(x, true), 'cover front').replace('<a ', '<a style="--n:0" tabindex="-1" aria-hidden="true" '))).join('')}</div>
      <div class="pick"><p class="why">${i.status === 'doing' ? `Pick up where you left off${i.leftOff ? `, at ${Crate.formatTime(i.leftOff)}` : ''}` : filtered ? 'Pulled from what you filtered' : 'Pulled from your crate'}</p>
        <h2>${esc(nameOf(i))}</h2><p class="who">${esc([whoOf(i), metaOf(i)].filter(Boolean).join(', '))}</p></div>
      <div class="acts">${go(i, i.status === 'doing' && i.leftOff && canSeek(i) ? 'Resume' : `Play on ${esc(platformName(i))}`, 'btn dark')}
        <button class="btn" data-act="pull" ${S.deck.length < 2 ? 'disabled' : ''}>Pull another</button></div></section>`;
  }

  /* ---------- filters ---------- */
  function facetHtml(k) {
    const n = {};
    all().filter(i => inTab(i, S.tab) && matchText(i) && matchStatus(i) && matchFacets(i, k)).forEach(i => values[k](i).forEach(v => { n[v] = (n[v] || 0) + 1; }));
    S.f[k].forEach(v => { n[v] = n[v] || 0; });
    const list = Object.keys(n).sort((a, b) => (a === 'none') - (b === 'none') || n[b] - n[a] || a.localeCompare(b));
    return `<section class="facet"><h3>${FACETS[k]}</h3><div class="chips">${list.map(v => `<button class="chip" data-act="facet" data-k="${k}" data-v="${esc(v)}" aria-pressed="${S.f[k].includes(v)}">${esc(valueName(k, v))} <small>${n[v]}</small></button>`).join('') || '<p class="hint">Nothing here yet</p>'}</div></section>`;
  }
  const facetsHtml = () => Object.keys(FACETS).map(facetHtml).join('');
  const picked = () => (useFacets() ? Object.keys(FACETS).flatMap(k => S.f[k].map(v => [k, v])) : []);

  function drawBar(total) {
    const base = all().filter(i => inTab(i, S.tab) && matchText(i) && (!useFacets() || matchFacets(i)));
    const opts = S.tab === 'shazam' ? { find: 'To find', found: 'Found', all: 'All' } : Object.assign({ all: 'All' }, S.tab === 'wish' ? WISH : STATUS);
    const chips = picked();
    $('bar').innerHTML = `<div class="bar-row"><div class="seg" role="group" aria-label="Status">${Object.keys(opts).map(s =>
      `<button data-act="status" data-v="${s}" aria-pressed="${S.status[S.tab] === s}">${opts[s]}<small>${base.filter(i => matchStatus(i, s)).length}</small></button>`).join('')}</div>
      ${useFacets() ? `<button class="btn small filter-btn" data-act="filters">Filter${chips.length ? ` (${chips.length})` : ''}</button>` : ''}</div>
      ${chips.length ? `<div class="chips">${chips.map(([k, v]) => `<button class="chip on" data-act="facet" data-k="${k}" data-v="${esc(v)}" aria-label="Remove filter ${esc(valueName(k, v))}">${esc(valueName(k, v))} ✕</button>`).join('')}<button class="link" data-act="clear">Clear all</button></div>` : ''}
      <div class="count"><span>${total} ${S.tab === 'shazam' ? (total === 1 ? 'set' : 'sets') : S.tab === 'wish' ? (total === 1 ? 'track' : 'tracks') : total === 1 ? 'entry' : 'entries'}</span>
        <select id="sort" aria-label="Sort by">${[['new', 'Newest first'], ['old', 'Oldest first'], ['title', 'Title A to Z'], ['artist', 'Artist A to Z']].map(([v, n]) => `<option value="${v}" ${v === S.sort ? 'selected' : ''}>${n}</option>`).join('')}</select></div>`;
  }

  /* ---------- drawing ---------- */
  const tabCount = t => all().filter(i => inTab(i, t) && (t === 'shazam' ? !i.found : i.status !== 'done')).length;
  function drawTabs() {
    const b = t => `<button data-act="tab" data-v="${t}" ${S.tab === t ? 'aria-current="page"' : ''}>${TABS[t]} <small>${tabCount(t)}</small></button>`;
    const html = Object.keys(TABS).map(b).join('');
    $('tabs').innerHTML = html; $('dock').innerHTML = html + '<button class="plus" data-act="add">Add</button>';
  }
  function drawSync() {
    const el = $('sync'), waiting = Object.keys(S.outbox).length;
    let s = '';
    if (PREVIEW) s = 'Preview with your real list. Real titles and covers load once it is connected. Changes here are not saved.';
    else if (S.problem) s = 'Your key was not accepted. <button data-act="settings">Reconnect</button>';
    else if (S.cfg && S.offline) s = `${waiting ? `${waiting} ${waiting === 1 ? 'change is' : 'changes are'} saved on this device and will go to your sheet when the connection is back.` : 'Could not reach your sheet. Showing the last copy.'} <button data-act="retry">Try again</button>`;
    else if (looking && S.left) s = `Finding titles and covers: ${S.left} to go. You can keep using the app.`;
    el.innerHTML = s; el.hidden = !s;
  }
  function draw() {
    drawTabs(); drawSync();
    document.body.dataset.tab = S.tab;
    if (!PREVIEW && !S.cfg) return welcome();
    if (!S.items.size) {
      $('hero').innerHTML = $('bar').innerHTML = $('side').innerHTML = '';
      $('list').innerHTML = S.loaded ? startHere() : `<div class="empty"><h2>${S.offline ? 'Could not reach your sheet' : 'Opening your crate'}</h2><p>${S.offline ? 'Check your connection, then try again.' : 'This takes a few seconds the first time.'}</p>${S.offline ? '<button class="btn dark" data-act="retry">Try again</button>' : ''}</div>`;
      return;
    }
    drawHero(); drawList();
  }
  function drawList() {
    const list = visible(), part = list.slice(0, S.shown);
    drawBar(list.length);
    $('side').innerHTML = useFacets() ? facetsHtml() : '<p class="hint" style="padding-top:12px">Tracks you are waiting for. Use the links to check whether one is out yet.</p>';
    const row = { listen: card, shazam: setRow, wish: wishRow }[S.tab];
    $('list').innerHTML = part.length ? `<div class="${S.tab === 'listen' ? 'grid' : ''}">${part.map(row).join('')}</div>`
      : `<div class="empty"><h2>Nothing matches</h2><p>${S.q ? `No entries for "${esc(S.q)}" with these filters.` : 'Try another status or remove a filter.'}</p><button class="btn" data-act="clear">Clear search and filters</button></div>`;
    $('more').dataset.left = list.length - part.length;
  }
  /** Redraws one entry in place, so ticking something off does not make the page jump. */
  function redraw(id) {
    const i = S.items.get(id), el = document.querySelector(`[data-card="${id}"]`);
    if (el && i && !i.removed && inTab(i, S.tab)) {
      const focus = el.contains(document.activeElement) && document.activeElement.dataset.act;
      const box = document.createElement('div');
      box.innerHTML = { listen: card, shazam: setRow, wish: wishRow }[S.tab](i);
      const fresh = box.firstElementChild; el.replaceWith(fresh);
      if (focus) { const b = fresh.querySelector(`[data-act="${focus}"]`); if (b) b.focus({ preventScroll: true }); }
    } else if (el) el.remove();
    drawTabs(); drawHero(); drawBar(visible().length); drawSync();
    if (useFacets()) $('side').innerHTML = facetsHtml();
  }

  /* ---------- messages ---------- */
  let toastTimer = 0, undo = null;
  function toast(s, back) {
    undo = back || null;
    $('toast').innerHTML = `<span>${esc(s)}</span>${back ? '<button data-act="undo">Undo</button>' : ''}`;
    $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, back ? 6000 : 3500);
  }
  function setStatus(id, status) {
    const was = S.items.get(id), old = { status: was.status, leftOff: was.leftOff };
    change(id, Object.assign({ status }, status === 'new' ? { leftOff: 0 } : {})); redraw(id);
    toast(`${(inTab(was, 'wish') ? WISH : STATUS)[status]}: ${nameOf(was).slice(0, 40)}`, () => { change(id, old); redraw(id); });
  }

  /* When you come back from YouTube, Spotify and so on, ask how it went. */
  function left(id, cue) { S.back = { id, cue, at: Date.now() }; $('back').hidden = true; }
  function cameBack() {
    if (document.hidden || !S.back || S.back.shown || Date.now() - S.back.at < 2500) return;
    const i = S.items.get(S.back.id); if (!i) { S.back = null; return; }
    S.back.shown = true;
    const x = '<button type="button" class="icon" data-act="back-close" aria-label="Close"><svg viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg></button>';
    const c = S.back.cue != null && i.cues[S.back.cue];
    $('back').innerHTML = c
      ? `<p>What was playing at ${Crate.formatTime(c.t)}?</p>${x}<form data-act="back-cue"><input class="wide" id="back-name" placeholder="Artist - Title" aria-label="Track name" value="${esc(c.name)}"><button class="btn small dark">Save</button></form>`
      : `<p>How far did you get in ${esc(nameOf(i).slice(0, 70))}?</p>${x}<form data-act="back-time">
        <button type="button" class="btn small" data-act="back-done">Finished ✓</button>
        ${['Artist', 'Channel', 'Post'].includes(i.type) ? '' : `<input id="back-at" inputmode="text" placeholder="25:45" aria-label="Time you stopped at" value="${i.leftOff ? Crate.formatTime(i.leftOff) : ''}"><button class="btn small dark">Stopped here</button>`}</form>`;
    $('back').hidden = false;
  }

  /* ---------- dialogs ---------- */
  const sheet = $('sheet');
  function openSheet(title, html) {
    sheet.innerHTML = `<div class="dlg"><div class="dlg-head"><h2 id="sheet-title">${esc(title)}</h2><button class="icon" data-act="close" aria-label="Close"><svg viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg></button></div>${html}</div>`;
    if (!sheet.open) sheet.showModal();
    sheet.scrollTop = 0;
  }
  const options = (list, now, none) => `<option value="">${none}</option>` + list.map(v => `<option ${v === now ? 'selected' : ''}>${esc(v)}</option>`).join('');
  const typeList = () => [...new Set(Crate.TYPES.concat(all().map(i => i.type).filter(Boolean)))];
  const genreList = () => { const n = {}; all().forEach(i => i.genres.forEach(g => { n[g] = (n[g] || 0) + 1; })); return Object.keys(n).sort((a, b) => n[b] - n[a]); };
  const genreField = (id, now) => `<label>Genre<input id="${id}" list="genres" value="${esc(now.join(', '))}" placeholder="Afro house" autocomplete="off"><span class="hint">Separate two with a comma</span></label><datalist id="genres">${genreList().map(g => `<option value="${esc(g)}">`).join('')}</datalist>`;

  function editSheet(id) {
    const i = S.items.get(id); if (!i) return;
    const wish = inTab(i, 'wish'), names = wish ? WISH : STATUS;
    openSheet(nameOf(i), `
      <div class="pickone" role="group" aria-label="Status">${Object.keys(names).map(s => `<button data-act="set-status" data-id="${id}" data-v="${s}" aria-pressed="${i.status === s}">${names[s]}${s === 'done' ? ' ✓' : ''}</button>`).join('')}</div>
      ${i.link ? `<div class="acts-row">${go(i, wish ? 'Where I heard it' : `Play on ${esc(platformName(i))}`, 'btn blue')}</div>` : ''}
      ${!wish && canSeek(i) ? `<label>Stopped at<input id="e-left" data-id="${id}" placeholder="25:45" value="${i.leftOff ? Crate.formatTime(i.leftOff) : ''}"><span class="hint">Play picks up from here</span></label>` : ''}
      ${wish ? '' : `<div class="lab"><span>Tracks to name</span>${i.cues.map((c, n) => `<div class="cue-edit">${cueLink(i, { t: c.t }, n)}<input data-act="cue-name" data-id="${id}" data-n="${n}" aria-label="Track at ${Crate.formatTime(c.t)}" placeholder="${esc(c.note ? `Artist - Title (${c.note})` : 'Artist - Title')}" value="${esc(c.name)}"><button class="icon" data-act="cue-remove" data-id="${id}" data-n="${n}" aria-label="Remove ${Crate.formatTime(c.t)}"><svg viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg></button></div>`).join('')}
        <form class="acts-row" data-act="cue-add" data-id="${id}"><input id="e-cue" style="flex:1 1 130px;width:auto" placeholder="26:08, 1:17:00" aria-label="Times to add"><button class="btn small" style="flex:none">Add times</button></form></div>`}
      <label>Title<input id="e-title" value="${esc(i.title)}" placeholder="${esc(fallback(i))}"></label>
      <label>Artist<input id="e-artist" value="${esc(i.artist)}"></label>
      ${wish ? '' : `<div class="two"><label>Type<select id="e-type">${options(typeList(), i.type, 'No type yet')}</select></label>${genreField('e-genres', i.genres)}</div>`}
      <label>Notes<textarea id="e-notes">${esc(i.notes)}</textarea></label>
      <div class="acts-row"><button class="btn dark" data-act="save-edit" data-id="${id}">Save</button>
        ${wish ? '' : `<button class="btn" data-act="toggle-list" data-id="${id}">${inTab(i, 'shazam') ? 'Take off To Shazam' : 'Put on To Shazam'}</button>`}</div>
      <button class="link" style="justify-self:start" data-act="remove" data-id="${id}">Remove from my crate</button>`);
  }

  function addSheet(start, list) {
    A = { list: list || S.tab, link: null, info: null };
    openSheet('Add music', `<form class="dlg" style="padding:0" data-act="add-save">
      <div class="pickone" role="group" aria-label="Add to">${Object.keys(TABS).map(t => `<button type="button" data-act="add-list" data-v="${t}" aria-pressed="${A.list === t}">${TABS[t]}</button>`).join('')}</div>
      <label>Link or name<textarea id="a-link" rows="2" placeholder="Paste a link, or type an artist or Artist - Title">${esc(start || '')}</textarea></label>
      <div id="a-found"></div>
      <div id="a-times" ${A.list === 'shazam' ? '' : 'hidden'}><label>Times to name<input id="a-cues" placeholder="26:08, 1:17:00"><span class="hint">Leave empty if you want every song</span></label></div>
      <div id="a-fields"><label>Title<input id="a-title" placeholder="Filled in from the link"></label>
      <label>Artist<input id="a-artist"></label></div>
      <div class="two" id="a-tags" ${A.list === 'wish' ? 'hidden' : ''}><label>Type<select id="a-type">${options(typeList(), '', 'No type yet')}</select></label>${genreField('a-genres', S.f.genre.filter(g => g !== 'none').slice(0, 1))}</div>
      <p class="err" id="a-err" role="alert" hidden></p>
      <button class="btn blue">Add to my crate</button></form>`);
    readAdd(); if (!start) $('a-link').focus();
  }
  let A = {}, addTimer = 0;
  const twinOf = () => { const l = A.link; return (l && all().find(i => !inTab(i, 'wish') && (i.key === l.key || i.id === Crate.idFor(l.key)))) || null; };
  function readAdd() {
    const raw = $('a-link').value, l = Crate.parseLink(raw);
    const fresh = l && (!A.link || A.link.key !== l.key);
    A.link = l; if (!l) A.info = null;
    if (!l && A.list === 'listen' && Artists.looksLikeName(raw) && A.other !== Crate.text(raw)) return readArtist(Crate.text(raw));
    leaveArtist();
    const twin = A.list !== 'wish' && twinOf();
    $('a-found').innerHTML = twin ? `<div class="found"><span class="cover">${cover(twin)}</span><div><strong>Already in your crate</strong><p>${esc(nameOf(twin))}, ${STATUS[twin.status].toLowerCase()}</p><button type="button" class="link" data-act="edit" data-id="${twin.id}">Open it</button></div></div>`
      : l ? `<div class="found"><span class="cover">${cover(Object.assign({ key: l.key, genres: [], title: $('a-title').value }, { platform: l.platform, link: l.url, cover: A.info && A.info.cover, artist: '' }))}</span><p id="a-state">${esc(platformNameOf(l))} link${PREVIEW ? '' : A.info ? ' ready to add' : ', looking up the title'}</p></div>` : '';
    if (l && fresh) {
      if (l.type) $('a-type').value = l.type;
      if (l.seconds && !$('a-cues').value) $('a-cues').value = Crate.formatTime(l.seconds);
      const hint = Crate.cleanTitle(raw.replace(/^(watch|check out)\s+"?/i, '').replace(/"? on youtube.*$/is, ''));
      if (hint.title && !$('a-title').value && hint.title.length < 160) { $('a-title').value = hint.title; $('a-title').dataset.auto = '1'; }
      if (hint.artist && !$('a-artist').value) $('a-artist').value = hint.artist;
      clearTimeout(addTimer); addTimer = setTimeout(() => preview(l), 300);
    }
  }
  /* Typing only a name, on the Listen list, means that artist's page on Spotify. */
  const artistTwin = name => all().find(i => i.type === 'Artist' && !inTab(i, 'wish') && Crate.squash(i.title || i.artist) === Crate.squash(name));
  const twinBox = i => `<div class="found"><span class="cover">${cover(i)}</span><div><strong>Already in your crate</strong><p>${esc(nameOf(i))}, ${STATUS[i.status].toLowerCase()}</p><button type="button" class="link" data-act="edit" data-id="${i.id}">Open it</button></div></div>`;
  function leaveArtist() {
    if (!A.artist) return;
    A.artist = null; clearTimeout(addTimer); $('a-fields').hidden = false;
    if ($('a-type').value === 'Artist') $('a-type').value = '';
  }
  function readArtist(name) {
    if (A.artist && A.artist.name === name) return;
    const mine = A.artist = { name, matches: [], pick: 0, state: 'looking' };
    $('a-type').value = 'Artist'; $('a-fields').hidden = true;
    drawArtist(); clearTimeout(addTimer);
    if (artistTwin(name)) return;
    mine.done = new Promise(ok => {
      mine.stop = ok;
      addTimer = setTimeout(async () => {
        const stale = () => A.artist !== mine || !sheet.open;
        try {
          await Artists.find(name, { stale, found: m => { mine.matches = m; if (!stale()) drawArtist(); } });
          mine.state = 'done';
        } catch (e) { mine.state = 'failed'; }
        if (!stale()) drawArtist();
        ok();
      }, 700);
    });
  }
  function drawArtist() {
    const a = A.artist, twin = artistTwin(a.name), n = a.matches.length;
    const other = '<button type="button" class="link" data-act="not-artist">This is not an artist</button>';
    const search = `<a class="btn small" href="${esc(Crate.searchUrl('spotify', a.name))}" target="_blank" rel="noopener">Search Spotify</a>`;
    if (twin) { $('a-found').innerHTML = twinBox(twin) + other; return; }
    if (!n) {
      $('a-found').innerHTML = `<div class="found"><span class="cover">${cover({ key: a.name, platform: 'spotify', link: '', genres: [], artist: a.name })}</span><div>${a.state === 'looking' ? `<strong>Looking for ${esc(a.name)} on Spotify</strong>`
        : `<strong>${a.state === 'failed' ? 'The artist lookup did not answer' : `No Spotify page on file for ${esc(a.name)}`}</strong><p>Open the artist in Spotify and share it to Crate Digger. Or add it now, and Play will search Spotify for the name.</p>${search}`}</div></div>${other}`;
      return;
    }
    $('a-found').innerHTML = `<div class="lab"><span>${n > 1 ? 'More than one artist has this name. Which one?' : 'Artist on Spotify'}</span>${a.matches.map((m, x) => `<div class="artist-row"><button type="button" class="artist" data-act="pick-artist" data-n="${x}" aria-pressed="${x === a.pick}"><strong>${esc(m.name)}</strong>${m.about ? `<span>${esc(m.about)}</span>` : ''}</button><a class="btn small" href="${esc(m.url)}" target="_blank" rel="noopener" aria-label="Check ${esc(m.name)} on Spotify">Check</a></div>`).join('')}</div>${other}`;
  }
  async function saveArtist(btn) {
    const a = A.artist, genres = Crate.normGenres($('a-genres').value);
    if (!artistTwin(a.name) && a.state === 'looking' && !a.matches.length) {
      btn.disabled = true; btn.textContent = 'Finding the artist';
      await Promise.race([a.done, new Promise(ok => setTimeout(ok, 8000))]);
      if (A.artist !== a || !sheet.open) return;
    }
    const m = a.matches[a.pick], l = m && Crate.parseLink(m.url), name = m ? m.name : a.name;
    const twin = artistTwin(a.name) || all().find(i => l && i.key === l.key);
    A.artist = null;
    if (twin) { sheet.close(); editSheet(twin.id); return toast('Already in your crate'); }
    const key = l ? l.key : 'text:artist ' + Crate.squash(name);
    change(Crate.idFor(key), { key, lists: ['listen'], title: name, titleBy: 'user', artist: '', link: l ? l.url : '', platform: 'spotify', type: 'Artist', genres,
      status: 'new', leftOff: 0, notes: '', cues: [], wholeSet: false, found: false, tracklist: '', cover: '', lookup: '', order: Date.now(), added: new Date().toISOString(), removed: false }, true);
    S.tab = 'listen'; store.set('tab', S.tab); S.status.listen = 'all'; S.deckKey = '';
    sheet.close(); draw(); toast(l ? `Added ${name}, linked to Spotify` : `Added ${name}. Play searches Spotify`);
    if (l && !PREVIEW) setTimeout(() => flush().then(lookUp), 900);
  }

  const platformNameOf = l => Crate.PLATFORMS[l.platform] || 'Web';
  async function preview(l) {
    if (PREVIEW || !S.cfg || twinOf()) return;
    let info = null;
    try { info = (await api('preview', { url: l.url })).item; } catch (e) { /* offline: it is looked up later */ }
    if (!A.link || A.link.key !== l.key || !$('a-link')) return;
    if (info) {
      A.info = info;
      if (info.key !== l.key) A.link = Object.assign({}, l, { key: info.key, url: info.link, platform: info.platform });
      const t = $('a-title'); if (info.title && (!t.value || t.dataset.auto)) { t.value = info.title; t.dataset.auto = '1'; }
      if (info.artist && !$('a-artist').value) $('a-artist').value = info.artist;
      if (info.type && !$('a-type').value) $('a-type').value = info.type;
      if (info.genres.length && !$('a-genres').value) $('a-genres').value = info.genres.join(', ');
    } else A.info = {};
    const link = A.link; readAdd(); if (!Crate.parseLink($('a-link').value)) return; A.link = link;
    if (info && info.key !== l.key && twinOf()) readAddTwin();
  }
  function readAddTwin() { const i = twinOf(); $('a-found').innerHTML = `<div class="found"><span class="cover">${cover(i)}</span><div><strong>Already in your crate</strong><p>${esc(nameOf(i))}</p><button type="button" class="link" data-act="edit" data-id="${i.id}">Open it</button></div></div>`; }

  function saveAdd(form) {
    if (A.artist) return saveArtist(form.querySelector('.btn.blue'));
    const v = id => Crate.text($(id).value), l = A.link, info = A.info || {}, wish = A.list === 'wish';
    let title = v('a-title'), artist = v('a-artist');
    const fail = s => { $('a-err').textContent = s; $('a-err').hidden = false; };
    if (!l && !title) { const m = v('a-link').match(/^(.+?)\s+-\s+(.+)$/s); if (m) { artist = artist || m[1]; title = m[2]; } else title = v('a-link'); }
    if (!l && !title) return fail('Paste a link or type a name first.');
    const cues = A.list === 'shazam' ? Crate.parseTimes(v('a-cues')) : [];
    if (A.list === 'shazam' && v('a-cues') && !cues.length) return fail('Write times like 26:08 or 1:17:00.');
    const twin = !wish && twinOf();
    if (twin) {
      const m = Crate.merge(twin, { lists: [A.list], cues, wholeSet: A.list === 'shazam' && !cues.length && !twin.cues.length });
      change(twin.id, { lists: m.lists, cues: m.cues, wholeSet: m.wholeSet, found: A.list === 'shazam' ? false : !!twin.found });
      sheet.close(); draw(); return toast('Already in your crate. Updated it.');
    }
    // The page of an artist that was added by name earlier: give that entry the link.
    const named = l && l.key.startsWith('spotify:artist/') && artistTwin(title || artist);
    if (named && !named.link) {
      change(named.id, { link: l.url, key: l.key, platform: 'spotify', lookup: '' });
      sheet.close(); draw(); setTimeout(() => flush().then(lookUp), 900); return toast(`Linked ${nameOf(named)} to Spotify`);
    }
    const key = wish ? (title ? Crate.wishKey(title, artist) : 'wish:' + l.key) : l ? l.key : 'text:' + Crate.squash([artist, title].join(' '));
    const id = Crate.idFor(key), had = S.items.get(id);
    if (had && !had.removed) { sheet.close(); editSheet(id); return toast('Already in your crate'); }
    const auto = $('a-title').dataset.auto && title === info.title;
    change(id, { key, lists: [A.list], title, titleBy: !title ? '' : auto ? 'lookup' : 'user', artist, link: l ? l.url : '', platform: l ? l.platform : wish ? '' : 'youtube',
      type: wish ? 'Song' : v('a-type'), genres: wish ? [] : Crate.normGenres(v('a-genres')), status: 'new', leftOff: 0, notes: '', cues, wholeSet: A.list === 'shazam' && !cues.length,
      found: false, tracklist: '', cover: info.cover || '', lookup: info.title ? 'ok' : '', order: Date.now(), added: new Date().toISOString(), removed: false }, true);
    S.tab = A.list; store.set('tab', S.tab); S.status[S.tab] = S.tab === 'shazam' ? 'find' : 'all'; S.deckKey = '';
    sheet.close(); draw(); toast(`Added to ${TABS[A.list]}`);
    if (l && !info.title && !PREVIEW) setTimeout(() => flush().then(lookUp), 900);
  }

  function settingsSheet() {
    if (PREVIEW) return openSheet('Settings', '<p>Connecting your sheet, linking your phone and backups appear here once the app is set up.</p>');
    if (!S.cfg) return draw();
    openSheet('Settings', `
      <div class="lab"><span>Use it on your phone</span><p class="hint">Scan this with your phone's camera. It opens the app already connected. Then choose "Install app" or "Add to Home screen" in Chrome's menu.</p>
        <button class="btn" data-act="qr">Show the code</button><div id="qr" class="qr"></div></div>
      <div class="lab"><span>Backup</span><button class="btn" data-act="backup">Download my list</button></div>
      <div class="lab"><span>Load a list or backup</span><input type="file" id="file" accept=".json,application/json"><p class="hint">Entries you already have are left alone.</p><p id="file-state" role="status"></p></div>
      <button class="link" style="justify-self:start" data-act="disconnect">Disconnect this device</button>`);
  }
  const connectLink = () => location.origin + location.pathname + '#connect=' + btoa(JSON.stringify(S.cfg)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  function showQr() {
    const q = qrcode(0, 'M'); q.addData(connectLink()); q.make();
    $('qr').innerHTML = q.createSvgTag({ cellSize: 4, margin: 8, scalable: true, alt: 'Code that connects your phone' });
  }

  function welcome() {
    $('hero').innerHTML = $('bar').innerHTML = $('side').innerHTML = '';
    $('list').innerHTML = `<form class="welcome" data-act="connect"><h2>Connect your Music sheet</h2>
      <p>You do this once. On your phone, scan the code from Settings on your laptop instead.</p>
      <div class="dlg" style="padding:0"><label>Web app link<input id="c-url" type="url" placeholder="https://script.google.com/macros/s/.../exec" autocomplete="off"></label>
      <label>Key<input id="c-key" type="password" autocomplete="off"></label><p class="err" id="c-err" role="alert" hidden></p><button class="btn dark">Connect</button></div>
      <p><a href="https://github.com/vnarconsulting/digital-crate-digger/blob/main/docs/setup.md" target="_blank" rel="noopener">Where do I find these?</a></p></form>`;
  }
  const startHere = () => `<div class="empty"><h2>Connected. Your crate is empty.</h2><p>Load your starting list file, or add your first link.</p>
    <p style="margin-top:14px"><input type="file" id="file" accept=".json,application/json" aria-label="Starting list file"></p><p id="file-state" role="status"></p><button class="btn dark" data-act="add">Add music</button></div>`;
  async function connect() {
    const url = $('c-url').value.trim(), key = $('c-key').value.trim(), btn = $('list').querySelector('.btn');
    const fail = s => { $('c-err').textContent = s; $('c-err').hidden = false; btn.disabled = false; btn.textContent = 'Connect'; };
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) return fail('The link should start with https://script.google.com/macros/s/ and end with /exec.');
    if (!key) return fail('Paste the key from the Crate Digger menu in your sheet.');
    btn.disabled = true; btn.textContent = 'Connecting'; S.cfg = { url, key };
    try { const { items } = await api('list'); take(items, true); S.loaded = true; S.problem = ''; store.set('connection', S.cfg); keep(); draw(); lookUp(); } catch (e) {
      S.cfg = null;
      fail(e.code === 'wrong-key' ? 'That key does not match. Copy it again from the Crate Digger menu in your sheet.' : e.code ? `Your sheet answered with a problem: ${e.message}` : 'Could not reach that link. Check that the web app is set to "Anyone".');
    }
  }
  async function loadFile(file) {
    const say = s => { if ($('file-state')) $('file-state').textContent = s; };
    try {
      const data = JSON.parse(await file.text()), items = Array.isArray(data.items) ? data.items : [];
      const fixes = Array.isArray(data.fixes) ? data.fixes.filter(f => f && f.id && f.set) : [];
      if (fixes.length) { // a repair file: corrects entries that are already in the sheet
        say('Repairing');
        await api('save', { patches: fixes.map(f => ({ id: f.id, set: f.set })) });
        if (sheet.open) sheet.close();
        S.deckKey = ''; await load();
        return toast(`Repaired ${fixes.length} ${fixes.length === 1 ? 'entry' : 'entries'}`);
      }
      if (!items.length || !items.every(i => i && i.id && i.key)) return say('That file is not a Digital Crate Digger list.');
      let added = 0;
      for (let n = 0; n < items.length; n += 200) { say(`Loading ${Math.min(n + 200, items.length)} of ${items.length}`); added += (await api('import', { items: items.slice(n, n + 200) })).added; }
      if (sheet.open) sheet.close();
      toast(`Added ${added} entries`); S.deckKey = ''; await load();
    } catch (e) { say(e instanceof SyntaxError ? 'That file could not be read.' : 'The connection dropped. Choose the file again; nothing is added twice.'); }
  }
  function backup() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ app: 'digital-crate-digger', version: 1, items: all() }, null, 1)], { type: 'application/json' }));
    a.download = 'digital-crate-digger-backup.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  /* ---------- what happens on a tap ---------- */
  function setCues(id, cues) {
    const i = S.items.get(id), all = cues.length > 0 && !i.wholeSet && cues.every(c => c.name);
    change(id, { cues, found: all, lists: cues.length && !inTab(i, 'shazam') ? i.lists.concat('shazam') : i.lists });
  }
  const nameCue = (id, n, name) => {
    const i = S.items.get(id); if (!i || !i.cues[n] || (i.cues[n].name || '') === name) return;
    setCues(id, i.cues.map((c, x) => { if (x !== +n) return c; const d = Object.assign({}, c, { name }); if (!name) delete d.name; return d; })); redraw(id);
  };
  const acts = {
    open(d) { const i = S.items.get(d.id); left(d.id); if (i.status === 'new' && !inTab(i, 'wish') && inTab(i, 'listen')) setTimeout(() => { change(d.id, { status: 'doing' }); redraw(d.id); }, 300); },
    cue(d) { left(d.id, +d.n); },
    cycle(d) { setStatus(d.id, NEXT[S.items.get(d.id).status]); },
    edit(d) { editSheet(d.id); },
    pull() { S.deck.push(S.deck.shift()); drawHero(true); },
    tab(d) { S.tab = d.v; S.shown = PAGE; store.set('tab', S.tab); draw(); scrollTo(0, 0); },
    status(d) { S.status[S.tab] = d.v; S.shown = PAGE; drawList(); },
    facet(d) {
      const f = S.f[d.k], n = f.indexOf(d.v); if (n < 0) f.push(d.v); else f.splice(n, 1);
      S.shown = PAGE; store.set('filters', S.f); const y = sheet.scrollTop, inSheet = sheet.open; drawHero(); drawList();
      if (inSheet) { acts.filters(); sheet.scrollTop = y; }
      const again = (inSheet ? sheet : $('side')).querySelector(`[data-k="${d.k}"][data-v="${CSS.escape(d.v)}"]`); if (again) again.focus({ preventScroll: true });
    },
    filters() { openSheet('Filter', `${facetsHtml()}<div class="acts-row" style="position:sticky;bottom:0;background:#fff;padding:12px 0"><button class="btn dark" data-act="close">Show ${visible().length}</button>${picked().length ? '<button class="btn" data-act="clear">Clear all</button>' : ''}</div>`); },
    clear() { S.f = { type: [], platform: [], genre: [] }; S.q = ''; $('search').value = ''; S.status[S.tab] = 'all'; store.set('filters', S.f); if (sheet.open) sheet.close(); draw(); },
    found(d) { const i = S.items.get(d.id), now = !i.found; change(d.id, { found: now }); redraw(d.id); toast(now ? 'Marked all found' : 'Back on the list to find', () => { change(d.id, { found: !now }); redraw(d.id); }); },
    add() { addSheet(''); },
    'pick-artist'(d) { A.artist.pick = +d.n; drawArtist(); const b = sheet.querySelector(`[data-act=pick-artist][data-n="${d.n}"]`); if (b) b.focus(); },
    'not-artist'() { const s = A.artist.name; A.other = s; readAdd(); if (!$('a-title').value) $('a-title').value = s; $('a-title').focus(); },
    'add-list'(d, el) { A.list = d.v; el.parentNode.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === el)); $('a-times').hidden = d.v !== 'shazam'; $('a-tags').hidden = d.v === 'wish'; readAdd(); },
    'set-status'(d, el) { setStatus(d.id, d.v); el.parentNode.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === el)); if (d.v === 'new' && $('e-left')) $('e-left').value = ''; },
    'save-edit'(d) {
      const i = S.items.get(d.id), v = id => ($(id) ? Crate.text($(id).value) : null), set = {};
      if (v('e-title') !== i.title) { set.title = v('e-title'); set.titleBy = set.title ? 'user' : ''; if (!set.title && i.link) set.lookup = ''; }
      if (v('e-artist') !== i.artist) set.artist = v('e-artist');
      if (v('e-notes') !== i.notes) set.notes = v('e-notes');
      if ($('e-type') && v('e-type') !== i.type) set.type = v('e-type');
      if ($('e-genres')) { const g = Crate.normGenres(v('e-genres')); if (g.join() !== i.genres.join()) set.genres = g; }
      if ($('e-left')) { const raw = v('e-left'), t = raw ? Crate.parseTime(raw) : 0; if (t == null) return toast('Write the time like 25:45'); if (t !== i.leftOff) { set.leftOff = t; if (t && i.status === 'new') set.status = 'doing'; } }
      if (Object.keys(set).length) change(d.id, set);
      sheet.close(); draw(); toast('Saved'); if ('lookup' in set) lookUp();
    },
    'toggle-list'(d) { const i = S.items.get(d.id), on = inTab(i, 'shazam'); change(d.id, { lists: on ? (i.lists.length > 1 ? i.lists.filter(l => l !== 'shazam') : ['listen']) : i.lists.concat('shazam'), found: false, wholeSet: on ? false : i.wholeSet }); sheet.close(); draw(); toast(on ? 'Taken off To Shazam' : 'Put on To Shazam'); },
    'cue-remove'(d) { const i = S.items.get(d.id); setCues(d.id, i.cues.filter((c, n) => n !== +d.n)); redraw(d.id); editSheet(d.id); },
    remove(d) { const i = S.items.get(d.id); change(d.id, { removed: true }); sheet.close(); draw(); toast(`Removed ${nameOf(i).slice(0, 36)}`, () => { change(d.id, { removed: false }); draw(); }); },
    close() { sheet.close(); },
    undo() { const u = undo; $('toast').hidden = true; if (u) u(); },
    settings() { settingsSheet(); },
    qr() { showQr(); },
    backup() { backup(); },
    retry() { S.offline = false; drawSync(); load(); },
    disconnect() { if (Object.keys(S.outbox).length) return toast('Some changes have not reached your sheet yet. Try again when you are online.'); store.clear(); S.cfg = null; S.items = new Map(); sheet.close(); draw(); },
    'back-close'() { $('back').hidden = true; S.back = null; },
    'back-done'() { const { id } = S.back; acts['back-close'](); setStatus(id, 'done'); },
  };
  const forms = {
    'add-save': f => saveAdd(f), connect,
    'cue-add'(f) { const i = S.items.get(f.dataset.id), more = Crate.parseTimes($('e-cue').value); if (!more.length) return toast('Write times like 26:08 or 1:17:00'); setCues(i.id, Crate.merge({ cues: i.cues }, { cues: more }).cues); redraw(i.id); editSheet(i.id); },
    'back-cue'() { const { id, cue } = S.back, name = $('back-name').value.trim(); acts['back-close'](); nameCue(id, cue, name); if (name) toast('Track named'); },
    'back-time'() { const { id } = S.back, t = Crate.parseTime($('back-at').value); if (t == null) return toast('Write the time like 25:45'); acts['back-close'](); change(id, { status: 'doing', leftOff: t }); redraw(id); toast(`Saved. Play picks up at ${Crate.formatTime(t)}`); },
  };

  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (e.target === sheet) { sheet.close(); return; }
    if (!el || el.tagName === 'FORM' || el.tagName === 'SELECT' || el.tagName === 'INPUT') return;
    if (acts[el.dataset.act]) acts[el.dataset.act](el.dataset, el);
  });
  document.addEventListener('submit', e => { e.preventDefault(); const f = e.target; if (f.id === 'search-form') return $('search').blur(); if (forms[f.dataset.act]) forms[f.dataset.act](f); });
  document.addEventListener('change', e => {
    const el = e.target, d = el.dataset;
    if (el.id === 'sort') { S.sort = el.value; store.set('sort', S.sort); drawList(); } else if (d.act === 'wish-status') setStatus(d.id, el.value);
    else if (d.act === 'cue-name') nameCue(d.id, d.n, el.value.trim());
    else if (el.id === 'file' && el.files[0]) loadFile(el.files[0]);
    else if (el.id === 'a-type' && A.artist && el.value !== 'Artist') { const type = el.value; acts['not-artist'](); el.value = type; } // picking another type says the same thing
  });
  let typing = 0;
  document.addEventListener('input', e => {
    if (e.target.id === 'search') { clearTimeout(typing); typing = setTimeout(() => { S.q = e.target.value.trim(); S.shown = PAGE; if (S.items.size) { drawHero(); drawList(); } }, 140); }
    if (e.target.id === 'a-link') readAdd();
    if (e.target.id === 'a-title') delete e.target.dataset.auto;
  });
  // A missing cover shows the drawn sleeve. YouTube sends a tiny grey picture for videos that are gone.
  document.addEventListener('error', e => { if (e.target.tagName === 'IMG') e.target.remove(); }, true);
  document.addEventListener('load', e => { if (e.target.tagName === 'IMG' && e.target.naturalWidth <= 120 && e.target.src.includes('ytimg')) e.target.remove(); }, true);
  let seen = 0;
  const wake = () => { if (document.hidden) return; cameBack(); if (Date.now() - seen > 60000 && S.loaded && !sheet.open) { seen = Date.now(); load(); } };
  document.addEventListener('visibilitychange', wake); addEventListener('focus', wake);
  addEventListener('online', () => { if (S.cfg) load(); });
  addEventListener('pagehide', () => { if (S.cfg && Object.keys(S.outbox).length) flush(); });
  new IntersectionObserver(es => { if (es[0].isIntersecting && +$('more').dataset.left > 0) { S.shown += PAGE; drawList(); } }, { rootMargin: '900px' }).observe($('more'));

  /* ---------- start ---------- */
  async function start() {
    if (PREVIEW) { take((await (await fetch('data.json')).json()).map(i => i), true); S.loaded = true; draw(); return; }
    const m = location.hash.match(/^#connect=([\w-]+)$/);
    if (m) {
      try { const c = JSON.parse(atob(m[1].replace(/-/g, '+').replace(/_/g, '/'))); if (/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(c.url) && c.key) { S.cfg = { url: c.url, key: c.key }; store.set('connection', S.cfg); } } catch (e) { /* not a connect link */ }
      history.replaceState(null, '', location.pathname);
    }
    const cached = S.cfg ? store.get('items', []) : [];
    if (cached.length) take(cached, true);
    draw(); seen = Date.now();
    const q = new URLSearchParams(location.search), shared = [q.get('title'), q.get('text'), q.get('url')].filter(Boolean).join('\n');
    if (shared) { history.replaceState(null, '', location.pathname); if (S.cfg) addSheet(shared, 'listen'); }
    if (S.cfg) load();
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { /* the app still works without it */ });
  }
  start();
})();
