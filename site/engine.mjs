const LIMIT = 4096;
const limitError = () => new Error('Выражение превышает предел вычислений.');
const magnitude = n => n < 0n ? -n : n;
const length = n => magnitude(n).toString(2).length;
const signed = v => v.n < 0n || v.negativeZero;
const decimal = /^(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:[eE][+−-]?\d+)?$/;
const numericPatterns = [/^0x[\da-f]*/i, /^(?:\d+[.,]\d*|[.,]\d+)(?:e[+−-]?\d+)?/i, /^\d+e[+−-]\d+/i, /^[\da-f]+/i];
const symbols = {'×':'*', '÷':'/', '−':'-', '^':'**'};

export function tokenize(text) {
  const tokens = [];
  for (let start = 0; start < text.length;) {
    const char = text[start];
    if (/\s/u.test(char)) { start++; continue; }
    const rest = text.slice(start);
    const number = numericPatterns.find(re => re.test(rest))?.exec(rest)?.[0];
    const operator = rest.startsWith('**') ? '**' : '+-*/%()^×÷−'.includes(char) ? char : '';
    if (number) {
      const payload = number.replace(/^0x/i, '');
      const hex = /^[0-9a-f]+$/i.test(payload);
      const dec = /^0x/i.test(number) ? /^\d+$/.test(payload) : decimal.test(number);
      const bases = /^0x/i.test(number) ? [...(hex ? ['hex'] : []), ...(dec ? ['dec'] : [])]
        : [...(dec ? ['dec'] : []), ...(hex ? ['hex'] : [])];
      tokens.push({kind: 'number', text: number, start, end: start + number.length, bases});
    } else if (operator) {
      tokens.push({kind: 'op', op: symbols[operator] ?? operator, text: operator, start, end: start + operator.length});
    } else {
      tokens.push({kind: 'invalid', text: char, start, end: start + 1});
    }
    start = tokens.at(-1).end;
  }
  return tokens;
}

export function editRange(oldText, text, edit) {
  let start, oldEnd;
  if (edit && text.startsWith(oldText.slice(0, edit.start)) && text.endsWith(oldText.slice(edit.end))
      && text.length >= edit.start + oldText.length - edit.end) {
    ({start, end: oldEnd} = edit);
  } else {
    start = 0;
    oldEnd = oldText.length;
    let end = text.length;
    while (start < Math.min(oldEnd, end) && oldText[start] === text[start]) start++;
    while (oldEnd > start && end > start && oldText[oldEnd - 1] === text[end - 1]) { oldEnd--; end--; }
  }
  return {start,end:oldEnd};
}
export function remapOverrides(oldText, text, oldTokens, tokens, overrides, edit) {
  const {start,end:oldEnd} = editRange(oldText,text,edit);
  const delta = text.length - oldText.length;
  const next = new Map();
  const target = new Map(tokens.map(t => [t.start, t]));
  for (const token of oldTokens) {
    const base = overrides.get(token.start);
    if (!base) continue;
    let shift;
    if (token.end <= start) shift = 0;
    else if (token.start >= oldEnd) shift = delta;
    else continue;
    const t = target.get(token.start + shift);
    if (t?.text === token.text && t.end === token.end + shift && t.bases?.includes(base)) next.set(t.start, base);
  }
  return next;
}

function gcd(a, b) {
  a = magnitude(a);
  while (b) [a,b] = [b,a % b];
  return a;
}
function rational(n, d = 1n, approximate = false, negativeZero = false) {
  if (!d) throw new Error('Деление на ноль.');
  if (d < 0n) { n = -n; d = -d; }
  if (length(n) > LIMIT * 2 || length(d) > LIMIT * 2) throw limitError();
  const factor = gcd(n,d);
  n /= factor; d /= factor;
  if (length(n) > LIMIT || length(d) > LIMIT) throw limitError();
  return {n, d, approximate, negativeZero: n === 0n && negativeZero};
}
function literal(token, base) {
  const s = token.text.replace(/^0x/i, '');
  if (base === 'hex') return rational(BigInt(`0x${s}`));
  const [coefficient, exponent = '0'] = s.toLowerCase().replace(',', '.').replace('−','-').split('e');
  const [integer, fraction = ''] = coefficient.split('.');
  const shift = Number(exponent) - fraction.length;
  if (Math.abs(shift) > 1200) throw limitError();
  const n = BigInt((integer + fraction) || '0');
  return shift >= 0 ? rational(n * 10n ** BigInt(shift)) : rational(n, 10n ** BigInt(-shift));
}
function scaledParts(v) {
  const nShift = Math.max(0, length(v.n) - 54);
  const dShift = Math.max(0, length(v.d) - 54);
  const a = Number(magnitude(v.n) >> BigInt(nShift));
  const b = Number(v.d >> BigInt(dShift));
  return [a / b, nShift - dShift];
}
function asNumber(v) {
  if (!v.n) return v.negativeZero ? -0 : 0;
  const [mantissa,diff] = scaledParts(v);
  const offset = Math.max(-1022, Math.min(1023, diff));
  return (signed(v) ? -1 : 1) * ((mantissa * 2 ** offset) * 2 ** (diff - offset));
}
function approximateValue(v) {
  if (!Number.isFinite(v)) throw new Error('Степень не даёт конечного вещественного результата.');
  if (!v) return rational(0n, 1n, true, Object.is(v, -0));
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, v);
  const raw = view.getBigUint64(0);
  const exponent = Number(raw >> 52n & 2047n);
  const mantissa = (raw & ((1n << 52n) - 1n)) | (exponent ? 1n << 52n : 0n);
  const shift = (exponent || 1) - 1075;
  const n = v < 0 ? -mantissa : mantissa;
  return shift < 0 ? rational(n, 1n << BigInt(-shift), true) : rational(n << BigInt(shift), 1n, true);
}
function apply(op,a,b) {
  const {n:x,d:y} = a, {n:u,d:v} = b;
  const approx = a.approximate || b.approximate;
  const differentSigns = signed(a) !== signed(b);
  switch (op) {
    case '+': return rational(x*v+u*y, y*v, approx, a.negativeZero && b.negativeZero);
    case '-': return rational(x*v-u*y, y*v, approx, a.negativeZero && !signed(b));
    case '*': return rational(x*u, y*v, approx, differentSigns);
    case '/': return rational(x*v, y*u, approx, differentSigns);
    case '%': {
      if (!u) throw new Error('Деление на ноль.');
      return rational(x*v % (y*u), y*v, approx, signed(a));
    }
    case '**': {
      if (v !== 1n) {
        if (!x && u < 0n) throw new Error('Деление на ноль.');
        const base = asNumber(a), power = asNumber(b);
        if (x > 0n && (!Number.isFinite(base) || base < 2 ** -1022)) {
          const [mantissa,scale] = scaledParts(a);
          return approximateValue(2 ** ((scale + Math.log2(mantissa)) * power));
        }
        return approximateValue(base ** power);
      }
      const p = magnitude(u);
      if (p > 2048n || Number(p) * (Math.max(length(x),length(y)) - 1) > LIMIT) throw limitError();
      const xn = x ** p, yd = y ** p;
      return u < 0n ? rational(yd,xn,approx) : rational(xn,yd,approx,a.negativeZero && Boolean(p % 2n));
    }
  }
}
const levels = {'+':2,'-':2,'*':3,'/':3,'%':3,'**':5};
export function evaluate(tokens, overrides = new Map()) {
  if (tokens.length > 512 || (tokens.at(-1)?.end ?? 0) > 1024) throw limitError();
  let cursor = 0, anyHex = false;
  function expression(min = 0) {
    const token = tokens[cursor++];
    if (!token) throw new Error('Допишите выражение.');
    let a;
    if (token.kind === 'number' && token.bases.length) {
      const override = overrides.get(token.start);
      const base = token.bases.includes(override) ? override : token.bases[0];
      anyHex ||= base === 'hex';
      a = literal(token, base);
    } else if (token.op === '(') {
      a = expression();
      if (tokens[cursor++]?.op !== ')') throw new Error('Ожидается закрывающая скобка.');
    } else if (token.op === '+' || token.op === '-') {
      a = expression(4);
      if (token.op === '-') a = rational(-a.n, a.d, a.approximate, !signed(a));
    } else {
      throw new Error(`Ожидается число или скобка (позиция ${token.start + 1}).`);
    }
    while (cursor < tokens.length) {
      const op = tokens[cursor].op;
      const precedence = levels[op];
      if (precedence === undefined || precedence < min) break;
      cursor++;
      a = apply(op, a, expression(precedence + (op === '**' ? 0 : 1)));
    }
    return a;
  }
  const value = expression();
  if (cursor !== tokens.length) throw new Error(`Ожидается оператор (позиция ${tokens[cursor].start + 1}).`);
  return {value, mode: anyHex && value.d === 1n ? 'hex' : 'dec'};
}
