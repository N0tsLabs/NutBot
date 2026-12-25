import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

function readAllFrontend(dir, out = []) {
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, name.name);
    if (name.isDirectory()) readAllFrontend(full, out);
    else if (/\.(js|vue)$/.test(name.name)) out.push([full, readFileSync(full, 'utf8')]);
  }
  return out;
}

test('前端所有数据请求均走同源 /api/*，且 GET 有超时兜底', () => {
  const apiJs = readFileSync(new URL('../frontend/src/services/api.js', import.meta.url), 'utf8');
  assert.match(apiJs, /timeoutMs\s*=\s*Number\(options\.timeoutMs\)\s*\|\|\s*\(method === 'GET' \? 8_000 : 30_000\)/);

  const files = readAllFrontend(new URL('../frontend/src', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1'));
  for (const [file, content] of files) {
    const remote = [...content.matchAll(/api\((['"`])(https?:\/\/[^'"`]+)\1/g)].map((m) => m[2]);
    assert.deepEqual(remote, [], `${file} 不应直接请求远端地址：${remote.join(', ')}`);
  }
});
