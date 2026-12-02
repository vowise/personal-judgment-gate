# personal-judgment-gate

> A `<10ms`, 0-token deterministic policy & tradeoff gate for AI agents (Claude Code, Codex, MCP, custom fleets), powered by versioned personal principles (`id@v`).

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node >= 20](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](https://nodejs.org/)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-success.svg)](#)

![personal-judgment-gate Architecture](./docs/architecture.png)

## Why This Exists

When you run autonomous AI agents across engineering, ops, and growth, natural-language rules in `AGENTS.md` / `CLAUDE.md` rot fast:
- Markdown rule files balloon into megabytes of contradictory "IRON RULES".
- Context dilution causes agents to ignore edge cases or ping humans at 2 AM for routine checks.
- **70% of agent compute silently drifts into "infrastructure self-optimization"** instead of shipping user-facing value.

Prompts tell agents *how* to format code. They don't tell agents **what you are willing to trade off when priorities collide**.

`personal-judgment-gate` replaces prompt band-aids with:
1. **Versioned Tradeoff Principles (`id@v`)** (`prefer_a` vs. `give_up_b` under `conditions`, with explicit `exceptions[]`).
2. **A `<10ms`, 0-Token Deterministic Gate** that classifies every proposed action into **L1 (Silent Autonomy)**, **L2 (Opt-Out Countdown / Drift Warning)**, or **L3 (Hard Red-Line Stop)**.
3. **70/20/10 Compute Budget Drift Detection** to block infra procrastination automatically.

---

## 5-Minute Quickstart

Requires **Node.js >= 20** (0 external runtime dependencies).

```bash
# 1. Clone and run the built-in 6-scenario demo (~2ms, 0 LLM tokens)
git clone https://github.com/jasoncym/personal-judgment-gate.git
cd personal-judgment-gate
npm run demo

# 2. Initialize a local .judgment-gate/principles.snapshot.json
node ./bin/cli.mjs init

# 3. Evaluate any proposed agent task (auto-loads .judgment-gate/principles.snapshot.json)
node ./bin/cli.mjs evaluate \
  --title "Refactor internal agent router config" \
  --domain "infra" \
  --cost 0 \
  --weekly-infra-ratio 0.14
```

Want a global `personal-judgment-gate` command in your shell?
```bash
npm link
# Now you can run: personal-judgment-gate demo
```

Example output:
```json
{
  "autonomy_tier": "L2",
  "action": "DEFER_DRIFT_WARNING",
  "aligned_matter": "M3_INFRA_AND_AUTONOMY",
  "cited_principles": ["p-focus-revenue-over-infra@1"],
  "drift_warning": true,
  "drift_detail": "Budget cap exceeded for M3_INFRA_AND_AUTONOMY: 14% > 10% cap",
  "red_line_triggers": [],
  "recommended_option": "Defer non-urgent infra work (Budget cap exceeded for M3_INFRA_AND_AUTONOMY: 14% > 10% cap); reallocate to primary growth/product matter.",
  "eval_latency_ms": 0.42
}
```

### Use as a Claude Code / Agent PreToolUse Guard

```js
import { runPreToolHook } from './src/adapters/claude-code-hook.mjs';

const result = runPreToolHook(
  { title: 'Deploy main', domain: 'product', estimated_cost: 0, risk_signals: ['prod_release'] },
  '.judgment-gate/principles.snapshot.json'
);

if (!result.allow) {
  console.error(result.packet.recommended_option);
  process.exit(result.exitCode); // exitCode 2 halts L3 or infra drift
}
```

---

## How It Works

```text
Proposed Agent Task { title, domain, estimated_cost, risk_signals, weekly_ratios }
        │
        ▼  (<10ms, 0 LLM tokens)
┌────────────────────────────────────────────────────────┐
│ 1. L3 Hard Red-Line Check (cost > $0, prod release,    │
│    DB migration/RLS, core UI, irreversible actions)    │
│ 2. Principle Matcher (id@v tradeoffs + exceptions)     │
│ 3. 70/20/10 Matter Budget Drift Check                  │
└────────────────────────────────────────────────────────┘
        │
        ├──▶ L1: EXECUTE_SILENTLY     (reversible, $0, aligned)
        ├──▶ L2: QUEUE_COUNTDOWN_12H  (moderate external impact)
        ├──▶ L2: DEFER_DRIFT_WARNING  (infra >10% weekly cap)
        └──▶ L3: HALT_FOR_APPROVAL    (1-click human sign-off)
```

---

## How to Populate Your Principles Without Hand-Writing JSON

- **Option A (Local JSON)**: Edit `.judgment-gate/principles.snapshot.json` directly using the starter templates in `examples/`.
- **Option B (Voice-to-Principles via Vowise)**:
  1. Try the no-login 60s [Decision X-Ray](https://www.vowise.com/tools/decision-xray/) or record daily walking voice notes in [Vowise](https://www.vowise.com) (cross-platform voice journal & personal context OS).
  2. Swipe to confirm extracted personal tradeoffs (`Sounds like me` / `Refine`).
  3. Sync a read-only local snapshot (`judgment:read`, `matter:read` scopes, 15-min TTL):
     ```bash
     VOWISE_READONLY_TOKEN=... node ./bin/cli.mjs sync-vowise
     ```

---

## Run Tests

```bash
npm test
```

## License

[MIT](./LICENSE)
