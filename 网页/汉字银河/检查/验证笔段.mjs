// node 网页/汉字银河/检查/验证笔段.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const Geo = createRequire(import.meta.url)('../几何.js');
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const src = read('../数据.js');
const data = JSON.parse(src.slice(src.indexOf('{'), src.lastIndexOf('}') + 1));
const geo = JSON.parse(read('../字形.json')), log = JSON.parse(read('../笔段采用.json'));
let total = 0, parts = 0, lines = 0;
for (const row of data.chars) {
  const [c, , , paths] = row, code = data.strokeRefs[c];
  if (!code) continue;
  assert.equal(code, row[14], c);
  assert.ok(['人工拆笔', '清理笔段'].includes(log[c]), c);
  const n = paths.split('!').length, shape = geo[c], to = row[17];
  for (const fine of [false, true]) {
    const g = Geo.glyph(paths, row[9], fine);
    assert.ok(g.segs.length && g.segs.every(Number.isFinite), c);
  }
  assert.equal(to.length, shape.s.length, c);
  assert.equal(new Set(to).size, n, c);
  assert.ok([...to].every(v => v.charCodeAt(0) >= 35 && v.charCodeAt(0) < n + 35), c);
  if (row[8].length) {
    assert.equal(row[9].length, n, c);
    assert.equal(Geo.toBits(to, row[9]), shape.o.join(''), c);
    assert.equal(Geo.toLines(to, shape.o.join(''), n), row[9], c);
    parts++;
  }
  total++; lines += n;
}
assert.equal(total, Object.keys(data.strokeRefs).length);
assert.ok(total > 0);
console.log('验证通过', { total, lines, parts });
