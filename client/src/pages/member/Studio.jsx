import Workforce from './Workforce';
import { useState, useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, CalendarClock, Cpu, PlugZap, Sparkles, Wallet } from 'lucide-react';
import { api } from '../../lib/api';
import { ErrorBox, PageLoader, useToast } from '../../components/ui';
import WorkspaceChat from './WorkspaceChat';

const base = '/member/studio',
  root = '/dashboard/ai/';
const btn = 'btn btn-sm btn-outline',
  primary = 'btn btn-sm btn-green';
const date = (v) => new Date(v).toLocaleDateString();
const money = (v, currency = 'NGN') =>
  new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(v / 100);
const num = (n) => Number(n || 0).toLocaleString();
const post = (path, body) => api(base + '/' + path, { method: 'POST', body });
const active = (data, kind) =>
  data.passes.find((p) => p.active && p.kind === kind) ||
  (kind === 'mcp' ? data.passes.find((p) => p.active && p.plan.options?.include_mcp) : undefined);

export function Summary({ data }) {
  const mcp = active(data, 'mcp'),
    workspace = active(data, 'workspace');
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {[
        [
          Wallet,
          'Workspace access',
          data.adminWorkspace ? 'Included' : num(data.balance),
          data.assigned
            ? data.assigned.label + ' · ' + (data.assigned.ready ? 'Ready' : 'Setup required')
            : data.adminWorkspace ? 'Published AI specialists' : workspace?.plan.name || 'See plans',
          'plans',
        ],
        [
          Cpu,
          'MCP access',
          mcp?.plan.name || 'Inactive',
          mcp ? num(mcp.requests) + ' / ' + num(mcp.plan.request_limit) + ' requests' : 'Choose a term',
          'plans',
        ],
        [PlugZap, 'Connected accounts', data.accounts.length, 'Manage plugins', 'plugins'],
      ].map(([Icon, label, value, detail, to]) => (
        <Link
          key={label}
          to={root + to}
          className="group flex min-w-0 items-start gap-3 rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-[0_2px_10px_-7px_rgba(15,23,42,.22)] transition hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-md"
        >
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-800"><Icon size={19} /></span>
          <div className="min-w-0 flex-1 break-words">
            <div className="text-xs font-medium text-slate-500">{label}</div>
            <div className="my-1 text-lg font-semibold tracking-tight text-slate-950">{value}</div>
            <div className="text-xs text-slate-500">{detail}</div>
          </div>
          <ArrowUpRight size={16} className="text-slate-400 transition group-hover:text-emerald-800" />
        </Link>
      ))}
    </div>
  );
}

function AdminTestPlan({ data, reload }) {
  const [adminData, setAdminData] = useState(null);
  const [planCode, setPlanCode] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const testPass = data.passes.find((p) => p.access_source === 'admin_test' && p.active);
  useEffect(() => {
    if (data.adminWorkspace) api('/admin/studio').then(setAdminData).catch((e) => toast(e.message, 'error'));
  }, [data.adminWorkspace]);
  const plans = (adminData?.plans || []).filter((p) => p.kind === 'workspace' && !p.archived);
  const selected = plans.find((p) => p.code === planCode) || plans.find((p) => p.agents?.length) || plans[0];
  async function run(path, body) {
    setBusy(true);
    try {
      await api('/admin/studio/' + path, { method: 'POST', body });
      toast(path.endsWith('/stop') ? 'Test plan ended' : 'Test plan started');
      await reload();
    } catch (e) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  }
  if (!data.adminWorkspace && !testPass) return null;
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-7" aria-labelledby="admin-plan-test-title">
      <div className="flex items-start gap-4">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-800"><Sparkles size={20} /></span>
        <div><p className="text-xs font-semibold uppercase tracking-[.14em] text-slate-500">Super Admin</p><h2 id="admin-plan-test-title" className="mt-1 text-xl font-semibold tracking-tight text-slate-950">Test a customer plan</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Try a plan’s agents, model tier, limits, and credits on your account. No payment or revenue is recorded. Model requests may still incur provider costs.</p></div>
      </div>
      {testPass ? <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-50 p-4">
        <div><p className="font-semibold text-slate-950">{testPass.plan.name} test is active</p><p className="mt-1 text-sm text-slate-600">Ends {new Date(testPass.ends).toLocaleString()} · {testPass.selected.map((id) => data.listings.find((a) => a.id === id)?.name).filter(Boolean).join(', ') || 'No plan agents selected'}</p></div>
        <button className="btn btn-outline" disabled={busy} onClick={() => run('test-subscription/stop', { id: testPass.id })}>{busy ? 'Saving…' : 'End test plan'}</button>
      </div> : <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="block w-full max-w-md text-sm font-medium text-slate-700">Plan<select className="input mt-2" value={selected?.code || ''} onChange={(e) => setPlanCode(e.target.value)} disabled={!adminData}>{plans.map((p) => <option key={p.code} value={p.code}>{p.name} · {p.agent_limit} slots{p.enabled ? '' : ' · sales disabled'}</option>)}</select></label>
        <button className="btn btn-green" disabled={busy || !selected?.agents?.length} onClick={() => run('test-subscription', { code: selected.code })}>{busy ? 'Starting…' : 'Start one-day plan test'}<ArrowRight size={16} /></button>
        {!selected?.agents?.length && <p className="text-xs text-slate-500">Assign published specialists to a plan in Subscription Management first.</p>}
      </div>}
      <p className="mt-3 flex items-center gap-2 text-xs text-slate-500"><CalendarClock size={14} /> Test plans last one day and can be ended early. Customer payment enforcement is unchanged.</p>
    </section>
  );
}
function Plans({ data, act, busy, verify, reload }) {
  const [annual, cycle] = useState(false);
  const catalog = data.superAdmin ? data.testPlans || data.plans : data.plans;
  const proOffer = catalog.find((p) => p.code === 'pro');
  const list = (id) => data.listings.find((x) => x.id === id);

  return (
    <>
      <div className="card space-y-4 p-5 sm:p-6">
        <div><h2 className="text-lg font-semibold text-slate-950">Your subscriptions</h2><p className="mt-1 text-sm text-slate-600">Plan status, available AI specialists, and renewal dates.</p></div>
        {data.passes.map((p) => (
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5" key={p.id}>
            <div className="flex flex-wrap items-center justify-between gap-3"><strong className="text-base text-slate-950">{p.plan.name}</strong><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${p.admin_access ? 'bg-slate-200 text-slate-700' : p.active ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900'}`}>{p.admin_access ? 'Super Admin access' : p.active ? 'Active' : p.grace_until ? 'Grace period' : 'Scheduled'}</span></div>
            {p.access_source === 'admin_test' && <p className="mt-2 text-sm font-medium text-amber-900">Simulated plan · no payment or revenue recorded</p>}
            {p.admin_access && <p className="mt-2 text-sm text-slate-600">Admin workspace access is included. Start a simulated plan below to check customer plan limits and entitlements.</p>}
            {!p.admin_access && <p className="mt-2 text-sm text-slate-600">{money(p.plan.price, p.plan.options?.currency)} · {p.plan.period || 'trial'} · {p.cancelled_at ? 'Cancellation scheduled' : 'Manual renewal'}</p>}
            {p.grace_until && <p className="mt-2 text-sm text-slate-600">Previous agents remain available until {date(p.grace_until)}</p>}
            {p.kind === 'workspace' && (
              p.admin_access ? <p className="mt-3 text-sm font-medium text-slate-700">{data.agents.length} published AI specialists available</p> : <div className="mt-3"><p className="text-sm font-medium text-slate-800">{p.selected.map((id) => list(id)?.name).filter(Boolean).join(', ') || 'No specialists assigned'} <span className="font-normal text-slate-500">· {Math.max(0, p.plan.agent_limit - p.selected.length)} slots open</span></p></div>
            )}
            {p.active && !p.cancelled_at && !p.admin_access && p.access_source !== 'admin_test' && (
              <button
                disabled={busy}
                className={btn}
                onClick={() =>
                  confirm('Cancel at the end of this term? Prepaid terms remain available.') &&
                  act('cancel', { id: p.id })
                }
              >
                Cancel at renewal
              </button>
            )}
            {!p.admin_access && <p className="mt-3 text-xs text-slate-500">
              {date(p.starts)} – {date(p.ends)} · {p.executions} of {num(p.plan.execution_limit)} tasks used{' '}
              {p.plan.options?.include_mcp && ' · ' + p.remote_executions + ' MCP executions'}
              {(p.kind === 'mcp' || p.plan.options?.include_mcp) &&
                ' · ' + p.requests + ' / ' + num(p.plan.request_limit) + ' requests'}
            </p>}
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <Link className={btn} to={root + 'connections'}>
            Connect to ChatGPT
          </Link>
          <Link to={root + 'usage'} className={btn}>
            Agent billing
          </Link>
        </div>
      </div>
      {(data.adminWorkspace || data.passes.some((p) => p.access_source === 'admin_test')) && <AdminTestPlan data={data} reload={reload} />}
      <form
        className="card space-y-2 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          act('request', { body: e.target.elements.body.value });
          e.target.reset();
        }}
      >
        <label>
          Subscription help
          <textarea className="input" name="body" required minLength={2} maxLength={1000} />
        </label>
        <button disabled={busy} className={btn}>
          Send request
        </button>
        {data.requests.map((r, i) => (
          <p key={i} className="break-words">
            {r.body} · {r.reply || r.status}
          </p>
        ))}
      </form>
      <div className="flex gap-2">
        <button className={annual ? btn : primary} onClick={() => cycle(false)}>
          Monthly / standard
        </button>
        <button className={annual ? primary : btn} onClick={() => cycle(true)}>
          Annual
        </button>
      </div>
      {['workspace', 'mcp', 'topup'].map((kind) => {
        const offers = (data.superAdmin && kind === 'workspace' ? catalog : data.plans).filter((p) => p.kind === kind && (!annual || kind === 'topup' || p.annual_total));
        return (
          <section key={kind} className="space-y-3">
            <h2 className="font-bold">
              {{ workspace: 'AI Workspace', mcp: 'Subscription MCP', topup: 'Token top-ups' }[kind]}
            </h2>
            {data.superAdmin && kind === 'workspace' && <p className="text-sm text-slate-600">Super Admin checkout uses a real Paystack payment. Pro is {money(proOffer?.total || 0, proOffer?.options.currency || 'NGN')} for this test; you can change its price later in <Link className="font-medium text-emerald-800 underline" to="/admin/studio">Subscription Management</Link>.</p>}
            {!offers.length ? (
              <p>Sales are currently closed.</p>
            ) : (
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {offers.map((p) => {
                  const activePass = active(data, kind),
                    current = activePass?.admin_access ? null : activePass,
                    switching = current && current.plan.code !== p.code;
                  const included = p.agents.slice(0, p.agent_limit),
                    year = annual && kind !== 'topup',
                    down = switching && p.agent_limit < current.plan.agent_limit;
                  const purchase = { code: p.code, period: year ? 'annual' : 'monthly' };
                  return (
                    <article key={p.code} className="card flex min-w-0 flex-col gap-3 break-words p-5">
                      <h3 className="font-semibold text-brand-blue">{p.name}</h3>
                      <strong className="text-xl">
                        {money(year ? p.annual_total : p.total, p.options.currency)}{' '}
                        {kind !== 'topup' && <small className="text-xs">/ {year ? 'year' : p.days + ' days'}</small>}
                      </strong>
                      <div className="flex-1 space-y-2 text-sm">
                        {kind !== 'mcp' ? (
                          <p>{num(p.tokens)} tokens</p>
                        ) : (
                          <p>
                            {p.agent_limit} agents · {num(p.request_limit)} requests · {p.rpm} per minute
                          </p>
                        )}
                        {kind !== 'topup' && (
                          <p>
                            {num(p.execution_limit)} executions · {p.plugin_limit} connected accounts
                          </p>
                        )}
                        {kind === 'workspace' && <p>{p.intelligence}</p>}
                        {kind === 'mcp' && <p>External reasoning and Studio workflows</p>}
                      </div>
                      <p>{p.options.features}</p>
                      {kind === 'workspace' && (
                        <>
                          <p>
                            {p.options.storage} MiB · {p.options.support} support ·{' '}
                            {p.options.include_mcp ? 'MCP included' : 'MCP sold separately'}
                          </p>
                          <p>All included specialists are ready automatically:</p>
                          {included.map((id) => (
                            <p key={id} className="text-sm">
                              <strong>{list(id)?.name}</strong>
                              <span className="block text-xs text-slate-500">{list(id)?.description}</span>
                            </p>
                          ))}
                          {data.superAdmin && !included.length && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Publish a specialist and assign it to this plan in <Link className="font-semibold underline" to="/admin/studio">Subscription Management</Link> before checkout.</p>}
                          {!data.superAdmin && !current && p.options.trial > 0 && (
                            <button
                              disabled={busy}
                              className={btn}
                              onClick={() => act('checkout', { ...purchase, trial: true })}
                            >
                              Try {p.options.trial} days · no token grant
                            </button>
                          )}
                        </>
                      )}
                      <button
                        className={primary}
                        disabled={busy || (kind === 'topup' && !active(data, 'workspace')) || (kind === 'workspace' && !p.agents.length)}
                        onClick={() => {
                          if (
                            switching &&
                            !confirm(
                              down
                                ? 'Schedule a downgrade at renewal? Previous agents have ' +
                                    (current.plan.options?.grace ?? 7) +
                                    ' grace days.'
                                : 'Replace this service immediately?',
                            )
                          )
                            return;
                          act('checkout', purchase);
                        }}
                      >
                        {kind === 'topup'
                          ? 'Buy tokens'
                          : switching
                            ? down
                              ? 'Schedule downgrade'
                              : 'Switch plan'
                            : kind === 'workspace' && !p.agents.length
                              ? 'AI team being prepared'
                              : current
                              ? 'Renew'
                              : 'Subscribe'}
                      </button>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
      <details className="card p-5"><summary className="cursor-pointer font-semibold">Payment history</summary>
      {!data.invoices.length && <p className="mt-3 text-sm text-slate-500">No service payments yet.</p>}
      {data.invoices.map((i) => (
        <div className="card flex flex-wrap items-center justify-between gap-2 p-4 text-sm" key={i.reference}>
          <div className="min-w-0 break-all">
            <strong>
              {i.name} · {money(i.amount, i.currency)}
            </strong>
            <p>
              {date(i.created_at)} · {i.reference}
            </p>
          </div>
          {i.status === 'pending' ? (
            <button className={btn} disabled={busy} onClick={() => verify(i.reference)}>
              Check payment
            </button>
          ) : (
            <span className="capitalize">{i.status}</span>
          )}
        </div>
      ))}
      </details>
      <details className="card p-4 text-sm">
        <summary className="cursor-pointer font-semibold">Credit history and agent usage</summary>
        {data.usage.map((x, i) => (
          <p key={i} className="mt-3 break-words">
            {data.agents.find((a) => a.agent_id === x.agent_id)?.name} · {x.source} · {x.runs} runs · {num(x.input)} in
            · {num(x.output)} out
          </p>
        ))}
        {data.ledger.map((x, i) => (
          <p className="mt-2 flex flex-wrap justify-between" key={i}>
            {date(x.valid_from)} · {x.reason}
            <strong>{num(x.amount)}</strong>
          </p>
        ))}
      </details>
    </>
  );
}
function Workflow({ agent }) {
  const [available, set] = useState([]),
    [inputs, enter] = useState({}),
    [result, show] = useState([]),
    [busy, lock] = useState(false);
  const toast = useToast();
  const tool = (name, body = {}) =>
    api('/member/brain/tools/' + name, { method: 'POST', body: { agent_id: agent.agent_id, ...body } });
  useEffect(() => {
    tool('list_connected_plugins')
      .then(set)
      .catch((e) => toast(e.message, 'error'));
  }, [agent.agent_id]);
  return (
    <section className="card space-y-3 p-5">
      <h3 className="font-semibold">Read from connected accounts</h3>
      {!available.length && (
        <Link className={btn} to={root + 'plugins'}>
          Manage plugin access
        </Link>
      )}
      {available.map((x) => (
        <div className="break-words" key={x.connection_id}>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={x.connection_id in inputs}
              onChange={(e) => {
                const next = { ...inputs };
                if (e.target.checked) next[x.connection_id] = '';
                else delete next[x.connection_id];
                enter(next);
              }}
            />
            <span className="min-w-0">
              {x.provider} · {x.label}
              <br />
              <small>{x.hint}</small>
            </span>
          </label>
          {x.connection_id in inputs && ['sheets', 'notion'].includes(x.provider) && (
            <input
              className="input"
              placeholder={x.hint}
              value={inputs[x.connection_id]}
              onChange={(e) => enter({ ...inputs, [x.connection_id]: e.target.value })}
            />
          )}
        </div>
      ))}
      {!!available.length && (
        <button
          className={btn}
          disabled={busy || !Object.keys(inputs).length || Object.keys(inputs).length > 6}
          onClick={async () => {
            lock(true);
            show([]);
            try {
              show(
                await tool('execute_plugin_action', {
                  steps: Object.entries(inputs).map(([connection_id, input]) => ({
                    connection_id,
                    input,
                    operation: available.find((x) => x.connection_id === connection_id).operation,
                  })),
                }),
              );
            } catch (e) {
              toast(e.message, 'error');
            } finally {
              lock(false);
            }
          }}
        >
          Run selected steps (up to 6)
        </button>
      )}
      {result.map((x) => (
        <article key={x.connection_id} className="space-y-2">
          <strong>{x.operation}</strong>
          <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-xl bg-slate-100 p-3 text-xs">
            {x.data}
          </pre>
        </article>
      ))}
    </section>
  );
}
function Workspace({ agent: a, data, act, busy }) {
  const [form, set] = useState(a);
  const details = form.interview;
  const name = a.name.toLowerCase();
  const extra = name.includes('outreach')
    ? 'Which locations, customer lists, mailboxes and outreach goals should I use?'
    : name.includes('support')
      ? 'Which cases require escalation?'
      : name.includes('sales')
        ? 'Which deals and customer objections should I focus on?'
        : name.includes('research')
          ? 'Which sources and research questions matter?'
          : name.includes('assistant')
            ? 'What are your routines and priorities?'
            : name.includes('marketing')
              ? 'What are your campaign goals and channels?'
              : 'What should ' + a.name + ' accomplish for you?';
  return (
    <div className="space-y-4">
      <details className="card p-5" open={!Object.values(a.interview).some(Boolean)}>
        <summary className="cursor-pointer font-semibold">Set up {a.name} · Intelligence and permissions</summary>
        <form
          className="mt-4 grid gap-3 text-sm md:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            act('settings', form);
          }}
        >
          {Object.entries({
            company: 'What is your business called?',
            industry: 'What industry are you in?',
            products: 'What do you sell or provide?',
            audience: 'Who are your ideal customers?',
            goal: extra,
            style: 'Which tone and working rules should I follow?',
          }).map(([k, label]) => (
            <label key={k}>
              {label}
              <textarea
                className="input mt-1"
                rows={2}
                maxLength={2000}
                value={details[k] || ''}
                onChange={(e) => set({ ...form, interview: { ...details, [k]: e.target.value } })}
              />
            </label>
          ))}
          <p>{data.assigned?.label || 'Choose a Workspace plan to use Ghost Intelligence.'}</p>
          <p className="text-xs text-slate-600 md:col-span-2">
            Third-party AI services process your requests, agent setup, and any authorised Business Brain context. Share
            only information you have permission to use. Never enter passwords or access tokens.
          </p>
          {['share_brain', 'mcp_enabled'].map((k) => (
            <label key={k}>
              <input type="checkbox" checked={form[k]} onChange={(e) => set({ ...form, [k]: e.target.checked })} />{' '}
              {k === 'share_brain' ? 'Use shared Business Brain in tasks' : 'Allow through MCP within plan limits'}
            </label>
          ))}
          <button className={primary} disabled={busy}>
            Confirm and save agent setup
          </button>
        </form>
      </details>
      {data.workforce.roster.find((r) => r.id === a.agent_id)?.enabled ? (
        <>{active(data, 'workspace') && <Workflow agent={a} />}</>
      ) : (
        <Link to={'/dashboard/agents?agent=' + a.agent_id} className={primary}>
          Finish required questions and activate
        </Link>
      )}
      <Link className={btn} to={root + 'brain'}>
        Business profile and documents
      </Link>
    </div>
  );
}
function Plugins({ data, act, busy }) {
  return (
    <div className="space-y-4">
      <p>
        Connect each account separately. Only agents you select can run the listed read actions. Connections count in
        the order added, up to each plan’s limit.
      </p>
      {!data.plugins.length && <div className="card p-5">No integrations have been enabled yet.</div>}
      <div className="grid items-start gap-4 xl:grid-cols-2">
        {data.plugins.map((p) => (
          <article key={p.provider} className="card min-w-0 space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <strong>{p.name}</strong>
              <button
                disabled={!p.enabled || !p.configured || busy}
                className={primary}
                onClick={() => act('connect', { provider: p.provider })}
              >
                {!p.configured ? 'Setup pending' : p.enabled ? 'Connect account' : 'Disabled'}
              </button>
            </div>
            <p className="text-sm text-slate-600">{p.hint}</p>
            {data.accounts
              .filter((c) => c.provider === p.provider)
              .map((c) => (
                <div key={c.id} className="space-y-3 rounded-xl bg-slate-50 p-4 text-sm">
                  <strong className="break-all">
                    {c.label} · {c.status}
                  </strong>
                  <p>Allow these agents</p>
                  {data.agents
                    .filter((a) => a.integrations.includes(p.provider))
                    .map((a) => (
                      <label key={a.agent_id} className="block break-words">
                        <input
                          type="checkbox"
                          disabled={busy || !p.enabled}
                          checked={c.agents.includes(a.agent_id)}
                          onChange={(e) =>
                            act('permissions', {
                              id: c.id,
                              agents: e.target.checked
                                ? [...c.agents, a.agent_id]
                                : c.agents.filter((k) => k !== a.agent_id),
                            })
                          }
                        />{' '}
                        {a.name}
                      </label>
                    ))}
                  {!data.agents.some((a) => a.integrations.includes(p.provider)) && <span>No eligible agents</span>}
                  <div className="flex flex-wrap gap-2">
                    <button
                      className={btn}
                      disabled={busy}
                      onClick={() => act('connect', { provider: p.provider, id: c.id })}
                    >
                      Reconnect
                    </button>
                    <button className={btn} disabled={busy} onClick={() => act('disconnect', { id: c.id })}>
                      Disconnect
                    </button>
                  </div>
                </div>
              ))}
          </article>
        ))}
      </div>
      {data.accounts
        .filter((c) => !data.plugins.some((p) => p.provider === c.provider))
        .map((c) => (
          <button key={c.id} className={btn} onClick={() => act('disconnect', { id: c.id })}>
            Disconnect {c.label} · disabled integration
          </button>
        ))}
    </div>
  );
}
export default function Studio({ section }) {
  const [params, setParams] = useSearchParams(),
    started = useRef(false);
  const [data, set] = useState(null),
    [busy, lock] = useState(false),
    [error, fail] = useState('');
  const toast = useToast();
  useEffect(() => {
    if (section !== 'workspace') return;
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [section]);
  async function load() {
    try {
      set(await api(base));
      fail('');
    } catch (e) {
      fail(e.message);
    }
  }
  async function verify(ref) {
    lock(true);
    try {
      const r = await api(base + '/verify/' + encodeURIComponent(ref));
      toast(r.paid ? 'Payment verified' : 'Payment ' + r.status);
      await load();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      lock(false);
    }
  }
  async function act(path, body) {
    lock(true);
    try {
      const r = await post(path, body);
      if (r.authorizationUrl || r.url) {
        window.location.assign(r.authorizationUrl || r.url);
        return;
      }
      if (path === 'decision' && body.action === 'email')
        toast(
          r.status === 'sent' ? 'Accepted for delivery' : 'Email ' + r.status,
          r.status === 'sent' ? 'success' : 'error',
        );
      else toast('Saved');
      await load();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      lock(false);
    }
  }
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const code = params.get('code'),
      state = params.get('state'),
      reference = params.get('reference');
    if (code || reference || params.has('error')) setParams({}, { replace: true });
    if (section === 'plugins' && code && state) act('callback', { code, state }).then(load);
    else if (section === 'plans' && reference) verify(reference).then(load);
    else {
      if (params.has('error')) toast('Connection cancelled or denied', 'error');
      load();
    }
  }, []);
  if (!data) return error ? <ErrorBox error={error} onRetry={load} /> : <PageLoader />;
  const roster = data.workforce.roster.filter((a) => a.enabled);
  const selected = roster.find((a) => a.id === params.get('agent')) || null;
  if (section === 'workspace' && data.superAdmin && !selected)
    return <AdminWorkspaceAssistant />;
  if (section === 'workspace')
    return (
      <WorkspaceChat
        key={selected?.id || 'workspace'}
        agent={selected}
        chooseAgent={(id) => setParams({ agent: id })}
        {...{ data, load }}
      />
    );
  return (
    <div className="space-y-6 pb-8 text-sm">
      {section === 'plans' && <header><p className="text-xs font-semibold uppercase tracking-[.16em] text-emerald-800">Account</p><h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">Plans &amp; usage</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Your subscription, AI team, and account usage in one place.</p></header>}
      <Summary data={data} />
      {section === 'plugins' && <Plugins {...{ data, act, busy }} />}
      {section === 'plans' && <Plans {...{ data, busy, act, verify, reload: load }} />}
      <details className="card p-4">
        <summary className="cursor-pointer font-semibold">Share feedback or a cancellation reason</summary>
        <form
          className="mt-3 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            act('feedback', Object.fromEntries(new FormData(e.target)));
            e.target.reset();
          }}
        >
          <select className="input" name="topic">
            {['feature', 'plugin', 'pricing', 'cancellation', 'other'].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <textarea className="input" name="detail" maxLength={1500} required placeholder="What should we improve?" />
          <button disabled={busy} className={btn}>
            Send feedback
          </button>
        </form>
      </details>
    </div>
  );
}

function AdminWorkspaceAssistant() {
  const [turns, setTurns] = useState([]);
  const [message, setMessage] = useState('');
  const [remaining, setRemaining] = useState(20);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function send(e) {
    e.preventDefault();
    const text = message.trim();
    if (!text || busy || remaining < 1) return;
    setMessage(''); setError(''); setBusy(true);
    const history = turns.slice(-10).map(({ role, content }) => ({ role, content }));
    try {
      const result = await api('/admin/studio/assistant', { method: 'POST', body: { message: text, history } });
      setTurns((items) => [...items, { role: 'user', content: text }, { role: 'assistant', content: result.reply }]);
      setRemaining(result.remaining_today);
    } catch (e2) { setMessage(text); setError(e2.message); }
    finally { setBusy(false); }
  }
  return <div className="mx-auto flex h-[calc(100dvh-9rem)] max-w-4xl flex-col gap-4 py-4">
    <header><p className="text-xs font-semibold uppercase tracking-[.15em] text-emerald-800">Super Admin · Included</p><h1 className="mt-1 text-2xl font-semibold text-slate-950">AI Workspace</h1><p className="mt-1 text-sm text-slate-600">Ask about Ghost Offers Studio, get help using the platform, or work through a task. No subscription required.</p></header>
    <section className="min-h-0 flex-1 space-y-4 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4" aria-live="polite">
      {!turns.length && <div className="mx-auto mt-10 max-w-xl text-center"><h2 className="text-lg font-semibold">What can I help you with?</h2><p className="mt-2 text-sm text-slate-600">Try “How do I add an agent to the Pro plan?” or “Help me plan a launch campaign.”</p></div>}
      {turns.map((turn, i) => <article key={i} className={`max-w-[90%] whitespace-pre-wrap rounded-2xl p-3 text-sm ${turn.role === 'user' ? 'ml-auto bg-emerald-50 text-slate-900' : 'bg-slate-100 text-slate-800'}`}><strong className="mb-1 block text-xs">{turn.role === 'user' ? 'You' : 'Admin Assistant'}</strong>{turn.content}</article>)}
      {busy && <p className="text-sm text-slate-500">Thinking…</p>}
    </section>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <form className="rounded-2xl border border-slate-200 bg-white p-3" onSubmit={send}>
      <textarea className="input min-h-20 resize-y" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={3000} placeholder="Ask a question or describe a task…" aria-label="Message the Admin Assistant" />
      <div className="mt-2 flex items-center justify-between gap-3"><span className="text-xs text-slate-500">{remaining} messages left today · Admin guidance only; it can’t change settings or perform actions.</span><button className="btn btn-green" disabled={busy || !message.trim() || remaining < 1}>{busy ? 'Sending…' : 'Send'}</button></div>
    </form>
  </div>;
}
