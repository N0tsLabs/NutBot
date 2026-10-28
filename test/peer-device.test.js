import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createAssistantTools } from '../src/harness/assistant-tools.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });
const base = (port) => `http://127.0.0.1:${port}`;

test('局域网直连：配对后 device.* 工具经 /peer/rpc 在另一台设备执行', async (t) => {
  const homes = {
    a: mkdtempSync(join(tmpdir(), 'n0ts-peer-a-')),
    b: mkdtempSync(join(tmpdir(), 'n0ts-peer-b-')),
  };
  writeFileSync(join(homes.b, 'hello.txt'), 'from peer B');
  const instances = [];
  t.after(async () => {
    for (const instance of instances) await instance.close().catch(() => {});
    for (const home of Object.values(homes)) rmSync(home, { recursive: true, force: true });
  });

  const a = await startHarness({ home: homes.a, port: 0, host: '0.0.0.0', logger: silent, init: { name: '坚果', deviceName: '电脑A' } });
  const b = await startHarness({ home: homes.b, port: 0, host: '0.0.0.0', logger: silent });
  instances.push(a, b);

  const pair = await fetch(`${base(a.port)}/api/pair/start`, {
    method: 'POST',
    headers: { authorization: `Bearer ${a.core.settings.uiToken}`, 'content-type': 'application/json' },
    body: '{}',
  }).then((response) => response.json());
  assert.equal(pair.ok, true);

  const joined = await fetch(`${base(b.port)}/api/pair/join`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ endpoint: pair.endpoint, code: pair.code, deviceName: '电脑B' }),
  }).then((response) => response.json());
  assert.equal(joined.ok, true, JSON.stringify(joined));

  let online = false;
  for (let i = 0; i < 50; i += 1) {
    const cluster = await a.core.cluster();
    online = (cluster.devices || []).some((device) => device.name === '电脑B' && device.online);
    if (online) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(online, true, '电脑B 应该出现在集群里');

  const tools = createAssistantTools({ core: a.core });
  const listing = await tools.list_dir.run({ device: '电脑B', path: homes.b });
  assert.ok(listing.entries.some((entry) => entry.name === 'hello.txt'));

  const read = await tools.read_file.run({ device: '电脑B', path: join(homes.b, 'hello.txt') });
  assert.equal(read.text, 'from peer B');
});
