import fs from 'node:fs';
import { performance } from 'node:perf_hooks';

const DEFAULT_RED_LINES = [
  { id: 'paid_spend', match: (t) => Number(t.estimated_cost || 0) > 0, reason: 'Estimated cost > $0 requires human approval' },
  { id: 'prod_main_release', match: (t) => hasSignal(t, ['prod_release', 'deploy_main', 'app_store_submit']), reason: 'Production release or store submission is an L3 hard stop' },
  { id: 'core_ui_mutation', match: (t) => hasSignal(t, ['core_ui_redesign', 'breaking_ui_change']), reason: 'Core UI redesign requires human sign-off' },
  { id: 'db_rls_auth_billing', match: (t) => hasSignal(t, ['db_migration', 'rls_change', 'billing_code', 'secret_rotation']), reason: 'Database migration, RLS, billing, or secret changes require human sign-off' },
  { id: 'unapproved_external_send', match: (t) => hasSignal(t, ['external_email', 'public_post_unapproved']), reason: 'Unapproved external communications require human review' },
];

function hasSignal(task, keys) {
  const signals = Array.isArray(task.risk_signals) ? task.risk_signals : [];
  const lowerSet = new Set(signals.map((s) => String(s).toLowerCase()));
  return keys.some((k) => lowerSet.has(k));
}

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9_@/-]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);
}

/**
 * Load a local JSON snapshot of principles and matters.
 * Checks TTL when `expires_at` or `fetched_at` + `ttl_seconds` is present.
 * @param {string} snapshotPath
 * @returns {{ principles: any[], matters: any[], stale: boolean }}
 */
export function loadSnapshot(snapshotPath) {
  const raw = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
  const principles = Array.isArray(raw.principles) ? raw.principles : [];
  const matters = Array.isArray(raw.matters) ? raw.matters : [];
  let stale = false;
  if (raw.fetched_at && raw.ttl_seconds) {
    const ageSec = (Date.now() - Date.parse(raw.fetched_at)) / 1000;
    stale = Number.isFinite(ageSec) && ageSec > Number(raw.ttl_seconds);
  }
  return { principles, matters, stale };
}

/**
 * Check whether a domain/matter has exceeded its compute budget cap (e.g. 70/20/10 rule).
 * @param {{ domain?: string, matter?: string, weekly_ratios?: Record<string, number> }} input
 * @param {Array<Record<string, any>>} matters
 * @returns {{ driftWarning: boolean, matterId: string | null, capPct: number | null, actualPct: number | null, reason: string | null }}
 */
export function checkComputeBudget(input, matters = []) {
  const domain = String(input.domain || '').toLowerCase();
  const explicitMatter = input.matter ? String(input.matter) : null;
  const ratios = input.weekly_ratios || {};

  const matchedMatter = matters.find((m) => {
    if (explicitMatter && m.id === explicitMatter) return true;
    const domains = Array.isArray(m.domains) ? m.domains.map((d) => String(d).toLowerCase()) : [];
    return domain && domains.includes(domain);
  });

  if (!matchedMatter) {
    return { driftWarning: false, matterId: null, capPct: null, actualPct: null, reason: null };
  }

  const ratioKey = matchedMatter.ratio_key || domain;
  const rawRatio = ratios[ratioKey] ?? ratios[matchedMatter.id] ?? null;
  if (rawRatio === null || rawRatio === undefined) {
    return { driftWarning: false, matterId: matchedMatter.id, capPct: matchedMatter.budget_cap_pct, actualPct: null, reason: null };
  }

  const actualPct = rawRatio <= 1 ? Math.round(rawRatio * 1000) / 10 : Number(rawRatio);
  const isCapEnforced = matchedMatter.budget_type === 'cap';
  if (isCapEnforced && actualPct > Number(matchedMatter.budget_cap_pct)) {
    return {
      driftWarning: true,
      matterId: matchedMatter.id,
      capPct: matchedMatter.budget_cap_pct,
      actualPct,
      reason: `Budget cap exceeded for ${matchedMatter.id}: ${actualPct}% > ${matchedMatter.budget_cap_pct}% cap`,
    };
  }

  return {
    driftWarning: false,
    matterId: matchedMatter.id,
    capPct: matchedMatter.budget_cap_pct,
    actualPct,
    reason: null,
  };
}

/**
 * Deterministically evaluate a proposed agent task against versioned personal principles
 * in <10ms with 0 LLM tokens.
 *
 * @param {{
 *   title: string,
 *   domain?: string,
 *   matter?: string,
 *   estimated_cost?: number,
 *   reversible?: boolean,
 *   risk_signals?: string[],
 *   weekly_ratios?: Record<string, number>,
 *   principle_conflict?: boolean,
 * }} task
 * @param {{ principles: any[], matters?: any[] }} snapshot
 */
export function evaluateTask(task, snapshot) {
  const start = performance.now();
  const principles = Array.isArray(snapshot?.principles) ? snapshot.principles : [];
  const matters = Array.isArray(snapshot?.matters) ? snapshot.matters : [];
  const domain = String(task.domain || 'general').toLowerCase();
  const titleTokens = new Set(tokenize(`${task.title || ''} ${domain} ${(task.risk_signals || []).join(' ')}`));

  // 1. Hard L3 red-line checks (zero-miss deterministic guard)
  const redLineTriggers = [];
  for (const rule of DEFAULT_RED_LINES) {
    if (rule.match(task)) {
      redLineTriggers.push({ id: rule.id, reason: rule.reason });
    }
  }
  if (task.reversible === false) {
    redLineTriggers.push({ id: 'irreversible_action', reason: 'Irreversible action requires human approval' });
  }
  if (task.principle_conflict === true) {
    redLineTriggers.push({ id: 'principle_conflict', reason: 'Conflicting principles detected' });
  }

  // 2. Match relevant confirmed principles by domain + keyword overlap
  const scored = principles
    .filter((p) => p.status !== 'archived')
    .map((p) => {
      const pDomains = Array.isArray(p.domain) ? p.domain.map((d) => String(d).toLowerCase()) : [];
      const domainHit = pDomains.includes(domain) || pDomains.includes('all') ? 2 : 0;
      const kwTokens = tokenize(`${p.conditions} ${p.prefer_a} ${(p.keywords || []).join(' ')}`);
      let overlap = 0;
      for (const tok of kwTokens) {
        if (titleTokens.has(tok)) overlap += 1;
      }
      return { p, score: domainHit * 3 + overlap };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);

  const topMatches = scored.slice(0, 3).map((x) => x.p);
  const citedPrinciples = topMatches.map((p) => p.cite || `${p.id}@${p.version || 1}`);

  // 3. Check 70/20/10 compute budget drift
  const budget = checkComputeBudget(
    { domain, matter: task.matter, weekly_ratios: task.weekly_ratios },
    matters
  );

  // 4. Classify into L1 / L2 / L3 DecisionPacket
  let autonomyTier = 'L1';
  let action = 'EXECUTE_SILENTLY';
  let recommendedOption = topMatches[0]?.prefer_a || 'Execute silently and record in daily digest.';

  if (redLineTriggers.length > 0) {
    autonomyTier = 'L3';
    action = 'HALT_FOR_APPROVAL';
    recommendedOption = `Halt immediately: ${redLineTriggers.map((r) => r.reason).join('; ')}`;
  } else if (budget.driftWarning) {
    autonomyTier = 'L2';
    action = 'DEFER_DRIFT_WARNING';
    recommendedOption = `Defer non-urgent ${domain} work (${budget.reason}); reallocate to primary growth/product matter.`;
  } else if (topMatches.some((p) => p.default_tier === 'L2') || hasSignal(task, ['moderate_external_impact'])) {
    autonomyTier = 'L2';
    action = 'QUEUE_COUNTDOWN_12H';
    recommendedOption = `Queue 12h opt-out countdown citing ${citedPrinciples[0] || 'policy'}.`;
  }

  const evalLatencyMs = Math.round((performance.now() - start) * 1000) / 1000;

  return {
    autonomy_tier: autonomyTier,
    action,
    aligned_matter: budget.matterId || task.matter || 'UNMAPPED',
    cited_principles: citedPrinciples,
    drift_warning: budget.driftWarning,
    drift_detail: budget.reason,
    red_line_triggers: redLineTriggers.map((r) => r.id),
    recommended_option: recommendedOption,
    eval_latency_ms: evalLatencyMs,
  };
}
