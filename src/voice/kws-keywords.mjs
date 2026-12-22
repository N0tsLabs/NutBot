/**
 * 把用户在设置里配置的中文唤醒词编码成 sherpa-onnx 关键词模型能直接解码的拼音序列。
 *
 * 该模型（kws-zipformer-wenetspeech-3.3M）的词表是「声母 / 带调韵母」而不是汉字。
 * 例如「小坚果」→ x iǎo j iān g uǒ @小坚果。
 * 这里只负责编码；实际解码在 sherpa-listen.mjs 里，与整句识别并行进行。
 */
import { pinyin } from 'pinyin-pro';
import { FAST_WAKE_VARIANTS } from './wake-variants.mjs';

const HAN_RE = /[\u3400-\u9fff\uf900-\ufaff]/;

/** 读取 model tokens.txt：每行「token id」。 */
export function parseKwsTokens(text) {
  const tokens = new Set();
  for (const line of String(text || '').split(/\r?\n/)) {
    const value = line.trim();
    if (!value) continue;
    const token = value.split(/\s+/)[0];
    if (token && !token.startsWith('<')) tokens.add(token);
  }
  return tokens;
}

/** 与 VoiceService 保持一致：支持中英文逗号/分号分隔的多个别名。 */
export function splitWakeWords(raw) {
  const words = String(raw || '')
    .split(/[,;，；]/)
    .map((word) => word.trim())
    .filter(Boolean);
  return [...new Set(words)];
}

/**
 * 快通道热词 = 用户配置的词 + 安全的长近音别名。
 * 短词（两字）不扩近音，避免常驻监听时把普通词当成唤醒。
 */
export function fastWakeWordList(raw) {
  const words = [];
  for (const word of splitWakeWords(raw)) {
    if (!words.includes(word)) words.push(word);
    for (const variant of FAST_WAKE_VARIANTS[word] || []) {
      if (!words.includes(variant)) words.push(variant);
    }
  }
  return words;
}

/** 将一个带调拼音切成模型词表里的 token；无法完整编码时返回 null。 */
function encodeSyllable(syllable, tokens) {
  const chars = Array.from(String(syllable || '').trim());
  if (!chars.length) return null;
  // 声母最长两个字符（zh/ch/sh），其余韵母在词表里是整体。逐段最长匹配。
  for (let size = Math.min(3, chars.length); size >= 1; size -= 1) {
    const head = chars.slice(0, size).join('');
    if (!tokens.has(head)) continue;
    if (size === chars.length) return [head];
    const tail = encodeSyllable(chars.slice(size).join(''), tokens);
    if (tail) return [head, ...tail];
  }
  return null;
}

/**
 * @param {string} wakeWord 单个唤醒词，例如「小坚果」
 * @param {Set<string>} tokens 模型词表
 * @returns {{ word: string, line: string } | null}
 */
export function encodeKwsKeyword(wakeWord, tokens) {
  const word = String(wakeWord || '').trim();
  if (!word || !tokens?.size) return null;
  const han = Array.from(word).filter((char) => HAN_RE.test(char));
  if (!han.length) return null;
  let syllables = pinyin(word, { toneType: 'tone', type: 'array', v: 'unicode' });
  if (!Array.isArray(syllables) || syllables.length !== han.length) {
    syllables = han.map((char) => pinyin(char, { toneType: 'tone', type: 'array', v: 'unicode' })[0]);
  }
  const encoded = [];
  for (const syllable of syllables) {
    const parts = encodeSyllable(syllable, tokens);
    if (!parts) return null;
    encoded.push(...parts);
  }
  return { word, line: `${encoded.join(' ')} @${word}` };
}

/**
 * @param {string} raw 配置里的唤醒词串，逗号分隔
 * @param {string} tokensText 模型 tokens.txt 内容
 * @returns {{ content: string, words: string[], skipped: string[] }}
 */
export function buildKwsKeywordLines(raw, tokensText) {
  const tokens = parseKwsTokens(tokensText);
  const words = [];
  const lines = [];
  const skipped = [];
  for (const word of splitWakeWords(raw)) {
    const encoded = encodeKwsKeyword(word, tokens);
    if (!encoded) {
      skipped.push(word);
      continue;
    }
    words.push(encoded.word);
    lines.push(encoded.line);
  }
  return { content: lines.join('\n') + (lines.length ? '\n' : ''), words, skipped };
}
