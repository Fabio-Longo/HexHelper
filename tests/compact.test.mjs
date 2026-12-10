import {test} from 'node:test';
import assert from 'node:assert/strict';
import {tokenize,evaluate} from '../site/engine.mjs';
import {inspectCompact} from '../site/inspect.mjs';
const check = (s, options) => inspectCompact(evaluate(tokenize(s)),options);
const table = (m,type) => m.tables.find(t => t.label === type).rows;
const vals = (m,type,order) => table(m,type).map(chunk => chunk[order][0]?.text);

test('slice the original bytes before independently decoding each Int32 chunk', () => {
  const model = check('8C4319928');
  assert.equal(model.be,'08C4319928');
  assert.equal(model.le,'289931C408');
  assert.deepEqual(vals(model,'Int32','le'),['-1724791800','40']);
  assert.deepEqual(vals(model,'Int32','be'),['147075481','40']);
  assert.equal(table(model,'Int32')[0].le[1].text,'2570175496');
  assert.equal(table(model,'Int32')[1].bitsLE,'00000000 00000000 00000000 00101000');
  assert.deepEqual(vals(model,'Int8','le'),['8','-60','49','-103','40']);
  assert.deepEqual(vals(model,'Int16','be'),['2244','12697','40']);
  assert.deepEqual(vals(check('0x8C4319920 + 0x8'),'Int32','le'),['-1724791800','40']);
});
test('preserve explicit leading bytes before chunking and zero-extend an odd final byte', () => {
  const model = check('0x00003F800000',{hexDigits:12});
  assert.equal(model.be,'00003F800000');
  assert.equal(model.le,'0000803F0000');
  assert.deepEqual(vals(model,'Int32','be'),['16256','0']);
  assert.equal(check('-0x81').be,'FF7F');
});
test('read each IEEE block separately at the selected byte order', () => {
  const f32 = check('0x0000803F00000080',{hexDigits:16});
  assert.deepEqual(vals(f32,'Float32','le'),['1','-0']);
  assert.deepEqual(vals(f32,'Float32','be'),['4.600602988224807e-41','1.793662034335766e-43']);
  assert.deepEqual(vals(check('0x3FF00000000000004000000000000000'),'Float64','be'),['1','2']);
});
test('DEC mode returns padded contiguous hexadecimal bytes, never fake fitting integers', () => {
  const m = check('4660');
  assert.equal(m.be,'1234'); assert.equal(m.le,'3412'); assert.equal(m.dec,'4660');
  assert.deepEqual(vals(m,'Int16','be'),['1234']);
  assert.deepEqual(vals(m,'Int16','le'),['3412']);
  assert.deepEqual(vals(m,'Int8','be'),[undefined]);
  assert.equal(table(check('255'),'Int8')[0].be[0].unsignedOnly,true);
  const half = check('0.5');
  assert.equal(half.be,'3FE0000000000000');
  assert.equal(half.le,'000000000000E03F');
  assert.deepEqual(vals(half,'Float32','le'),['0000003F']);
  assert.deepEqual(vals(half,'Float32','be'),['3F000000']);
});
test('HEX negative zero displays the same byte stream that its tables decode', () => {
  const model = check('-0x0');
  assert.equal(model.be,'00');
  assert.equal(model.le,'00');
  assert.equal(model.dec,'-0');
  assert.deepEqual(vals(model,'Float64','be'),['0']);
  assert.equal(check('-0').be,'8000000000000000');
});
