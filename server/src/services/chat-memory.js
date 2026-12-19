// Learn only bounded first-person statements, never model or tool output.
const patterns = [
  ['company', /^(?:my|our) (?:business|company|brand)(?: name)? is (?:called |named )?(.+)$/i],
  ['description', /^(?:i run|we run|we operate) (.+)$/i],
  ['products', /^(?:we|i) (?:sell|offer|provide|make) (.+)$/i],
  ['audience', /^(?:our|my) (?:target )?(?:audience is|customers are) (.+)$/i],
  ['brand', /^(?:our|my) (?:brand )?(?:voice|tone) is (.+)$/i],
  ['goals', /^(?:our|my) (?:main )?goal is (.+)$/i],
  ['preferences', /^(?:i|we) prefer (.+)$/i],
  ['operations', /^(?:our|my) (?:workflow|process|procedure) is (.+)$/i],
  ['decisions', /^(?:we|i) (?:have )?decided (.+)$/i],
  ['instructions', /^remember(?: that| this)?[:,]? (.+)$/i],
];

export function chatFacts(message) {
  const facts = {};
  for (const line of message.split(/(?:[.!]\s+|\n+)/).slice(0, 12)) {
    const sentence = line.trim().replace(/[.!]$/, '');
    if (sentence.length > 350 || /\?|password|secret|passcode|api[ _-]?key|token|https?:|@/i.test(sentence)) continue;
    for (const [key, pattern] of patterns) {
      const match = sentence.match(pattern);
      if (match) {
        facts[key] = match[1].trim();
        break;
      }
    }
  }
  return facts;
}

export async function learnFromChat(db, user, agent, message) {
  const facts = chatFacts(message);
  if (!Object.keys(facts).length) return [];
  const { rows: [brain] } = await db.query(
    `SELECT b.profile FROM ai_brains b JOIN ai_agent_subscriptions s ON s.user_id=b.user_id
     WHERE b.user_id=$1 AND s.agent_id=$2 AND s.share_brain AND b.memory_enabled FOR UPDATE OF b`, [user, agent]);
  if (!brain) return [];
  // Explicit corrections in My Business take priority over automatic learning.
  for (const key of Object.keys(facts)) if (brain.profile[key]?.trim()) delete facts[key];
  const keys = Object.keys(facts);
  if (keys.length) await db.query(
    'UPDATE ai_brains SET profile=profile||$2::jsonb,updated_at=now() WHERE user_id=$1', [user, facts]);
  return keys;
}
