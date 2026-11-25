/**
 * Schema validators for Principle (id@v), Matter, and DecisionPacket.
 * Zero external dependencies.
 */

export const VALID_TIERS = new Set(['L1', 'L2', 'L3']);
export const VALID_ACTIONS = new Set([
  'EXECUTE_SILENTLY',
  'QUEUE_COUNTDOWN_12H',
  'HALT_FOR_APPROVAL',
  'DEFER_DRIFT_WARNING',
]);

/**
 * Validate a single versioned principle object.
 * @param {Record<string, unknown>} p
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validatePrinciple(p) {
  const errors = [];
  if (!p || typeof p !== 'object') {
    return { valid: false, errors: ['Principle must be an object'] };
  }
  if (typeof p.id !== 'string' || !p.id.trim()) errors.push('Missing string id');
  if (typeof p.version !== 'number' || p.version < 1) errors.push('Missing positive numeric version');
  if (!Array.isArray(p.domain) || p.domain.length === 0) errors.push('domain must be a non-empty array');
  if (typeof p.conditions !== 'string' || !p.conditions.trim()) errors.push('Missing conditions');
  if (typeof p.prefer_a !== 'string' || !p.prefer_a.trim()) errors.push('Missing prefer_a');
  if (typeof p.give_up_b !== 'string' || !p.give_up_b.trim()) errors.push('Missing give_up_b');
  if (p.default_tier && !VALID_TIERS.has(p.default_tier)) {
    errors.push(`Invalid default_tier: ${String(p.default_tier)}`);
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Validate a Matter budget definition.
 * @param {Record<string, unknown>} m
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateMatter(m) {
  const errors = [];
  if (!m || typeof m !== 'object') {
    return { valid: false, errors: ['Matter must be an object'] };
  }
  if (typeof m.id !== 'string' || !m.id.trim()) errors.push('Missing string id');
  if (typeof m.name !== 'string' || !m.name.trim()) errors.push('Missing string name');
  if (typeof m.budget_cap_pct !== 'number' || m.budget_cap_pct <= 0 || m.budget_cap_pct > 100) {
    errors.push('budget_cap_pct must be between 1 and 100');
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Validate a snapshot bundle containing principles and matters.
 * @param {Record<string, unknown>} snapshot
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateSnapshot(snapshot) {
  const errors = [];
  if (!snapshot || typeof snapshot !== 'object') {
    return { valid: false, errors: ['Snapshot must be an object'] };
  }
  const principles = Array.isArray(snapshot.principles) ? snapshot.principles : [];
  const matters = Array.isArray(snapshot.matters) ? snapshot.matters : [];

  if (principles.length === 0) errors.push('Snapshot must contain at least one principle');
  principles.forEach((p, idx) => {
    const res = validatePrinciple(p);
    if (!res.valid) errors.push(`principles[${idx}]: ${res.errors.join(', ')}`);
  });
  matters.forEach((m, idx) => {
    const res = validateMatter(m);
    if (!res.valid) errors.push(`matters[${idx}]: ${res.errors.join(', ')}`);
  });
  return { valid: errors.length === 0, errors };
}
