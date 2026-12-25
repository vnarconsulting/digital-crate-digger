/*
 * Turns the old three-tab spreadsheet into the app's starting list.
 * Usage: node scripts/import-sheet.cjs rows.json starting-list.json
 * rows.json: { "<tab name>": [[rowNumber, [{v: "cell text", links: ["https://..."]}, ...]], ...] }
 */
const C = require('../core.js');

function fromTabs(tabs) {
  const cell = (cells, i) => C.text(cells[i] && cells[i].v);
  const link = (cells, i) => ((cells[i] && cells[i].links) || [])[0] || C.findUrl(cell(cells, i));
  const items = new Map();
  const report = { rows: 0, merged: [], crossTab: 0 };

  // Artist names are typed several ways ("some dj", "Some DJ"). Use the spelling that has capitals.
  const spelling = new Map();
  Object.values(tabs).forEach(rows => rows.slice(1).forEach(([, c]) => cell(c, 1).split(',').forEach(n => {
    n = n.trim(); const k = C.squash(n);
    if (k && (!spelling.has(k) || (spelling.get(k) === spelling.get(k).toLowerCase() && n !== n.toLowerCase()))) spelling.set(k, n);
  })));
  const nameCase = s => s.split(',').map(n => {
    n = n.trim().replace(/^\((various artists)\)$/i, '$1');
    const best = (spelling.get(C.squash(n)) || n).replace(/^\((.*)\)$/, '$1');
    if (/^various artists$/i.test(best)) return 'Various artists';
    return best === best.toLowerCase() ? best.replace(/(^|[\s&-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()) : best;
  }).filter(Boolean).join(', ');

  const add = (item, row, tab) => {
    report.rows++;
    const had = items.get(item.key);
    if (had) {
      if (had.lists.some(l => item.lists.includes(l))) report.merged.push({ tab, row, title: had.title || had.artist || had.link });
      else report.crossTab++;
    }
    items.set(item.key, had ? Object.assign(C.merge(had, item), { key: item.key }) : item);
  };

  const media = (cells, row, list, base) => {
    const raw = cell(cells, 0), l = C.parseLink(link(cells, 0));
    const fromCell = C.cleanTitle(raw);
    let title = fromCell.title, artist = nameCase(cell(cells, 1)) || fromCell.artist, titleBy = title ? 'sheet' : '';
    // For a bare link, a note like "Artist - Album" holds the title until the real one is looked up.
    if (!title) {
      const parts = cell(cells, 1).split(' - ');
      if (parts.length === 2) { artist = parts[0].trim(); title = parts[1].trim(); }
    }
    const where = C.text(cell(cells, 3)).toLowerCase();
    const platform = l ? l.platform : Object.keys(C.PLATFORMS).includes(where) ? where : 'youtube';
    const guess = C.guessFromTitle(raw, platform);
    const genres = C.normGenres(cell(cells, 4));
    return {
      key: l ? l.key : 'text:' + C.squash(title), lists: [list], title, titleBy, artist,
      link: l ? l.url : '', platform, type: C.normType(cell(cells, 2)) || (l && l.type) || guess.type,
      genres: genres.length ? genres : guess.genres, status: 'new', leftOff: 0, notes: '', cues: [],
      wholeSet: false, tracklist: '', cover: '', order: base - row,
    };
  };

  (tabs['Need to listen'] || []).slice(1).forEach(([row, c]) => {
    const item = media(c, row, 'listen', 1e6), extra = cell(c, 5);
    if (/left off/i.test(extra)) {
      const t = C.parseTimes(extra.replace(/left off( at)?/i, ''))[0];
      if (t) { item.leftOff = t.t; item.status = 'doing'; }
    } else item.notes = extra;
    add(item, row, 'Need to listen');
  });

  (tabs['To Shazam'] || []).slice(1).forEach(([row, c]) => {
    const item = media(c, row, 'shazam', 9e5), extra = cell(c, 5);
    item.cues = C.parseTimes(extra);
    item.tracklist = ((c[5] && c[5].links) || [])[0] || C.findUrl(extra);
    item.wholeSet = /every song/i.test(extra);
    add(item, row, 'To Shazam');
  });

  (tabs['Unreleased music'] || []).slice(1).forEach(([row, c]) => {
    const raw = cell(c, 0), l = C.parseLink(link(c, 0) || link(c, 5));
    const name = C.cleanTitle(raw).title;
    const m = name.match(/^(.+?)\s+-\s+(.+)$/);
    const artist = m ? nameCase(m[1]) : '', title = m ? m[2] : name;
    add({
      key: name ? C.wishKey(title, artist) : 'wish:' + (l ? l.key : row), lists: ['wish'], title, titleBy: title ? 'sheet' : '',
      artist, link: l ? l.url : '', platform: l ? l.platform : '', type: 'Song', genres: [], status: 'new', leftOff: 0,
      notes: '', cues: [], wholeSet: false, tracklist: '', cover: '', order: 8e5 - row,
    }, row, 'Unreleased music');
  });

  const list = [...items.values()].map(i => Object.assign({ id: C.idFor(i.key) }, i));
  return { items: list, report };
}
module.exports = { fromTabs };

if (require.main === module) {
  const fs = require('fs');
  const { items, report } = fromTabs(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')));
  fs.writeFileSync(process.argv[3], JSON.stringify({ app: 'digital-crate-digger', version: 1, items }, null, 1));
  console.log(`${report.rows} rows -> ${items.length} entries; ${report.merged.length} duplicates merged; ${report.crossTab} in two tabs`);
}
