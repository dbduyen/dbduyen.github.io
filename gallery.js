// The list of pieces (cards and sidebar) and the visit counter (kept in this browser only).
const PIECES = [
  { dir: 'aero', name: 'frutiger aero bubbles', one: 'make a ring with your fingers in front of your lips and blow. bubbles with 2000s things inside float out.', uses: 'hands + face + mic', ready: true },
  { dir: 'watergame', name: 'water ring toss', one: 'the handheld water ring toss toy, on your hands. pinch to press the buttons and land the rings on the pegs.', uses: 'hands', ready: true },
  { dir: 'slot', name: 'blink slot machine', one: 'blink to spin. the whole machine turns soda pop or cyber zen.', uses: 'face', ready: true },
  { dir: 'robot', name: 'cybercore robot', one: 'liquid chrome hands, silver headphones and a robot heart beating between your hands.', uses: 'hands + face + body', ready: true },
  { dir: 'wings', name: 'fallen angel', one: 'turn your back to the camera and angel wings grow out of you. they keep beating and shed a feather now and then.', uses: 'hands + face + body', ready: true },
  { dir: 'dandelion', name: 'dandelion horses', one: 'pick a dandelion, blow on it. the seeds fly off and gallop away as a horse made of letters.', uses: 'hands + face + mic', ready: true },
  { dir: 'bamboo_curtain', name: 'bamboo curtain', one: 'a painted bead curtain in front of you. sweep it aside, grab a bunch, let it swing back.', uses: 'hands', ready: true },
  { dir: 'ascii_hands', name: 'ascii letter cloud', one: 'you, drawn in characters, with truyện kiều scrolling through. your fingers blow the letters away like dust.', uses: 'hands', ready: true },
  { dir: 'snowtree', name: 'paper snow tree', one: 'pinch to lift the cup and water a paper tree. it grows needles and snow. swipe for the lights.', uses: 'hands', ready: false },
];

function card(p) {
  const a = document.createElement('a');
  a.className = 'card' + (p.ready ? '' : ' soon');
  if (p.ready) a.href = p.dir + '/index.html';
  a.innerHTML = `<img class="shot${p.tall ? ' tall' : ''}" alt="">` +
    (p.ready ? '' : '<div class="uc"><span>still making this one</span></div>') +
    '<h3></h3><p class="one"></p><div class="uses"></div><span class="go">play &gt;&gt;</span>';
  const img = a.querySelector('img');
  img.src = 'thumbs/' + p.dir + '.jpg';
  img.onerror = () => { img.onerror = null; img.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'; };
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

let n = 1;
try {
  n = (parseInt(localStorage.getItem('toybox-visits') || '0', 10) || 0) + 1;
  localStorage.setItem('toybox-visits', String(n));
} catch (e) { /* private browsing: no counter */ }
document.getElementById('counter').textContent = String(n).padStart(6, '0');
