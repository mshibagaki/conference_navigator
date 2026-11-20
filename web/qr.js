/* Minimal QR Code encoder (ISO/IEC 18004): alphanumeric or byte mode, error correction L or M, versions 1-40.
   Pure functions, no DOM and no network, so a handoff code can be shown as a QR image offline. */
(function (root) {
  'use strict';
  // Per version (index 1-40): error correction codewords per block, and number of blocks.
  const LEVELS = {
    L: {format: 1,
      perBlock: [-1,7,10,15,20,26,18,20,24,30,18,20,24,26,30,22,24,28,30,28,28,28,28,30,30,26,28,30,30,30,30,30,30,30,30,30,30,30,30,30,30],
      blocks: [-1,1,1,1,1,1,2,2,2,2,4,4,4,4,4,6,6,6,6,7,8,8,9,9,10,12,12,12,13,14,15,16,17,18,19,19,20,21,22,24,25]},
    M: {format: 0,
      perBlock: [-1,10,16,26,18,24,16,18,22,22,26,30,22,22,24,24,28,28,26,26,26,26,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28],
      blocks: [-1,1,1,1,2,2,4,4,4,5,5,5,8,9,9,10,10,11,13,14,16,17,17,18,20,21,23,25,26,28,29,31,33,35,37,38,40,43,45,47,49]}
  };
  const bit = (x, i) => ((x >>> i) & 1) !== 0;
  function rawModules(ver) {
    let n = (16 * ver + 128) * ver + 64;
    if (ver >= 2) { const a = Math.floor(ver / 7) + 2; n -= (25 * a - 10) * a - 55; if (ver >= 7) n -= 36; }
    return n;
  }
  function dataCodewords(ver, ecl) { const L = LEVELS[ecl]; return Math.floor(rawModules(ver) / 8) - L.perBlock[ver] * L.blocks[ver]; }
  const ALNUM = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
  const isAlnum = text => [...String(text)].every(c => ALNUM.includes(c));
  function countBits(ver, alnum) { return alnum ? (ver < 10 ? 9 : ver < 27 ? 11 : 13) : (ver < 10 ? 8 : 16); }
  function byteCapacity(ver, ecl) { return Math.floor((dataCodewords(ver, ecl) * 8 - 4 - countBits(ver, false)) / 8); }
  function alnumCapacity(ver, ecl) { const bits = dataCodewords(ver, ecl) * 8 - 4 - countBits(ver, true); return Math.floor(bits / 11) * 2 + (bits % 11 >= 6 ? 1 : 0); }
  function alignment(ver) {
    if (ver === 1) return [];
    const n = Math.floor(ver / 7) + 2, step = Math.floor((ver * 8 + n * 3 + 5) / (n * 4 - 4)) * 2, out = [6];
    for (let pos = ver * 4 + 17 - 7; out.length < n; pos -= step) out.splice(1, 0, pos);
    return out;
  }
  // GF(2^8) with the QR polynomial x^8+x^4+x^3+x^2+1.
  function mul(x, y) { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; } return z & 0xff; }
  function rsDivisor(degree) {
    const out = new Array(degree).fill(0); out[degree - 1] = 1; let r = 1;
    for (let i = 0; i < degree; i++) { for (let j = 0; j < degree; j++) { out[j] = mul(out[j], r); if (j + 1 < degree) out[j] ^= out[j + 1]; } r = mul(r, 2); }
    return out;
  }
  function rsRemainder(data, divisor) {
    const out = divisor.map(() => 0);
    for (const b of data) { const f = b ^ out.shift(); out.push(0); divisor.forEach((c, i) => { out[i] ^= mul(c, f); }); }
    return out;
  }
  function formatBits(ecl, mask) {
    const data = LEVELS[ecl].format << 3 | mask; let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    return ((data << 10) | rem) ^ 0x5412;
  }
  function versionBits(ver) { let rem = ver; for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25); return ver << 12 | rem; }
  function utf8(text) { const out = []; const s = encodeURIComponent(String(text)); for (let i = 0; i < s.length; i++) { if (s[i] === '%') { out.push(parseInt(s.slice(i + 1, i + 3), 16)); i += 2; } else out.push(s.charCodeAt(i)); } return out; }
  // seg: {alnum, text} or {bytes}. Alphanumeric packs two characters into 11 bits.
  function codewords(seg, ver, ecl) {
    const bits = [], push = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1); };
    if (seg.alnum) {
      const t = seg.text; push(2, 4); push(t.length, countBits(ver, true));
      for (let i = 0; i < t.length; i += 2) { if (i + 1 < t.length) push(ALNUM.indexOf(t[i]) * 45 + ALNUM.indexOf(t[i + 1]), 11); else push(ALNUM.indexOf(t[i]), 6); }
    } else { push(4, 4); push(seg.bytes.length, countBits(ver, false)); for (const b of seg.bytes) push(b, 8); }
    const cap = dataCodewords(ver, ecl) * 8;
    push(0, Math.min(4, cap - bits.length)); push(0, (8 - bits.length % 8) % 8);
    const data = []; for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => a << 1 | b, 0));
    for (let pad = 0xec; data.length < cap / 8; pad ^= 0xec ^ 0x11) data.push(pad);
    // Split into blocks, add error correction, then interleave.
    const L = LEVELS[ecl], nb = L.blocks[ver], ecLen = L.perBlock[ver], raw = Math.floor(rawModules(ver) / 8);
    const short = nb - raw % nb, shortLen = Math.floor(raw / nb), div = rsDivisor(ecLen), blocks = [];
    for (let i = 0, k = 0; i < nb; i++) {
      const dat = data.slice(k, k + shortLen - ecLen + (i < short ? 0 : 1)); k += dat.length;
      const ec = rsRemainder(dat, div); if (i < short) dat.push(0); blocks.push(dat.concat(ec));
    }
    const out = [];
    for (let i = 0; i < blocks[0].length; i++) blocks.forEach((b, j) => { if (i !== shortLen - ecLen || j >= short) out.push(b[i]); });
    return out;
  }
  const MASKS = [
    (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => x * y % 2 + x * y % 3 === 0,
    (x, y) => (x * y % 2 + x * y % 3) % 2 === 0, (x, y) => ((x + y) % 2 + x * y % 3) % 2 === 0
  ];
  function penalty(m) {
    const n = m.length; let score = 0, dark = 0;
    const lines = []; for (let i = 0; i < n; i++) { lines.push(m[i]); lines.push(m.map(r => r[i])); }
    const finderA = [1,0,1,1,1,0,1,0,0,0,0], finderB = [0,0,0,0,1,0,1,1,1,0,1];
    for (const line of lines) {
      for (let i = 0, run = 1; i < n; i++) {
        if (i > 0 && line[i] === line[i - 1]) run++; else run = 1;
        if (run === 5) score += 3; else if (run > 5) score++;
      }
      for (let i = 0; i + 11 <= n; i++) for (const p of [finderA, finderB]) if (p.every((v, k) => line[i + k] === !!v)) score += 40;
    }
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if (m[y][x]) dark++;
      if (x < n - 1 && y < n - 1 && m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) score += 3;
    }
    return score + (Math.ceil(Math.abs(dark * 20 - n * n * 10) / (n * n)) - 1) * 10;
  }
  function encode(text, options = {}) {
    const ecl = options.ecl === 'M' ? 'M' : 'L', maxVersion = Math.min(40, options.maxVersion || 40);
    const seg = isAlnum(text) ? {alnum: true, text: String(text)} : {bytes: utf8(text)}, fits = v => seg.alnum ? alnumCapacity(v, ecl) >= seg.text.length : byteCapacity(v, ecl) >= seg.bytes.length;
    let ver = Math.max(1, options.minVersion || 1);
    while (ver <= maxVersion && !fits(ver)) ver++;
    if (ver > maxVersion) throw Error('QRコードに入りきりません');
    const size = ver * 4 + 17, m = [], fn = [];
    for (let y = 0; y < size; y++) { m.push(new Array(size).fill(false)); fn.push(new Array(size).fill(false)); }
    const set = (x, y, dark) => { m[y][x] = dark; fn[y][x] = true; };
    for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]])
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy)), x = cx + dx, y = cy + dy;
        if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, d !== 2 && d !== 4);
      }
    const al = alignment(ver), na = al.length;
    for (let i = 0; i < na; i++) for (let j = 0; j < na; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === na - 1) || (i === na - 1 && j === 0)) continue;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(al[i] + dx, al[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
    const drawFormat = mask => {
      const b = formatBits(ecl, mask);
      for (let i = 0; i <= 5; i++) set(8, i, bit(b, i));
      set(8, 7, bit(b, 6)); set(8, 8, bit(b, 7)); set(7, 8, bit(b, 8));
      for (let i = 9; i < 15; i++) set(14 - i, 8, bit(b, i));
      for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(b, i));
      for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(b, i));
      set(8, size - 8, true);
    };
    drawFormat(0);
    if (ver >= 7) { const b = versionBits(ver); for (let i = 0; i < 18; i++) { const a = size - 11 + i % 3, c = Math.floor(i / 3); set(a, c, bit(b, i)); set(c, a, bit(b, i)); } }
    const cw = codewords(seg, ver, ecl);
    for (let right = size - 1, i = 0; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let v = 0; v < size; v++) for (let j = 0; j < 2; j++) {
        const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - v : v;
        if (!fn[y][x] && i < cw.length * 8) { m[y][x] = bit(cw[i >>> 3], 7 - (i & 7)); i++; }
      }
    }
    const flip = mask => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fn[y][x] && MASKS[mask](x, y)) m[y][x] = !m[y][x]; };
    let best = 0, bestScore = Infinity;
    for (let mask = 0; mask < 8; mask++) { flip(mask); drawFormat(mask); const s = penalty(m); if (s < bestScore) { bestScore = s; best = mask; } flip(mask); }
    flip(best); drawFormat(best);
    return {version: ver, size, ecl, mask: best, mode: seg.alnum ? 'alphanumeric' : 'byte', modules: m};
  }
  // SVG with a light quiet zone; crisp edges keep modules sharp at any display size.
  function svg(qr, label = 'QRコード') {
    const b = 4, n = qr.size + b * 2; let d = '';
    for (let y = 0; y < qr.size; y++) for (let x = 0; x < qr.size; x++) if (qr.modules[y][x]) d += 'M' + (x + b) + ' ' + (y + b) + 'h1v1h-1z';
    return '<svg class="qr" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + n + ' ' + n + '" shape-rendering="crispEdges" role="img" aria-label="' + String(label).replace(/[&<>"']/g, '') + '"><rect width="100%" height="100%" fill="#fff"/><path fill="#000" d="' + d + '"/></svg>';
  }
  const api = {encode, svg, byteCapacity, alnumCapacity, _internal: {rawModules, dataCodewords, alignment, rsDivisor, rsRemainder, formatBits, versionBits, codewords, utf8}};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CNQR = api;
})(globalThis);
