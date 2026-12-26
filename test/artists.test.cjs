const test = require('node:test'), assert = require('node:assert');
global.Crate = require('../core.js');
const Artists = require('../artists.js');
const page = (...urls) => ({ relations: urls.map(u => (typeof u === 'string' ? { url: { resource: u } } : u)) });
const web = (artists, pages, log = []) => ({ gap: 0, fetch: async u => { log.push(u); const id = (u.match(/artist\/([\w-]+)\?/) || [])[1]; return { ok: true, json: async () => (id ? pages[id] || {} : { artists }) }; } });

test('tells a name from a link or a track', () => {
  for (const s of ['Some DJ', '&ME', 'A-Track', 'Ötzi', 'M.O.P.']) assert.equal(Artists.looksLikeName(s), true, s);
  for (const s of ['', 'x', 'Some DJ - A Track', 'https://youtu.be/a', 'look\nhttps://a.b', '!!', 'this is a much longer line that nobody would call an artist name']) assert.equal(Artists.looksLikeName(s), false, s);
});

test('finds the Spotify page and ignores near misses', async () => {
  const log = [];
  const r = await Artists.find('some dj', web([
    { id: 'near', name: 'Some DJ Trio', score: 100 }, { id: 'yes', name: 'Sóme DJ', score: 90, disambiguation: 'house producer' }],
  { yes: page('https://example.com/', { ended: true, url: { resource: 'https://open.spotify.com/artist/OLD' } }, 'https://open.spotify.com/artist/ID1?si=2') }, log));
  assert.deepEqual(r, [{ name: 'Sóme DJ', about: 'house producer', url: 'https://open.spotify.com/artist/ID1' }]);
  assert.equal(log.length, 2, 'a near miss costs no extra request');
});

test('offers every artist with the same name, exact names before aliases', async () => {
  const seen = [];
  const o = web([{ id: 'al', name: 'Other', score: 100, aliases: [{ name: 'Echo' }] }, { id: 'a', name: 'Echo', score: 80, area: { name: 'Ghana' } }, { id: 'b', name: 'ECHO', score: 95 }, { id: 'none', name: 'Echo', score: 70 }],
    { al: page('https://open.spotify.com/artist/3'), a: page('https://open.spotify.com/artist/1'), b: page('https://open.spotify.com/artist/2') });
  const r = await Artists.find('echo', Object.assign(o, { found: m => seen.push(m.length) }));
  assert.deepEqual(r.map(x => x.url.slice(-1)), ['2', '1', '3']);
  assert.equal(r[1].about, 'Ghana');
  assert.deepEqual(seen, [1, 2, 3]);
});

test('retries once, then says it did not answer', async () => {
  let n = 0;
  await assert.rejects(Artists.find('Some DJ', { gap: 0, fetch: async () => { n++; return { ok: false }; } }));
  assert.equal(n, 2);
  assert.deepEqual(await Artists.find('Some DJ', { gap: 0, stale: () => true, fetch: async () => { throw new Error('should not ask'); } }), []);
});

test('quotes cannot break the search', async () => {
  const log = [];
  await Artists.find('A "B" \\', web([], {}, log));
  assert.ok(decodeURIComponent(log[0]).includes('artist:"A \\"B\\" \\\\"'));
});
