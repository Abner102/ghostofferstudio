const tiers = {
  basic: ['openrouter', 'qwen/qwen3-235b-a22b-2507', /^qwen\/qwen[a-z0-9._-]*$/, 'Standard'],
  pro: ['openrouter', 'deepseek/deepseek-v3.2', /^deepseek\/deepseek[a-z0-9._-]*$/, 'Advanced'],
  premium: ['anthropic', 'claude-sonnet-5-5', /^claude-(?:[0-9-]+-)?sonnet-[a-z0-9-]+$/, 'Elite'],
};
export function nativeAssignment(code, env = process.env) {
  const [provider, id, pattern] = tiers[code];
  const prefix = code.toUpperCase() + '_MODEL_';
  const selected = (env[prefix + 'PROVIDER'] || provider).trim().toLowerCase();
  const modelId = (env[prefix + 'ID'] || id).trim();
  if (provider !== selected || modelId.length > 200 || !pattern.test(modelId))
    throw Error('Invalid ' + prefix + 'PROVIDER or ' + prefix + 'ID');
  return { provider, modelId };
}

export function tierFor(plan) {
  if (plan?.kind !== 'workspace') return null;
  if (Object.hasOwn(tiers, plan.options?.intelligence)) return plan.options.intelligence;
  if (Object.hasOwn(tiers, plan.code)) return plan.code;
  // Older Workspace snapshots had one explicit premium entitlement.
  return plan.premium ? 'premium' : plan.code === 'professional' ? 'pro' : 'basic';
}
export function brand(code, labels = {}) {
  return code ? labels[code] || ({basic:'Narab 1',pro:'Narab 2',premium:'Narab 3'})[code] : null;
}
