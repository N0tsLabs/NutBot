/**
 * 公共 API。嵌入式用法：
 *   import { startHarness, HarnessCore } from 'n0tsbot';
 *   const app = await startHarness({ home: '/tmp/n0ts' });
 */
export { startHarness, HarnessCore } from './harness/server.js';
export { HarnessState } from './harness/state.js';
export { PeerManager } from './harness/peers.js';
export { TaskService } from './harness/tasks.js';
export { ScheduleRunner } from './harness/scheduler.js';
export { joinHarness, acceptPair, PairCodeStore } from './harness/pairing.js';
export { MemoryStore } from './memory/store.js';
export { MemoryService } from './memory/service.js';
export { BlobStore } from './memory/blobs.js';
export { createClock, compareHlc, encodeHlc, decodeHlc } from './core/hlc.js';
export { parseCron, nextRun, describeCron } from './core/cron.js';
export { compilePolicy, evaluatePolicy } from './core/policy.js';
export {
  VERSION,
  DEFAULT_PORT,
  n0tsPaths,
  resolveHomeDir,
  loadLocalSettings,
  saveLocalSettings,
  createLocalSettings,
  currentEpoch,
  keyForEpoch,
  primaryAddress,
} from './core/config.js';
export { ChatOutbox } from './harness/outbox.js';
export { JoinRequestStore } from './harness/join-request.js';
export { buildRekey, applyRekeyPackage, recoverKeyFrom } from './harness/rekey.js';
