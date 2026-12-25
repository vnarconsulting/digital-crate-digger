/**
 * Digital Crate Digger: the connection between the app and your Music sheet.
 * Made by scripts/build.cjs from core.js and apps-script/main.gs. Change those, not this file.
 */

/*
 * Shared rules: reading links, times, titles, types and genres.
 * Used by the app in the browser, by the Google script, and by the tests.
 */
const Crate = (() => {
  const PLATFORMS = {
    spotify: 'Spotify', youtube: 'YouTube', soundcloud: 'SoundCloud', instagram: 'Instagram',
    mixcloud: 'Mixcloud', apple: 'Apple Music', beatport: 'Beatport', tidal: 'Tidal',
    bandcamp: 'Bandcamp', tiktok: 'TikTok', reddit: 'Reddit', tracklists: '1001Tracklists', web: 'Other site',
  };
  const TYPES = ['DJ set', 'Album', 'Song', 'Playlist', 'Artist', 'Live performance', 'Soundtrack',
    'Interview', 'Channel', 'Acapella', 'Post'];
  const TYPE_ALIASES = {
    'ig post': 'Post', 'song list': 'Playlist', track: 'Song', single: 'Song', ep: 'Album', set: 'DJ set',
    mix: 'DJ set', 'live set': 'DJ set',
  };
  const GENRE_ALIASES = {
    'afro beats': 'Afrobeats', afrobeats: 'Afrobeats', 'r&b': 'R&B', rnb: 'R&B', edm: 'EDM',
    'hip-hop': 'Hip hop', "80's freestyle": "80's freestyle", punjabi: 'Punjabi',
  };
  const STATUSES = ['new', 'doing', 'done'];

  const text = v => String(v == null ? '' : v).trim();
  const squash = v => text(v).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const sentence = s => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

  function hash(s) {
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  }

  /** "26m08s", "1h07m00s", "41m20", "1:17:00", "25:45" -> seconds. null when there is no time. */
  function parseTime(s) {
    s = text(s).toLowerCase();
    let m = s.match(/^(?:(\d+):)?(\d{1,3}):(\d{2})$/);
    if (m) return (+m[1] || 0) * 3600 + +m[2] * 60 + +m[3];
    m = s.match(/^(?:(\d+)\s*h)?\s*(?:(\d+)\s*m)?\s*(?:(\d+)\s*s?)?$/);
    if (m && (m[1] || m[2] || (m[3] && /s$/.test(s)))) return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
    return null;
  }
  const TIME_RE = /\b\d+\s*h\s*\d+\s*m(?:\s*\d+\s*s?)?|\b\d+\s*m\s*\d+\s*s?\b|\b\d+\s*m\b|\b\d+:\d{2}:\d{2}\b|\b\d{1,3}:\d{2}\b/gi;

  /** "26m08s (acapella), 41m00s" -> [{t:1568, note:'acapella'}, {t:2460}] */
  function parseTimes(s) {
    const out = [];
    text(s).replace(/https?:\/\/\S+/g, ' ').split(/[,;\n]+/).forEach(part => {
      const found = part.match(TIME_RE);
      if (!found) return;
      const note = (part.match(/\(([^)]+)\)/) || [])[1];
      found.forEach(f => {
        const t = parseTime(f.replace(/\s+/g, ''));
        if (t != null && !out.some(c => c.t === t)) out.push(note ? { t, note } : { t });
      });
    });
    return out.sort((a, b) => a.t - b.t);
  }

  function formatTime(sec) {
    sec = Math.max(0, Math.round(+sec || 0));
    const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = String(sec % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
  }

  function findUrl(s) {
    const m = text(s).match(/https?:\/\/[^\s"'<>]+/i);
    return m ? m[0].replace(/[).,]+$/, '') : '';
  }

  const query = u => {
    const out = {};
    (u.split('#')[0].split('?')[1] || '').split('&').forEach(p => {
      const i = p.indexOf('=');
      if (i < 1) return;
      try { out[p.slice(0, i)] = decodeURIComponent(p.slice(i + 1).replace(/\+/g, ' ')); } catch (e) { /* skip a broken value */ }
    });
    return out;
  };

  /**
   * What a link points to. `key` is the same for every spelling of the same link (tracking codes,
   * youtu.be or youtube.com), so it is what decides whether two entries are duplicates.
   */
  function parseLink(raw) {
    const url = findUrl(raw);
    const m = url.match(/^https?:\/\/([^/?#]+)([^?#]*)/i);
    if (!m) return null;
    const host = m[1].toLowerCase().replace(/^(www|m|music|mobile)\./, '');
    const path = m[2].replace(/\/+$/, '');
    const q = query(url);
    const make = (platform, id, link, type, extra) => Object.assign({ platform, key: platform + ':' + id, url: link, type: type || '' }, extra);

    if (host === 'youtu.be' || host === 'youtube.com' || host === 'youtube-nocookie.com') {
      const t = parseTime(q.t && /^\d+$/.test(q.t) ? q.t + 's' : q.t || '');
      const at = t ? { seconds: t } : {};
      const id = host === 'youtu.be' ? path.slice(1).split('/')[0]
        : q.v || (path.match(/^\/(?:shorts|live|embed)\/([\w-]+)/) || [])[1];
      if (id) return make('youtube', id, 'https://www.youtube.com/watch?v=' + id, '', at);
      if (q.list) return make('youtube', 'list/' + q.list, 'https://www.youtube.com/playlist?list=' + q.list, 'Playlist');
      return make('youtube', path.slice(1).toLowerCase(), 'https://www.youtube.com' + path, /^\/(@|c\/|channel\/|user\/)/.test(path) ? 'Channel' : '');
    }
    if (host === 'open.spotify.com' || host === 'play.spotify.com') {
      const p = path.replace(/^\/intl-[a-z-]+/i, '').match(/^\/(\w+)\/([^/]+)/);
      const type = { album: 'Album', prerelease: 'Album', track: 'Song', playlist: 'Playlist', artist: 'Artist' };
      if (p) return make('spotify', p[1] + '/' + p[2], `https://open.spotify.com/${p[1]}/${p[2]}`, type[p[1]]);
    }
    if (host === 'spotify.link' || host === 'spotify.app.link') return make('spotify', 'short' + path, url.split(/[?#]/)[0], '', { short: true });
    if (host === 'on.soundcloud.com') return make('soundcloud', 'short' + path, url.split(/[?#]/)[0], '', { short: true });
    if (host === 'soundcloud.com') {
      const t = (url.split('#t=')[1] || '').replace(/%3A/gi, ':');
      const sec = parseTime(/^\d+$/.test(t) ? t + 's' : t);
      const parts = path.split('/').filter(Boolean);
      return make('soundcloud', path.slice(1).toLowerCase(), 'https://soundcloud.com' + path,
        parts[1] === 'sets' || parts[0] === 'discover' ? 'Playlist' : parts.length === 1 ? 'Artist' : '', sec ? { seconds: sec } : {});
    }
    const known = { 'instagram.com': 'instagram', 'mixcloud.com': 'mixcloud', 'apple.com': 'apple', 'beatport.com': 'beatport',
      'tidal.com': 'tidal', 'tiktok.com': 'tiktok', 'vm.tiktok.com': 'tiktok', 'reddit.com': 'reddit', '1001tracklists.com': 'tracklists' };
    const platform = known[host] || (/(^|\.)bandcamp\.com$/.test(host) ? 'bandcamp' : 'web');
    // Unknown sites can keep what they show in the query, so only known sites drop it.
    const clean = platform === 'web' ? url : `https://${m[1]}${path}`;
    return make(platform, platform === 'web' ? url.replace(/^https?:\/\//, '') : host + path, clean, platform === 'instagram' ? 'Post' : '');
  }

  /** A link that opens at that moment. Only YouTube and SoundCloud support it. */
  function linkAt(url, seconds) {
    const l = parseLink(url);
    if (!l) return '';
    const s = Math.round(+seconds || 0);
    if (!s) return l.url;
    if (l.platform === 'youtube' && l.url.includes('watch?v=')) return `${l.url}&t=${s}s`;
    if (l.platform === 'soundcloud' && !l.short) return `${l.url}#t=${formatTime(s)}`;
    return l.url;
  }
  const canSeek = url => linkAt(url, 60) !== linkAt(url, 0);

  function searchUrl(platform, words) {
    const q = encodeURIComponent(text(words));
    return {
      spotify: `https://open.spotify.com/search/${q}`,
      soundcloud: `https://soundcloud.com/search?q=${q}`,
      beatport: `https://www.beatport.com/search?q=${q}`,
      tracklists: `https://www.google.com/search?q=${q}%20tracklist`,
    }[platform] || `https://www.youtube.com/results?search_query=${q}`;
  }

  /** Page titles arrive with the site's name and wording around them. Returns {title, artist}. */
  function cleanTitle(raw) {
    let s = text(raw).replace(/https?:\/\/\S+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^"(.*)"$/, '$1').trim();
    let artist = '';
    let m = s.match(/^listen to (.+) by (.+?) on #?soundcloud$/i);
    if (m) return { title: m[1].trim(), artist: m[2].trim() };
    m = s.match(/^(.+?) - (?:album|ep|single|compilation|song and lyrics|song|playlist) by (.+?)(?: \| spotify)?$/i);
    if (m) {
      const list = / - playlist by /i.test(s);
      return { title: m[1].trim(), artist: list ? '' : m[2].trim() };
    }
    s = s.replace(/\s*[-|]\s*(youtube|spotify|soundcloud)$/i, '').trim();
    return { title: s, artist };
  }

  function normType(s) {
    const k = text(s).toLowerCase();
    if (!k) return '';
    return TYPE_ALIASES[k] || TYPES.find(t => t.toLowerCase() === k) || sentence(k);
  }

  function normGenres(s) {
    const list = Array.isArray(s) ? s : text(s).split(/\s*[,;/]\s*|\s+-\s+/);
    const out = [];
    list.forEach(g => {
      const k = text(g).toLowerCase().replace(/\s+/g, ' ');
      if (!k) return;
      const name = GENRE_ALIASES[k] || sentence(k);
      if (!out.includes(name)) out.push(name);
    });
    return out;
  }

  /** Fills type and genre only where the title says so in plain words. */
  function guessFromTitle(title, platform) {
    const s = text(title).toLowerCase(), out = { type: '', genres: [] };
    if (/\bafro\s?house\b|\bafro tech\b/.test(s)) out.genres.push('Afro house');
    if (/\bamapiano\b/.test(s)) out.genres.push('Amapiano');
    if (/\bmelodic house\b/.test(s)) out.genres.push('Melodic house');
    if (/\binterview\b/.test(s)) out.type = 'Interview';
    else if ((platform === 'youtube' || platform === 'soundcloud' || platform === 'mixcloud')
      && /\b(dj\s?-?set|set|b2b|boiler room|guest mix|live (at|from|@|in)|\(live)\b|\blive @|\bmix$|radio show/.test(s)) out.type = 'DJ set';
    return out;
  }

  /** Joins two copies of the same thing. The first copy wins; the second fills gaps. */
  function merge(a, b) {
    const pick = k => a[k] || b[k] || '';
    const cues = (a.cues || []).slice();
    (b.cues || []).forEach(c => { if (!cues.some(x => x.t === c.t)) cues.push(c); });
    const rank = s => STATUSES.indexOf(s || 'new');
    return Object.assign({}, b, a, {
      lists: [...new Set([].concat(a.lists || [], b.lists || []))],
      genres: [...new Set([].concat(a.genres || [], b.genres || []))],
      title: pick('title'), artist: pick('artist'), type: pick('type'), notes: pick('notes'),
      tracklist: pick('tracklist'), cover: pick('cover'), leftOff: a.leftOff || b.leftOff || 0,
      wholeSet: !!(a.wholeSet || b.wholeSet), order: Math.max(a.order || 0, b.order || 0),
      status: rank(a.status) >= rank(b.status) ? a.status || 'new' : b.status,
      cues: cues.sort((x, y) => x.t - y.t),
    });
  }

  const idFor = key => 'c' + hash(key);
  const wishKey = (title, artist) => 'wish:' + squash([artist, title].filter(Boolean).join(' '));

  return { PLATFORMS, TYPES, STATUSES, text, squash, hash, parseTime, parseTimes, formatTime, findUrl, parseLink, linkAt,
    canSeek, searchUrl, cleanTitle, normType, normGenres, guessFromTitle, merge, idFor, wishKey };
})();

/* ---------- Google side: keeps the list in one tab of the Music sheet ---------- */

const TAB = 'App data';
const COLUMNS = ['id', 'title', 'artist', 'type', 'platform', 'genres', 'status', 'leftOff', 'lists', 'link', 'notes',
  'cues', 'wholeSet', 'found', 'tracklist', 'cover', 'titleBy', 'lookup', 'key', 'order', 'added', 'updated', 'finished', 'removed'];
const LISTS = ['lists', 'genres'], NUMBERS = ['leftOff', 'order'], FLAGS = ['wholeSet', 'found', 'removed'];
const EDITABLE = COLUMNS.filter(c => ['id', 'updated'].indexOf(c) < 0);
const BATCH = 24;

/** Adds the menu to the sheet each time it opens. */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Crate Digger').addItem('Set up and show my key', 'setup').addToUi();
}

/** Makes the tab and the key the first time. Running it again only shows the same key. */
function setup() {
  const props = PropertiesService.getScriptProperties();
  props.setProperty('SHEET_ID', SpreadsheetApp.getActiveSpreadsheet().getId());
  let key = props.getProperty('KEY');
  if (!key) {
    key = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    props.setProperty('KEY', key);
  }
  tab_();
  const html = HtmlService.createHtmlOutput(
    '<div style="font:15px/1.5 Arial,sans-serif"><p>Copy this key. The app asks for it once.</p>' +
    '<textarea readonly onclick="this.select()" style="width:100%;height:64px;font:14px monospace">' + key + '</textarea>' +
    '<p>Treat it like a password: anyone with the key and the web app link can change your list.</p></div>')
    .setWidth(460).setHeight(230);
  SpreadsheetApp.getUi().showModalDialog(html, 'Digital Crate Digger');
}

function doGet() {
  return ContentService.createTextOutput('Digital Crate Digger is connected here. Open the app to see your list.');
}

function doPost(e) {
  let ask;
  try { ask = JSON.parse(e.postData.contents); } catch (err) { return json_({ error: 'bad-request' }); }
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('KEY')) return json_({ error: 'not-set-up' });
  if (!ask || ask.key !== props.getProperty('KEY')) return json_({ error: 'wrong-key' });
  try {
    if (ask.action === 'list') return json_({ items: read_().filter(i => !i.removed) });
    if (ask.action === 'save') return json_(withLock_(() => save_(ask.patches || [])));
    if (ask.action === 'import') return json_(withLock_(() => import_(ask.items || [])));
    if (ask.action === 'preview') return json_({ item: preview_(ask.url) });
    if (ask.action === 'lookup') return json_(lookup_(ask.limit));
    return json_({ error: 'unknown-action' });
  } catch (err) {
    return json_({ error: 'failed', detail: String(err && err.message || err) });
  }
}

/* ---------- reading and writing rows ---------- */

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try { const out = fn(); SpreadsheetApp.flush(); return out; } finally { lock.releaseLock(); }
}

function tab_() {
  const book = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SHEET_ID'));
  let sheet = book.getSheetByName(TAB);
  if (!sheet) {
    sheet = book.insertSheet(TAB, book.getSheets().length);
    // Plain text everywhere, so Sheets never turns a title or a time into a date.
    sheet.getRange(1, 1, sheet.getMaxRows(), COLUMNS.length).setNumberFormat('@');
    sheet.getRange(1, 1, 1, COLUMNS.length).setValues([COLUMNS]).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function toRow_(item) {
  return COLUMNS.map(c => {
    const v = item[c];
    if (LISTS.indexOf(c) >= 0) return (v || []).join(', ');
    if (c === 'cues') return v && v.length ? JSON.stringify(v) : '';
    if (FLAGS.indexOf(c) >= 0) return v ? 'yes' : '';
    if (NUMBERS.indexOf(c) >= 0) return v ? String(v) : '';
    const s = Crate.text(v).slice(0, 5000);
    return /^[=+']/.test(s) ? "'" + s : s; // keep a title that starts with "=" from becoming a formula
  });
}

function fromRow_(row) {
  const item = {};
  COLUMNS.forEach((c, i) => {
    const v = row[i];
    if (LISTS.indexOf(c) >= 0) item[c] = Crate.text(v) ? Crate.text(v).split(/\s*,\s*/) : [];
    else if (c === 'cues') { try { item[c] = v ? JSON.parse(v) : []; } catch (err) { item[c] = []; } }
    else if (FLAGS.indexOf(c) >= 0) item[c] = v === 'yes';
    else if (NUMBERS.indexOf(c) >= 0) item[c] = Number(v) || 0;
    else item[c] = Crate.text(v);
  });
  return item;
}

function read_() {
  const sheet = tab_(), n = sheet.getLastRow() - 1;
  if (n < 1) return [];
  return sheet.getRange(2, 1, n, COLUMNS.length).getValues()
    .map((r, i) => Object.assign(fromRow_(r), { _row: i + 2 })).filter(i => i.id);
}

function write_(items) {
  const sheet = tab_(), now = new Date().toISOString();
  const fresh = [];
  items.forEach(item => {
    item.updated = now;
    if (item._row) sheet.getRange(item._row, 1, 1, COLUMNS.length).setValues([toRow_(item)]);
    else fresh.push(item);
  });
  if (fresh.length) {
    const start = sheet.getLastRow() + 1, need = start + fresh.length - 1 - sheet.getMaxRows();
    if (need > 0) sheet.insertRowsAfter(sheet.getMaxRows(), need);
    const range = sheet.getRange(start, 1, fresh.length, COLUMNS.length);
    range.setNumberFormat('@');
    range.setValues(fresh.map(toRow_));
  }
}

/* ---------- actions ---------- */

/** Changes only the fields each patch names, so edits from the phone and the laptop do not undo each other. */
function save_(patches) {
  const byId = {}, touched = {};
  read_().forEach(i => { byId[i.id] = i; });
  patches.slice(0, 1000).forEach(p => {
    if (!p || !p.id || !p.set) return;
    let item = byId[p.id];
    if (!item) {
      if (!p.set.key) return; // a patch for something that is not in the list
      item = byId[p.id] = Object.assign(fromRow_([]), { id: p.id, status: 'new', added: new Date().toISOString() });
    }
    EDITABLE.forEach(c => { if (c in p.set) item[c] = p.set[c]; });
    touched[p.id] = item;
  });
  write_(Object.keys(touched).map(id => touched[id]));
  return { saved: Object.keys(touched).length };
}

/** Loads a starting list or a backup. Entries that are already here are left alone. */
function import_(items) {
  const have = {};
  read_().forEach(i => { have[i.id] = true; });
  const now = new Date().toISOString();
  const add = items.filter(i => i && i.id && i.key && !have[i.id] && (have[i.id] = true)).map(i => {
    const item = fromRow_([]);
    EDITABLE.forEach(c => { if (c in i) item[c] = i[c]; });
    return Object.assign(item, { id: i.id, added: i.added || now });
  });
  write_(add);
  return { added: add.length, skipped: items.length - add.length };
}

/* ---------- looking up titles and covers ---------- */

function preview_(url) {
  const link = Crate.parseLink(url);
  if (!link) return null;
  const item = { title: '', titleBy: '', artist: '', type: link.type, genres: [], cover: '', link: link.url, platform: link.platform, key: link.key };
  lookUpAll_([item]);
  return item;
}

/** Looks up the next few entries that still need it. The app calls this again until `left` is 0. */
function lookup_(limit) {
  const waiting = i => !i.removed && i.link && i.lists.some(l => l !== 'wish') && (i.lookup === '' || i.lookup === 'retry');
  const all = read_(), todo = all.filter(waiting).slice(0, Math.min(limit || BATCH, 40));
  const slow = lookUpAll_(todo);
  return withLock_(() => {
    // Read again: something may have been edited while the lookups were running.
    const now = read_(), byId = {}, out = [];
    now.forEach(i => { byId[i.id] = i; });
    todo.forEach(found => {
      const item = byId[found.id];
      if (!item) return;
      if (item.titleBy === '' && found.titleBy === 'lookup') { item.title = found.title; item.titleBy = 'lookup'; }
      ['artist', 'type', 'cover'].forEach(k => { if (!item[k]) item[k] = found[k]; });
      if (!item.genres.length) item.genres = found.genres;
      item.lookup = found.lookup;
      if (found.key !== item.key) {
        const twin = now.find(o => o.id !== item.id && o.key === found.key && !o.removed);
        if (twin) {
          const row = twin._row;
          Object.assign(twin, Crate.merge(twin, item), { id: twin.id, key: twin.key, link: twin.link, platform: twin.platform, _row: row, removed: false });
          item.removed = true;
          out.push(twin);
        }
        Object.assign(item, { key: found.key, link: found.link, platform: found.platform });
      }
      out.push(item);
    });
    write_(out);
    return { items: out.map(i => { const c = Object.assign({}, i); delete c._row; return c; }), left: now.filter(waiting).length, slow: slow };
  });
}

function fetchAll_(urls, follow) {
  const ask = u => ({ url: u, muteHttpExceptions: true, followRedirects: follow !== false, headers: { 'Accept-Language': 'en' } });
  const plain = r => {
    const h = r.getAllHeaders(), to = h.Location || h.location || '';
    return { code: r.getResponseCode(), body: r.getContentText(), to: Array.isArray(to) ? to[0] : to };
  };
  try { return UrlFetchApp.fetchAll(urls.map(ask)).map(plain); } catch (err) {
    return urls.map(u => { try { return plain(UrlFetchApp.fetch(u, ask(u))); } catch (e) { return { code: 0, body: '', to: '' }; } });
  }
}

function infoUrl_(item) {
  const q = encodeURIComponent(item.link);
  if (item.platform === 'youtube' && /watch\?v=|list=/.test(item.link)) return 'https://www.youtube.com/oembed?format=json&url=' + q;
  if (item.platform === 'spotify') return 'https://open.spotify.com/oembed?url=' + q;
  if (item.platform === 'soundcloud') return 'https://soundcloud.com/oembed?format=json&url=' + q;
  if (item.platform === 'mixcloud') return 'https://www.mixcloud.com/oembed/?format=json&url=' + q;
  return item.link;
}

function readPage_(html) {
  const unescape = s => Crate.text(s).replace(/&quot;/g, '"').replace(/&#0*39;|&#x0*27;|&apos;/gi, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&#x([\da-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');
  const meta = name => {
    const tag = (html.match(new RegExp('<meta[^>]+(?:property|name)=["\']' + name + '["\'][^>]*>', 'i')) || [])[0] || '';
    return unescape((tag.match(/content="([^"]*)"/i) || tag.match(/content='([^']*)'/i) || [])[1]);
  };
  const page = unescape((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]);
  return { og: meta('og:title'), page: page, cover: meta('og:image') };
}

/** Fills title, artist, cover, type and genre on the given entries. Returns true if a site asked us to slow down. */
function lookUpAll_(items) {
  let slow = false;
  const short = items.filter(i => (Crate.parseLink(i.link) || {}).short);
  if (short.length) {
    fetchAll_(short.map(i => i.link), false).forEach((r, n) => {
      const to = Crate.parseLink(r.to), item = short[n];
      // Some short links send a server to the site's front page. Then keep the short link: it still opens on a phone.
      if (to && !to.short && to.platform === item.platform) Object.assign(item, { link: to.url, key: to.key, type: item.type || to.type });
      else item.lookup = r.code === 0 && item.lookup !== 'retry' ? 'retry' : 'none';
    });
    items = items.filter(i => !(Crate.parseLink(i.link) || {}).short);
  }
  const pageNeeded = [];
  (items.length ? fetchAll_(items.map(infoUrl_)) : []).forEach((r, n) => {
    const item = items[n];
    const tries = item.lookup === 'retry';
    if (r.code === 429) { slow = true; return; } // leave it waiting
    let info = null;
    if (r.code === 200) { try { info = JSON.parse(r.body); } catch (err) { info = null; } }
    if (info && info.title) {
      item.lookup = 'ok';
      const clean = Crate.cleanTitle(info.title);
      let title = clean.title, artist = clean.artist;
      if (item.platform === 'soundcloud' && info.author_name) {
        title = title.replace(new RegExp(' by ' + info.author_name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$'), '');
        artist = info.author_name;
      }
      if (item.platform === 'youtube') artist = Crate.text(info.author_name).replace(/ - Topic$/, '');
      if (item.platform !== 'youtube') item.cover = item.cover || info.thumbnail_url || '';
      apply_(item, title, artist);
      // Spotify's short answer leaves out the artist, so read it from the page when the sheet had none.
      if (item.platform === 'spotify' && !item.artist && /\/(album|track|prerelease)\//.test(item.link)) pageNeeded.push(item);
    } else if (r.code === 200 && !info) {
      usePage_(item, r.body, tries);
    } else if (/soundcloud\.com\/discover\//.test(item.link)) {
      item.lookup = 'none'; // a station made for one listener: it opens for them, but has no public title
    } else if (r.code === 404 || r.code === 410 || (r.code === 400 && item.platform === 'youtube')) {
      item.lookup = 'gone';
    } else if (r.code === 401 || r.code === 403) {
      pageNeeded.push(item); // exists, but the site will not describe it this way
    } else item.lookup = tries ? 'none' : 'retry';
  });
  if (pageNeeded.length) {
    fetchAll_(pageNeeded.map(i => i.link)).forEach((r, n) => {
      const item = pageNeeded[n], had = item.lookup === 'ok';
      if (r.code === 200) usePage_(item, r.body, true);
      if (had) item.lookup = 'ok'; else if (r.code !== 200) item.lookup = 'none';
    });
  }
  return slow;
}

function usePage_(item, html, last) {
  const page = readPage_(html);
  const useless = s => !s || /^(instagram|login|log in|spotify|youtube|- youtube|reddit|soundcloud|just a moment|access denied|sign in|attention required)\b.{0,24}$/i.test(s);
  const detailed = Crate.cleanTitle(page.page), title = useless(page.og) ? (useless(detailed.title) ? '' : detailed.title) : Crate.cleanTitle(page.og).title;
  if (title || detailed.artist) apply_(item, title, detailed.artist);
  if (page.cover && item.platform !== 'instagram' && !item.cover) item.cover = page.cover;
  item.lookup = title ? 'ok' : last ? 'none' : 'retry';
}

function apply_(item, title, artist) {
  if (title && item.titleBy === '') { item.title = title; item.titleBy = 'lookup'; }
  if (artist && !item.artist) item.artist = artist;
  const guess = Crate.guessFromTitle(title || item.title, item.platform);
  if (!item.type) item.type = guess.type;
  if (!item.genres.length) item.genres = guess.genres;
}
