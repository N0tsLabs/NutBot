/**
 * OpenCode Go 需要的请求头（x-opencode-session + 自己的 UA）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { chatCompletion, gatewayHeaders, isOpenCodeGateway } from '../src/harness/models.js';

test('识别 OpenCode 网关', () => {
  assert.equal(isOpenCodeGateway({ id: 'opencode-go' }, ''), true);
  assert.equal(isOpenCodeGateway({ id: 'x', api: 'https://opencode.ai/inference/go' }, ''), true);
  assert.equal(isOpenCodeGateway({ id: 'deepseek' }, 'https://api.deepseek.com'), false);
});

test('OpenCode 网关带头，其它网关不带', () => {
  const opencode = gatewayHeaders({ id: 'opencode-go' }, 'https://opencode.ai/inference/go', 'sess-123');
  assert.equal(opencode['x-opencode-session'], 'sess-123');
  assert.match(opencode['user-agent'], /n0tsbot/);

  const other = gatewayHeaders({ id: 'deepseek' }, 'https://api.deepseek.com', 'sess-123');
  assert.equal(other['x-opencode-session'], undefined);
  assert.match(other['user-agent'], /n0tsbot/);
});

test('chatCompletion 真的把 x-opencode-session 发出去', async () => {
  let received = null;
  const server = createServer((req, res) => {
    received = req.headers;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: 'ok' } }], usage: {} }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    await chatCompletion({
      provider: { id: 'opencode-go', name: 'OpenCode Go', api: `http://127.0.0.1:${port}/inference/go`, models: [] },
      apiKey: 'sk-test',
      model: 'test-model',
      messages: [{ role: 'user', content: 'hi' }],
      sessionId: 'sess-abc',
    });
    assert.equal(received['x-opencode-session'], 'sess-abc');
    assert.match(String(received['user-agent']), /n0tsbot/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
