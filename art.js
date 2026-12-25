/* Draws a record sleeve for anything that has no cover art. The same entry always gets the same sleeve. */
const Art = (() => {
  // ground, first shape, second shape, lettering
  const COLORS = [
    ['#f04a26', '#ffc42e', '#000', '#000'], ['#1d3fe0', '#ff9fc7', '#fff', '#fff'], ['#0d6b4c', '#ffc42e', '#ff9fc7', '#fff'],
    ['#ff9fc7', '#f04a26', '#000', '#000'], ['#000', '#f04a26', '#ffc42e', '#fff'], ['#8fd3ea', '#1d3fe0', '#000', '#000'],
    ['#ece7db', '#000', '#f04a26', '#000'], ['#b9d532', '#0d6b4c', '#000', '#000'],
  ];
  const n = f => +f.toFixed(1);
  const SHAPES = [
    (a, b) => [46, 36, 26, 16].map((r, i) => `<circle cx="50" cy="100" r="${r}" fill="${i % 2 ? b : a}"/>`).join(''),
    (a, b) => `<circle cx="66" cy="70" r="24" fill="${a}"/>` + [0, 1, 2, 3, 4].map(i => `<path d="M0 ${64 + i * 8}h100" stroke="${b}" stroke-width="${2 + i}"/>`).join(''),
    (a, b) => Array.from({ length: 9 }, (_, i) => `<path d="M${i * 16 - 40} 104 L${i * 16 + 8} 44" stroke="${i % 3 ? a : b}" stroke-width="7"/>`).join(''),
    (a, b) => [0, 1, 2, 3].map(x => [0, 1].map(y => `<path d="M${x * 25} ${50 + y * 25 + ((x + y) % 2 ? 25 : 0)}a25 25 0 0 ${(x + y) % 2} 25 ${(x + y) % 2 ? -25 : 25}${(x + y) % 2 ? 'v25h-25z' : 'v-25h-25z'}" fill="${(x + y) % 2 ? a : b}"/>`).join('')).join(''),
    (a, b, r) => Array.from({ length: 10 }, (_, i) => { const h = 12 + r(i) * 40; return `<rect x="${i * 10 + 1.5}" y="${n(100 - h)}" width="7" height="${n(h)}" fill="${i % 4 === 1 ? b : a}"/>`; }).join(''),
    (a, b) => [0, 1, 2, 3, 4].map(x => [0, 1, 2].map(y => `<path d="M${x * 20} ${62 + y * 19 - 19 + 19}l10 -19l10 19z" fill="${(x + y) % 2 ? b : a}"/>`).join('')).join(''),
    (a, b) => `<path d="M0 100V58a50 42 0 0 1 100 0V100z" fill="${a}"/><circle cx="50" cy="80" r="13" fill="${b}"/>`,
    (a, b) => Array.from({ length: 7 }, (_, i) => `<path d="M-4 ${54 + i * 8}q13.5 -11 27 0t27 0t27 0t27 0" fill="none" stroke="${i % 3 === 1 ? b : a}" stroke-width="4"/>`).join(''),
  ];
  function sleeve(seedText, words) {
    let s = parseInt(Crate.hash(seedText || 'x').slice(-6), 36);
    const next = k => { s = (s * 1103 + 12289) % 2147483647; return s % k; };
    const c = COLORS[next(COLORS.length)], shape = SHAPES[next(SHAPES.length)], mirror = next(2) ? ' transform="matrix(-1 0 0 1 100 0)"' : '', swap = next(2);
    const heights = Array.from({ length: 10 }, () => next(97) / 97), r = i => heights[i];
    const safe = Crate.text(words).slice(0, 46).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    return `<span class="art" style="background:${c[0]};color:${c[3]}" aria-hidden="true"><svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMax slice"><g${mirror}>${swap ? shape(c[2], c[1], r) : shape(c[1], c[2], r)}</g></svg><b>${safe}</b></span>`;
  }
  return { sleeve };
})();
