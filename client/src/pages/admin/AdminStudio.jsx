import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { ErrorBox, PageLoader, useToast } from '../../components/ui';
import { AdminTitle } from './adminKit';
const primary = 'btn btn-green btn-sm',
  btn = 'btn btn-outline btn-sm';
const tabs = {
  plans: 'Plans & billing',
  subscriptions: 'Subscription Management',
  assignments: 'Customer Agent Assignments',
  payments: 'Billing and Payments',
  credits: 'AI Credits',
  analytics: 'Subscription Analytics',
  models: 'Model gateway',
  plugins: 'Plugins',
  ideas: 'Improvement Centre',
};
const endpoint = '/admin/studio';
const blank = {
  code: '',
  name: '',
  kind: 'workspace',
  price: 0,
  enabled: false,
  tokens: 0,
  days: 30,
  agent_limit: 1,
  plugin_limit: 0,
  request_limit: 1000,
  execution_limit: 100,
  rpm: 20,
  premium: false,
  backend_model: false,
  request_cost: 0,
  storage_cost: 0,
  tool_cost: 0,
  agents: [],
  options: {},
};
const options = {
  currency: 'NGN',
  annual: 0,
  tax: 0,
  discount: 0,
  until: '',
  storage: 50,
  file_limit: 100,
  attachments: 3,
  integration_reads: true,
  chat_email: true,
  grace: 7,
  support: 'Standard',
  features: '',
  trial: 0,
  include_mcp: false,
  upgrade: true,
  downgrade: true,
  priority: false,
};
const labels = {
  annual: 'Annual price in minor units (0 disables)',
  code: 'Unique plan code',
  name: 'Name',
  price: 'Price per term in minor units',
  kind: 'Service',
  days: 'Days per term',
  tokens: 'Credits per monthly term or top-up',
  agent_limit: 'Maximum active agents before paid add-ons',
  plugin_limit: 'Connected accounts',
  request_limit: 'Requests per term',
  execution_limit: 'Executions per term',
  rpm: 'Requests per minute',
  premium: 'Premium model access',
  enabled: 'Available for sale',
  backend_model: 'Include backend inference on MCP',
  request_cost: 'Cost per request (micro USD)',
  storage_cost: 'Storage per term (micro USD)',
  tool_cost: 'Tool overhead (micro USD)',
  tax: 'Tax in basis points (100 = 1%)',
  discount: 'Discount %',
  until: 'Discount end date',
  storage: 'Storage (MiB)',
  file_limit: 'Files in Business Brain (0–100)',
  attachments: 'Attachments per message (0–3)',
  integration_reads: 'Allow connected account reads',
  chat_email: 'Allow reviewed email from chat',
  grace: 'Downgrade grace days',
  trial: 'Optional plan trial days (limited by free trial settings)',
  priority: 'Priority processing',
  upgrade: 'Allow upgrades',
  downgrade: 'Allow downgrades',
  include_mcp: 'Include MCP access',
  support: 'Support level',
  features: 'Features shown to customers',
  currency: 'Billing currency',
  specialty: 'Agent category',
  categories: 'Allowed categories, comma separated (blank allows all)',
  concurrent: 'Simultaneous tasks',
  collaborations: 'Team projects per term',
  team_size: 'Agents per project',
  collaboration: 'Allow collaboration',
  automations: 'Allow task schedules',
  intelligence: 'Intelligence tier',
};
const format = (amount, currency) =>
  new Intl.NumberFormat(undefined, { style: 'currency', currency: currency || 'NGN' }).format(Number(amount) / 100);
function Fields({ form, change, keys, choices = {}, locked = [], names = {}, multiline=false }) {
  return (
    <div className="grid min-w-0 gap-3 text-sm md:grid-cols-2 xl:grid-cols-3">
      {keys.map((k) => {
        const v = form[k],
          label = names[k] || labels[k] || k.replaceAll('_', ' '),
          set = (next) => change({ ...form, [k]: next });
        if (typeof v === 'boolean')
          return (
            <label key={k} className="flex items-center gap-2">
              <input type="checkbox" checked={v} onChange={(e) => set(e.target.checked)} />
              {label}
            </label>
          );
        const attr = {
          className: 'input mt-1',
          value: v ?? '',
          disabled: locked.includes(k),
          onChange: (e) => set(typeof v === 'number' ? Number(e.target.value) : e.target.value),
        };
        return (
          <label className="min-w-0 font-medium" key={k}>
            {label}
            {choices[k] ? (
              <select {...attr}>
                {choices[k].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            ) : multiline || ['instructions_public', 'use_cases', 'features', 'mcp_help'].includes(k) ? (
              <textarea {...attr} />
            ) : (
              <input
                type={typeof v === 'number' ? 'number' : k === 'until' ? 'date' : 'text'}
                min={0}
                required={!['until', 'categories', 'features'].includes(k)}
                {...attr}
              />
            )}
          </label>
        );
      })}
    </div>
  );
}
function Checks({ list, values, set }) {
  return (
    <div className="flex max-h-60 flex-wrap gap-2 overflow-auto">
      {list.map(([id, name]) => (
        <label className="rounded-lg bg-slate-100 p-2 text-sm" key={id}>
          <input
            type="checkbox"
            checked={values.includes(id)}
            onChange={(e) => set(e.target.checked ? [...values, id] : values.filter((x) => x !== id))}
          />{' '}
          {name}
        </label>
      ))}
      {!list.length && <small>No options configured.</small>}
    </div>
  );
}
function MemberOffer({data,act,busy}) {
  const [form,set]=useState(data.memberOffer);
  const agents=data.agents.filter(a=>a.status==='published' && a.sales_mode!=='hidden');
  return <form className="space-y-4 rounded-2xl border border-emerald-200 bg-white p-5" onSubmit={e=>{
    e.preventDefault();
    act('member-offer',{...form,trial_agents:form.trial_agents.filter(id=>agents.some(a=>a.id===id))});
  }}>
    <h2 className="text-lg font-semibold">Free chat, agent trial &amp; model names</h2>
    <p className="text-sm text-slate-600">Every member can chat for free. Messages reset at midnight UTC. Each account can start the trial once. Changes to trial limits apply to new trials. Set days to 0 to pause new trials.</p>
    <Fields form={form} change={set} keys={['daily_messages','trial_days','trial_tasks','trial_plugins']}
      names={{daily_messages:'Free messages per day',trial_days:'Trial length in days',trial_tasks:'Total tasks per trial',trial_plugins:'Connected accounts per trial'}}/>
    <h3 className="font-semibold">Included agents</h3>
    <p className="text-sm text-slate-600">Free chat and starter agents use the Basic model. Edit each agent’s instructions in Agent setup.</p>
    <Checks list={agents.map(a=>[a.id,a.name])} values={form.trial_agents} set={trial_agents=>set({...form,trial_agents})}/>
    <Fields form={form.labels} change={labels=>set({...form,labels})} keys={['basic','pro','premium']}
      names={{basic:'Basic model name',pro:'Pro model name',premium:'Premium model name'}}/>
    <Fields form={form.descriptions} change={descriptions=>set({...form,descriptions})} keys={['basic','pro','premium']} multiline
      names={{basic:'Basic capabilities',pro:'Pro capabilities',premium:'Premium capabilities'}}/>
    <Fields form={form} change={set} keys={['mcp_help']} names={{mcp_help:'MCP introduction'}}/>
    <Fields form={form.instructions} change={instructions=>set({...form,instructions})} keys={['ChatGPT','Claude','Other']} multiline
      names={{ChatGPT:'ChatGPT setup',Claude:'Claude setup',Other:'Other MCP apps'}}/>
    <p className="text-sm text-slate-600">Use the plan editor below to set prices, agent limits and benefits for each Workspace or MCP plan. Sales stay closed until you enable a plan.</p>
    <button disabled={busy} className={primary}>Save free access and model names</button>
  </form>;
}
function Plan({ data, initial, act, busy }) {
  const [form, set] = useState({
    ...initial,
    options: {
      ...options,
      concurrent: Math.min(initial.agent_limit || 2, 3),
      collaborations: 50,
      team_size: 4,
      collaboration: true,
      automations: true,
      categories: '',
      intelligence: ['basic', 'pro', 'premium'].includes(initial.code)
        ? initial.code
        : initial.premium
          ? 'premium'
          : initial.code === 'professional'
            ? 'pro'
            : 'basic',
      ...initial.options,
    },
  });
  const service = form.kind !== 'topup';
  return (
    <form
      className="card space-y-5 p-5"
      onSubmit={(e) => {
        e.preventDefault();
        act('plan', form);
      }}
    >
      <h2 className="font-bold">{initial.code ? 'Edit ' + initial.name : 'Create New Plan'}</h2>
      <Fields
        form={form}
        change={set}
        keys={[
          'code',
          'kind',
          'name',
          'price',
          'enabled',
          ...(form.kind === 'mcp' ? [] : ['tokens']),
          ...(service
            ? [
                'days',
                'agent_limit',
                'plugin_limit',
                'execution_limit',
                'request_limit',
                'rpm',

                'storage_cost',
                'tool_cost',
                'request_cost',
              ]
            : []),
        ]}
        locked={initial.code ? ['code', 'kind'] : []}
        choices={{ kind: ['workspace', 'mcp', 'topup'] }}
      />
      <Fields
        form={form.options}
        change={(o) => set({ ...form, options: o })}
        keys={[
          'currency',
          'discount',
          'tax',
          'until',
          'features',
          ...(service ? ['annual', 'upgrade', 'downgrade', 'storage', 'support'] : []),
          ...(form.kind === 'workspace'
            ? [
                'intelligence',
                'file_limit',
                'attachments',
                'integration_reads',
                'chat_email',
                'categories',
                'concurrent',
                'collaboration',
                'collaborations',
                'team_size',
                'automations',
                'include_mcp',
                'priority',
                'trial',
                'grace',
              ]
            : []),
        ]}
        choices={{ intelligence: ['basic', 'pro', 'premium'], currency: ['NGN', 'USD', 'GHS', 'KES', 'ZAR'] }}
      />
      {form.kind === 'workspace' && (
        <>
          <p className="text-sm">
            Plan specialists · published agents from this list are provisioned automatically for customers, up to the {form.agent_limit}-agent plan limit.
          </p>
          <Checks
            list={data.agents.map((a) => [a.id, a.name + ' · ' + a.status])}
            values={form.agents}
            set={(agents) => set({ ...form, agents })}
          />
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <button disabled={busy} className={primary}>
          Save plan
        </button>
        {initial.code && (
          <button
            type="button"
            disabled={busy}
            className={btn}
            onClick={() => act('plan', { ...initial, archived: !initial.archived, enabled: false })}
          >
            {initial.archived ? 'Restore as draft' : 'Archive plan'}
          </button>
        )}
      </div>
    </form>
  );
}
function Model({ data, initial, act, busy }) {
  const [m, set] = useState(initial);
  return (
    <form
      className="card space-y-4 p-5"
      onSubmit={(e) => {
        e.preventDefault();
        act('model', m);
      }}
    >
      <p className="text-sm">
        {m.code} · {m.provider}. Enter an ID in the assigned family. Set monthly spend in micro USD, with zero for
        unlimited. Test after saving.
      </p>
      <Fields
        form={m}
        change={set}
        names={{
          enabled: 'Enabled',
          premium: 'Premium only',
          input_cost: 'Input cost per million tokens (micro USD)',
          output_cost: 'Output cost per million tokens (micro USD)',
        }}
        keys={['label', 'model', 'input_cost', 'output_cost', 'rpm', 'monthly_limit', 'enabled']}
      />
      <button className={primary} disabled={busy}>
        Save model
      </button>
      {initial.id && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            className={btn}
            disabled={busy || !initial.enabled}
            type="button"
            onClick={() => act('health', { id: m.id })}
          >
            Run billable health check
          </button>
          {initial.configured ? 'Configured' : 'Credentials missing'} ·{' '}
          {initial.healthy == null ? 'Unchecked' : initial.healthy ? 'Healthy' : 'Unavailable'}
        </div>
      )}
    </form>
  );
}
function Agent({ data, initial, act, busy }) {
  const [a, set] = useState({ ...initial, addon_price: initial.addon_price || 0 });
  return (
    <form
      className="card space-y-4 p-5"
      onSubmit={(e) => {
        e.preventDefault();
        act('agent', a);
      }}
    >
      <strong>
        {a.name} · {a.status}
      </strong>
      <Fields
        form={a}
        change={set}
        choices={{ sales_mode: ['individual', 'addon', 'exclusive', 'hidden'] }}
        names={{
          instructions_public: 'Public operating guidance',
          use_cases: 'Use cases',
          sales_mode: 'Purchase availability',
          addon_price: 'One-time add-on price in ' + a.currency + ' minor units',
        }}
        keys={['specialty', 'sales_mode', 'addon_price', 'use_cases', 'instructions_public']}
      />
      <p>Supported integrations</p>
      <Checks
        list={data.plugins.map((p) => [p.provider, p.name])}
        values={a.integrations}
        set={(integrations) => set({ ...a, integrations })}
      />
      <button disabled={busy} className={primary}>
        Save agent permissions
      </button>
    </form>
  );
}
function Report({ items }) {
  if (!items.length) return <p className="text-sm text-slate-500">No matching records.</p>;
  return (
    <div className="max-h-96 overflow-auto rounded-xl border bg-white">
      <table className="w-full whitespace-nowrap text-left text-xs">
        <thead className="sticky top-0 bg-slate-100">
          <tr>
            {Object.keys(items[0]).map((k) => (
              <th key={k} className="p-3 capitalize">
                {k.replaceAll('_', ' ')}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map((r, i) => (
            <tr key={i} className="border-t">
              {Object.entries(r).map(([k, v]) => (
                <td key={k} className="p-3">
                  {String(v ?? '—')}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function Analytics({ data }) {
  const [stats, set] = useState(null),
    [error, fail] = useState('');
  async function load(params) {
    try {
      set(await api(endpoint + '/analytics?' + params));
      fail('');
    } catch (e) {
      fail(e.message);
    }
  }
  useEffect(() => {
    load('');
  }, []);
  return (
    <>
      <form
        className="card flex flex-wrap items-end gap-3 p-4 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          load(new URLSearchParams([...new FormData(e.target)].filter(([, v]) => v)));
        }}
      >
        {['from', 'to'].map((k) => (
          <label key={k} className="capitalize">
            {k}
            <input type="date" name={k} className="input" />
          </label>
        ))}
        <select className="input max-w-xs" name="code">
          <option value="">All plans</option>
          {data.plans.map((p) => (
            <option key={p.code} value={p.code}>
              {p.name}
            </option>
          ))}
        </select>
        <select className="input max-w-xs" name="agent">
          <option value="">All agents</option>
          {data.agents.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <button className={primary}>Filter</button>
      </form>
      <ErrorBox error={error} />
      {stats && (
        <>
          <h2 className="font-bold">Subscriptions by package</h2>
          <Report
            items={stats.items.map((r) => ({
              ...r,
              revenue: format(r.revenue, r.currency),
              mrr: format(r.mrr, r.currency),
              arr: format(12 * r.mrr, r.currency),
              conversion: ((100 * r.paid) / r.checkouts).toFixed(1) + '%',
            }))}
          />
          <h2 className="font-bold">Agent purchases and usage</h2>
          <Report items={stats.agents} />
          <p className="text-xs">
            Conversion is paid checkouts divided by all checkouts. Recurring estimates use active terms. Standalone
            amounts are in minor units. Model costs are in micro USD.
          </p>
        </>
      )}
      {['providers', 'plugins', 'feedback'].map((k) => (
        <section key={k}>
          <h3 className="mb-2 font-bold capitalize">{k} · past 30 days</h3>
          <Report items={data.metrics[k]} />
        </section>
      ))}
    </>
  );
}
function Plugin({ p, act, busy }) {
  const [cost, set] = useState(p.cost);
  return (
    <article className="card flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
      <div>
        <strong>
          {p.name} · {p.enabled ? 'Enabled' : 'Disabled'}
        </strong>
        <p>{p.hint}</p>
        <p>{p.configured ? 'Configured' : 'Server credentials needed'}</p>
      </div>
      <label>
        Micro USD per action
        <input className="input" type="number" min="0" value={cost} onChange={(e) => set(Number(e.target.value))} />
      </label>
      <button className={btn} disabled={busy} onClick={() => act('plugin', { ...p, cost })}>
        Save cost
      </button>
      <button className={btn} disabled={busy} onClick={() => act('plugin', { ...p, enabled: !p.enabled, cost })}>
        {p.enabled ? 'Disable' : 'Enable'}
      </button>
    </article>
  );
}
export default function AdminStudio() {
  const [params, nav] = useSearchParams(),
    tab = params.get('view') || 'plans';
  const [data, set] = useState(null),
    [error, fail] = useState(''),
    [busy, lock] = useState(false),
    [key, choose] = useState(''),
    [reason, setReason] = useState('');
  const [testPlan, setTestPlan] = useState('');
  const toast = useToast();
  async function load() {
    try {
      set(await api(endpoint));
      fail('');
    } catch (e) {
      fail(e.message);
    }
  }
  useEffect(() => {
    load();
  }, []);
  async function act(path, body) {
    lock(true);
    try {
      const r = await api(endpoint + '/' + path, { method: 'POST', body });
      toast(
        r.healthy === false ? 'Connection or tool test failed' : r.healthy ? 'Tool check passed' : r.status || 'Saved',
        r.healthy === false ? 'error' : 'success',
      );
      await load();
      if (path === 'plan') choose(body.code);
      if (path === 'model') choose(r.id);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      lock(false);
    }
  }
  if (!data) return error ? <ErrorBox error={error} onRetry={load} /> : <PageLoader />;
  const props = { data, act, busy };
  const plans = tab === 'credits' ? data.plans.filter((p) => p.kind !== 'mcp') : data.plans;
  const pick = (list, initial) => (
    <select aria-label="Choose record" className="input max-w-lg" value={key} onChange={(e) => choose(e.target.value)}>
      <option value="">{initial}</option>
      {list.map((x) => (
        <option key={x.code || x.id} value={x.code || x.id}>
          {x.name || x.label}
          {x.archived ? ' · Archived' : x.enabled === false ? ' · Draft' : ''}
        </option>
      ))}
    </select>
  );
  const model = data.models.find((m) => m.id === key) || data.models[0];
  const agent = data.agents.find((a) => a.id === key),
    t = data.metrics.totals;
  return (
    <section className="min-w-0 space-y-4">
      <AdminTitle
        title={tab === 'ideas' ? 'AI Intelligence Assistant' : tab === 'plans' ? 'Subscription Management' : tabs[tab]}
        subtitle="Manage access, model costs and service performance."
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ['Active accounts', t.customers],
          ['Open questions', t.support],
          ['Queued tasks', t.queue],
          ['API alerts · 24 h', t.api_errors],
        ].map(([label, n]) => (
          <div key={label} className="card p-4">
            <p className="text-2xl font-semibold">{n}</p>
            <p className="text-xs">{label}</p>
          </div>
        ))}
      </div>
      <nav className="flex flex-wrap gap-2">
        {Object.entries(tabs).map(([k, v]) => (
          <button
            key={k}
            className={tab === k ? primary : btn}
            onClick={() => {
              choose('');
              nav({ view: k });
            }}
          >
            {v}
          </button>
        ))}
      </nav>
      <ErrorBox error={error} />
      <section className="card space-y-4 p-5" aria-labelledby="payment-control-title">
        <div>
          <h2 id="payment-control-title" className="text-lg font-bold">Subscription &amp; Payment Control</h2>
          <p className="text-sm">Subscription &amp; Payment Enforcement</p>
          <p className="mt-2 text-sm font-semibold">Current Status: {data.paymentControl.enforcement_enabled ? 'Payment Required' : 'Free Access Enabled'}</p>
          <p className="mt-1 text-sm">{data.paymentControl.enforcement_enabled
            ? 'Payment enforcement is enabled. Customers must complete payment before receiving paid subscription access.'
            : 'Payment enforcement is disabled. Customers can select any subscription plan and access its corresponding agents without payment.'}</p>
        </div>
        <label className="flex items-center gap-3 font-semibold">
          <input type="checkbox" checked={data.paymentControl.enforcement_enabled} disabled={busy}
            onChange={(e) => {
              const enabled = e.target.checked;
              const message = enabled
                ? 'Enable payment enforcement? Existing promotional subscriptions remain active until their current term ends; new plan selections will require payment.'
                : 'Disable payment enforcement? Customers can activate plans without payment, with each plan’s limits and agent allocation still enforced.';
              if (window.confirm(message)) act('payment-control', { enforcement_enabled: enabled, reason });
            }} />
          PAYMENT ENFORCEMENT {data.paymentControl.enforcement_enabled ? 'ON' : 'OFF'}
        </label>
        <label className="block max-w-xl text-sm">Reason for change (optional)
          <input className="input mt-1" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        <details>
          <summary className="cursor-pointer text-sm font-semibold">Affected promotional accounts ({data.promotionalAccounts.length})</summary>
          <p className="my-2 text-xs">When enforcement is turned back on, active promotional subscriptions are grandfathered until their listed expiry. No workspace, conversation, Brain, agent, session, or history is removed.</p>
          <ul className="max-h-48 space-y-1 overflow-auto text-sm">
            {data.promotionalAccounts.map((a) => <li key={a.id}>{a.email} · {a.plan} · ends {new Date(a.ends).toLocaleDateString()}</li>)}
            {!data.promotionalAccounts.length && <li>No active promotional accounts.</li>}
          </ul>
        </details>
        <details>
          <summary className="cursor-pointer text-sm font-semibold">Recent setting changes ({data.paymentControlAudit.length})</summary>
          <ul className="max-h-48 space-y-1 overflow-auto text-sm">
            {data.paymentControlAudit.map((a, i) => <li key={i}>{a.previous_enabled ? 'ON' : 'OFF'} → {a.new_enabled ? 'ON' : 'OFF'} · {a.admin || 'Former admin'} · {new Date(a.created_at).toLocaleString()}{a.reason ? ` · ${a.reason}` : ''}</li>)}
          </ul>
        </details>
      </section>
      <section className="card space-y-3 p-5" aria-labelledby="test-subscription-title">
        <div>
          <h2 id="test-subscription-title" className="text-lg font-bold">Super Admin paid-plan test</h2>
          <p className="text-sm">Start a one-day simulated Workspace subscription on your Super Admin account. It uses the plan’s agents, model tier, limits and credits. No payment, invoice or revenue is recorded.</p>
        </div>
        {data.testSubscription ? <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">
          <p><strong>Testing {data.testSubscription.name}</strong> · {data.testSubscription.agents?.join(', ')} · ends {new Date(data.testSubscription.ends).toLocaleString()}</p>
          <button className={btn} disabled={busy} onClick={() => act('test-subscription/stop', { id: data.testSubscription.id })}>End test subscription</button>
        </div> : <div className="flex flex-wrap gap-2">
          <select className="input max-w-sm" value={testPlan || data.plans.find((p) => p.kind === 'workspace' && !p.archived)?.code || ''} onChange={(e) => setTestPlan(e.target.value)}>
            {data.plans.filter((p) => p.kind === 'workspace' && !p.archived).map((p) => <option key={p.code} value={p.code}>{p.name} · {p.agent_limit} slots · {Number(p.tokens).toLocaleString()} credits{p.enabled ? '' : ' · sales disabled'}</option>)}
          </select>
          <button className="btn btn-green btn-sm" disabled={busy || !data.plans.some((p) => p.kind === 'workspace' && !p.archived)} onClick={() => act('test-subscription', { code: testPlan || data.plans.find((p) => p.kind === 'workspace' && !p.archived)?.code })}>Start simulated subscription</button>
        </div>}
      </section>
      {tab==='plans' && data.memberOffer && <MemberOffer {...props}/>}
      {['plans', 'credits'].includes(tab) && (
        <>
          {pick(plans, 'Create New Plan')}
          <p className="text-sm">
            Prices use minor units. 1900 USD cents means $19. Existing terms keep their original settings. Confirm your
            payment account supports the chosen currency before enabling sales.
          </p>
          <Plan key={key + tab} initial={plans.find((p) => p.code === key) || blank} {...props} />
        </>
      )}
      {tab === 'models' && (
        <>
          <select className="input" value={model?.id || ''} onChange={(e) => choose(e.target.value)}>
            {data.models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.code} · {m.label}
              </option>
            ))}
          </select>
          {model && <Model key={model.id} initial={model} {...props} />}
        </>
      )}
      {['market', 'addons'].includes(tab) && (
        <>
          {pick(data.agents, 'Choose an agent')}
          {agent && <Agent key={agent.id} initial={agent} {...props} />}
        </>
      )}
      {tab === 'plugins' && (
        <>
          <p className="break-all text-sm">OAuth callback · {data.plugins[0]?.redirect}</p>
          {data.plugins.map((p) => (
            <Plugin key={p.provider} p={p} {...props} />
          ))}
        </>
      )}
      {tab === 'analytics' && <Analytics data={data} />}
      {['subscriptions', 'assignments'].includes(tab) && (
        <>
          <Report items={data.metrics.packages} />
          {data.customers.map((p) => (
            <div className="card flex flex-wrap items-center justify-between gap-2 break-all p-4 text-sm" key={p.id}>
              <div>
                <strong>
                  {p.email} · {p.name}
                </strong>
                {p.access_source === 'admin_test' && <p className="font-semibold text-amber-800">Super Admin simulated test · no invoice or revenue</p>}
                <p>
                  {p.balance} tokens · {p.requests} requests · {p.executions} executions · Ends{' '}
                  {new Date(p.ends).toLocaleDateString()}
                </p>
                <p>{p.agents.join(', ')}</p>
              </div>
              {p.stopped_at ? (
                'Stopped'
              ) : (
                <button
                  className={btn}
                  disabled={busy}
                  onClick={() => confirm('End this term immediately?') && act(p.access_source === 'admin_test' ? 'test-subscription/stop' : 'stop', { id: p.id })}
                >
                  {p.access_source === 'admin_test' ? 'End test' : 'Stop access'}
                </button>
              )}
            </div>
          ))}
        </>
      )}
      {tab === 'payments' && (
        <>
          <p>
            Expense estimates in micro USD · Models {t.models} · Plugins {t.plugins} · Hosting and storage {t.overhead}
          </p>
          {data.invoices.map((i) => (
            <article
              className="card flex flex-wrap items-center justify-between gap-2 break-all p-4 text-sm"
              key={i.reference}
            >
              <div>
                {i.name} · {format(i.amount, i.currency)} · {i.status} {i.refund_status}
                <p>{i.reference}</p>
              </div>
              {i.status === 'paid' && !i.refund_status && (
                <button
                  className={btn}
                  disabled={busy}
                  onClick={() =>
                    confirm('Request a full refund through Paystack?') && act('refund', { reference: i.reference })
                  }
                >
                  Request refund
                </button>
              )}
            </article>
          ))}
        </>
      )}
      {tab === 'ideas' && (
        <>
          <div className="card space-y-3 p-5">
            <strong>Improvement Centre</strong>
            <p className="text-sm">
              Automatic reviews run every six hours. An optional hosted analyst receives aggregate metrics. Approval
              records a decision only.
            </p>
            <select
              aria-label="Analyst"
              className="input"
              value={data.policy.advisor || ''}
              onChange={(e) => act('policy', { ...data.policy, advisor: e.target.value || null })}
            >
              <option value="">Rules only</option>
              {data.models
                .filter((m) => m.enabled)
                .map((m) => (
                  <option value={m.id} key={m.id}>
                    {m.label}
                  </option>
                ))}
            </select>
            <button className={primary} disabled={busy} onClick={() => act('analyze', {})}>
              Analyze now
            </button>
          </div>
          {!data.ideas.length && <p>No recommendations yet.</p>}
          {data.ideas.map((i) => (
            <article key={i.id} className="card space-y-2 break-words p-5 text-sm">
              <strong>
                {i.proposal.problem} · {i.status}
              </strong>
              {Object.entries(i.proposal)
                .filter(([k]) => k !== 'problem')
                .map(([k, v]) => (
                  <p key={k}>
                    <b className="capitalize">{k}</b> · {v}
                  </p>
                ))}
              {i.status === 'pending' &&
                ['approved', 'rejected'].map((status) => (
                  <button
                    key={status}
                    className={btn}
                    disabled={busy}
                    onClick={() => act('review', { id: i.id, status })}
                  >
                    {status === 'approved' ? 'Approve' : 'Reject'}
                  </button>
                ))}
            </article>
          ))}
          <Report items={data.feedback} />
        </>
      )}
    </section>
  );
}
