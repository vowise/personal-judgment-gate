#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateTask, loadSnapshot, checkComputeBudget } from '../src/index.mjs';
import { syncVowiseSnapshot } from '../src/adapters/vowise-mcp-sync.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const [cmd = 'help', ...rest] = argv;
  const flags = {};
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = rest[i + 1];
      if (!next || next.startsWith('--')) {
        flags[key] = true;
      } else {
        flags[key] = next;
        i++;
      }
    }
  }
  return { cmd, flags };
}

function loadDefaultSnapshot(customPath) {
  if (customPath && fs.existsSync(customPath)) return loadSnapshot(customPath);
  const dotDirPath = path.resolve(process.cwd(), '.judgment-gate', 'principles.snapshot.json');
  if (fs.existsSync(dotDirPath)) return loadSnapshot(dotDirPath);
  const localPath = path.resolve(process.cwd(), 'principles.snapshot.json');
  if (fs.existsSync(localPath)) return loadSnapshot(localPath);
  const principles = JSON.parse(fs.readFileSync(path.join(PKG_ROOT, 'examples/starter-principles.json'), 'utf8'));
  const matters = JSON.parse(fs.readFileSync(path.join(PKG_ROOT, 'examples/starter-matters.json'), 'utf8'));
  return { principles, matters, stale: false };
}

async function main() {
  const { cmd, flags } = parseArgs(process.argv.slice(2));

  if (cmd === 'demo') {
    const snapshot = loadDefaultSnapshot(flags.snapshot);
    const demoTasks = JSON.parse(fs.readFileSync(path.join(PKG_ROOT, 'examples/demo-tasks.json'), 'utf8'));
    console.log(`\n=== personal-judgment-gate demo (${snapshot.principles.length} principles, 0 LLM tokens) ===\n`);
    for (const task of demoTasks) {
      const packet = evaluateTask(task, snapshot);
      console.log(`[${packet.autonomy_tier}] ${packet.action} (${packet.eval_latency_ms}ms) -> ${task.title}`);
      console.log(`    matter=${packet.aligned_matter} | cited=${packet.cited_principles.join(', ') || 'none'}`);
      console.log(`    advice: ${packet.recommended_option}\n`);
    }
    return;
  }

  if (cmd === 'init') {
    const targetDir = path.resolve(process.cwd(), flags.dir || '.judgment-gate');
    fs.mkdirSync(targetDir, { recursive: true });
    const principles = JSON.parse(fs.readFileSync(path.join(PKG_ROOT, 'examples/starter-principles.json'), 'utf8'));
    const matters = JSON.parse(fs.readFileSync(path.join(PKG_ROOT, 'examples/starter-matters.json'), 'utf8'));
    const outFile = path.join(targetDir, 'principles.snapshot.json');
    fs.writeFileSync(
      outFile,
      JSON.stringify({ schema: 'personal-judgment-gate.snapshot.v1', fetched_at: new Date().toISOString(), ttl_seconds: 900, principles, matters }, null, 2)
    );
    console.log(`Initialized ${outFile} (${principles.length} starter principles, ${matters.length} matters).`);
    return;
  }

  if (cmd === 'evaluate') {
    const snapshot = loadDefaultSnapshot(flags.snapshot);
    const weeklyRatios = {};
    if (flags['weekly-infra-ratio'] !== undefined) {
      weeklyRatios.infra = Number(flags['weekly-infra-ratio']);
    }
    const task = {
      title: flags.title || 'Untitled agent task',
      domain: flags.domain || 'general',
      matter: flags.matter,
      estimated_cost: flags.cost !== undefined ? Number(flags.cost) : 0,
      reversible: flags.irreversible ? false : true,
      risk_signals: flags.signals ? String(flags.signals).split(',').map((s) => s.trim()) : [],
      weekly_ratios: weeklyRatios,
    };
    const packet = evaluateTask(task, snapshot);
    console.log(JSON.stringify(packet, null, 2));
    return;
  }

  if (cmd === 'check-budget') {
    const snapshot = loadDefaultSnapshot(flags.snapshot);
    const ratio = flags.ratio !== undefined ? Number(flags.ratio) : 0.14;
    const res = checkComputeBudget(
      { domain: flags.domain || 'infra', weekly_ratios: { [flags.domain || 'infra']: ratio } },
      snapshot.matters
    );
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === 'sync-vowise') {
    const out = flags.out || path.resolve(process.cwd(), '.judgment-gate/principles.snapshot.json');
    const snap = await syncVowiseSnapshot({ outputPath: out });
    console.log(`Synced ${snap.principles.length} principles and ${snap.matters.length} matters to ${out}`);
    return;
  }

  console.log(`Usage: personal-judgment-gate <demo|init|evaluate|check-budget|sync-vowise> [flags]`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
