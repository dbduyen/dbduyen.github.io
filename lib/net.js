// Files over the network. A file that fails or stops coming is asked for again and goes on from where it stopped, and
// while there is no connection at all it waits for it to come back. net.part tells how much of everything that was asked
// for has arrived, from 0 to 1.
import { SIZES } from './sizes.js';

const HOME = new URL('../', import.meta.url).href;
const STALL = 15000, TRIES = 7;           // give up on an answer after 15 s without a byte, and on a file after 7 answers in a row that brought nothing
const files = [];

export const net = {
  lost: 0,                                // how many files are waiting for the connection now
  onchange: () => {},
  get part() {
    let got = 0, all = 0;
    for (const f of files) { all += Math.max(f.all, f.got); got += f.got; }
    return all ? got / all : 0;
  },
};

const rest = s => new Promise(ok => {      // s seconds, or less when the connection comes back
  const end = () => { clearTimeout(clock); window.removeEventListener('online', end); ok(); };
  const clock = setTimeout(end, s * 1000);
  window.addEventListener('online', end);
});

// The whole file as an ArrayBuffer. The address is read from the page, like in fetch().
export async function get(url) {
  const address = new URL(url, document.baseURI).href;
  const file = { got: 0, all: SIZES[address.startsWith(HOME) ? address.slice(HOME.length) : ''] || 0 };
  files.push(file);
  let parts = [], stamp = '', most = 0, tries = 0;
  for (;;) {
    const stop = new AbortController();
    let clock = setTimeout(() => stop.abort(), STALL);
    try {
      const r = await fetch(address, { signal: stop.signal, headers: file.got && stamp ? { Range: `bytes=${file.got}-`, 'If-Range': stamp } : {} });
      if (r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429) throw Object.assign(new Error('Could not load ' + url), { missing: true });
      if (!r.ok) throw new Error('Could not load ' + url);
      if (r.status !== 206) { parts = []; file.got = 0; stamp = r.headers.get('last-modified') || ''; }
      for (const reader = r.body.getReader(); ;) {
        const { done, value } = await reader.read();
        if (done) break;
        clearTimeout(clock);
        clock = setTimeout(() => stop.abort(), STALL);
        parts.push(value);
        file.got += value.length;
        if (file.got > most) { most = file.got; tries = 0; }
        net.onchange();
      }
      clearTimeout(clock);
      break;
    } catch (e) {
      clearTimeout(clock);
      if (e.missing) throw e;
      if (navigator.onLine !== false && ++tries >= TRIES) throw Object.assign(new Error('Could not load ' + url), { network: true });
      net.lost++;
      net.onchange();
      await rest(navigator.onLine === false ? 5 : Math.min(8, 2 ** (tries - 1)));
      net.lost--;
      net.onchange();
    }
  }
  file.all = file.got;
  const whole = new Uint8Array(file.got);
  let at = 0;
  for (const p of parts) { whole.set(p, at); at += p.length; }
  return whole.buffer;
}

export const getText = async url => new TextDecoder().decode(await get(url));
