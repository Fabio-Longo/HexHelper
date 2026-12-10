import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join, extname} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

const urlArg = process.argv[2];
const chrome = process.env.CHROME_BIN ?? [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium','/usr/bin/google-chrome',
].find(existsSync);
if (!chrome) throw new Error('Set CHROME_BIN to a Chromium browser executable.');
const base = new URL('../', import.meta.url);
const mime = {'.html':'text/html','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
const server = urlArg ? null : createServer(async (req,res) => {
  const pathname = new URL(req.url,'http://localhost').pathname;
  const file = pathname === '/HexHelper/' ? 'index.html' : /^\/HexHelper\/site\/[a-z.]+$/.test(pathname) ? pathname.slice(11) : null;
  try {
    if (!file) throw new Error('Not found');
    const body = await readFile(new URL(file,base));
    res.writeHead(200,{'Content-Type':`${mime[extname(file)]}; charset=utf-8`}).end(body);
  } catch { res.writeHead(404).end('Not found'); }
});
if (server) await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
const url = urlArg ?? `http://127.0.0.1:${server.address().port}/HexHelper/`;
const profile = await mkdtemp(join(process.env.TMPDIR || tmpdir(),'hexhelper-chrome-'));
const browser = spawn(chrome,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check',
  '--remote-debugging-port=0','--remote-allow-origins=*',`--user-data-dir=${profile}`,'about:blank'],{stdio:'ignore'});
let ws;
async function until(fn, label, attempts = 60) {
  for (let i = 0; i < attempts; i++) {
    const result = await fn();
    if (result) return result;
    await delay(80);
  }
  assert.fail(label);
}
try {
  const port = await until(async () => (await readFile(join(profile,'DevToolsActivePort'),'utf8').catch(() => '')).split('\n')[0], 'Chromium did not start');
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve,reject) => { ws.addEventListener('open',resolve,{once:true}); ws.addEventListener('error',reject,{once:true}); });
  let id = 0;
  const pending = new Map(), errors = [];
  ws.addEventListener('message', ({data}) => {
    const m = JSON.parse(data);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text);
    if (!m.id) return;
    const entry = pending.get(m.id);
    pending.delete(m.id);
    if (m.error) entry.reject(new Error(m.error.message)); else entry.resolve(m.result);
  });
  const call = (method,params = {}) => new Promise((resolve,reject) => {
    pending.set(++id,{resolve,reject}); ws.send(JSON.stringify({id,method,params}));
  });
  const js = async expression => {
    const response = await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
    return response.result.value;
  };
  const viewport = (width,height,mobile = false) => call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
  const screenshot = async suffix => {
    if (!process.env.HEXHELPER_SHOT_PREFIX) return;
    const {data} = await call('Page.captureScreenshot',{format:'png'});
    await writeFile(`${process.env.HEXHELPER_SHOT_PREFIX}-${suffix}.png`,Buffer.from(data,'base64'));
  };
  const click = async selector => {
    const [x,y] = await js(`(() => {const el = document.querySelector(${JSON.stringify(selector)}); el.scrollIntoView({block:'nearest',inline:'nearest'});const r=el.getBoundingClientRect(); return [r.x+r.width/2,r.y+r.height/2]})()`);
    await call('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1});
    await call('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1});
  };
  const set = async text => {
    await js(`document.querySelector('#expression').focus(); document.querySelector('#expression').select();`);
    await call('Input.insertText',{text});
  };
  const text = selector => js(`document.querySelector(${JSON.stringify(selector)})?.textContent`);
  const cell = (label,field) => `[data-row="${label}"] [data-field="${field}"]`;
  await call('Runtime.enable');
  await viewport(1440,1000);
  await call('Browser.grantPermissions',{origin:new URL(url).origin,permissions:['clipboardReadWrite','clipboardSanitizedWrite']});
  await call('Page.navigate',{url});
  await until(() => js('Boolean(document.querySelector("#expression") && document.documentElement.dataset.ready === "true")').catch(() => false),'HexHelper did not initialize');
  await screenshot('desktop');
  await set('0x1234');
  assert.equal(await text('#hex-result'),'0x1234');
  assert.equal(await text('#dec-result'),'4660');
  assert.equal(await text(cell('Int16','be')),'12 34');
  assert.equal(await text(cell('Int16','le')),'34 12');
  await click(cell('Int16','le'));
  await until(async () => (await js('navigator.clipboard.readText()')) === '34 12','One-click clipboard copy failed');
  await set('10 + 10');
  assert.equal(await text('#dec-result'),'20');
  await click('#ink [data-start="0"]');
  assert.equal(await text('#dec-result'),'26');
  await js("document.querySelector('#expression').setSelectionRange(7,7)");
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,modifiers:1});
  await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,modifiers:1});
  assert.equal(await text('#dec-result'),'32');
  await js("document.querySelector('#expression').setSelectionRange(5,7)");
  await call('Input.insertText',{text:'11'});
  assert.equal(await text('#dec-result'),'27');
  const key = async (key,code,windowsVirtualKeyCode,modifiers = 0) => {
    await call('Input.dispatchKeyEvent',{type:'rawKeyDown',key,code,windowsVirtualKeyCode,modifiers});
    await call('Input.dispatchKeyEvent',{type:'keyUp',key,code,windowsVirtualKeyCode,modifiers});
  };
  await set('10 - 10');
  await js("document.querySelector('#expression').setSelectionRange(0,5)");
  await key('Backspace','Backspace',8);
  assert.equal(await text('#dec-result'),'10');
  await key('Enter','Enter',13,1);
  assert.equal(await text('#dec-result'),'16');
  await key('z','KeyZ',90,2);
  assert.equal(await text('#dec-result'),'-6');
  await set('10 - 10');
  await js("document.querySelector('#expression').setSelectionRange(0,5)");
  await key('Backspace','Backspace',8);
  await key('Enter','Enter',13,1);
  await js(`(() => {
    const input = document.querySelector('#expression');
    input.setSelectionRange(2,2);
    input.dispatchEvent(new InputEvent('beforeinput',{inputType:'historyUndo'}));
    input.value = '10 - 10';
    input.dispatchEvent(new InputEvent('input',{inputType:'historyUndo'}));
  })()`);
  assert.equal(await text('#dec-result'),'-6','History must replay the original edit range, not the current selection');
  await set('1 / 0');
  assert.match(await text('#feedback'),/Деление на ноль/);
  await set('0x3F800000');
  assert.equal(await text(cell('Float32','value')),'1');
  assert.equal(await text(cell('Float32','le')),'00 00 80 3F');
  await viewport(390,844,true);
  await js('window.scrollTo(0,0)');
  await delay(100);
  assert.equal(await js('document.documentElement.scrollWidth'),390);
  assert.equal(await text('#dec-result'),'1065353216');
  assert.equal(await js(`(() => {
    const table = document.querySelector('.table-scroll').getBoundingClientRect();
    const le = document.querySelector('thead th:nth-child(4)').getBoundingClientRect();
    return le.right <= table.right && le.left > table.left;
  })()`),true,'Both byte-order columns should be visible at the default scroll position on mobile');
  await screenshot('mobile');
  assert.deepEqual(errors,[]);
  console.log(`Chromium smoke passed: ${url} (live input, override/edit, keyboard, errors, BE/LE, Float32, clipboard, 390px, no exceptions)`);
} finally {
  ws?.close();
  const exited = browser.exitCode === null ? new Promise(resolve => browser.once('exit',resolve)) : Promise.resolve();
  browser.kill();
  await exited;
  server?.close();
  await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100}).catch(() => {});
}
