import {test} from 'node:test';
import assert from 'node:assert/strict';
import {tokenize,evaluate} from '../site/engine.mjs';
import {inspect} from '../site/inspect.mjs';
const check = s => inspect(evaluate(tokenize(s)));
const row = (s,label) => check(s).rows.find(r => r.label === label);
test('a 0x prefix never suppresses either byte order', () => {
  const r = row('0x1234','Int16');
  assert.equal(r.be,'12 34'); assert.equal(r.le,'34 12');
  assert.equal(r.bits,'00010010 00110100'); assert.equal(r.values[0].text,'4660');
  assert.equal(row('0x1234','Int32').le,'34 12 00 00');
});
test('signed and unsigned interpretations depend on width without truncation', () => {
  assert.equal(row('FF','Int8').values[0].text,'-1');
  assert.equal(row('FF','UInt8').values[0].text,'255');
  assert.equal(row('FF','Int16').values[0].text,'255');
  assert.equal(row('0x100','UInt8').be,null);
  assert.equal(row('255','Int8').be,null);
  assert.equal(row('-1','Int64').be,'FF FF FF FF FF FF FF FF');
  assert.equal(row('0xFFFFFFFFFFFFFFFF','UInt64').values[0].text,'18446744073709551615');
});
test('HEX floats distinguish reinterpretation from numeric conversion', () => {
  const r = row('0x3F800000','Float32');
  assert.equal(r.values[0].text,'1'); assert.equal(r.be,'3F 80 00 00'); assert.equal(r.le,'00 00 80 3F');
  assert.equal(row('0x3F800000','Float32 · число').values[0].text,'1065353216');
  assert.equal(row('0x3FF0000000000000','Float64').values[0].text,'1');
  assert.equal(row('0x7F800000','Float32').values[0].text,'Infinity');
  assert.equal(row('0x7FC00001','Float32').values[0].text,'NaN');
  assert.equal(row('0x80000000','Float32').values[0].text,'-0');
  assert.equal(row('0x3FB999999999999A','Float64').values[0].approximate,true);
  assert.equal(row('0x3FF0000000000000','Float64').values[0].approximate,false);
});
test('DEC fractional values and signed zero get IEEE bits and no invented integers', () => {
  assert.equal(check('0.5').hex,'0x0.8');
  assert.equal(row('0.5','Int8').be,null);
  assert.equal(row('0.5','Float32').be,'3F 00 00 00');
  assert.equal(row('-0','Float64').le,'00 00 00 00 00 00 00 80');
  assert.equal(check('1/3').hexApprox,true);
  assert.equal(check('1/3').decApprox,true);
});
test('direct Float32 rounding handles ties without binary64 double rounding', () => {
  assert.equal(row('1 + 1/2**24','Float32').be,'3F 80 00 00');
  assert.equal(row('1 + 1/2**24 + 1/2**80','Float32').be,'3F 80 00 01');
  assert.equal(row('1/2**149','Float32').be,'00 00 00 01');
  assert.equal(row('1/2**150','Float32').be,'00 00 00 00');
  assert.equal(row('1e200','Float32').values[0].text,'Infinity');
  assert.equal(row('1/2**1074','Float64').be,'00 00 00 00 00 00 00 01');
  assert.equal(row('1/2**1075','Float64').be,'00 00 00 00 00 00 00 00');
});
