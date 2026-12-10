// A small reader for the PDFs Chromium prints (Skia/PDF): per page its size in points and its text lines with where they sit. A helper
// module, never a spec file. It is only as general as it must be: classic objects (no object streams), Flate content streams, Type0
// fonts with a ToUnicode map (what Skia writes), text placed with Tm / Td / TJ / Tj, and the page's own cm / q / Q.
//   pdfPages(buffer) -> [{ width, height, lines: [{ text, x, y }] }], y in points from the TOP of the page (the page's text box starts
//   at 36 pt with half-inch margins). Lines are the text runs that share a baseline (within half a point), left to right.
const zlib = require('zlib');

function objects(s) {
  const out = {}, re = /(\d+) 0 obj\r?\n/g;
  let m;
  while ((m = re.exec(s))) {
    const id = m[1], from = m.index + m[0].length, end = s.indexOf('endobj', from);
    let body = s.slice(from, end), stream = null;
    const at = body.indexOf('stream');
    if (at >= 0 && /^\s*(\r?\n)?/.test(body.slice(at + 6))) {
      let st = from + at + 6;
      if (s[st] === '\r') st++;
      if (s[st] === '\n') st++;
      const e = s.indexOf('endstream', st);
      const raw = Buffer.from(s.slice(st, e), 'latin1');
      try { stream = /FlateDecode/.test(body.slice(0, at)) ? zlib.inflateSync(raw) : raw; } catch (err) { stream = null; }
      body = body.slice(0, at);
    }
    out[id] = { dict: body, stream };
    re.lastIndex = end;
  }
  return out;
}

// <0003> <0020> pairs and <0047> <0048> <0064> ranges, both as 16-bit hex.
function toUnicode(cmap) {
  const map = {};
  (cmap.match(/beginbfchar[\s\S]*?endbfchar/g) || []).forEach((blk) => {
    for (const m of blk.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) map[parseInt(m[1], 16)] = String.fromCharCode(parseInt(m[2].slice(0, 4), 16));
  });
  (cmap.match(/beginbfrange[\s\S]*?endbfrange/g) || []).forEach((blk) => {
    for (const m of blk.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
      const lo = parseInt(m[1], 16), hi = parseInt(m[2], 16), dst = parseInt(m[3].slice(0, 4), 16);
      for (let c = lo; c <= hi; c++) map[c] = String.fromCharCode(dst + (c - lo));
    }
  });
  return map;
}
const mul = (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
const decode = (hex, map) => { let t = ''; for (let i = 0; i + 3 < hex.length + 1; i += 4) { const ch = map[parseInt(hex.slice(i, i + 4), 16)]; t += ch === undefined ? '' : ch; } return t; };

function pdfPages(buf) {
  const s = buf.toString('latin1'), objs = objects(s);
  const pages = [];
  Object.keys(objs).forEach((id) => {
    const d = objs[id].dict;
    if (!/\/Type\s*\/Page(?![s\w])/.test(d)) return;
    const box = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(d);
    const res = /\/Resources\s+(\d+) 0 R/.exec(d), rd = res ? objs[res[1]].dict : d;
    const fonts = {};
    const fb = /\/Font\s*<<([\s\S]*?)>>/.exec(rd);
    if (fb) for (const m of fb[1].matchAll(/\/(\w+)\s+(\d+) 0 R/g)) {
      const tu = /\/ToUnicode\s+(\d+) 0 R/.exec(objs[m[2]].dict);
      fonts[m[1]] = tu && objs[tu[1]].stream ? toUnicode(objs[tu[1]].stream.toString('latin1')) : {};
    }
    const cs = /\/Contents\s+(\d+) 0 R/.exec(d);
    const content = cs && objs[cs[1]].stream ? objs[cs[1]].stream.toString('latin1') : '';
    const height = Number(box[2]);
    const runs = [];
    let ctm = [1, 0, 0, 1, 0, 0], stack = [], tlm = [1, 0, 0, 1, 0, 0], font = {};
    const tok = /\[([\s\S]*?)\]\s*TJ|<([0-9A-Fa-f]+)>\s*Tj|\/(\w+)\s+[\d.]+\s+Tf|((?:-?[\d.]+\s+){6})Tm|((?:-?[\d.]+\s+){6})cm|((?:-?[\d.]+\s+){2})Td|\bq\b|\bQ\b/g;
    let m;
    const put = (text) => {
      if (!text) return;
      const x = tlm[4] * ctm[0] + tlm[5] * ctm[2] + ctm[4], y = tlm[4] * ctm[1] + tlm[5] * ctm[3] + ctm[5];
      runs.push({ text, x, y: height - y });
    };
    while ((m = tok.exec(content))) {
      if (m[1] !== undefined) put([...m[1].matchAll(/<([0-9A-Fa-f]+)>/g)].map((h) => decode(h[1], font)).join(''));
      else if (m[2] !== undefined) put(decode(m[2], font));
      else if (m[3] !== undefined) font = fonts[m[3]] || {};
      else if (m[4] !== undefined) tlm = m[4].trim().split(/\s+/).map(Number);
      else if (m[5] !== undefined) ctm = mul(m[5].trim().split(/\s+/).map(Number), ctm);
      else if (m[6] !== undefined) { const [tx, ty] = m[6].trim().split(/\s+/).map(Number); tlm = [tlm[0], tlm[1], tlm[2], tlm[3], tlm[4] + tx * tlm[0] + ty * tlm[2], tlm[5] + tx * tlm[1] + ty * tlm[3]]; }
      else if (m[0] === 'q') stack.push(ctm.slice());
      else if (m[0] === 'Q') ctm = stack.pop() || ctm;
    }
    // runs on one baseline form a line, left to right
    runs.sort((a, b) => a.y - b.y || a.x - b.x);
    const lines = [];
    runs.forEach((r) => {
      const last = lines[lines.length - 1];
      if (last && Math.abs(last.y - r.y) < 0.5) { last.parts.push(r); } else lines.push({ y: r.y, parts: [r] });
    });
    pages.push({ id: Number(id), width: Number(box[1]), height, lines: lines.map((l) => {
      l.parts.sort((a, b) => a.x - b.x);
      return { text: l.parts.map((p) => p.text).join('').replace(/\s+/g, ' ').trim(), x: l.parts[0].x, y: l.y };
    }) });
  });
  // page order is the order of the Kids in the page tree
  const kids = /\/Kids\s*\[([\s\S]*?)\]/.exec(s);
  if (kids) {
    const order = [...kids[1].matchAll(/(\d+) 0 R/g)].map((k) => Number(k[1]));
    pages.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  }
  return pages;
}

module.exports = { pdfPages };
