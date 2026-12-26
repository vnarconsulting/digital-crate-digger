/*
 * Finds an artist's Spotify page from a typed name.
 * Uses MusicBrainz, an open music database that needs no account and allows about one request a second.
 */
const Artists = (() => {
  const API = 'https://musicbrainz.org/ws/2/artist';
  const GAP = 1100;
  let free = 0;
  const wait = ms => new Promise(ok => setTimeout(ok, ms));

  async function ask(url, o) {
    for (let tries = 0; ; tries++) {
      const now = Date.now(), at = Math.max(now, free);
      free = at + o.gap;
      if (at > now) await wait(at - now);
      if (o.stale()) return null;
      let r = null;
      try { r = await o.fetch(url, { headers: { Accept: 'application/json' }, credentials: 'omit' }); } catch (e) { /* a refusal for asking too fast can look like a lost connection */ }
      if (r && r.ok) return r.json();
      if (tries) throw new Error('MusicBrainz did not answer');
      free = Date.now() + o.gap * 1.5;
    }
  }

  /** Text that could be just an artist's name: no link, no "Artist - Title", not a sentence. */
  function looksLikeName(s) {
    s = Crate.text(s);
    return s.length > 1 && s.length <= 60 && !/https?:|\n|\s[-–—]\s/i.test(s) && s.split(/\s+/).length <= 7 && Crate.squash(s) !== '';
  }

  /**
   * Resolves to [{name, about, url}], best match first. `found` is called as each one arrives.
   * Only artists with that exact name (or a listed alias) count, so a near miss is never saved as the real one.
   */
  async function find(name, options) {
    const o = Object.assign({ fetch: (u, x) => fetch(u, x), gap: GAP, stale: () => false, found: () => {} }, options);
    const quoted = '"' + Crate.text(name).replace(/["\\]/g, '\\$&') + '"', want = Crate.squash(name);
    const res = await ask(`${API}/?query=${encodeURIComponent(`artist:${quoted} OR alias:${quoted}`)}&fmt=json&limit=10`, o);
    if (!res) return [];
    const same = a => Crate.squash(a.name) === want, alias = a => (a.aliases || []).some(x => Crate.squash(x.name) === want);
    const list = (res.artists || []).filter(a => same(a) || alias(a)).sort((a, b) => same(b) - same(a) || (b.score || 0) - (a.score || 0)).slice(0, 4);
    const out = [];
    for (const a of list) {
      const full = await ask(`${API}/${encodeURIComponent(a.id)}?inc=url-rels&fmt=json`, o);
      if (!full || o.stale()) return out;
      const page = (full.relations || []).filter(r => !r.ended).map(r => Crate.parseLink(r.url && r.url.resource)).find(l => l && l.key.startsWith('spotify:artist/'));
      if (!page || out.some(x => x.url === page.url)) continue;
      out.push({ name: Crate.text(a.name), about: Crate.text(a.disambiguation) || Crate.text(a.area && a.area.name), url: page.url });
      o.found(out.slice());
    }
    return out;
  }
  return { find, looksLikeName };
})();
if (typeof module !== 'undefined') module.exports = Artists;
