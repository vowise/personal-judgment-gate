import fs from 'node:fs';
import path from 'node:path';

/**
 * Optional read-only sync adapter for Vowise users who distill their personal
 * principles from daily voice journals (requires user-authorized `judgment:read`
 * and `matter:read` OAuth/MCP scopes).
 *
 * Writes a sanitized local snapshot with a 15-minute TTL so hot-path evaluation
 * remains 100% offline, <10ms, and 0 LLM tokens.
 */
export async function syncVowiseSnapshot({
  endpoint = process.env.VOWISE_API_BASE || 'https://api.vowise.com',
  token = process.env.VOWISE_READONLY_TOKEN || '',
  outputPath,
  ttlSeconds = 900,
}) {
  if (!token) {
    throw new Error(
      'Missing VOWISE_READONLY_TOKEN. Authenticate with judgment:read + matter:read scope or use local principles.json.'
    );
  }
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
  const [judgmentsRes, mattersRes] = await Promise.all([
    fetch(`${endpoint.replace(/\/$/, '')}/v1/judgments?status=confirmed`, { headers }),
    fetch(`${endpoint.replace(/\/$/, '')}/v1/matters?status=active`, { headers }),
  ]);
  if (!judgmentsRes.ok || !mattersRes.ok) {
    throw new Error(`Vowise sync failed: judgments=${judgmentsRes.status}, matters=${mattersRes.status}`);
  }
  const judgments = await judgmentsRes.json();
  const matters = await mattersRes.json();

  const snapshot = {
    schema: 'personal-judgment-gate.snapshot.v1',
    source: 'vowise-readonly-sync',
    fetched_at: new Date().toISOString(),
    ttl_seconds: ttlSeconds,
    principles: Array.isArray(judgments.items) ? judgments.items : judgments,
    matters: Array.isArray(matters.items) ? matters.items : matters,
  };

  if (outputPath) {
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, JSON.stringify(snapshot, null, 2));
  }
  return snapshot;
}
