// Kullanım: node cdp.mjs <çıktı-klasörü> ./adimlar.mjs [url]
import { spawn } from 'child_process';
import { writeFileSync, mkdirSync } from 'fs';
import { resolve } from 'path';
import { pathToFileURL } from 'url';

const OUT = resolve(process.argv[2] ?? './.shots');
const STEPS = pathToFileURL(resolve(process.argv[3] ?? './adimlar.mjs')).href;
const base = process.argv[4] ?? 'http://localhost:5174/';
const URL = base.includes('?') ? base : base + '?serbest'; // ana menüyü atla
const PORT = 9333;
const BROWSER = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
mkdirSync(OUT, { recursive: true });

const br = spawn(BROWSER, ['--headless=new', `--remote-debugging-port=${PORT}`, '--window-size=1600,900',
  `--user-data-dir=${resolve(OUT, 'tarayici-profil')}`, '--no-first-run', '--enable-unsafe-swiftshader', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let list;
for (let i = 0; i < 40; i++) {
  try { list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); if (list.find(t => t.type === 'page')) break; } catch {}
  await sleep(250);
}
const page = list?.find(t => t.type === 'page');
if (!page) { console.error('Tarayıcıya bağlanamadı'); br.kill(); process.exit(1); }

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let id = 0; const pend = {}, logs = [];
ws.onmessage = m => { const d = JSON.parse(m.data);
  if (d.id && pend[d.id]) { pend[d.id](d); delete pend[d.id]; }
  else if (d.method === 'Runtime.consoleAPICalled') logs.push(d.params.type + ': ' + d.params.args.map(a => a.value ?? a.description).join(' '));
  else if (d.method === 'Runtime.exceptionThrown') logs.push('HATA: ' + (d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text)); };
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  return r.result?.result?.value ?? r.result?.exceptionDetails?.exception?.description; };
const shot = async name => { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.result.data, 'base64')); };
const key = async (code, key) => { await send('Input.dispatchKeyEvent', { type: 'keyDown', code, key }); await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key }); };
const mouse = (type, x, y, buttons = 1) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 });

try {
  await send('Runtime.enable'); await send('Page.enable');
  await send('Page.navigate', { url: URL });
  const steps = (await import(STEPS)).default;
  await steps({ ev, shot, key, mouse, sleep, send });
} finally {
  console.log(logs.filter(l => !/^(info|debug)/.test(l)).slice(0, 40).join('\n'));
  ws.close(); br.kill();
}
