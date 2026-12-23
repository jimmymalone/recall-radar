// Startup model resolution: GET /v1/models once, then pick a model for each role.

/**
 * Resolve one role against the catalogue.
 * @returns {{model:string, reason:string, available:boolean}}
 */
export function resolveRole(role, catalogue, env = process.env) {
  const listed = new Set(catalogue);
  const override = role.env && env[role.env];
  if (override) {
    if (listed.has(override)) return { model: override, reason: `env ${role.env}`, available: true };
  }
  for (const c of role.candidates || []) {
    if (listed.has(c)) return { model: c, reason: 'configured candidate', available: true };
  }
  if (role.prefer) {
    const hit = catalogue.find((m) => role.prefer.test(m));
    if (hit) return { model: hit, reason: `preferred pattern ${role.prefer}`, available: true };
  }
  if (role.match) {
    const hit = catalogue.find((m) => role.match.test(m));
    if (hit) return { model: hit, reason: `fallback pattern ${role.match}`, available: true };
  }
  const fallback = override || role.candidates?.[0];
  return { model: fallback, reason: 'NOT in catalogue — unverified', available: false };
}

export async function resolveModels(client, roles, { env = process.env, log = () => {} } = {}) {
  let catalogue = [];
  let catalogueError = null;
  try {
    catalogue = await client.listModels();
  } catch (e) {
    catalogueError = e.message;
    log(`[models] could not list models: ${e.message}`);
  }
  const resolved = {};
  for (const [name, role] of Object.entries(roles)) {
    resolved[name] = resolveRole(role, catalogue, env);
    if (role.env && env[role.env] && resolved[name].model !== env[role.env]) {
      log(`[models] ${role.env}=${env[role.env]} is not in the catalogue; using ${resolved[name].model}`);
    }
    log(`[models] ${name.padEnd(7)} -> ${resolved[name].model} (${resolved[name].reason})`);
  }
  return {
    resolved,
    catalogueSize: catalogue.length,
    catalogueError,
    nvidiaRerank: /nemotron|nvidia/i.test(resolved.rerank?.model || ''),
  };
}
