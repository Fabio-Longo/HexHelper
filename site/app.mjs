import {tokenize,evaluate,editRange,remapOverrides} from './engine.mjs';
import {inspect} from './inspect.mjs';

const byId = id => document.getElementById(id);
const input = byId('expression'), ink = byId('ink'), rows = byId('rows'), output = byId('output');
let source = '', tokens = [], overrides = new Map(), before, pointer, toastTimer;
const past = [], future = [];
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
function summary(id,value,approximate) {
  const button = copyButton(value,'summary',id.toUpperCase(),approximate);
  button.querySelector('.datum').id = `${id}-result`;
  byId(`${id}-slot`).replaceChildren(button);
}
function table(data, mode) {
  const body = document.createDocumentFragment();
  let prior = '';
  for (const r of data) {
    const tr = el('tr');
    tr.dataset.row = r.label;
    const group = `${r.label.startsWith('Float') ? 'float' : 'int'}${r.width}`;
    if (group !== prior && prior) tr.className = 'group-start';
    prior = group;
    const th = el('th');
    th.scope = 'row';
    th.append(el('span','row-label',r.label),el('span','row-detail',r.detail));
    tr.append(th);
    const valueCell = el('td');
    if (!r.values.length) valueCell.append(el('span','empty','—'));
    for (const v of r.values) {
      if (mode === 'dec' && r.label.startsWith('Float')) {
        valueCell.append(copyButton(`0x${r.be.replaceAll(' ','')}`,'encoding',`${r.label}, HEX`,v.encodingApprox));
        valueCell.append(el('br'));
      }
      valueCell.append(copyButton(v.text,'value',`${r.label}, значение`,v.approximate));
    }
    tr.append(valueCell);
    for (const [field,label] of [['be','Big Endian'],['le','Little Endian'],['bits','биты']]) {
      const td = el('td');
      td.append(r[field] === null ? el('span','empty','—') : copyButton(r[field],field,`${r.label}, ${label}`));
      tr.append(td);
    }
    body.append(tr);
  }
  rows.replaceChildren(body);
}
function calculate() {
  tint();
  byId('clear').disabled = !source;
  const feedback = byId('feedback');
  feedback.hidden = true;
  feedback.textContent = '';
  if (!source.trim()) { output.hidden = true; return; }
  try {
    const result = evaluate(tokens,overrides);
    const formatted = inspect(result);
    const mode = byId('mode');
    mode.dataset.mode = result.mode;
    mode.textContent = result.mode === 'hex' ? 'HEX → DEC' : 'DEC → HEX';
    summary('hex',formatted.hex,formatted.hexApprox);
    summary('dec',formatted.dec,formatted.decApprox);
    table(formatted.rows,result.mode);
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
byId('clear').addEventListener('click', () => { replace(''); input.focus(); });
for (const button of document.querySelectorAll('[data-example]')) {
  button.addEventListener('click', () => { replace(button.dataset.example); input.focus(); input.setSelectionRange(source.length,source.length); });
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
