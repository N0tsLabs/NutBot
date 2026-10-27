/**
 * 从 models.dev 生成内置供应商目录（构建期脚本）。
 *
 *   node scripts/build-catalog.mjs [本地 api.json 路径]
 *
 * 产物 src/harness/catalog.json 随应用分发，保证离线首次打开也能选供应商；
 * 运行时会尝试刷新并缓存到 data/catalog.json。
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const outFile = join(root, 'src', 'harness', 'catalog.json');

async function loadSource() {
  const local = process.argv[2];
  if (local) return JSON.parse(readFileSync(local, 'utf8'));
  const response = await fetch('https://models.dev/api.json', { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(`models.dev 返回 ${response.status}`);
  return response.json();
}

function trimProvider(provider) {
  const models = Object.values(provider.models || {})
    .map((model) => ({
      id: model.id,
      name: model.name || model.id,
      reasoning: Boolean(model.reasoning),
      toolCall: Boolean(model.tool_call),
      attachment: Boolean(model.attachment),
      context: model.limit?.context || 0,
      output: model.limit?.output || 0,
      costIn: model.cost?.input ?? null,
      costOut: model.cost?.output ?? null,
      releaseDate: model.release_date || '',
    }))
    .sort((a, b) => String(b.releaseDate).localeCompare(String(a.releaseDate)));

  return {
    id: provider.id,
    name: provider.name || provider.id,
    api: provider.api || '',
    env: provider.env || [],
    npm: provider.npm || '',
    doc: provider.doc || '',
    models,
  };
}

const raw = await loadSource();
const list = Array.isArray(raw) ? raw : Object.values(raw);
const providers = list
  .map(trimProvider)
  .filter((provider) => provider.id && provider.models.length)
  .sort((a, b) => a.name.localeCompare(b.name));

const output = {
  source: 'https://models.dev/api.json',
  updatedAt: new Date().toISOString(),
  providers,
};

mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, `${JSON.stringify(output)}\n`, 'utf8');
console.log(`wrote ${outFile}: ${providers.length} providers, ${providers.reduce((sum, p) => sum + p.models.length, 0)} models`);
