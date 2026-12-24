// Un petit écrivain de PDF : pages, textes, aplats, images. Les polices du site
// sont incluses dans le fichier. Ce qu'elles ne savent pas écrire (émojis, autres
// alphabets) est dessiné par le navigateur, à la bonne place dans la ligne.

const HIGH = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';
const code = (ch) => { const c = ch.codePointAt(0); if ((c >= 32 && c < 127) || (c >= 160 && c < 256)) return c; const i = HIGH.indexOf(ch); return i >= 0 && ch.length === 1 && c > 255 ? 128 + i : 0; };
const num = (v) => String(Math.round(v * 1000) / 1000);
const rgb = (hex) => [1, 3, 5].map((i) => num(parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ');
const bytes = (s) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; };
const utf16 = (s) => '<FEFF' + [...Array(s.length).keys()].map((i) => s.charCodeAt(i).toString(16).padStart(4, '0')).join('') + '>';
async function deflate(b) { if (typeof CompressionStream === 'undefined') return null; try { return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer()); } catch (e) { return null; } }

// Lit dans un fichier TrueType ce qu'il faut pour mesurer et déclarer la police.
export class Font {
  constructor(name, css, buffer) {
    this.name = name; this.css = css; this.bytes = new Uint8Array(buffer); const d = new DataView(buffer), t = {}, n = d.getUint16(4);
    for (let i = 0; i < n; i++) { const o = 12 + i * 16; t[String.fromCharCode(d.getUint8(o), d.getUint8(o + 1), d.getUint8(o + 2), d.getUint8(o + 3))] = d.getUint32(o + 8); }
    const k = 1000 / d.getUint16(t.head + 18), many = d.getUint16(t.hhea + 34), adv = (g) => d.getUint16(t.hmtx + Math.min(g, many - 1) * 4) * k; this.box = [36, 38, 40, 42].map((o) => Math.round(d.getInt16(t.head + o) * k)); this.up = Math.round(d.getInt16(t.hhea + 4) * k); this.down = Math.round(d.getInt16(t.hhea + 6) * k);
    const map = new Map(), subs = d.getUint16(t.cmap + 2);
    for (let i = 0; i < subs; i++) {
      const s = t.cmap + d.getUint32(t.cmap + 8 + i * 8); if (d.getUint16(s) !== 4) continue; const sx = d.getUint16(s + 6), end = s + 14, start = end + sx + 2, delta = start + sx, range = delta + sx;
      for (let j = 0; j < sx; j += 2) for (let c = d.getUint16(start + j); c <= d.getUint16(end + j) && c < 0xffff; c++) { const r = d.getUint16(range + j), g = r ? d.getUint16(range + j + r + (c - d.getUint16(start + j)) * 2) : c; const id = r && !g ? 0 : (g + d.getInt16(delta + j)) & 0xffff; if (id) map.set(c, id); }
    }
    this.widths = new Array(256).fill(0); this.can = new Array(256).fill(false); for (let c = 32; c < 256; c++) { const ch = c > 127 && c < 160 ? HIGH[c - 128] : String.fromCharCode(c), g = map.get(ch.charCodeAt(0)); if (g) { this.can[c] = true; this.widths[c] = Math.round(adv(g)); } }
  }
}

const pen = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
export class Pdf {
  constructor(info) { this.info = info || {}; this.pages = []; this.fonts = []; this.images = []; this.drawn = new Map(); }
  page(w, h) { this.cur = { w: w || 595.28, h: h || 841.89, ops: [], images: new Set() }; this.pages.push(this.cur); return this.cur; }
  addFont(f) { this.fonts.push(f); f.id = 'F' + this.fonts.length; return f; }

  // Découpe un texte en morceaux : ceux que la police écrit, ceux qu'on dessine.
  runs(text, font) {
    const out = []; for (const ch of String(text).normalize('NFC').replace(/[\u202f\u2009\u2007]/g, '\u00a0').replace(/[\u0000-\u001f\u007f-\u009f\u200b\ufeff]/g, '')) { const c = code(ch), ok = !!c && font.can[c], last = out[out.length - 1]; if (last && (last.ok === ok || (!last.ok && ch === '\u200d'))) last.t += ch; else out.push({ ok, t: ch }); }
    return out;
  }
  measure(text, font, size) { let w = 0; for (const r of this.runs(text, font)) { if (r.ok) for (const ch of r.t) w += font.widths[code(ch)] * size / 1000; else { pen.font = font.css.replace('$', '100'); w += pen.measureText(r.t).width * size / 100; } } return w; }
  wrap(text, font, size, width) {
    const out = [];
    for (const para of String(text).split(/\r?\n/)) {
      let line = ''; for (let word of para.split(' ')) {
        while (this.measure(word, font, size) > width) { const l = [...word]; if (l.length < 2) break; let i = l.length - 1; while (i > 1 && this.measure(l.slice(0, i).join(''), font, size) > width) i--; if (line) { out.push(line); line = ''; } out.push(l.slice(0, i).join('')); word = l.slice(i).join(''); }
        const t = line ? line + ' ' + word : word; if (line && this.measure(t, font, size) > width) { out.push(line); line = word; } else line = t;
      } out.push(line);
    } return out;
  }
  // y : ligne de base, comptée depuis le haut de la page.
  text(text, x, y, o) {
    const p = this.cur, { font, size, color } = o;
    for (const r of this.runs(text, font)) {
      if (r.ok) { p.ops.push(`BT ${rgb(color)} rg /${font.id} ${num(size)} Tf ${num(x)} ${num(p.h - y)} Td <${[...r.t].map((c) => code(c).toString(16).padStart(2, '0')).join('')}> Tj ET`); x += this.measure(r.t, font, size); continue; }
      const w = this.measure(r.t, font, size), key = [r.t, font.id, size, color].join('|'); if (!this.drawn.has(key)) { const k = 4, c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w * k + 4)); c.height = Math.ceil(size * 1.5 * k); const g = c.getContext('2d'); g.font = font.css.replace('$', size * k); g.fillStyle = color; g.textBaseline = 'alphabetic'; g.fillText(r.t, 0, size * 1.1 * k); this.drawn.set(key, { im: this.canvas(c), w: c.width / k, h: c.height / k }); }
      const d = this.drawn.get(key); this.image(d.im, x, y - size * 1.1, d.w, d.h); x += w;
    }
    return x;
  }
  rect(x, y, w, h, color, r) {
    const p = this.cur, b = p.h - y - h; if (!r) { p.ops.push(`${rgb(color)} rg ${num(x)} ${num(b)} ${num(w)} ${num(h)} re f`); return; } r = Math.min(r, w / 2, h / 2); const c = r * 0.4477, P = (...a) => a.map(num).join(' ');
    p.ops.push(`${rgb(color)} rg ${P(x + r, b)} m ${P(x + w - r, b)} l ${P(x + w - c, b, x + w, b + c, x + w, b + r)} c ${P(x + w, b + h - r)} l ${P(x + w, b + h - c, x + w - c, b + h, x + w - r, b + h)} c ${P(x + r, b + h)} l ${P(x + c, b + h, x, b + h - c, x, b + h - r)} c ${P(x, b + r)} l ${P(x, b + c, x + c, b, x + r, b)} c f`);
  }
  jpeg(data, w, h) { const im = { id: 'I' + (this.images.length + 1), data, w, h, jpeg: true }; this.images.push(im); return im; }
  // Image avec transparence : couleurs d'un côté, opacité de l'autre.
  canvas(c) { const w = c.width, h = c.height, s = c.getContext('2d').getImageData(0, 0, w, h).data, data = new Uint8Array(w * h * 3), alpha = new Uint8Array(w * h); for (let i = 0, j = 0; i < s.length; i += 4) { data[j++] = s[i]; data[j++] = s[i + 1]; data[j++] = s[i + 2]; alpha[i / 4] = s[i + 3]; } const im = { id: 'I' + (this.images.length + 1), data, alpha, w, h }; this.images.push(im); return im; }
  image(im, x, y, w, h) { this.cur.images.add(im); this.cur.ops.push(`q ${num(w)} 0 0 ${num(h)} ${num(x)} ${num(this.cur.h - y - h)} cm /${im.id} Do Q`); }

  async save() {
    const parts = [], at = []; let size = 0; const put = (b) => { if (typeof b === 'string') b = bytes(b); parts.push(b); size += b.length; };
    const obj = (n, body) => { at[n] = size; put(`${n} 0 obj\n${body}\nendobj\n`); }, stream = async (n, dict, data, raw) => { const z = raw ? null : await deflate(data); if (z && z.length < data.length) { data = z; dict += ' /Filter /FlateDecode'; } at[n] = size; put(`${n} 0 obj\n<< ${dict} /Length ${data.length} >>\nstream\n`); put(data); put('\nendstream\nendobj\n'); };
    put('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n'); let n = 3; const fonts = [], images = new Map(), kids = [];
    for (const f of this.fonts) { const [file, desc, me] = [++n, ++n, ++n]; await stream(file, `/Length1 ${f.bytes.length}`, f.bytes); obj(desc, `<< /Type /FontDescriptor /FontName /${f.name} /Flags 32 /FontBBox [${f.box.join(' ')}] /ItalicAngle 0 /Ascent ${f.up} /Descent ${f.down} /CapHeight 700 /StemV 90 /FontFile2 ${file} 0 R >>`); obj(me, `<< /Type /Font /Subtype /TrueType /BaseFont /${f.name} /FirstChar 32 /LastChar 255 /Widths [${f.widths.slice(32).join(' ')}] /FontDescriptor ${desc} 0 R /Encoding /WinAnsiEncoding >>`); fonts.push(`/${f.id} ${me} 0 R`); }
    for (const im of this.images) { let mask = ''; if (im.alpha) { const m = ++n; await stream(m, `/Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceGray /BitsPerComponent 8`, im.alpha); mask = ` /SMask ${m} 0 R`; } const me = ++n; await stream(me, `/Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8${mask}${im.jpeg ? ' /Filter /DCTDecode' : ''}`, im.data, im.jpeg); images.set(im, me); }
    for (const p of this.pages) { const [body, me] = [++n, ++n]; await stream(body, '', bytes(p.ops.join('\n'))); obj(me, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(p.w)} ${num(p.h)}] /Resources << /Font << ${fonts.join(' ')} >> /XObject << ${[...p.images].map((i) => `/${i.id} ${images.get(i)} 0 R`).join(' ')} >> >> /Contents ${body} 0 R >>`); kids.push(me + ' 0 R'); }
    obj(1, '<< /Type /Catalog /Pages 2 0 R /Lang (fr-FR) /ViewerPreferences << /DisplayDocTitle true >> >>'); obj(2, `<< /Type /Pages /Count ${kids.length} /Kids [${kids.join(' ')}] >>`);
    const d = new Date(), stamp = 'D:' + [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()].map((v) => String(v).padStart(2, '0')).join('') + 'Z'; obj(3, `<< /Title ${utf16(this.info.title || '')} /Subject ${utf16(this.info.subject || '')} /Creator ${utf16('Insuffle Espace')} /Producer ${utf16('Insuffle Espace')} /CreationDate (${stamp}) >>`);
    const x = size; put(`xref\n0 ${n + 1}\n0000000000 65535 f \n`); for (let i = 1; i <= n; i++) put(String(at[i]).padStart(10, '0') + ' 00000 n \n'); put(`trailer\n<< /Size ${n + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${x}\n%%EOF\n`);
    return new Blob(parts, { type: 'application/pdf' });
  }
}
