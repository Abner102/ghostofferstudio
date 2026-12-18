// Public, read-only release check. Never use a session token or contact the database.
import { execFileSync } from 'node:child_process';
const target = process.argv[2] || execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
if (!/^[a-f0-9]{40}$/i.test(target)) throw Error('Expected a full Git SHA.');
const site = 'https://ghostofferstudio.com';
const api = 'https://api.ghostofferstudio.com';
const check = async (url) => {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(20000),
    headers: { 'Cache-Control': 'no-cache', Origin: site },
  });
  if (!response.ok) throw Error(url + ' returned ' + response.status);
  return response;
};
const result = { target };
try {
  const page = await check(site + '/admin?release=' + target);
  const html = await page.text();
  result.frontend = html.match(/name="studio-revision" content="([a-f0-9]{40})"/i)?.[1] || 'unidentified';
  result.asset = html.match(/src="(\/assets\/index-[^"]+\.js)"/)?.[1];
  result.cache = page.headers.get('cache-control');
  if (result.asset) {
    const bundle = await (await check(site + result.asset)).text();
    result.modules = ['AdminModels', 'AdminMcpManagement', 'AdminCredits', 'PlatformKit', 'AdminFinance'].every(
      (name) => bundle.includes(name + '-'),
    );
  }
  const member = await (await check(site + '/dashboard/ai/workspace?release=' + target)).text();
  result.deepLink = member.includes(target);
  const health = await check(api + '/api/health');
  result.cors = health.headers.get('access-control-allow-origin') === site;
  const status = await health.json();
  result.backend = status.revision || 'unidentified';
  result.database = status.database;
  result.intelligenceChecksPassed = status.intelligenceChecksPassed ?? 0;
  const auth = await (await check(api + '/.well-known/oauth-authorization-server')).json();
  result.oauth =
    auth.issuer === api &&
    auth.authorization_endpoint === api + '/api/oauth/authorize' &&
    auth.token_endpoint === api + '/api/oauth/token';
  const guarded = await fetch(api + '/api/admin/platform/summary', { signal: AbortSignal.timeout(12000) });
  result.authGuard = guarded.status === 401;
  if (
    result.frontend !== target ||
    result.backend !== target ||
    result.database !== 'up' ||
    result.intelligenceChecksPassed !== 3 ||
    !result.oauth ||
    !result.cors ||
    !result.modules ||
    !result.deepLink ||
    !result.authGuard
  )
    process.exitCode = 1;
} catch (e) {
  result.error = e.message;
  process.exitCode = 1;
}
console.log(JSON.stringify(result));
