// The star maps: John Speed's map of Asia, 1626, and for everybody else Frederik de Wit's map of the world, 1660, with a
// star for every place in STARS. The page never looks up where anybody is and keeps nothing: a visitor writes their city,
// sees their own star until they close the page, and may ask for it to stay with an email they send themselves. To keep a
// star, add the name of the place (as in cities.js) to STARS, or ['name', x, y, 'asia' or 'world'] in percent of the picture
// for a place that is not in the list.
(() => {
  const STARS = ['nha trang'];
  const $ = (q) => document.querySelector(q);
  if (!$('#sky-asia') || !window.CITIES) return;
  const form = $('#star'), field = $('#star-city'), said = $('#star-said'), list = $('#star-list'), says = $('#map-says'), other = $('#map-other');
  const plain = (s) => s.toLowerCase().replace(/đ/g, 'd').replace(/ł/g, 'l').replace(/ø/g, 'o').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const book = new Map();
  for (const c of window.CITIES) for (const n of [c[0], ...(c[3] || '').split('|')]) if (n && !book.has(plain(n))) book.set(plain(n), c);
  const STAR = '<svg viewBox="-12 -12 24 24" aria-hidden="true"><path d="M0-11.5 1.9-4.6 6-6 4.6-1.9 11.5 0 4.6 1.9 6 6 1.9 4.6 0 11.5-1.9 4.6-6 6-4.6 1.9-11.5 0-4.6-1.9-6-6-1.9-4.6Z"/></svg>';

  // ---- one map with its glass: the same map, --zoom times larger (gallery.css), cut round; its tiles (NX x NY) load when it first comes near them ----
  function chart(box, folder, NX, NY) {
    const glass = box.querySelector('.glass'), inner = box.querySelector('.inner'), tiles = [], names = [], SIDES = ['', 'up', 'right', 'left'];
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const t = new Image(); t.alt = ''; t.draggable = false; t.style.cssText = `left:${i * 100 / NX}%;top:${j * 100 / NY}%;width:${100 / NX + 0.02}%;height:${100 / NY + 0.02}%`;
      t.name = `t${j}${i}`; tiles.push({ t, i, j }); inner.append(t);
    }
    let at = null, near = false, side = 1;
    function look(x, y, push = 0) {                                           // x, y: percent of the picture; the glass itself never leaves the map (gallery.css)
      x = Math.min(100, Math.max(0, x)); y = Math.min(100, Math.max(0, y)); at = [x, y];
      box.style.setProperty('--x', x); box.style.setProperty('--y', y); box.style.setProperty('--push', push + 'px');
      if (!near || !box.offsetWidth) return;
      const w = 110 * glass.offsetWidth / (box.offsetWidth * getComputedStyle(box).getPropertyValue('--zoom')), h = w * box.offsetWidth / box.offsetHeight;
      for (const { t, i, j } of tiles) if (!t.src && x + w > i * 100 / NX && x - w < (i + 1) * 100 / NX && y + h > j * 100 / NY && y - h < (j + 1) * 100 / NY) t.src = `img/${folder}/${t.name}.webp`;
      const meet = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      const close = names.slice().sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y)), taken = close.map((n) => n.el.previousSibling.getBoundingClientRect());
      for (const n of close) {                                                // a name goes under its star, or above, right or left of it when something is there already
        n.el.className = SIDES.find((side) => { n.el.className = side; const r = n.el.getBoundingClientRect(); return !taken.some((q) => meet(r, q)) && taken.push(r); }) ?? 'none';
      }
    }
    new IntersectionObserver((e, me) => { if (e[0].isIntersecting) { near = true; me.disconnect(); if (at) look(...at); } }, { rootMargin: '300px' }).observe(box);
    const spot = (e) => { const r = box.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * 100, (e.clientY - r.top) / r.height * 100]; };
    const follow = (e) => {                                                   // beside a finger, on the side with more room; under a mouse
      const [x, y] = spot(e); side = x > 53 ? -1 : x < 47 ? 1 : side; look(x, y, e.pointerType === 'touch' ? side * 0.68 * glass.offsetWidth : 0);
    };
    box.addEventListener('pointermove', follow); box.addEventListener('pointerdown', follow);
    const settle = (e) => { if (e.pointerType === 'touch' && at) look(...at); };                  // a finger is gone: the glass lies down on that place
    box.addEventListener('pointerup', settle); box.addEventListener('pointercancel', settle);
    function star(name, x, y) {
      const put = (where, words) => {
        const s = document.createElement('span'); s.className = 'star'; s.style.left = x + '%'; s.style.top = y + '%'; s.innerHTML = STAR;
        if (words) { const b = document.createElement('b'); b.textContent = name; s.append(b); names.push({ el: b, x, y }); }
        where.append(s); return s;
      };
      const both = [put(box.querySelector('.stars'), false), put(inner, true)];
      return () => { both.forEach((s) => s.remove()); names.splice(names.findIndex((n) => n.el.parentNode === both[1]), 1); };
    }
    return { box, look, star, spot, again: () => at && look(...at) };
  }
  const MAPS = {
    asia: { ...chart($('#sky-asia'), 'asia', 6, 5), says: 'this is how asia was drawn in 1626.', other: "in case you're not in asia: nova totius terrarum orbis tabula, the world in\u00a01660\u00a0>>" },
    world: { ...chart($('#sky-world'), 'map', 5, 4), says: 'this is how the world was drawn in 1660, with the sky around it.', other: '<< back to asia' },
  };
  let now = 'asia';
  function show(which) {
    now = which; for (const k in MAPS) MAPS[k].box.hidden = k !== which;
    says.textContent = MAPS[which].says; other.textContent = MAPS[which].other; MAPS[which].again();
  }
  other.addEventListener('click', () => show(now === 'asia' ? 'world' : 'asia'));

  // ---- the stars: a city in Asia has its place on both maps, any other city on the map of the world ----
  const places = (c) => ({ world: [c[1], c[2]], ...(c.length > 5 && { asia: [c[4], c[5]] }) });
  function find(p) { if (!p[now]) show(Object.keys(p)[0]); MAPS[now].look(...p[now]); }
  function star(name, p) {
    const gone = Object.keys(p).map((k) => MAPS[k].star(name, ...p[k])), go = document.createElement('button');
    go.type = 'button'; go.textContent = name; go.addEventListener('click', () => find(p)); list.append(go);
    return () => { gone.forEach((f) => f()); go.remove(); };
  }
  STARS.forEach((s, i) => {
    const c = typeof s === 'string' ? book.get(plain(s)) : s; if (!c) return;
    const p = typeof s === 'string' ? places(c) : { [s[3]]: [s[1], s[2]] }; star(c[0], p);
    if (!i) for (const k in p) MAPS[k].look(...p[k]);
  });

  // ---- a visitor's own star: only on this page, until it closes ----
  const suggest = $('#star-places'); field.addEventListener('focus', () => { if (!suggest.children.length) suggest.append(...window.CITIES.map((c) => new Option(c[0]))); });
  const kept = new Set(STARS.map((s) => plain(typeof s === 'string' ? (book.get(plain(s)) || [s])[0] : s[0])));
  let mine = null, asked = '';
  const wait = (on) => { for (const k in MAPS) MAPS[k].box.classList.toggle('waiting', on); };
  function shine(name, p, listed) {
    if (mine) mine();
    mine = null; asked = ''; wait(false); show(p.asia ? 'asia' : 'world');
    if (kept.has(plain(name))) { find(p); said.textContent = `${name} already has a star. there it is, under the glass.`; return; }
    mine = star(name, p); find(p);
    said.textContent = `your star is in ${name}. only you can see it, and it goes away when you close this page. `;
    const keep = document.createElement('a'), where = listed ? '' : ` (on the ${now} map at ${p[now].map((v) => v.toFixed(1)).join(', ')})`;
    keep.href = 'mailto:dbaoduyen@gmail.com?subject=' + encodeURIComponent('a star for ' + name) + '&body=' + encodeURIComponent(`hi, please keep a star for ${name}${where} on your map.`);
    keep.textContent = 'ask me to keep it >>'; said.append(keep, ' this opens your email app. if nothing opens, write to dbaoduyen@gmail.com.');
  }
  form.addEventListener('submit', (e) => {
    e.preventDefault(); const typed = field.value.trim().toLowerCase(); if (!typed) return field.focus();
    const c = book.get(plain(typed)) || book.get(plain(typed.split(',')[0]));
    if (c) return shine(c[0], places(c), true);
    asked = typed; wait(true); said.textContent = `i don't have ${typed} in my list yet. click on the map where it should be.`;
  });
  for (const k in MAPS) MAPS[k].box.addEventListener('click', (e) => { if (asked) shine(asked, { [k]: MAPS[k].spot(e) }, false); });
})();
