// Falling cherry petals over the page, like the falling snow scripts of old home pages: each petal drops at its own
// speed, sways from side to side and tumbles as it falls, and starts again at the top when it leaves the window.
// The petals are cut from a photo (img/petals.png: 13 petals in 128 px cells, 4 per row).
(() => {
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const CELL = 128, COLS = 4, COUNT = 13;
  const canvas = document.createElement('canvas');
  canvas.id = 'petals';
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:5';
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  const img = new Image();
  img.src = 'img/petals.png';
  let W = 0, H = 0, dpr = 1, petals = [];
  const rnd = (a, b) => a + Math.random() * (b - a);
  const make = (top) => ({
    x: rnd(0, W), y: top ? rnd(-60, -20) : rnd(-60, H),
    size: rnd(24, 48), fall: rnd(30, 75),
    sway: rnd(18, 60), swayRate: rnd(0.3, 0.8), swayPhase: rnd(0, 6.28),
    turn: rnd(0, 6.28), spin: rnd(-1.2, 1.2), flip: rnd(0, 6.28), flipRate: rnd(1.0, 2.6),
    k: Math.floor(Math.random() * COUNT), alpha: rnd(0.75, 0.95),
  });
  const resize = () => {
    dpr = window.devicePixelRatio || 1;
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    const n = Math.min(40, Math.round(W * H / 38000));
    while (petals.length < n) petals.push(make(false));
    petals.length = n;
  };
  window.addEventListener('resize', resize);
  resize();
  let last = performance.now();
  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const t = now / 1000;
    for (const p of petals) {
      p.y += p.fall * dt;
      p.turn += p.spin * dt;
      p.flip += p.flipRate * dt;
      if (p.y > H + 40) Object.assign(p, make(true));
      const x = p.x + p.sway * Math.sin(t * p.swayRate * 6.28 + p.swayPhase);
      const sx = Math.cos(p.flip);                       // the petal turns over as it tumbles
      ctx.save();
      ctx.globalAlpha = p.alpha;
      ctx.shadowColor = 'rgba(110, 58, 80, 0.28)';   // a soft rose shadow keeps the white petals visible on the pale page
      ctx.shadowBlur = 6;
      ctx.shadowOffsetY = 2;
      ctx.translate(x, p.y);
      ctx.rotate(p.turn);
      ctx.scale(Math.abs(sx) < 0.15 ? 0.15 * Math.sign(sx || 1) : sx, 1);
      const cx = (p.k % COLS) * CELL, cy = Math.floor(p.k / COLS) * CELL;
      ctx.drawImage(img, cx, cy, CELL, CELL, -p.size / 2, -p.size / 2, p.size, p.size);
      ctx.restore();
    }
    requestAnimationFrame(frame);
  };
  img.onload = () => requestAnimationFrame(frame);
})();
