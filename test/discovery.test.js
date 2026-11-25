import test from 'node:test';
import assert from 'node:assert/strict';
import { DiscoveryService } from '../src/harness/discovery.js';

function service(deviceId = 'dev_self') {
  return new DiscoveryService({
    settings: {
      harnessId: 'hs_self',
      device: { id: deviceId, name: '本机', platform: 'win32' },
      network: { port: 17890 },
      mode: 'peer',
    },
  });
}

function packet(overrides = {}) {
  return Buffer.from(
    JSON.stringify({
      v: 1,
      harnessId: 'hs_other',
      deviceId: 'dev_other',
      name: '工作站',
      platform: 'linux',
      port: 17890,
      endpoint: 'http://192.168.1.23:17890',
      mode: 'peer',
      version: '0.2.0',
      ts: Date.now(),
      ...overrides,
    }),
  );
}

test('收到公告后出现在附近设备列表', () => {
  const discovery = service();
  discovery.receive(packet(), { address: '192.168.1.23' });
  const peers = discovery.peers();
  assert.equal(peers.length, 1);
  assert.equal(peers[0].name, '工作站');
  assert.equal(peers[0].endpoint, 'http://192.168.1.23:17890');
  assert.equal(peers[0].harnessId, 'hs_other');
});

test('忽略自己的公告、坏包和错误版本', () => {
  const discovery = service('dev_self');
  discovery.receive(packet({ deviceId: 'dev_self' }), { address: '192.168.1.5' });
  discovery.receive(Buffer.from('not json'), { address: '192.168.1.5' });
  discovery.receive(packet({ v: 2 }), { address: '192.168.1.5' });
  discovery.receive(packet({ name: 123 }), { address: '192.168.1.5' });
  assert.equal(discovery.peers().length, 0);
});

test('客户端不作为可加入主机出现，同 Harness 设备也不出现', () => {
  const discovery = service();
  discovery.receive(packet({
    deviceId: 'dev_client',
    name: '客户端',
    mode: 'client',
    serverUrl: 'http://192.168.1.40:17890',
    serverName: '主服务器',
  }), { address: '192.168.1.30' });
  discovery.receive(packet({ deviceId: 'dev_same', name: '同一集群', harnessId: 'hs_self', mode: 'peer' }), { address: '192.168.1.31' });
  assert.equal(discovery.peers().length, 0);
});

test('局域网主机必须设置密码才会出现在附近设备', () => {
  const discovery = service();
  assert.equal(discovery.announcement().discoverable, false);
  discovery.settings.joinSalt = 'salt';
  discovery.settings.joinKey = 'key';
  assert.equal(discovery.announcement().discoverable, true);
});

test('同一台电脑上的 server + client 只显示 server', () => {
  const discovery = service();
  discovery.receive(packet({ deviceId: 'dev_srv', name: '服务器', mode: 'server', port: 17890 }), { address: '192.168.1.40' });
  discovery.receive(packet({
    deviceId: 'dev_cli',
    name: '服务器客户端',
    mode: 'client',
    port: 17891,
    serverUrl: 'http://192.168.1.40:17890',
  }), { address: '192.168.1.40' });
  const peers = discovery.peers();
  assert.equal(peers.length, 1);
  assert.equal(peers[0].name, '服务器');
});

test('没有 endpoint 时用来源地址拼出地址', () => {
  const discovery = service();
  discovery.receive(packet({ endpoint: '' }), { address: '10.0.0.8' });
  assert.equal(discovery.peers()[0].endpoint, 'http://10.0.0.8:17890');
});

test('超过 15 秒未更新会被清理', () => {
  const discovery = service();
  discovery.receive(packet(), { address: '192.168.1.23' });
  assert.equal(discovery.peers().length, 1);
  discovery.items.get('dev_other').lastSeen = Date.now() - 20_000;
  discovery.prune();
  assert.equal(discovery.peers().length, 0);
});

test('公告只包含可公开的元信息，不含密钥', () => {
  const discovery = service();
  const announcement = discovery.announcement();
  assert.equal(announcement.deviceId, 'dev_self');
  assert.equal(announcement.name, '本机');
  assert.ok(!('key' in announcement));
  assert.ok(!('serverToken' in announcement));
  assert.ok(!JSON.stringify(announcement).includes('uiToken'));
});
