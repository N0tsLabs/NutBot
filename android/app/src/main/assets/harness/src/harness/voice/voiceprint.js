/**
 * 声纹（最小版本）：基于识别文本的「说话习惯」指纹。
 *
 * 说明与边界：
 *  - 真正的声纹（speaker verification）需要录音、声学模型和声纹 embedding；目前运行时没有这类模型。
 *  - 这里用「识别出的文字」做最小可用版本：把句子切成字符 trigram，统计常见口头词、
 *    句长和语气词，形成一个向量；同一说话人读同一句话或说同一类话，余弦相似度会明显更高。
 *  - 它只能作为「降低误唤醒 / 区分是不是本人」的辅助信号，**不是安全边界**；
 *    敏感操作仍然走审批。界面和文档里明确标注「文字声纹（非声学）」。
 */

export function voiceprintVector(text) {
  const value = String(text || '')
    .toLowerCase()
    .replace(/[\s，。！？、,.!?;；:："'“”‘’（）()【】[\]《》<>~～…-]/g, '');
  const vector = new Map();
  if (!value) return vector;
  // 字符 trigram（保留语序）
  for (let index = 0; index + 3 <= value.length; index += 1) {
    const gram = value.slice(index, index + 3);
    vector.set(gram, (vector.get(gram) || 0) + 1);
  }
  // 单字与双字也补一点，短句也能比较
  for (let index = 0; index + 1 < value.length; index += 1) {
    const gram = `#${value.slice(index, index + 2)}`;
    vector.set(gram, (vector.get(gram) || 0) + 0.5);
  }
  for (const char of value) {
    const gram = `@${char}`;
    vector.set(gram, (vector.get(gram) || 0) + 0.2);
  }
  return vector;
}

export function cosineSimilarity(a, b) {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const [key, value] of a) {
    normA += value * value;
    const other = b.get(key);
    if (other) dot += value * other;
  }
  for (const value of b.values()) normB += value * value;
  if (!normA || !normB) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function voiceprintCheck(text, config = {}) {
  const enabled = config.voiceprintEnabled === true && Boolean(config.voiceprintPrint);
  const threshold = Number(config.voiceprintThreshold) || 0.6;
  if (!enabled) return { enabled: false, checked: false, similarity: 0, threshold, passed: true, reason: 'voiceprint_disabled' };
  let stored;
  try {
    stored = new Map(Object.entries(JSON.parse(config.voiceprintPrint)));
  } catch {
    return { enabled: true, checked: false, similarity: 0, threshold, passed: true, reason: 'voiceprint_bad_data' };
  }
  const similarity = Number(cosineSimilarity(voiceprintVector(text), stored).toFixed(3));
  return {
    enabled: true,
    checked: true,
    similarity,
    threshold,
    passed: similarity >= threshold,
    reason: similarity >= threshold ? 'match' : 'low_similarity',
  };
}
