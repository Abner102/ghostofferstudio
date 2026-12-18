import { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { ErrorBox, Logo, Spinner } from '../components/ui';

export default function OAuthAuthorize() {
  const { user, loading } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const reference = new URLSearchParams(location.search).get('reference');
  const storageKey = 'ghost.oauth.' + reference;
  const resume = reference && sessionStorage.getItem(storageKey);
  const params = new URLSearchParams(resume || location.search);
  const [access, setAccess] = useState(null);
  const [revision, refresh] = useState(0);
  const permissions = {
    'agents:read': 'View agents, usage and task results',
    'agents:run': 'Activate, pause and run subscribed agents using your settings and business data',
    'agents:configure': 'Change agent setup answers',
    'subscriptions:read': 'View subscription details',
    'brain:read': 'Read shared conversations, memory and business document excerpts',
    'plugins:read': 'Read data from plugin accounts assigned to your agents',
    'brain:write': 'Add or delete business documents and memory',
  };
  const requested = (params.get('scope') || 'agents:read agents:run')
    .split(' ')
    .filter((k) => Object.hasOwn(permissions, k));
  const [scopes, select] = useState(requested.filter((k) => k !== 'brain:write' && k !== 'plugins:read'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!user) return;
    let stopped = false;
    async function load() {
      if (reference) {
        if (!resume)
          throw Error(
            'This payment return has no matching connection in this tab. Restart from your AI app. Verified purchases stay on your account.',
          );
        const result = await api(
          (reference.startsWith('GOSP-')
            ? '/member/studio/verify/'
            : reference.startsWith('GOSA-')
              ? '/payments/agent/verify/'
              : '/payments/verify/') + encodeURIComponent(reference),
        );
        if (!result.paid && result.status !== 'success')
          throw Error('Payment has not been confirmed yet. Check again before starting a new payment.');
        if (!stopped) {
          navigate('/oauth/authorize' + resume, { replace: true });
          sessionStorage.removeItem(storageKey);
        }
        return;
      }
      const q = new URLSearchParams(['client_id', 'resource', 'redirect_uri'].map((k) => [k, params.get(k)]));
      const info = await api('/oauth/access?' + q);
      if (!stopped) setAccess(info);
    }
    setError('');
    setAccess(null);
    load().catch((e) => {
      if (!stopped) setError(e.message);
    });
    return () => {
      stopped = true;
    };
  }, [user?.id, location.search, revision]);
  async function checkout(agent, plan) {
    setBusy(true);
    setError('');
    try {
      const result = await api(
        agent.kind === 'mcp'
          ? '/member/studio/checkout'
          : plan
            ? '/payments/initialize'
            : '/member/agents/' + agent.id + '/checkout',
        {
          method: 'POST',
          body:
            agent.kind === 'mcp'
              ? { code: agent.code, oauth: true }
              : plan
                ? { tier: agent.included_tier, oauth: true }
                : { period: agent.billing_period, oauth: true },
        },
      );
      if (result.authorizationUrl) {
        sessionStorage.setItem('ghost.oauth.' + result.reference, location.search);
        window.location.assign(result.authorizationUrl);
      } else refresh((n) => n + 1);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  if (loading) return <Spinner />;
  if (!user) return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  const provider = 'AI client';
  if (!access)
    return (
      <main className="mx-auto mt-12 max-w-md p-4">
        <Logo />
        {error ? (
          <ErrorBox error={error} onRetry={() => refresh((n) => n + 1)} />
        ) : (
          <p className="mt-6">Checking your account and agent access…</p>
        )}
      </main>
    );
  const clientName = access.client_name;
  const mcp = access.studio.passes.find((p) => (p.kind === 'mcp' || p.plan.options?.include_mcp) && p.active);
  const price = (amount, currency) =>
    new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount / 100);
  const approve = async (approved) => {
    setBusy(true);
    setError('');
    try {
      const r = await api('/oauth/authorize', {
        method: 'POST',
        body: {
          client_id: params.get('client_id'),
          redirect_uri: params.get('redirect_uri'),
          resource: params.get('resource'),
          code_challenge: params.get('code_challenge'),
          code_challenge_method: params.get('code_challenge_method'),
          scopes,
          state: params.get('state') || '',
          approved,
        },
      });
      window.location.assign(r.redirect);
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <section className="card w-full max-w-lg p-7">
        <Logo />
        <h1 className="mt-7 text-2xl font-bold text-slate-900">Connect {provider}</h1>
        <p className="mt-3 break-words text-sm">
          Authorize <strong>{clientName}</strong> to connect. Check the return address before continuing. App names are
          supplied by the client.
        </p>
        <p className="my-3 break-all rounded-lg bg-slate-100 p-3 text-xs">{params.get('redirect_uri')}</p>
        <section className="my-4 space-y-3 rounded-xl bg-blue-50 p-4 text-sm">
          <h2 className="font-bold">MCP subscription · {mcp?.plan.name || 'Required'}</h2>
          {!mcp && (
            <>
              <p>
                Choose a Ghost Offers MCP plan. Agent subscriptions and your external AI account are separate. Website
                tokens are unaffected.
              </p>
              {access.studio.plans
                .filter((p) => p.kind === 'mcp')
                .map((p) => (
                  <button
                    key={p.code}
                    className="btn btn-green btn-sm"
                    disabled={busy}
                    onClick={() => checkout(p, false)}
                  >
                    {p.name} · {price(p.total, p.options.currency || 'NGN')} / {p.days} days · {p.agent_limit} agents
                  </button>
                ))}
              {!access.studio.plans.some((p) => p.kind === 'mcp') && <p>MCP sales are currently closed.</p>}
            </>
          )}
          <h2 className="font-bold">AI access · {access.integration}</h2>
          {access.agents.map((a) => (
            <div key={a.agent_id} className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {a.name} · {a.execution_status.replace('_', ' ')}
              </span>
              {a.execution_status !== 'active' && (
                <button
                  className="btn btn-outline btn-sm"
                  disabled={busy}
                  onClick={async () => {
                    try {
                      await api('/member/agents/' + a.agent_id + '/activate', { method: 'POST', body: {} });
                      refresh((n) => n + 1);
                    } catch (e) {
                      setError(e.message);
                    }
                  }}
                >
                  Activate
                </button>
              )}
            </div>
          ))}
          {!access.agents.length && (
            <p>
              Choose an agent below. MCP requires a separate subscription. Paid tools stay locked until access is
              verified.
            </p>
          )}
          {access.catalog.length > 0 && (
            <details open={!access.agents.length}>
              <summary className="cursor-pointer font-semibold">Add an agent</summary>
              {access.catalog.map((a) => (
                <div key={a.id} className="mt-3 space-y-2">
                  <p>{a.name}</p>
                  {!a.plan_only && (
                    <button className="btn btn-green btn-sm" disabled={busy} onClick={() => checkout(a, false)}>
                      {Number(a.price_minor)
                        ? price(a.price_minor, a.currency) + ' · ' + a.billing_period.replace('_', ' ')
                        : 'Start free'}
                    </button>
                  )}
                  {a.included_tier && access.plans[a.included_tier] && (
                    <button className="btn btn-outline btn-sm" disabled={busy} onClick={() => checkout(a, true)}>
                      Join {a.included_tier.toUpperCase()} · {price(a.plan_price, a.plan_currency)}
                    </button>
                  )}
                  {a.plan_only && !access.plans[a.included_tier] && <p>Membership sales are closed.</p>}
                </div>
              ))}
            </details>
          )}
        </section>
        {requested.map((k) => (
          <label key={k} className="my-2 flex items-start gap-2 text-sm">
            <input
              className="mt-1"
              type="checkbox"
              checked={scopes.includes(k)}
              onChange={(e) => select(e.target.checked ? [...scopes, k] : scopes.filter((s) => s !== k))}
            />
            {permissions[k]}
          </label>
        ))}
        <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
          Signed in as <strong>{user.email}</strong>. You can revoke this connection from your account or Ghost Offers
          Studio settings.
        </p>
        <ErrorBox error={error} />
        <div className="mt-6 flex gap-3">
          <button
            className="btn btn-green flex-1"
            disabled={busy || !scopes.length || !mcp}
            onClick={() => approve(true)}
          >
            {busy ? <Spinner className="h-4 w-4" /> : 'Allow connection'}
          </button>
          <button className="btn btn-outline" disabled={busy} onClick={() => approve(false)}>
            Cancel
          </button>
        </div>
        <button className="mt-4 text-sm text-slate-500 underline" onClick={() => navigate('/dashboard/agents')}>
          Return to the AI marketplace
        </button>
      </section>
    </main>
  );
}
