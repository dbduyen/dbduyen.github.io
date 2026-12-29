// Small files for models: every column of numbers (all x, then all y ...) is kept as whole steps, each as the difference
// from the one before, first all low bytes, then all high bytes. Written like this the file becomes much smaller on its way over the
// network. The file starts with "PAK1", the length of a JSON list of what is in it, and that list.
const TYPES = { f32: Float32Array, u32: Uint32Array, u16: Uint16Array, i16: Int16Array, u8: Uint8Array };

export function unpack(buffer) {
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== 0x314b4150) return null;
  const long = view.getUint32(4, true), bytes = new Uint8Array(buffer);
  const list = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + long)));
  let at = 8 + long;
  const out = {};
  for (const { name, type, count, columns } of list) {
    const wide = columns.length, a = new TYPES[type](count * wide);
    columns.forEach(({ size, from, step }, c) => {
      if (!size) { for (let i = c; i < a.length; i += wide) a[i] = from; return; }
      const mask = size === 4 ? 0xffffffff : 2 ** (8 * size) - 1;
      let q = 0;
      for (let i = 0; i < count; i++) {
        let z = 0;
        for (let b = 0; b < size; b++) z |= bytes[at + b * count + i] << (8 * b);
        q = ((q + ((z >>> 1) ^ -(z & 1))) & mask) >>> 0;
        a[i * wide + c] = from + q * step;
      }
      at += size * count;
    });
    out[name] = a;
  }
  return out;
}
