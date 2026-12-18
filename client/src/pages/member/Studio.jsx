import { useState, useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Bot, Cpu, PlugZap, Wallet, ArrowUpRight } from 'lucide-react';
import { api } from '../../lib/api';
import { ErrorBox, PageLoader, useToast } from '../../components/ui';
import { Thread } from './BusinessBrain';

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
    <div className="grid gap-2 sm:grid-cols-3">
      {[
        [
          Wallet,
          'Workspace tokens',
          num(data.balance),
          data.assigned
            ? data.assigned.label + ' · ' + (data.assigned.ready ? data.assigned.provider : 'Setup required')
            : workspace?.plan.name || 'See plans',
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
          className="flex min-w-0 items-start gap-3 rounded-2xl bg-slate-900 p-4 text-white"
        >
          <Icon size={20} className="shrink-0 text-emerald-300" />
          <div className="min-w-0 flex-1 break-words">
            <div className="text-xs text-slate-300">{label}</div>
            <div className="my-1 text-lg font-semibold">{value}</div>
            <div className="text-xs text-blue-200">{detail}</div>
          </div>
          <ArrowUpRight size={16} />
        </Link>
      ))}
    </div>
  );
}
function Plans({ data, act, busy, verify }) {
  const [choices, pick] = useState({}),
    [annual, cycle] = useState(false);
  const list = (id) => data.listings.find((x) => x.id === id);

  return (
    <>
      <div className="card space-y-3 p-5 text-sm">
        <h2 className="font-bold">Your services</h2>
        <p>
          Agent purchases grant access to individual agents. Workspace includes hosted AI tokens. MCP connects eligible
          agents to your external assistant and has its own limits. Your ChatGPT account and plan are separate.
        </p>
        <p>
          Renewals are manual. Renew the same package to add another term. Upgrades replace the current term
          immediately. A downgrade to fewer slots starts at the next renewal, with a grace period for previous agents.
          Unused Workspace tokens carry over and require active Workspace access.
        </p>
        {data.passes.map((p) => (
          <div className="rounded-xl bg-blue-50 p-3" key={p.id}>
            <strong>
              {p.plan.name} · {p.active ? 'Active' : p.grace_until ? 'Grace period' : 'Scheduled'}
            </strong>
            <p>
              {money(p.plan.price, p.plan.options?.currency)} · {p.plan.period || 'trial'} ·{' '}
              {p.cancelled_at ? 'Cancelled at term end' : 'Manual renewal'}
            </p>
            {p.grace_until && <p>Previous agents remain available until {date(p.grace_until)}</p>}
            {p.kind === 'workspace' && (
              <div className="my-2 space-y-1">
                <p>
                  {p.selected
                    .map((id) => list(id)?.name)
                    .filter(Boolean)
                    .join(', ') || 'No agents selected'}{' '}
                  · {Math.max(0, p.plan.agent_limit - p.selected.length)} slots remaining
                </p>
                {p.active &&
                  p.selected.length < p.plan.agent_limit &&
                  p.plan.agents
                    ?.filter((id) => !p.selected.includes(id) && list(id))
                    .map((id) => (
                      <button
                        key={id}
                        disabled={busy}
                        className={btn}
                        onClick={() =>
                          confirm('Use a slot for this term?') && act('select', { id: p.id, agents: [id] })
                        }
                      >
                        Add {list(id).name}
                      </button>
                    ))}
              </div>
            )}
            {p.active && !p.cancelled_at && (
              <button
                disabled={busy}
                className={btn}
                onClick={() =>
                  confirm('Cancel at the end of this term? Prepaid terms remain available.') &&
                  act('cancel', { id: p.id })
                }
              >
                Cancel at term end
              </button>
            )}
            <p>
              {date(p.starts)} – {date(p.ends)} · {p.executions} / {num(p.plan.execution_limit)} executions{' '}
              {p.plan.options?.include_mcp && ' · ' + p.remote_executions + ' MCP executions'}
              {(p.kind === 'mcp' || p.plan.options?.include_mcp) &&
                ' · ' + p.requests + ' / ' + num(p.plan.request_limit) + ' requests'}
            </p>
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
        const offers = data.plans.filter((p) => p.kind === kind && (!annual || kind === 'topup' || p.annual_total));
        return (
          <section key={kind} className="space-y-3">
            <h2 className="font-bold">
              {{ workspace: 'AI Workspace', mcp: 'Subscription MCP', topup: 'Token top-ups' }[kind]}
            </h2>
            {!offers.length ? (
              <p>Sales are currently closed.</p>
            ) : (
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {offers.map((p) => {
                  const current = active(data, kind),
                    switching = current && current.plan.code !== p.code;
                  const selected =
                      choices[p.code] ||
                      (current?.plan.code === p.code
                        ? (current.selected || []).filter((id) => p.agents.includes(id)).slice(0, p.agent_limit)
                        : []),
                    year = annual && kind !== 'topup',
                    down = switching && p.agent_limit < current.plan.agent_limit;
                  const purchase = { code: p.code, selected, period: year ? 'annual' : 'monthly' };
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
                        {kind === 'workspace' && (
                          <p>
                            {{
                              basic: 'Qwen via OpenRouter',
                              pro: 'DeepSeek via OpenRouter',
                              premium: 'Claude Sonnet via Anthropic',
                            }[p.code] || (p.premium ? 'Premium and standard models' : 'Standard models')}
                          </p>
                        )}
                        {kind === 'mcp' && <p>External reasoning and Studio workflows</p>}
                      </div>
                      <p>{p.options.features}</p>
                      {kind === 'workspace' && (
                        <>
                          <p>
                            {p.options.storage} MiB · {p.options.support} support ·{' '}
                            {p.options.include_mcp ? 'MCP included' : 'MCP sold separately'}
                          </p>
                          <p>
                            {selected.length} / {p.agent_limit} slots · choose now or after purchase
                          </p>
                          {p.agents.map((id) => (
                            <label key={id}>
                              <input
                                type="checkbox"
                                checked={selected.includes(id)}
                                disabled={!selected.includes(id) && selected.length >= p.agent_limit}
                                onChange={(e) =>
                                  pick({
                                    ...choices,
                                    [p.code]: e.target.checked ? [...selected, id] : selected.filter((x) => x !== id),
                                  })
                                }
                              />{' '}
                              {list(id)?.name}
                              <span className="block pl-5 text-xs text-slate-500">{list(id)?.description}</span>
                            </label>
                          ))}
                          {!current && p.options.trial > 0 && (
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
                        disabled={busy || (kind === 'topup' && !active(data, 'workspace'))}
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
      <h2 className="font-bold">Invoices</h2>
      {!data.invoices.length && <p>No service payments yet.</p>}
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
      <details className="card p-4 text-sm">
        <summary className="cursor-pointer font-semibold">Token ledger and model usage</summary>
        {data.usage.map((x, i) => (
          <p key={i} className="mt-3 break-words">
            {data.agents.find((a) => a.agent_id === x.agent_id)?.name} · {x.source} · {x.provider} / {x.model} ·{' '}
            {x.runs} runs · {num(x.input)} in · {num(x.output)} out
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
      <details className="card p-5" open={!Object.keys(a.interview).length}>
        <summary className="cursor-pointer font-semibold">Set up {a.name} · Model and permissions</summary>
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
          {data.assigned ? (
            <p className="md:col-span-2">
              Assigned model · {data.assigned.label} · {data.assigned.model} via {data.assigned.provider}
            </p>
          ) : (
            <label className="min-w-0 md:col-span-2">
              Preferred Workspace model
              <select
                className="input mt-1"
                value={form.chosen_model || ''}
                onChange={(e) => set({ ...form, chosen_model: e.target.value || null })}
              >
                <option value="">Automatic · approved models in priority order</option>
                {data.models
                  .filter((m) => a.studio_models.includes(m.id))
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label} · {m.provider}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <p className="text-xs text-slate-600 md:col-span-2">
            Hosted requests use your agent setup and may use an approved fallback model. Only share business information
            you are authorized to use. Never enter passwords or tokens.
          </p>
          {['share_brain', 'mcp_enabled'].map((k) => (
            <label key={k}>
              <input type="checkbox" checked={form[k]} onChange={(e) => set({ ...form, [k]: e.target.checked })} />{' '}
              {k === 'share_brain' ? 'Use shared Business Brain in tasks' : 'Allow through MCP within plan limits'}
            </label>
          ))}
          <button className={primary} disabled={busy}>
            Save agent setup
          </button>
        </form>
      </details>
      {a.execution_status === 'active' ? (
        <>
          <Thread agent_id={a.agent_id} active initial="" />
          {active(data, 'workspace') && <Workflow agent={a} />}
        </>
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
      toast('Saved');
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
  const agent = data.agents.find((a) => a.agent_id === params.get('agent')) || data.agents[0];
  return (
    <div className="space-y-5 text-sm">
      <Summary data={data} />
      {data.assigned && (
        <div className="card p-4 text-sm break-words">
          <b>Assigned Workspace model · {data.assigned.label}</b>
          <p>
            {data.assigned.model} via {data.assigned.provider} ·{' '}
            {data.assigned.ready ? 'Configured' : 'Provider setup required'}
          </p>
        </div>
      )}
      {section === 'workspace' && (
        <>
          {agent ? (
            <>
              <label className="block font-medium">
                Working with
                <select
                  className="input mt-1"
                  value={agent.agent_id}
                  onChange={(e) => setParams({ agent: e.target.value })}
                >
                  {data.agents.map((a) => (
                    <option value={a.agent_id} key={a.agent_id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
              <Workspace key={agent.agent_id} {...{ agent, data, busy, act }} />
            </>
          ) : (
            <Link to="/dashboard/agents" className={primary}>
              <Bot size={16} />
              Choose an agent
            </Link>
          )}
        </>
      )}
      {section === 'plugins' && <Plugins {...{ data, act, busy }} />}
      {section === 'plans' && <Plans {...{ data, busy, act, verify }} />}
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
