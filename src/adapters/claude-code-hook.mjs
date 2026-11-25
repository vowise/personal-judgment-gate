import { evaluateTask, loadSnapshot } from '../index.mjs';

/**
 * Lightweight PreToolUse / Task hook adapter for Claude Code or custom agent loops.
 * Reads a task payload, evaluates it against local principles in <10ms, and returns
 * exitCode 0 (allow) or 2 (block/halt on L3 or drift).
 *
 * @param {Record<string, any>} taskPayload
 * @param {string} snapshotPath
 */
export function runPreToolHook(taskPayload, snapshotPath) {
  const snapshot = loadSnapshot(snapshotPath);
  const packet = evaluateTask(taskPayload, snapshot);
  const shouldBlock = packet.autonomy_tier === 'L3' || packet.action === 'DEFER_DRIFT_WARNING';
  return {
    allow: !shouldBlock,
    exitCode: shouldBlock ? 2 : 0,
    packet,
  };
}
