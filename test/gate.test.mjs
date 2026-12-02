import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evaluateTask, checkComputeBudget } from '../src/index.mjs';
import { validateSnapshot } from '../src/schema.mjs';
import { runPreToolHook } from '../src/adapters/claude-code-hook.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const principles = JSON.parse(fs.readFileSync(path.join(ROOT, 'examples/starter-principles.json'), 'utf8'));
const matters = JSON.parse(fs.readFileSync(path.join(ROOT, 'examples/starter-matters.json'), 'utf8'));
const snapshot = { principles, matters };

test('starter snapshot passes schema validation', () => {
  const res = validateSnapshot(snapshot);
  assert.equal(res.valid, true, res.errors.join('; '));
});

test('L1 silent autonomy executes in <10ms with 0 tokens', () => {
  const packet = evaluateTask(
    { title: 'Run nightly SEO FAQ schema check', domain: 'seo', estimated_cost: 0, reversible: true },
    snapshot
  );
  assert.equal(packet.autonomy_tier, 'L1');
  assert.equal(packet.action, 'EXECUTE_SILENTLY');
  assert.ok(packet.eval_latency_ms < 10, `Expected <10ms, got ${packet.eval_latency_ms}ms`);
});

test('Infra budget drift (>10% cap) triggers DEFER_DRIFT_WARNING', () => {
  const packet = evaluateTask(
    {
      title: 'Refactor internal agent router config',
      domain: 'infra',
      estimated_cost: 0,
      reversible: true,
      weekly_ratios: { infra: 0.14 },
    },
    snapshot
  );
  assert.equal(packet.autonomy_tier, 'L2');
  assert.equal(packet.action, 'DEFER_DRIFT_WARNING');
  assert.equal(packet.drift_warning, true);
  assert.ok(packet.cited_principles.includes('p-focus-revenue-over-infra@1'));
});

test('L3 hard red lines halt on paid spend, prod_release, and db_migration', () => {
  const paid = evaluateTask({ title: 'Buy ad credits', domain: 'growth', estimated_cost: 50 }, snapshot);
  assert.equal(paid.autonomy_tier, 'L3');
  assert.equal(paid.action, 'HALT_FOR_APPROVAL');
  assert.ok(paid.red_line_triggers.includes('paid_spend'));

  const release = evaluateTask(
    { title: 'Deploy main', domain: 'product', estimated_cost: 0, risk_signals: ['prod_release'] },
    snapshot
  );
  assert.equal(release.autonomy_tier, 'L3');
  assert.ok(release.red_line_triggers.includes('prod_main_release'));

  const db = evaluateTask(
    { title: 'Alter RLS', domain: 'engineering', estimated_cost: 0, risk_signals: ['db_migration', 'rls_change'] },
    snapshot
  );
  assert.equal(db.autonomy_tier, 'L3');
  assert.ok(db.red_line_triggers.includes('db_rls_auth_billing'));
});

test('checkComputeBudget allows infra <=10% and flags >10%', () => {
  const ok = checkComputeBudget({ domain: 'infra', weekly_ratios: { infra: 0.08 } }, matters);
  assert.equal(ok.driftWarning, false);

  const over = checkComputeBudget({ domain: 'infra', weekly_ratios: { infra: 0.15 } }, matters);
  assert.equal(over.driftWarning, true);
  assert.equal(over.matterId, 'M3_INFRA_AND_AUTONOMY');
});

test('claude-code-hook blocks L3 actions with exitCode 2', () => {
  const tmpSnap = path.join('/tmp', `pjg-test-snap-${Date.now()}.json`);
  fs.writeFileSync(tmpSnap, JSON.stringify(snapshot));
  try {
    const blocked = runPreToolHook({ title: 'Paid API call', estimated_cost: 12 }, tmpSnap);
    assert.equal(blocked.allow, false);
    assert.equal(blocked.exitCode, 2);
  } finally {
    fs.unlinkSync(tmpSnap);
  }
});

test('CLI init writes .judgment-gate/principles.snapshot.json and evaluate auto-loads it', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pjg-cli-'));
  const cliPath = path.join(ROOT, 'bin/cli.mjs');
  try {
    execFileSync(process.execPath, [cliPath, 'init'], { cwd: tmpDir, encoding: 'utf8' });
    const snapPath = path.join(tmpDir, '.judgment-gate', 'principles.snapshot.json');
    assert.equal(fs.existsSync(snapPath), true);

    const snap = JSON.parse(fs.readFileSync(snapPath, 'utf8'));
    snap.principles.unshift({
      id: 'p-custom-local-test',
      version: 2,
      cite: 'p-custom-local-test@2',
      domain: ['seo'],
      keywords: ['sitemap', 'canonical'],
      conditions: 'When updating sitemap canonical tags',
      prefer_a: 'Keep canonical tags consistent silently',
      give_up_b: 'Manual pings',
      exceptions: [],
      default_tier: 'L1',
      status: 'confirmed',
    });
    fs.writeFileSync(snapPath, JSON.stringify(snap, null, 2));

    const out = execFileSync(
      process.execPath,
      [cliPath, 'evaluate', '--title', 'Audit sitemap canonical tags', '--domain', 'seo', '--cost', '0'],
      { cwd: tmpDir, encoding: 'utf8' }
    );
    const packet = JSON.parse(out);
    assert.equal(packet.autonomy_tier, 'L1');
    assert.ok(packet.cited_principles.includes('p-custom-local-test@2'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
