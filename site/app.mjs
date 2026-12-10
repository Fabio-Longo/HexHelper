import {tokenize,evaluate,editRange,remapOverrides} from './engine.mjs';
import {inspectCompact} from './inspect.mjs';

const byId = id => document.getElementById(id);
const input = byId('expression'), ink = byId('ink'), tables = byId('tables'), output = byId('output'), help = byId('help');
let source = '', tokens = [], overrides = new Map(), before, pointer, toastTimer;
const past = [], future = [];
const bitViews = new Set();
const el = (tag,cls,text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};
const baseOf = t => overrides.get(t.start) ?? t.bases?.[0];
function syncScroll() { ink.style.transform = `translateX(${-input.scrollLeft}px)`; }
function tint() {
  const content = document.createDocumentFragment();
  let cursor = 0;
  for (const t of tokens) {
    content.append(source.slice(cursor,t.start));
    const base = baseOf(t);
    const span = el('span',`token${base ? ` ${base}-color` : t.kind !== 'op' ? ' invalid' : ''}`,t.text);
    span.dataset.start = String(t.start);
    if (t.bases?.length > 1) span.dataset.switch = '';
    if (overrides.has(t.start)) span.dataset.active = '';
    content.append(span);
    cursor = t.end;
  }
  content.append(source.slice(cursor));
  ink.replaceChildren(content);
  syncScroll();
  requestAnimationFrame(syncScroll);
}
function copyButton(text,field,label,approximate = false) {
  const button = el('button','copy');
  button.type = 'button';
  button.dataset.field = field;
  button.dataset.copy = text;
  button.title = `Скопировать: ${label}`;
  button.setAttribute('aria-label', `Скопировать ${label}: ${approximate ? 'приблизительно ' : ''}${text}`);
  if (approximate) button.append(el('span','approx','≈'));
  const datum = el('span','datum',text);
  button.append(datum);
  return button;
}
function summary(id,value,approximate,detail = '') {
  const button = copyButton(value,'summary',`${id.toUpperCase()}${detail}`,approximate);
  button.querySelector('.datum').id = `${id}-result`;
  button.title = `${value}${detail}`;
  byId(`${id}-slot`).replaceChildren(button);
}
function renderTables(data,mode) {
  const cards = document.createDocumentFragment();
  for (const type of data) {
    const card = el('section','type');
    card.dataset.type = type.label;
    const bar = el('div','type-title');
    const title = el('h2',null,type.label);
    title.id = `type-${type.label}`;
    const bits = el('button','bits-toggle','01');
    bits.type = 'button';
    bits.dataset.bits = type.label;
    bits.title = 'Показать биты';
    bits.setAttribute('aria-label',`${type.label}: переключить отображение битов`);
    bits.setAttribute('aria-pressed',String(bitViews.has(type.label)));
    card.classList.toggle('show-bits',bitViews.has(type.label));
    bar.append(title,bits);
    const table = el('table');
    table.setAttribute('aria-labelledby',title.id);
    const heading = table.createTHead().insertRow();
    for (const label of ['Байт','Big Endian','Little Endian']) {
      const th = el('th',label === 'Байт' ? 'offset' : null);
      th.scope = 'col';
      th.append(label === 'Байт' ? el('span','sr-only','Смещение в байтах') : label);
      heading.append(th);
    }
    const body = table.createTBody();
    for (const row of type.rows) {
      const tr = body.insertRow();
      const offset = el('th',null,String(row.offset));
      offset.scope = 'row';
      tr.append(offset);
      for (const [field,label] of [['be','Big Endian'],['le','Little Endian']]) {
        const td = tr.insertCell();
        const values = el('div','numeric-value');
        for (const v of row[field]) {
          const name = `${type.label}, ${label}, байт ${row.offset}${v.unsignedOnly ? ', без знака' : ''}`;
          const btn = copyButton(v.text,field,name,v.approximate);
          if (mode === 'dec') btn.classList.add('byte-value');
          if (v.unsignedOnly) btn.append(el('span','qualifier','u'));
          values.append(btn);
        }
        if (!row[field].length) values.append(el('span','empty','—'));
        const raw = el('div','bit-value');
        const bitString = field === 'be' ? row.bitsBE : row.bitsLE;
        raw.append(bitString === null ? el('span','empty','—') : copyButton(bitString,'bits',`${type.label}, ${label}, биты`));
        td.append(values,raw);
      }
    }
    card.append(bar,table);
    cards.append(card);
  }
  tables.replaceChildren(cards);
}
function calculate() {
  tint();
  const feedback = byId('feedback');
  feedback.hidden = true;
  feedback.textContent = '';
  if (!source.trim()) { output.hidden = true; return; }
  try {
    const result = evaluate(tokens,overrides);
    const lone = tokens.length === 1 && baseOf(tokens[0]) === 'hex' ? tokens[0] : null;
    const formatted = inspectCompact(result,{hexDigits:lone?.text.replace(/^0x/i,'').length ?? 0});
    const detail = formatted.summaryKind === 'float64' ? ' · Float64' : '';
    summary('hex-le',formatted.le,formatted.hexApprox,detail);
    summary('hex-be',formatted.be,formatted.hexApprox,detail);
    summary('dec',formatted.dec,formatted.decApprox);
    renderTables(formatted.tables,result.mode);
    output.hidden = false;
  } catch (error) {
    feedback.textContent = error.message;
    feedback.hidden = false;
    output.hidden = true;
  }
}
function replace(text) {
  input.value = source = text;
  tokens = tokenize(text);
  overrides.clear();
  past.length = future.length = 0;
  before = undefined;
  calculate();
}
function toggle(t) {
  if (!t?.bases?.length) return;
  if (t.bases.length < 2) {
    byId('token-state').textContent = `${t.text}: только ${baseOf(t).toUpperCase()}.`;
    return;
  }
  const next = t.bases.find(b => b !== baseOf(t));
  if (next === t.bases[0]) overrides.delete(t.start);
  else overrides.set(t.start,next);
  calculate();
  byId('token-state').textContent = `${t.text}: ${next.toUpperCase()}.`;
}
input.addEventListener('beforeinput', e => {
  let start = input.selectionStart, end = input.selectionEnd;
  if (start === end) {
    if (e.inputType === 'deleteContentBackward') start = Math.max(0,start - 1);
    if (e.inputType === 'deleteContentForward') end = Math.min(source.length,end + 1);
  }
  before = {start,end};
});
function replayHistory(next,undo) {
  const history = undo ? past : future, opposite = undo ? future : past;
  const target = history.findLastIndex(change => (undo ? change.from : change.to) === next);
  if (target === -1 || (undo ? history.at(-1).to : history.at(-1).from) !== source) {
    past.length = future.length = 0;
    return new Map(); // An untracked native edit must not move an override to the wrong token.
  }
  let text = source, parsed = tokens, result = overrides;
  while (history.length > target) {
    const change = history.pop();
    const replacement = undo ? change.from : change.to;
    const targetTokens = tokenize(replacement);
    const end = undo ? change.end + change.to.length - change.from.length : change.end;
    result = remapOverrides(text,replacement,parsed,targetTokens,result,{start:change.start,end});
    text = replacement;
    parsed = targetTokens;
    opposite.push(change);
  }
  return result;
}
input.addEventListener('input', e => {
  const next = input.value;
  const parsed = tokenize(next);
  if (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') {
    overrides = replayHistory(next,e.inputType === 'historyUndo');
  } else {
    const edit = editRange(source,next,before);
    overrides = remapOverrides(source,next,tokens,parsed,overrides,edit);
    if (source !== next) {
      past.push({from:source,to:next,...edit});
      if (past.length > 100) past.shift();
      future.length = 0;
    }
  }
  source = next;
  tokens = parsed;
  before = undefined;
  calculate();
});
input.addEventListener('scroll',syncScroll);
input.addEventListener('pointerdown',e => {
  pointer = e.button === 0 ? {x:e.clientX,y:e.clientY} : undefined;
});
input.addEventListener('click',e => {
  const start = pointer;
  pointer = undefined;
  if (!start || e.detail !== 1 || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey
      || input.selectionStart !== input.selectionEnd || Math.hypot(e.clientX-start.x,e.clientY-start.y) > 5) return;
  const span = [...ink.querySelectorAll('[data-start]')].find(node => {
    const rect = node.getBoundingClientRect();
    return e.clientX >= rect.left && e.clientX < rect.right && e.clientY >= rect.top - 8 && e.clientY <= rect.bottom + 8;
  });
  if (span) toggle(tokens.find(t => t.start === Number(span.dataset.start)));
});
input.addEventListener('keydown',e => {
  if (!(e.altKey && e.key === 'Enter')) return;
  e.preventDefault();
  const p = input.selectionStart;
  const t = tokens.find(t => t.kind === 'number' && t.start <= p && p < t.end)
    ?? tokens.find(t => t.kind === 'number' && t.end === p);
  toggle(t);
});
byId('help-button').addEventListener('click', () => help.showModal());
for (const button of document.querySelectorAll('[data-example]')) {
  button.addEventListener('click', () => { help.close(); replace(button.dataset.example); input.focus(); input.setSelectionRange(source.length,source.length); });
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    const active = document.activeElement;
    const old = [input.selectionStart,input.selectionEnd];
    const temp = el('textarea');
    temp.value = text;
    temp.setAttribute('readonly','');
    temp.style.cssText = 'position:fixed;left:-3000px;top:0';
    document.body.append(temp);
    temp.select();
    try { return document.execCommand('copy'); }
    catch { return false; }
    finally { temp.remove(); active?.focus({preventScroll:true}); if (active === input) input.setSelectionRange(...old); }
  }
}
output.addEventListener('click',async e => {
  const bits = e.target.closest('button[data-bits]');
  if (bits) {
    const type = bits.dataset.bits;
    if (bitViews.has(type)) bitViews.delete(type); else bitViews.add(type);
    bits.setAttribute('aria-pressed',String(bitViews.has(type)));
    bits.closest('.type').classList.toggle('show-bits',bitViews.has(type));
    return;
  }
  const button = e.target.closest('button[data-copy]');
  if (!button) return;
  const success = await copy(button.dataset.copy);
  const toast = byId('toast');
  clearTimeout(toastTimer);
  toast.textContent = success ? 'Скопировано' : 'Не удалось скопировать';
  toast.classList.add('show');
  toastTimer = setTimeout(() => { toast.classList.remove('show'); toast.textContent = ''; },1450);
});
window.addEventListener('resize',syncScroll);
replace('0x3F800000');
document.documentElement.dataset.ready = 'true';
