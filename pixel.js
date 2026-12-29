// Pixel letters, drawn here dot by dot: every element with the class "pixel" gets its words drawn as square dots.
// The words stay in the page for screen readers. The line with the class "greet" changes every 5 seconds.
const LETTERS = {
  a: '...../...../.###./....#/.####/#...#/.####', b: '#..../#..../#.##./##..#/#...#/#...#/####.', c: '...../...../.###./#...#/#..../#...#/.###.',
  d: '....#/....#/.##.#/#..##/#...#/#...#/.####', e: '...../...../.###./#...#/#####/#..../.###.', f: '..##/.#../####/.#../.#../.#../.#..',
  g: '...../...../.####/#...#/#...#/#...#/.####/....#/.###.', h: '#..../#..../#.##./##..#/#...#/#...#/#...#', i: '.#./.../##./.#./.#./.#./###',
  j: '..#/.../.##/..#/..#/..#/..#/#.#/.#.', k: '#.../#.../#..#/#.#./##../#.#./#..#', l: '##./.#./.#./.#./.#./.#./###',
  m: '...../...../##.#./#.#.#/#.#.#/#.#.#/#.#.#', n: '...../...../#.##./##..#/#...#/#...#/#...#', o: '...../...../.###./#...#/#...#/#...#/.###.',
  p: '...../...../#.##./##..#/#...#/#...#/####./#..../#....', q: '...../...../.##.#/#..##/#...#/#...#/.####/....#/....#', r: '...../...../#.##./##..#/#..../#..../#....',
  s: '...../...../.####/#..../.###./....#/####.', t: '.#../.#../####/.#../.#../.#../..##', u: '...../...../#...#/#...#/#...#/#..##/.##.#',
  v: '...../...../#...#/#...#/#...#/.#.#./..#..', w: '...../...../#...#/#...#/#.#.#/#.#.#/.#.#.', x: '...../...../#...#/.#.#./..#../.#.#./#...#',
  y: '...../...../#...#/#...#/#...#/#...#/.####/....#/.###.', z: '...../...../#####/...#./..#../.#.../#####',
  '/': '....#/...#./...#./..#../.#.../.#.../#....', ',': '../../../../../../.#/.#/#.', '.': '././././././#', '-': '..../..../..../..../####', '\u00a0': '...',
  T: '#####/..#../..#../..#../..#../..#../..#..', N: '#...#/##..#/#.#.#/#..##/#...#/#...#/#...#', H: '#...#/#...#/#...#/#####/#...#/#...#/#...#',
};
const GREETINGS = [
  'from nha trang, with love',
  'sincerely, from nha trang',
  'my hello, all the way from nha trang',
  'tell him i said hello',
  'i hope this finds you well',
  'say hi to your younger self for me',
  'i saved you a seat by the sea',
  'stay a little, there is no rush',
  'write back when you can',
  'thank you for coming by',
  'wish you were here by the water',
  'the sea says hello too',
  'the tea is still warm',
  'i kept the light on for you',
  'i hope something made you smile today',
  'send my love to your hometown',
  'may your summer never really end',
  'call someone you miss tonight',
  'good night, wherever you are',
  'until next time, from nha trang',
  'you had me at the first night we met',
  'no mud, no lotus -\u00a0Thich\u00a0Nhat\u00a0Hanh',                     // spaces that never break: a name stays on one line
];
const big = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--big')) || 1;
const drawn = (text, size) => {                                          // the drawing of one line
  const dot = Math.round(size * big) / big;                              // whole pixels on the screen, so the dots stay even
  const words = text.split(' ').map(word => {                            // a word is one drawing, so that a long line can wrap
    let x = 0, d = '';
    for (const c of word) {
      const rows = LETTERS[c].split('/');
      rows.forEach((row, y) => [...row].forEach((on, i) => { if (on === '#') d += `M${x + i} ${y}h1v1h-1z`; }));
      x += rows[0].length + 1;
    }
    return `<svg viewBox="0 0 ${x - 1} 9" width="${(x - 1) * dot}" height="${9 * dot}" shape-rendering="crispEdges"><path fill="currentColor" d="${d}"/></svg>`;
  });
  return `<b aria-hidden="true" style="gap:${2 * dot}px ${5 * dot}px">${words.join('')}</b>`;
};
for (const p of document.querySelectorAll('.pixel')) {
  const greet = p.classList.contains('greet'), lines = greet ? GREETINGS : [p.textContent];
  p.innerHTML = '<span></span>' + lines.map(text => drawn(text, p.dataset.dot)).join('');
  const show = n => {                                                    // all greetings lie on top of each other and one is seen, so the page never jumps
    p.firstChild.textContent = lines[n];
    [...p.querySelectorAll('b')].forEach((b, i) => b.classList.toggle('on', i === n));
  };
  let now = greet ? Math.floor(Math.random() * lines.length) : 0;        // starts anywhere in the list, then goes on in its order
  show(now);
  if (greet) setInterval(() => show(now = (now + 1) % lines.length), 5000);
}
