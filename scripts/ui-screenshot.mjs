import { writeFileSync } from 'node:fs';
const list = await (await fetch('http://127.0.0.1:9487/json/list')).json();
const page = list.find((t) => t.type === 'page');
console.log('page', page?.url);
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const pending = new Map();
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
});
const send = (method, params = {}) => new Promise((resolve) => {
  const i = ++id; pending.set(i, resolve); ws.send(JSON.stringify({ id: i, method, params }));
});
const ev = async (x) => (await send('Runtime.evaluate', { expression: x, returnByValue: true })).result?.result?.value;
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 2, mobile: false });
await new Promise((r) => setTimeout(r, 2000));
await ev(`document.querySelector('#nav button[data-route="settings"]').click()`);
await new Promise((r) => setTimeout(r, 1500));
console.log('update:', await ev(`document.querySelector('#update-card')?.textContent?.replace(/\\s+/g,' ').slice(0,300) || 'none'`));
const shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: false });
writeFileSync('docs/screenshots/settings-update.png', Buffer.from(shot.result.data, 'base64'));
console.log('saved');
ws.close();
process.exit(0);
