const test = require('node:test'), assert = require('node:assert');
const C = require('../core.js');
const { fromTabs } = require('../scripts/import-sheet.cjs');

test('reads every way a time is written', () => {
  const t = s => C.parseTimes(s).map(c => c.t);
  assert.deepEqual(t('19m08, 27m41s, 47m10s'), [1148, 1661, 2830]);
  assert.deepEqual(t('1h26m00s , 1h42m00s'), [5160, 6120]);
  assert.deepEqual(t('0m00s, 41m20'), [0, 2480]);
  assert.deepEqual(t('Left off at 25:45'), [1545]);
  assert.deepEqual(t('1:17:00'), [4620]);
  assert.deepEqual(C.parseTimes('26m08s (acapella)'), [{ t: 1568, note: 'acapella' }]);
  assert.deepEqual(t('Every song'), []);
  assert.deepEqual(t('https://example.com/a/12:30'), []);
  assert.equal(C.formatTime(4620), '1:17:00');
  assert.equal(C.formatTime(1568), '26:08');
});

test('the same link in different spellings has one key', () => {
  const k = u => C.parseLink(u).key;
  assert.equal(k('https://youtu.be/AbCdEfGhIjK?si=xyz'), k('https://www.youtube.com/watch?v=AbCdEfGhIjK&pp=1'));
  assert.equal(k('https://m.youtube.com/watch?v=AbCdEfGhIjK'), k('https://youtube.com/live/AbCdEfGhIjK?feature=share'));
  assert.equal(k('https://open.spotify.com/album/123?si=a'), k('https://open.spotify.com/intl-de/album/123?si=b&utm_source=copy-link'));
  assert.notEqual(k('https://open.spotify.com/album/123'), k('https://open.spotify.com/track/123'));
  assert.equal(C.parseLink('Listen to X on #SoundCloud\nhttps://on.soundcloud.com/abc').short, true);
  assert.equal(C.parseLink('no link here'), null);
  assert.equal(C.parseLink('javascript:alert(1)'), null);
});

test('timestamp links open at that moment', () => {
  assert.equal(C.linkAt('https://youtu.be/AbCdEfGhIjK', 1568), 'https://www.youtube.com/watch?v=AbCdEfGhIjK&t=1568s');
  assert.equal(C.linkAt('https://soundcloud.com/some-dj/radio-43', 687), 'https://soundcloud.com/some-dj/radio-43#t=11:27');
  assert.equal(C.canSeek('https://open.spotify.com/album/1'), false);
  assert.equal(C.parseLink('https://youtu.be/AbCdEfGhIjK?t=90').seconds, 90);
});

test('titles lose the site wording around them', () => {
  assert.deepEqual(C.cleanTitle('Night Bus - EP by Some Artist | Spotify'), { title: 'Night Bus', artist: 'Some Artist' });
  assert.equal(C.cleanTitle('Some DJ | Live Set - YouTube').title, 'Some DJ | Live Set');
  assert.deepEqual(C.cleanTitle('Listen to Guest Mix by Some DJ on #SoundCloud\nhttps://on.soundcloud.com/a'), { title: 'Guest Mix', artist: 'Some DJ' });
  assert.equal(C.cleanTitle('https://youtu.be/abc').title, '');
});

test('genres and types are spelled one way', () => {
  assert.deepEqual(C.normGenres('Hip hop, R&B'), ['Hip hop', 'R&B']);
  assert.deepEqual(C.normGenres('punjabi - hip hop'), ['Punjabi', 'Hip hop']);
  assert.deepEqual(C.normGenres('r&b'), ['R&B']);
  assert.equal(C.normType('dj set'), 'DJ set');
  assert.equal(C.normType('IG post'), 'Post');
});

test('the old tabs become one list without duplicates', () => {
  const row = (n, ...v) => [n, v.map(x => (typeof x === 'string' ? { v: x, links: [] } : x))];
  const head = row(1, 'Link');
  const { items, report } = fromTabs({
    'Need to listen': [head, row(2, 'https://youtu.be/AAAAAAAAAAA', 'some dj', 'dj set', 'youtube', 'afro house', 'Left off at 25:45'),
      row(3, 'https://www.youtube.com/watch?v=AAAAAAAAAAA', 'Some DJ', '', '', 'house'),
      row(4, 'https://open.spotify.com/album/1?si=2', 'Someone - An Album')],
    'To Shazam': [head, row(2, { v: 'A Set - YouTube', links: ['https://youtu.be/AAAAAAAAAAA'] }, '', '', '', '', '1h02m40s, 5m00s'), row(3, 'https://youtu.be/BBBBBBBBBBB', '', '', '', '', 'Every song')],
    'Unreleased music': [head, row(2, 'some dj - a track (remix)'), row(3, 'some dj - another')],
  });
  assert.equal(items.length, 5);
  assert.equal(report.merged.length, 1);
  assert.equal(report.crossTab, 1);
  const set = items[0];
  assert.deepEqual([set.artist, set.type, set.status, set.leftOff, set.title], ['Some DJ', 'DJ set', 'doing', 1545, 'A Set']);
  assert.deepEqual(set.lists, ['listen', 'shazam']);
  assert.deepEqual(set.genres, ['Afro house', 'House']);
  assert.deepEqual(set.cues.map(c => c.t), [300, 3760]);
  assert.deepEqual([items[1].artist, items[1].title, items[1].type], ['Someone', 'An Album', 'Album']);
  assert.equal(items[2].wholeSet, true);
  assert.equal(new Set(items.map(i => i.id)).size, 5);
});
