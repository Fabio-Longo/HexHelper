import {test} from 'node:test';
import assert from 'node:assert/strict';
import {tokenize, evaluate, remapOverrides} from '../site/engine.mjs';
const e = (s, o) => evaluate(tokenize(s), o);
test('fractional intermediates do not lose 64-bit integer precision', () => {
  assert.equal(e('(9007199254740993 / 2) * 2').value.n, 9007199254740993n);
  assert.equal(e('0.1 + 0.2').value.n, 3n);
  assert.equal(e('0.1 + 0.2').value.d, 10n);
});
test('operations respect precedence, signed exponents and right association', () => {
  assert.equal(e('-2**2').value.n, -4n);
  assert.equal(e('2^3^2').value.n, 512n);
  assert.equal(e('2**-3').value.d, 8n);
  assert.equal(e('(-4 + 3 * 5) % 4').value.n, 3n);
  assert.equal(e('9**.5').value.approximate, true);
});
test('literal detection and per-token overrides determine table direction', () => {
  assert.equal(e('123').mode, 'dec');
  assert.equal(e('FF + 1').value.n, 256n);
  assert.equal(e('FF + 1').mode, 'hex');
  assert.equal(e('1e3').value.n, 1000n);
  assert.equal(e('1e3', new Map([[0,'hex']])).value.n, 483n);
  assert.equal(e('0x12', new Map([[0,'dec']])).value.n, 12n);
  assert.equal(e('0xF / 2').mode, 'dec');
  assert.equal(e('1e-3').value.d, 1000n);
  assert.equal(e('25,5 × 2 ÷ 3').value.n, 17n);
});
test('only edits outside an unchanged literal preserve its override', () => {
  const old = '10 + 10', map = new Map([[5,'hex']]);
  const transfer = (s, edit) => remapOverrides(old,s,tokenize(old),tokenize(s),map,edit);
  assert.deepEqual([...transfer('100 + 10')], [[6,'hex']]);
  assert.equal(transfer('10 + 11').size, 0);
  assert.equal(transfer('10 + 10', {start:5,end:7}).size, 0);
  assert.equal(transfer('10 + 100').size, 0);
});
test('blank, invalid or unbounded expressions fail without executing code', () => {
  for (const s of ['', '0x', '2+', '1/0', '1 % 0', '1e99999', '2**99999', '1 2', '2(3)', 'alert(1)']) assert.throws(() => e(s), undefined, s);
});
test('signed zero survives parsing and sign-changing arithmetic', () => {
  assert.equal(e('-0').value.negativeZero, true);
  assert.equal(e('-0.0 * 3').value.negativeZero, true);
  assert.equal(e('-0 / -3').value.negativeZero, false);
});
test('Unicode minus inside an exponent is not a subtraction operator', () => {
  assert.equal(e('1e−3').value.d, 1000n);
  assert.equal(e('1.5e−3').value.d, 2000n);
  assert.equal(e('1e−3').mode, 'dec');
});
test('fractional powers of extreme bases can have finite nonzero results', () => {
  for (const [input, exponent] of [['(1e309)**.5',154.5], ['(1e-400)**.5',-200]]) {
    const {n,d,approximate} = e(input).value;
    assert.ok(n > 0n);
    assert.ok(Math.abs((n.toString().length - d.toString().length) - exponent) <= 1);
    assert.equal(approximate,true);
  }
});
