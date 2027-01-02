// 在 Node 中用真实的网页数据核对四层范围、构件、练习和进度，无需浏览器或网络。
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const file = name => path.join(__dirname, '..', name + '.js');
global.window = global;
global.location = {search: ''};
const memory = new Map();
global.localStorage = {getItem: k => memory.get(k), setItem: (k, v) => memory.set(k, v)};
for (const name of ['数据','分层数据','学习','合字','构件']) {
  vm.runInThisContext(fs.readFileSync(file(name), 'utf8'), {filename: name + '.js'});
}
global.Geo = require(file('几何'));
const study = Study(UNIVERSE, STUDY_DATA);
const id = c => study.at.get(c);
const nodes = study.rows.map((r,i) => ({i, x:r[4], y:r[5], d:r[13]}));
study.positions(nodes);
const info = i => {
  const r = study.rows[i], g = Geo.glyph(r[3],r[9]);
  return {kids:r[8], g, more:r[10], label:r[0], used:study.uses[i], fine:()=>g};
};
for (const i of study.ids) {
  const {g,label} = info(i);
  assert(g.segs.length && [g.w,g.h,nodes[i].x,nodes[i].y].every(Number.isFinite),label);
}
assert.equal(study.at.size,13773);
assert.equal(Object.keys(STUDY_DATA.entries).length,500);
for(const c of [...STUDY_DATA.labels].slice(0,500)) assert(STUDY_DATA.entries[c].every(Boolean));
assert.equal(study.rows.length - study.vectors,3371);
assert(study.matches('刘').includes(id('鐂')));
assert(study.matches('刘').includes(id('劉')));
const sky = {wake(){},lit(){},where(){return {x:0,y:0}}};
const pen = new Proxy({},{get:()=>()=>{}});
const box = {x:0,y:0,w:1150,h:820};
const expected = [[24,12,12,23],[500,428,401,223],[2500,2141,2009,331],[13773,10024,9465,353]];
let previous = [];
for (let level=0;level<4;level++) {
  study.choose(level);
  const m = Merge({info,ids:study.ids,legacyCount:UNIVERSE.chars.length,sky,star:i=>i,onState(){},onFind(){}});
  const table = Table({info,groups:study.groups,sky,star:i=>i});
  assert.deepEqual([study.ids.length,study.drills.length,m.total,table.size],expected[level]);
  assert.deepEqual(study.ids.slice(0,previous.length),previous);
  previous = study.ids;
  assert.equal(study.resolve('本'),id('本'));
  assert.equal(study.resolve('她')!==undefined,level>1);
  assert(table.order.every(i=>study.deps.has(i)));
  table.show();
  table.frame(pen,box,.5);
  assert.equal(m.found,level===0?0:2);
  m.start();
  const draw = (n=50) => {while(n--) m.frame(pen,box,.05);};
  for (const c of ['末','本','本']) {
    assert(m.task(id(c)));
    draw(10);
    m.tap('木'); m.tap('一');
    draw();
    assert(m.solved && m.answer===id(c));
    assert.equal(m.peek().show,c);
  }
  assert.equal(m.found,2);
  m.random();
  assert(study.set.has(m.target) && !m.done(m.target));
  m.sandbox(); draw(4);
  m.down(5,810);m.move(95,810);draw(2);m.up(95,810);
  m.tap('木');m.tap('一');draw(60);
  assert(m.choices.includes(id('末')));
  m.choose(id('末'));draw();
  assert.equal(m.found,2);
  for (const i of m.targets) {
    const c = info(i);
    assert(study.set.has(i));
    assert(c.kids.every((k,j)=>m.pool.has(k) && Geo.region(c.g,j)),c.label);
  }
  console.log(study.name, '可拆',study.drills.length,'可合',m.total,'构件',table.size);
}
