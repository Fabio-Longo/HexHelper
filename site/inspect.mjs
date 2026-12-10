const digits = '0123456789ABCDEF';
const abs = n => n < 0n ? -n : n;
const bitLength = n => n.toString(2).length;
const floatFormats = [{width:32, fraction:23, exponent:8, bias:127}, {width:64, fraction:52, exponent:11, bias:1023}];

function positional(value, radix, limit) {
  const {n,d,negativeZero,approximate} = value;
  const integer = (abs(n) / d).toString(radix).toUpperCase();
  let remainder = abs(n) % d, fraction = '';
  const base = BigInt(radix);
  while (remainder && fraction.length < limit) {
    remainder *= base;
    fraction += digits[Number(remainder / d)];
    remainder %= d;
  }
  const sign = n < 0n || negativeZero ? '-' : '';
  if (radix === 10 && integer === '0' && remainder && !/[1-9]/.test(fraction)) {
    let lead = abs(n), exponent = 0;
    while (lead < d) { lead *= 10n; exponent--; }
    let mantissa = String(lead / d);
    lead = lead % d;
    if (lead) {
      mantissa += '.';
      for (let i = 0; i < 16 && lead; i++) { lead *= 10n; mantissa += lead / d; lead %= d; }
    }
    return {text:`${sign}${mantissa}e${exponent}`, approximate:approximate || Boolean(lead)};
  }
  return {text:`${sign}${radix === 16 ? '0x' : ''}${integer}${fraction ? `.${fraction}` : ''}`, approximate:approximate || Boolean(remainder)};
}

function layout(raw, width) {
  const bytes = raw.toString(16).toUpperCase().padStart(width / 4,'0').match(/../g);
  return {
    bits: raw.toString(2).padStart(width,'0').match(/.{8}/g).join(' '),
    be: bytes.join(' '),
    le: bytes.toReversed().join(' '),
  };
}
function row(label,width,detail,raw = null,values = []) {
  return {label,width,detail,values,...(raw === null ? {bits:null,be:null,le:null} : layout(raw,width))};
}
function fittingBits(n,width) {
  const w = BigInt(width);
  if (n < -(1n << (w - 1n)) || n >= 1n << w) return null;
  return BigInt.asUintN(width,n);
}
function conversionBits(n,width,signed) {
  const w = BigInt(width);
  const signBound = 1n << (w - 1n);
  if (signed ? n < -signBound || n >= signBound : n < 0n || n >= 1n << w) return null;
  return BigInt.asUintN(width,n);
}
function integerRows(value,mode) {
  return [8,16,32,64].flatMap(width => [true,false].map(signed => {
    const label = `${signed ? 'Int' : 'UInt'}${width}`;
    const detail = signed ? 'со знаком' : 'без знака';
    if (value.d !== 1n) return row(label,width,'не целое');
    const raw = mode === 'hex' ? fittingBits(value.n,width) : conversionBits(value.n,width,signed);
    if (raw === null) return row(label,width,'вне диапазона');
    const text = mode === 'hex'
      ? String(signed ? BigInt.asIntN(width,raw) : raw)
      : `0x${raw.toString(16).toUpperCase().padStart(width / 4,'0')}`;
    return row(label,width,detail,raw,[{text,approximate:value.approximate}]);
  }));
}

// Quantize the exact rational directly at the target format's precision.
function floatEncoding(value,format) {
  const {n,d,negativeZero,approximate} = value;
  const {width,fraction,exponent,bias} = format;
  const sign = n < 0n || negativeZero ? 1n << BigInt(width - 1) : 0n;
  if (n === 0n) return {raw:sign,approximate};
  const a = abs(n), mantissaBits = BigInt(fraction), leading = 1n << mantissaBits;
  const infinity = ((1n << BigInt(exponent)) - 1n) << mantissaBits;
  let e = bitLength(a) - bitLength(d);
  if (e >= 0 ? a < (d << BigInt(e)) : (a << BigInt(-e)) < d) e--;
  if (e > bias) return {raw:sign | infinity,approximate:true};
  const minimum = 1 - bias;
  const scale = fraction - Math.max(minimum,e);
  const numerator = scale >= 0 ? a << BigInt(scale) : a;
  const denominator = scale < 0 ? d << BigInt(-scale) : d;
  let q = numerator / denominator;
  const rem = numerator % denominator;
  if (2n * rem > denominator || (2n * rem === denominator && q % 2n)) q++;
  if (e < minimum) return {raw:sign | q,approximate:approximate || Boolean(rem)};
  if (q === leading * 2n) { q >>= 1n; e++; }
  const raw = e > bias ? infinity : (BigInt(e + bias) << mantissaBits) | (q - leading);
  return {raw:sign | raw,approximate:approximate || Boolean(rem) || e > bias};
}
function decodeFloat(raw,width) {
  const view = new DataView(new ArrayBuffer(width / 8));
  if (width === 32) view.setUint32(0,Number(raw));
  else view.setBigUint64(0,raw);
  const v = width === 32 ? view.getFloat32(0) : view.getFloat64(0);
  return Object.is(v,-0) ? '-0' : String(v);
}
function displayRounds(text,raw,format) {
  if (!/^-?\d/.test(text)) return false; // Infinity and NaN are classifications, not rounded decimals.
  const [coefficient,exponent = '0'] = text.replace(/^-/,'').split('e');
  const tail = coefficient.split('.')[1] ?? '';
  const decimalShift = Number(exponent) - tail.length;
  const decDigits = BigInt(coefficient.replace('.',''));
  const decN = decDigits * 10n ** BigInt(Math.max(0,decimalShift));
  const decD = 10n ** BigInt(Math.max(0,-decimalShift));
  const fraction = BigInt(format.fraction), leading = 1n << fraction;
  const e = Number((raw >> fraction) & ((1n << BigInt(format.exponent)) - 1n));
  const m = (raw & (leading - 1n)) | (e ? leading : 0n);
  const binaryShift = (e || 1) - format.bias - format.fraction;
  return binaryShift >= 0 ? (m << BigInt(binaryShift)) * decD !== decN
    : m * decD !== decN << BigInt(-binaryShift);
}
function floatValue(raw,format,approximate) {
  const text = decodeFloat(raw,format.width);
  return {text,approximate:approximate || displayRounds(text,raw,format)};
}
function floatRows(value,mode) {
  return floatFormats.flatMap(format => {
    const {width} = format, name = `Float${width}`;
    const encoded = floatEncoding(value,format);
    const converted = row(mode === 'hex' ? `${name} · число` : name,width,'кодирование IEEE 754',encoded.raw,[
      {...floatValue(encoded.raw,format,encoded.approximate),encodingApprox:encoded.approximate},
    ]);
    if (mode === 'dec') return [converted];
    const raw = fittingBits(value.n,width);
    const reinterpreted = raw === null ? row(name,width,'вне диапазона') : row(name,width,'чтение битов IEEE 754',raw,[
      floatValue(raw,format,value.approximate),
    ]);
    return [reinterpreted,converted];
  });
}
export function inspect({value,mode}) {
  const hex = positional(value,16,16), dec = positional(value,10,24);
  return {hex:hex.text,dec:dec.text,hexApprox:hex.approximate,decApprox:dec.approximate,
    rows:[...integerRows(value,mode),...floatRows(value,mode)]};
}

const tableTypes = [8,16,32,64].map(width => ({width,label:`Int${width}`}))
  .concat(floatFormats.map(format => ({width:format.width,label:`Float${format.width}`,format})));

function byteStream(value,minDigits) {
  const {n} = value;
  // For a negative result use the smallest whole-byte signed representation.
  const significant = n < 0n ? bitLength(~n) + 1 : bitLength(n);
  const width = Math.max(Math.ceil(significant / 8),Math.ceil(minDigits / 2)) * 8;
  return BigInt.asUintN(width,n).toString(16).toUpperCase().padStart(width / 4,'0').match(/../g);
}
function decodedCell(raw,{width,format},approximate) {
  if (format) return [floatValue(raw,format,approximate)];
  const signed = BigInt.asIntN(width,raw);
  const values = [{text:String(signed),approximate}];
  if (signed !== raw) values.push({text:String(raw),approximate,unsignedOnly:true});
  return values;
}
function bitText(raw,width) {
  return raw.toString(2).padStart(width,'0').match(/.{8}/g).join(' ');
}
function blockRows(stream,type,approximate) {
  const step = type.width / 8;
  const rows = [];
  for (let offset = 0; offset < stream.length; offset += step) {
    const block = stream.slice(offset,offset + step);
    const beRaw = BigInt(`0x${block.join('')}`);
    const leRaw = BigInt(`0x${block.toReversed().join('')}`);
    rows.push({offset,be:decodedCell(beRaw,type,approximate),le:decodedCell(leRaw,type,approximate),
      bitsBE:bitText(beRaw,type.width),bitsLE:bitText(leRaw,type.width)});
  }
  return rows;
}
function encodeRow(value,{width,format}) {
  const signed = !format && value.d === 1n ? conversionBits(value.n,width,true) : null;
  const unsigned = !format && value.d === 1n ? conversionBits(value.n,width,false) : null;
  const encoded = format ? floatEncoding(value,format) : {raw:signed ?? unsigned,approximate:value.approximate};
  if (encoded.raw === null) return {offset:0,be:[],le:[],bitsBE:null,bitsLE:null};
  const bytes = encoded.raw.toString(16).toUpperCase().padStart(width / 4,'0').match(/../g);
  const cell = seq => ({text:seq.join(''),approximate:encoded.approximate,unsignedOnly:!format && signed === null});
  return {offset:0,be:[cell(bytes)],le:[cell(bytes.toReversed())],bitsBE:bitText(encoded.raw,width),
    bitsLE:bytes.toReversed().map(b => parseInt(b,16).toString(2).padStart(8,'0')).join(' ')};
}
export function inspectCompact({value,mode},{hexDigits = 0} = {}) {
  const dec = positional(value,10,24);
  const floatSummary = value.d !== 1n || value.negativeZero;
  const encoded = floatSummary ? floatEncoding(value,floatFormats[1]) : null;
  const stream = encoded ? encoded.raw.toString(16).toUpperCase().padStart(16,'0').match(/../g)
    : byteStream(value,mode === 'hex' ? hexDigits : 0);
  // A HEX negative zero is still an integer bit stream for table interpretation.
  const blocks = mode === 'hex' && encoded ? byteStream(value,hexDigits) : stream;
  return {be:stream.join(''),le:stream.toReversed().join(''),dec:dec.text,decApprox:dec.approximate,
    hexApprox:encoded?.approximate ?? value.approximate,summaryKind:floatSummary ? 'float64' : 'bytes',
    tables:tableTypes.map(type => ({label:type.label,width:type.width,
      rows:mode === 'hex' ? blockRows(blocks,type,value.approximate) : [encodeRow(value,type)]})),
  };
}
