// The list of pieces (cards and sidebar).
const PIECES = [
  { dir: 'aero', name: 'frutiger aero bubbles', one: 'make a ring with your fingers in front of your lips and blow. bubbles float out with little bits of the 2000s inside.', uses: 'hands + face', ready: true },
  { dir: 'watergame', name: 'water ring toss', one: 'the old handheld water ring toss game, played with your hands. pinch to press the buttons and get the rings onto the pegs.', uses: 'hands', ready: true },
  { dir: 'slot', name: 'blink slot machine', one: 'blink to spin the reels. the whole machine changes to a soda pop or cyber zen look.', uses: 'face', ready: true },
  { dir: 'robot', name: 'cybercore robot', one: 'your hands turn to liquid chrome, silver headphones appear on your head, and a robot heart beats between your palms.', uses: 'hands + face + body', ready: true },
  { dir: 'wings', name: 'fallen angel', one: 'turn your back to the camera and angel wings grow from your back. they keep flapping and drop a feather now and then.', uses: 'hands + face + body', ready: true },
  { dir: 'dandelion', name: 'dandelion horses', one: 'pick a dandelion and blow on it. the seeds fly off and turn into a horse made of letters that gallops away.', uses: 'hands + face + mic', ready: true },
  { dir: 'bamboo_curtain', name: 'bamboo curtain', one: 'a painted bamboo bead curtain hangs in front of you. sweep it aside, grab a handful and let it swing back.', uses: 'hands', ready: true },
  { dir: 'ascii_hands', name: 'ascii letter cloud', one: 'you, drawn in letters, with lines from truyện kiều scrolling through. your fingers brush the letters away like dust.', uses: 'hands', ready: true },
  { dir: 'dragon', name: 'blue dragon', one: 'open your hand and a big blue dragon appears beside you. hold one finger up and it breathes blue fire, draw a circle and it flies around you.', uses: 'hands + body', ready: true },
  { dir: 'lotus_pond', name: 'lotus pond', one: 'the screen turns into a pond with you mirrored in the water. touch it and a lotus slowly rises, then touch the lotus and it rings like a temple bell.', uses: 'hands', ready: true },
  { dir: 'food_rain', name: 'food rain', one: 'cakes, ice cream and sushi fall from the sky. move under them and open your mouth to eat them, but keep it closed when the red mushroom comes near.', uses: 'face', ready: true },
];

function card(p) {
  const a = document.createElement('a');
  a.className = 'card' + (p.ready ? '' : ' soon');
  if (p.ready) a.href = p.dir + '/index.html';
  a.innerHTML = `<img class="shot${p.tall ? ' tall' : ''}" alt="">` +
    (p.ready ? '' : '<div class="uc"><span>still making this one</span></div>') +
    '<h3></h3><p class="one"></p><div class="uses"></div><span class="go">play &gt;&gt;</span>';
  const img = a.querySelector('img');
  img.loading = 'lazy';                                                  // cards further down wait until they are nearly in view
  img.src = 'thumbs/' + p.dir + '.jpg';
  let tries = 0;
  img.onerror = () => {                                                  // a weak connection: ask again, then show an empty frame
    if (tries++ < 4) setTimeout(() => { img.src = 'thumbs/' + p.dir + '.jpg?again=' + tries; }, 1500 * tries);
    else { img.onerror = null; img.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'; }
  };
  a.querySelector('h3').textContent = p.name;
  a.querySelector('.one').textContent = p.one;
  a.querySelector('.uses').textContent = 'uses: ' + p.uses;
  return a;
}

const grid = document.getElementById('grid');
const side = document.getElementById('side-list');
for (const p of PIECES) {
  grid.appendChild(card(p));
  const b = document.createElement('a');
  b.className = 'btn' + (p.ready ? '' : ' soon');
  b.textContent = p.name;
  b.href = p.ready ? p.dir + '/index.html' : '#pieces';
  side.appendChild(b);
}

// The contact form: opens the visitor's own email app with the message filled in, nothing is sent from the page.
document.getElementById('mail').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = document.getElementById('m-name').value.trim();
  const text = document.getElementById('m-text').value.trim();
  const subject = 'future in the past' + (name ? ': hello from ' + name : '');
  const body = text + (name ? '\n\n' + name : '');
  location.href = 'mailto:dbaoduyen@gmail.com?subject=' + encodeURIComponent(subject) +
    '&body=' + encodeURIComponent(body.replace(/\r?\n/g, '\r\n'));
});

// The lotus in the banner is an emoji from 2021. A device without it would show an empty box: a lotus face made of letters instead.
(() => {
  const draw = (t) => { const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }); c.width = c.height = 24; g.textBaseline = 'top'; g.font = '18px sans-serif'; g.fillText(t, 0, 2); return g.getImageData(0, 0, 24, 24).data.join(); };
  if (draw('\u{1FAB7}') === draw('\u{1FAFF}')) document.getElementById('lotus').textContent = '(\u25E1\u203F\u25E1\u273F)';   // 1FAFF: a place in the table with no picture
})();
