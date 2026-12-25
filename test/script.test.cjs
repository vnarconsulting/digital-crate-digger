const test = require('node:test'), assert = require('node:assert');
const google = require('./google.cjs'), C = require('../core.js');
const make = (url, more) => { const l = C.parseLink(url); return Object.assign({ id: C.idFor(l.key), key: l.key, link: l.url, platform: l.platform, type: l.type, lists: ['listen'], genres: [], cues: [], status: 'new', title: '', titleBy: '', order: 1 }, more); };

test('nothing works without the key', () => {
  const g = google(() => null);
  assert.equal(g.post({ action: 'list' }).error, 'not-set-up');
  g.box.setup();
  assert.equal(g.post({ action: 'list', key: 'nope' }).error, 'wrong-key');
  assert.equal(g.post({ action: 'list' }).error, 'wrong-key');
  assert.deepEqual(g.ask('list').items, []);
  const key = g.props.KEY; g.box.setup();
  assert.equal(g.props.KEY, key);
});

test('saves, reads back, and keeps edits from two devices', () => {
  const g = google(() => null); g.box.setup();
  const a = make('https://youtu.be/AAAAAAAAAAA', { title: '=SUM(1)', genres: ['Afro house', 'R&B'], cues: [{ t: 0 }, { t: 60, name: 'A, "B"' }], wholeSet: true });
  assert.equal(g.ask('import', { items: [a, a] }).added, 1);
  assert.equal(g.ask('import', { items: [a] }).added, 0);
  g.ask('save', { patches: [{ id: a.id, set: { status: 'doing' } }] });
  g.ask('save', { patches: [{ id: a.id, set: { leftOff: 90, id: 'other' } }, { id: 'unknown', set: { status: 'done' } }] });
  const [i] = g.ask('list').items;
  assert.deepEqual([i.id, i.title, i.status, i.leftOff, i.wholeSet], [a.id, '=SUM(1)', 'doing', 90, true]);
  assert.deepEqual(i.genres, ['Afro house', 'R&B']);
  assert.deepEqual(i.cues, a.cues);
  g.ask('save', { patches: [{ id: a.id, set: { removed: true } }] });
  assert.equal(g.ask('list').items.length, 0);
});

test('looks up titles, covers and artists', () => {
  const g = google(u => {
    if (u.includes('youtube.com/oembed')) return u.includes('GONE') ? { code: 404 } : { body: { title: 'Some DJ Afro House Set Live From Nowhere', author_name: 'A Channel' } };
    if (u.includes('spotify.com/oembed')) return { body: { title: 'the wave', thumbnail_url: 'https://img/1' } };
    if (u === 'https://open.spotify.com/album/1') return { body: '<title>the wave - Album by Some Band | Spotify</title><meta property="og:title" content="the wave"/>' };
    if (u.includes('instagram')) return { body: '<title>Instagram</title>' };
    if (u === 'https://on.soundcloud.com/abc') return { code: 302, to: 'https://soundcloud.com/some-dj/mix-1?si=9' };
    if (u.includes('soundcloud.com/oembed')) return { body: { title: 'Mix 1 by Some DJ', author_name: 'Some DJ', thumbnail_url: 'https://img/2' } };
  });
  g.box.setup();
  const yt = make('https://youtu.be/AAAAAAAAAAA'), gone = make('https://youtu.be/GONEGONEGON'), sp = make('https://open.spotify.com/album/1');
  const ig = make('https://www.instagram.com/p/x/'), short = make('https://on.soundcloud.com/abc', { cues: [{ t: 5 }], lists: ['shazam'] });
  const full = make('https://soundcloud.com/some-dj/mix-1', { title: 'My own name', titleBy: 'user' });
  const wish = make('https://www.instagram.com/p/y/', { lists: ['wish'] });
  g.ask('import', { items: [yt, gone, sp, ig, short, full, wish] });
  let left = 1, rounds = 0;
  while (left && rounds++ < 5) left = g.ask('lookup').left;
  assert.equal(left, 0);
  const by = Object.fromEntries(g.ask('list').items.map(i => [i.id, i]));
  assert.deepEqual([by[yt.id].title, by[yt.id].artist, by[yt.id].type, by[yt.id].genres[0]], ['Some DJ Afro House Set Live From Nowhere', 'A Channel', 'DJ set', 'Afro house']);
  assert.equal(by[gone.id].lookup, 'gone');
  assert.deepEqual([by[sp.id].title, by[sp.id].artist, by[sp.id].cover], ['the wave', 'Some Band', 'https://img/1']);
  assert.equal(by[ig.id].lookup, 'none');
  assert.equal(by[wish.id].lookup, '');
  assert.equal(by[short.id], undefined, 'the short link was the same track, so the two became one');
  assert.deepEqual([by[full.id].title, by[full.id].cues, by[full.id].lists], ['My own name', [{ t: 5 }], ['listen', 'shazam']]);
});

test('waits when a site says to slow down', () => {
  const g = google(() => ({ code: 429 })); g.box.setup();
  g.ask('import', { items: [make('https://youtu.be/AAAAAAAAAAA')] });
  const r = g.ask('lookup');
  assert.deepEqual([r.slow, r.left], [true, 1]);
});

test('previews a link before it is saved', () => {
  const g = google(() => ({ body: { title: 'A Song', author_name: 'Someone' } })); g.box.setup();
  const p = g.ask('preview', { url: 'look at this https://youtu.be/AAAAAAAAAAA?t=30' }).item;
  assert.deepEqual([p.title, p.artist, p.key], ['A Song', 'Someone', 'youtube:AAAAAAAAAAA']);
  assert.equal(g.ask('preview', { url: 'nothing' }).item, null);
});

test('a short link that only reaches a front page is kept as it is', () => {
  const g = google(u => {
    if (u.startsWith('https://spotify.link/')) return { code: 302, to: 'https://open.spotify.com/' };
    if (u === 'https://open.spotify.com/') return { body: '<title>Spotify - Web Player</title>' };
    return { code: 404 };
  });
  g.box.setup();
  const a = make('https://spotify.link/AAA', { artist: 'One' }), b = make('https://spotify.link/BBB', { artist: 'Two' });
  const station = make('https://soundcloud.com/discover/sets/your-moods:1:2');
  g.ask('import', { items: [a, b, station] });
  assert.equal(g.ask('lookup').left, 0);
  const got = g.ask('list').items;
  assert.equal(got.length, 3, 'different links are never merged by way of a front page');
  assert.deepEqual(got.map(i => i.link), ['https://spotify.link/AAA', 'https://spotify.link/BBB', 'https://soundcloud.com/discover/sets/your-moods:1:2']);
  assert.deepEqual(got.map(i => i.lookup), ['none', 'none', 'none']);
  assert.deepEqual(got.map(i => i.title), ['', '', '']);
});

test('a repair brings back an entry that was hidden by mistake', () => {
  const g = google(() => null); g.box.setup();
  const a = make('https://youtu.be/AAAAAAAAAAA', { artist: 'One' });
  g.ask('import', { items: [a] });
  g.ask('save', { patches: [{ id: a.id, set: { removed: true, link: 'https://wrong.example/' } }] });
  assert.equal(g.ask('list').items.length, 0);
  g.ask('save', { patches: [{ id: a.id, set: { removed: false, link: a.link } }] });
  assert.deepEqual(g.ask('list').items.map(i => [i.artist, i.link]), [['One', a.link]]);
});

test('drops the wording YouTube adds to artist channels', () => {
  const g = google(() => ({ body: { title: 'A Song', author_name: 'Someone - Topic' } })); g.box.setup();
  g.ask('import', { items: [make('https://youtu.be/AAAAAAAAAAA')] });
  assert.equal(g.ask('lookup').items[0].artist, 'Someone');
});
