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
if (typeof module !== 'undefined') module.exports = Crate;
