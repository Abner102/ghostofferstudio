import Studio, { Summary } from './Studio';
import { useState, useEffect } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  Bot,
  BrainCircuit,
  CheckCircle2,
  Activity,
  PlugZap,
  ArrowUpRight,
  Layers,
  Workflow,
  ShieldCheck,
  Wrench,
  Copy,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { ErrorBox, PageLoader, useToast } from '../../components/ui';
import BusinessBrain, { Thread } from './BusinessBrain';

const root = '/dashboard/ai/';
const titles = {
  workspace: 'AI Workspace',
  plugins: 'Plugin marketplace',
  plans: 'Plans & tokens',
  agents: 'My AI Agents',
  brain: 'My Business Brain',
  conversations: 'Conversations',
  activity: 'Agent activity',
  usage: 'Subscription & usage',
  connections: 'Connected AI platforms',
  security: 'Profile & security',
};
const stamp = (v) => (v ? new Date(v).toLocaleString() : '—');
const button = 'btn btn-sm btn-outline';
const field = 'input min-w-0';
const money = (n, c) => new Intl.NumberFormat(undefined, { style: 'currency', currency: c }).format(n / 100);
const agentUrl = (id) => '/dashboard/agents?agent=' + id;
const channel = { website: 'Ghost Offers', chatgpt: 'ChatGPT', claude: 'Claude', mcp: 'MCP client' };

function useRecords(url, interval = 0) {
  const [state, set] = useState({});
  const [tick, poke] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let timer;
    async function get() {
      try {
        const data = await api(url, { signal: controller.signal });
        if (!controller.signal.aborted) set({ data, url });
      } catch (e) {
        if (!controller.signal.aborted) set({ error: e.message, url });
      }
      if (interval && !controller.signal.aborted) timer = setTimeout(get, interval);
    }
    get();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [url, tick, interval]);
  return { ...(state.url === url ? state : {}), reload: () => poke((n) => n + 1) };
}
function Waiting({ resource }) {
  return resource.error ? <ErrorBox error={resource.error} onRetry={resource.reload} /> : <PageLoader />;
}
function Badge({ value }) {
  const color = ['active', 'succeeded', 'paid', 'success', 'purchase', 'membership'].includes(value)
    ? 'bg-green-50 text-green-800'
    : ['failed', 'cancelled', 'expired', 'revoked', 'refunded'].includes(value)
      ? 'bg-rose-50 text-rose-800'
      : 'bg-blue-50 text-blue-800';
  return (
    <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${color}`}>
      {value?.replaceAll('_', ' ')}
    </span>
  );
}
function Empty({ children }) {
  return <div className="card p-6 text-sm text-slate-600">{children}</div>;
}
function Totals({ data: d }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {[
        [
          Bot,
          'Active agents',
          d.agents.filter((a) => a.execution_status === 'active').length + ' / ' + d.agents.length,
          'agents',
        ],
        [CheckCircle2, 'Completed tasks', d.completed, 'activity?status=succeeded'],
        [Activity, 'Running tasks', d.running, 'activity?status=running'],
        [PlugZap, 'Connections', d.connections, 'connections'],
      ].map(([Icon, label, count, to]) => (
        <Link key={label} className="card lift min-w-0 p-4" to={root + to}>
          <div className="mb-3 flex items-center justify-between">
            <Icon className="text-brand-blue" size={20} />
            <ArrowUpRight size={15} className="text-slate-400" />
          </div>
          <p className="text-2xl font-bold text-slate-900">{count}</p>
          <p className="text-xs text-slate-500">{label}</p>
        </Link>
      ))}
    </div>
  );
}

function AccessSummary({ showAgents = false }) {
  const resource = useRecords('/member/studio', 30000);
  const data = resource.data;
  if (!data) return <Waiting resource={resource} />;
  return (
    <>
      <Summary data={data} />
      {showAgents && (
        <div className="space-y-2 text-sm">
          <p>
            Authorized MCP agents ·{' '}
            {data.agents
              .filter((a) => data.authorizedAgents.includes(a.agent_id))
              .map((a) => a.name)
              .join(', ') || 'None'}
          </p>
          <Link className={button} to={root + 'workspace'}>
            Manage agent permissions
          </Link>
        </div>
      )}
    </>
  );
}
export function CommandOverview() {
  const { user } = useAuth();
  const resource = useRecords('/member/command', 30000),
    d = resource.data;
  if (!d) return <Waiting resource={resource} />;
  return (
    <section className="space-y-4" aria-label="AI Business Command Centre">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 break-words">
          <p className="mb-1 text-xs font-bold uppercase tracking-widest text-brand-blue">AI Business Command Centre</p>
          <h2 className="text-2xl font-bold text-slate-900">{d.company || user.fullName}</h2>
          <p className="mt-1 text-sm text-slate-600">
            {d.company && user.fullName + ' · '}
            {d.account} account · {d.membership.toUpperCase()} {d.membership_status} · AI access · {d.integration}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to={root + 'agents'} className="btn btn-sm btn-green">
            My agents
          </Link>
          <Link to={root + 'connections'} className={button}>
            Connect a platform
          </Link>
        </div>
      </div>
      <Totals data={d} />
      <AccessSummary />
      <Link to={root + 'workspace'} className="btn btn-sm btn-green">
        Open AI Workspace
      </Link>
      <Link className="flex items-center gap-3 rounded-2xl bg-blue-50 p-4 text-sm text-blue-950" to={root + 'brain'}>
        <BrainCircuit size={23} />
        <span className="flex-1">
          <strong>Business Brain</strong> · {d.profile_saved ? 'Profile saved' : 'Set up your profile'} · {d.documents}{' '}
          indexed documents
        </span>
        <ArrowUpRight size={17} />
      </Link>
    </section>
  );
}

function AgentCards({ data }) {
  const [assigned, setAssigned] = useState(null);
  useEffect(() => {
    api('/member/studio')
      .then((d) => setAssigned(d.assigned))
      .catch(() => {});
  }, []);
  const [q, search] = useState(''),
    [open, show] = useState('');
  const agents = data.agents.filter((a) =>
    [a.name, a.description, ...a.capabilities].join(' ').toLowerCase().includes(q.toLowerCase()),
  );
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <input
          className={field}
          placeholder="Search agents and capabilities"
          value={q}
          onChange={(e) => search(e.target.value)}
        />
        <Link to="/dashboard/agents" className={button}>
          Marketplace
        </Link>
      </div>
      {!agents.length && (
        <Empty>{q ? 'No matching agents.' : 'Choose an agent in the marketplace or check your membership.'}</Empty>
      )}
      <div className="grid items-start gap-4 xl:grid-cols-2">
        {agents.map((a) => (
          <article className="card min-w-0 space-y-4 break-words p-5" key={a.agent_id}>
            <div className="flex flex-wrap items-center gap-3">
              {a.cover_url ? (
                <img className="h-12 w-12 rounded-xl object-cover" src={a.cover_url} alt="" />
              ) : (
                <span className="rounded-xl bg-blue-50 p-3 text-brand-blue">
                  <Bot size={24} />
                </span>
              )}
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-bold">{a.name}</h2>
                <span className="text-xs capitalize text-slate-500">
                  {a.access_basis} · {a.status} subscription
                </span>
              </div>
              <Badge value={a.execution_status} />
            </div>
            <p className="text-sm text-slate-600">{a.description}</p>
            <div className="flex flex-wrap gap-1">
              {a.capabilities.map((c) => (
                <span className="rounded-lg bg-slate-100 px-2 py-1 text-xs" key={c}>
                  {c}
                </span>
              ))}
            </div>
            <div className="space-y-2 text-sm">
              {[
                [Layers, 'Skills', a.public_skills || a.skills + ' registered'],
                [Workflow, 'Workflows', a.public_workflows || a.workflows + ' registered'],
                [Wrench, 'Tools', 'Knowledge search, memory and conversation history'],
              ].map(([Icon, label, value]) => (
                <div key={label} className="flex gap-2">
                  <Icon size={16} className="mt-0.5 shrink-0 text-brand-blue" />
                  <span>
                    <strong>{label}</strong> · {value}
                  </span>
                </div>
              ))}
            </div>
            {open === a.agent_id && (
              <div className="space-y-2 rounded-xl bg-slate-900 p-4 text-sm text-white">
                {assigned && (
                  <p>
                    Workspace · {assigned.label}
                  </p>
                )}
                <p className="font-semibold">Agent Brain · Read only</p>
                <p>{a.description}</p>
                <p>
                  {a.name} · {a.execution_status}
                </p>
                <div className="ml-2 space-y-2 border-l border-slate-500 pl-4 text-slate-200">
                  <p>Capabilities · {a.capabilities.join(', ') || 'See agent description'}</p>
                  <p>Skills · {a.public_skills || a.skills + ' resources'}</p>
                  <p>Workflows · {a.public_workflows || a.workflows + ' definitions'}</p>
                  <p>Tools · Knowledge search, memory and conversation history</p>
                  <p>
                    Knowledge · {a.knowledge} agent references and {data.documents} business documents
                  </p>
                  <p>Customer context · profile, allowed preferences and conversation</p>
                </div>
              </div>
            )}
            <div className="border-t pt-3 text-xs text-slate-500">
              {a.used} / {a.usage_limit ?? 'Unlimited'} runs · Last activity {stamp(a.last_activity)} ·{' '}
              <Link className="underline" to={root + 'connections'}>
                {data.connections} connections
              </Link>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link className={button} to={root + 'workspace?agent=' + a.agent_id}>
                Open workspace
              </Link>
              <Link to={agentUrl(a.agent_id)} className="btn btn-sm btn-green">
                View agent
              </Link>
              <button
                className={button}
                aria-expanded={open === a.agent_id}
                onClick={() => show(open === a.agent_id ? '' : a.agent_id)}
              >
                View brain
              </button>
              <Link className={button} to={root + 'activity?agent=' + a.agent_id}>
                Activity history
              </Link>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

function Pager({ offset, page, count, size = 25 }) {
  return (
    <div className="flex gap-2">
      {offset > 0 && (
        <button className={button} onClick={() => page(offset - size)}>
          Previous page
        </button>
      )}
      {count === size && (
        <button className={button} onClick={() => page(offset + size)}>
          Next page
        </button>
      )}
    </div>
  );
}
function History({ data, view }) {
  const [params] = useSearchParams();
  const [filters, change] = useState({
    agent: params.get('agent') || '',
    status: params.get('status') || '',
    source: '',
    search: '',
  });
  const [offset, page] = useState(0),
    [detail, show] = useState(null);
  const toast = useToast();
  const fieldProps = (k) => ({
    value: filters[k],
    onChange: (e) => {
      change({ ...filters, [k]: e.target.value });
      page(0);
      show(null);
    },
  });
  const q = new URLSearchParams({ view, offset });
  for (const [key, v] of Object.entries(filters)) if (v) q.set(key, v);
  const records = useRecords('/member/command/history?' + q, 10000),
    rows = records.data?.items;
  const chats = view === 'conversations';
  const selected = data.agents.find((a) => a.agent_id === detail?.agent_id);
  return (
    <div className="space-y-4">
      {!chats && (
        <div className="flex flex-wrap gap-3 text-sm">
          {[
            ['Completed', data.completed],
            ['Running', data.running],
            ['Queued', data.pending],
            ['Failed', data.failed],
          ].map(([k, v]) => (
            <span key={k} className="card px-4 py-2">
              {k} <strong>{v}</strong>
            </span>
          ))}
        </div>
      )}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <input className={field} maxLength={150} placeholder="Search activity" {...fieldProps('search')} />
        <select aria-label="Filter by agent" className={field} {...fieldProps('agent')}>
          <option value="">All agents</option>
          {data.agents.map((a) => (
            <option key={a.agent_id} value={a.agent_id}>
              {a.name}
            </option>
          ))}
        </select>
        <select aria-label="Filter by platform" className={field} {...fieldProps('source')}>
          <option value="">All platforms</option>
          {Object.entries(channel).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select aria-label="Filter by status" className={field} {...fieldProps('status')}>
          <option value="">All statuses</option>
          {['succeeded', 'running', 'queued', 'failed', 'cancelled'].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </div>
      {chats && (
        <Link className={button} to={root + 'brain'}>
          Start a conversation in Business Brain
        </Link>
      )}
      {detail && selected && (
        <div className="space-y-2">
          <button className={button} onClick={() => show(null)}>
            Close
          </button>
          {chats ? (
            <Thread
              key={detail.conversation_id}
              initial={detail.conversation_id}
              agent_id={detail.agent_id}
              active={selected.execution_status === 'active'}
            />
          ) : (
            <div className="card whitespace-pre-wrap break-words p-5 text-sm">
              {detail.result_data?.text || detail.error_message || detail.status}
            </div>
          )}
        </div>
      )}
      {!rows ? (
        <Waiting resource={records} />
      ) : !rows.length ? (
        <Empty>No matching {chats ? 'conversations' : 'tasks'}.</Empty>
      ) : (
        rows.map((r) => (
          <article key={r.id} className="card flex flex-wrap items-center gap-3 p-4">
            <div className="min-w-0 flex-1 break-words">
              <p className="text-xs font-semibold text-brand-blue">
                {r.name} · {channel[r.source]}
              </p>
              <h3 className="my-1 font-semibold">{chats ? r.title : r.task}</h3>
              <p className="text-xs text-slate-500">
                {chats && 'Started ' + stamp(r.first_at) + ' · Last activity '}
                {stamp(r.activity_at)}{' '}
                {r.finished_at &&
                  r.started_at &&
                  ' · ' + ((Date.parse(r.finished_at) - Date.parse(r.started_at)) / 1000).toFixed(1) + 's'}
              </p>
            </div>
            <Badge value={r.status} />
            <button
              className={button}
              onClick={async () => {
                try {
                  show(chats ? r : await api('/member/agent-executions/' + r.id).then((x) => x.item));
                  window.scrollTo(0, 0);
                } catch (e) {
                  toast(e.message, 'error');
                }
              }}
            >
              {chats ? 'Continue' : 'View result'}
            </button>
          </article>
        ))
      )}
      <Pager offset={offset} page={page} count={rows?.length} />
    </div>
  );
}

function Connections({ data }) {
  const resource = useRecords('/oauth/connections', 30000),
    toast = useToast();
  const clients = [
    ['ChatGPT', '/mcp', 'In ChatGPT settings, open Apps and create a custom app if developer mode is available.'],
    ['Claude', '/api/mcp/claude', 'Open Settings → Connectors and choose Add custom connector.'],
    [
      'Gemini',
      '/api/mcp/client',
      'In a Gemini client with remote MCP support, add an HTTP MCP server to your client settings.',
    ],
    ['Other MCP clients', '/api/mcp/client', 'Create a Streamable HTTP connection with OAuth in your MCP client.'],
  ];
  const [index, pick] = useState(0);
  const [name, path, help] = clients[index],
    url = data.endpoint.replace(/\/$/, '') + path;
  return (
    <div className="space-y-5">
      <section className="card space-y-4 p-5">
        <div className="flex flex-wrap gap-2">
          {clients.map(([label], i) => (
            <button
              key={label}
              className={i === index ? 'btn btn-sm btn-green' : button}
              aria-pressed={i === index}
              onClick={() => pick(i)}
            >
              {label}
            </button>
          ))}
        </div>
        <h2 className="font-bold">Connect {name}</h2>
        <AccessSummary showAgents />
        <p className="text-sm">
          An active Ghost Offers MCP plan and an eligible external account are required. Website token credits are
          separate.
        </p>
        <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-600">
          <li>{help} Availability depends on your plan and workspace permissions.</li>
          <li>Enter this server URL and choose OAuth authentication.</li>
          <li>
            Sign in with your Ghost Offers account and review the requested permissions. Approve access, then ask the
            assistant to list your agents.
          </li>
        </ol>
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-100 p-3">
          <code className="min-w-0 flex-1 break-all text-xs">{url}</code>
          <button
            className={button}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(url);
                toast('Server URL copied');
              } catch {
                toast('Select and copy the URL manually', 'error');
              }
            }}
          >
            <Copy size={15} /> Copy
          </button>
        </div>
        <p className="break-words text-sm">Account · {data.account}</p>
        <p className="text-xs text-slate-500">
          Your permissions apply to eligible agents on this account. To reconnect, remove the connection and authorize
          again from your client.
        </p>
      </section>
      <h2 className="font-bold">Connection history</h2>
      {!resource.data ? (
        <Waiting resource={resource} />
      ) : !resource.data.items.length ? (
        <Empty>No platforms connected yet.</Empty>
      ) : (
        resource.data.items.map((c) => (
          <article className="card space-y-2 break-words p-5 text-sm" key={c.id}>
            <div className="flex flex-wrap items-center gap-2">
              <strong>
                {c.client_name} · {c.provider}
              </strong>
              <Badge value={c.status} />
            </div>
            <p>
              Connected {stamp(c.created_at)} · Last used {stamp(c.last_seen_at)}
            </p>
            <p>Permissions · {c.scopes.join(', ')}</p>
            {c.status === 'active' && (
              <button
                className={button}
                onClick={async () => {
                  if (!window.confirm('Revoke access for ' + c.client_name + '?')) return;
                  try {
                    await api('/oauth/connections/' + c.id, { method: 'DELETE' });
                    resource.reload();
                  } catch (e) {
                    toast(e.message, 'error');
                  }
                }}
              >
                Disconnect
              </button>
            )}
          </article>
        ))
      )}
    </div>
  );
}

function Security() {
  const resource = useRecords('/auth/security'),
    toast = useToast(),
    { user } = useAuth();
  if (!resource.data) return <Waiting resource={resource} />;
  return (
    <div className="space-y-4">
      <div className="card space-y-3 break-words p-5">
        <ShieldCheck className="text-brand-blue" />
        <strong>{user.fullName}</strong>
        <p>{user.email}</p>
        <div className="flex flex-wrap gap-2">
          <Link to="/dashboard/profile" className={button}>
            Profile & password
          </Link>
          <Link to={root + 'brain'} className={button}>
            Business profile
          </Link>
          <Link to={root + 'connections'} className={button}>
            App permissions
          </Link>
        </div>
      </div>
      <h2 className="font-bold">Active sessions</h2>
      {!resource.data.sessions.length && <Empty>Sign in again to register this device.</Empty>}
      {resource.data.sessions.map((s) => (
        <div key={s.id} className="card space-y-2 break-words p-4 text-sm">
          <p>
            {s.device || 'Browser'} {s.current && <Badge value="current" />}
          </p>
          <p className="text-xs text-slate-500">
            Last seen {stamp(s.last_seen_at)} · Expires {stamp(s.expires_at)}
          </p>
          {!s.current && (
            <button
              className={button}
              onClick={async () => {
                try {
                  await api('/auth/sessions/' + s.id, { method: 'DELETE' });
                  resource.reload();
                } catch (e) {
                  toast(e.message, 'error');
                }
              }}
            >
              Sign out device
            </button>
          )}
        </div>
      ))}
      <h2 className="font-bold">Recent account activity</h2>
      <div className="card divide-y px-4">
        {resource.data.history.map((h, i) => (
          <div className="flex flex-wrap justify-between gap-2 py-3 text-sm" key={i}>
            <span>{h.action.replaceAll('_', ' ')}</span>
            <time>{stamp(h.created_at)}</time>
          </div>
        ))}
      </div>
    </div>
  );
}

function Usage({ data }) {
  const [offset, page] = useState(0);
  const resource = useRecords('/member/command/billing?offset=' + offset);
  if (!resource.data) return <Waiting resource={resource} />;
  const { subscriptions, payments } = resource.data;
  return (
    <div className="space-y-4">
      <Totals data={data} />
      <div className="card flex flex-wrap items-center justify-between gap-3 p-5">
        <strong>
          {data.membership.toUpperCase()} · {data.membership_status} · AI access · {data.integration}
        </strong>
        <Link className={button} to="/dashboard/upgrade">
          Manage membership
        </Link>
      </div>
      <AccessSummary />
      <h2 className="font-bold">Agent subscriptions</h2>
      {!subscriptions.length && (
        <Empty>
          <Link to="/dashboard/agents">Explore available agents</Link>
        </Empty>
      )}
      {subscriptions.map((s) => {
        const a = data.agents.find((a) => a.subscription_id === s.id);
        return (
          <article key={s.id} className="card space-y-2 break-words p-4 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <strong>{s.name}</strong>
              <Badge value={s.plan_assignment ? (s.access_basis ? 'active' : 'inactive') : s.status} />
              <Badge value={s.access_basis || 'no access'} />
            </div>
            <p>
              {s.plan_assignment
                ? s.access_basis === 'bundle'
                  ? 'Included in agent plan'
                  : s.access_basis === 'membership'
                    ? 'Included in membership'
                    : 'Membership assignment inactive'
                : money(s.price_minor, s.currency) + ' · ' + s.billing_period}
              {s.current_period_end && ' · Period ends ' + stamp(s.current_period_end)}
            </p>
            {a && (
              <p>
                {a.used} of {a.usage_limit ?? 'unlimited'} runs used{' '}
                {a.usage_limit != null && ' · ' + Math.max(0, a.usage_limit - a.used) + ' remaining'}
              </p>
            )}
            <Link className={button} to={agentUrl(s.agent_id)}>
              Manage agent
            </Link>
          </article>
        );
      })}
      <h2 className="font-bold">Payment history</h2>
      {!payments.length && <Empty>No payments on this page.</Empty>}
      {payments.map((p) => (
        <div
          key={p.reference}
          className="card flex flex-wrap items-center justify-between gap-2 break-words p-4 text-sm"
        >
          <div className="min-w-0">
            <strong>{p.name}</strong>
            <p className="text-xs text-slate-500">
              {stamp(p.created_at)} · {p.reference}
            </p>
          </div>
          <span>
            {money(p.amount_minor, p.currency)} <Badge value={p.status} />
          </span>
        </div>
      ))}
      <Pager offset={offset} page={page} count={payments.length} size={50} />
    </div>
  );
}

export default function CommandCentre() {
  const { section } = useParams();
  if (section === 'workspace') return <Studio section="workspace" key={section} />;
  return <CommandSection section={section} />;
}

function CommandSection({ section }) {
  const resource = useRecords('/member/command', 15000),
    data = resource.data;
  if (!data) return <Waiting resource={resource} />;
  return (
    <div className="min-w-0 space-y-5">
      <div>
        <Link to="/dashboard" className="text-xs font-bold uppercase tracking-widest text-brand-blue">
          AI Business Command Centre
        </Link>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">{titles[section] || 'Section unavailable'}</h1>
      </div>
      {['plugins', 'workspace', 'plans'].includes(section) && <Studio section={section} key={section} />}
      {section === 'agents' && <AgentCards data={data} />}
      {section === 'brain' &&
        (data.agents.length ? (
          <BusinessBrain subscriptions={data.agents.map((a) => ({ ...a, id: a.subscription_id }))} />
        ) : (
          <Empty>
            <Link to="/dashboard/agents">Choose an agent to start your Business Brain</Link>
          </Empty>
        ))}
      {['conversations', 'activity'].includes(section) && <History key={section} data={data} view={section} />}
      {section === 'usage' && <Usage data={data} />}
      {section === 'connections' && <Connections data={data} />}
      {section === 'security' && <Security />}
    </div>
  );
}
