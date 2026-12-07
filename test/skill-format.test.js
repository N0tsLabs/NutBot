import test from 'node:test';
import assert from 'node:assert/strict';
import { splitSkillMarkdown } from '../src/harness/api.js';

test('SKILL.md：解析 YAML frontmatter 和 Markdown 正文', () => {
  const source = [
    '---',
    'name: pdf-tools',
    'description: "处理 PDF 文件"',
    'license: MIT',
    'allowed-tools: ["read_file", "write_file"]',
    'metadata: {"author":"n0ts"}',
    '---',
    '',
    '# PDF Tools',
    '',
    '把 PDF 转成文本。',
  ].join('\n');
  const parsed = splitSkillMarkdown(source);
  assert.equal(parsed.hasFrontmatter, true);
  assert.equal(parsed.meta.name, 'pdf-tools');
  assert.equal(parsed.meta.description, '处理 PDF 文件');
  assert.deepEqual(parsed.meta['allowed-tools'], ['read_file', 'write_file']);
  assert.equal(parsed.meta.metadata.author, 'n0ts');
  assert.match(parsed.body, /# PDF Tools/);
});

test('SKILL.md：没有 frontmatter 时保留正文', () => {
  const parsed = splitSkillMarkdown('# 纯文本技能\n\n做点什么。');
  assert.equal(parsed.hasFrontmatter, false);
  assert.match(parsed.body, /纯文本技能/);
});
