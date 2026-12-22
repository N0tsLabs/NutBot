import test from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';

test('ASR Worker 初始化失败时报告 asr-error 并自行退出，不留在后台堆积音频', { skip: process.platform !== 'win32', timeout: 15_000 }, async () => {
  const worker = new Worker(new URL('../src/voice/sherpa-asr-worker.mjs', import.meta.url), {
    workerData: { mode: 'wake', streamDir: 'Z:/n0ts-missing-stream', offlineDir: 'Z:/n0ts-missing-offline', vadModel: 'Z:/n0ts-missing-vad.onnx' },
    stdout: true,
    stderr: true,
  });
  let noise = '';
  worker.stdout?.on('data', (chunk) => { noise += String(chunk); });
  worker.stderr?.on('data', (chunk) => { noise += String(chunk); });
  const messages = [];
  worker.on('message', (message) => messages.push(message));
  const code = await new Promise((resolve, reject) => {
    const timer = setTimeout(async () => {
      await worker.terminate();
      reject(new Error(`worker 初始化失败后仍未退出：${noise.slice(-500)}`));
    }, 8000);
    worker.once('exit', (exitCode) => {
      clearTimeout(timer);
      resolve(exitCode);
    });
    worker.once('error', reject);
  });
  assert.equal(code, 0);
  assert.equal(messages.some((message) => message.type === 'asr-error'), true, '必须把失败原因作为 asr-error 上报');
  assert.equal(messages.some((message) => message.type === 'asr-ready'), false);
});
