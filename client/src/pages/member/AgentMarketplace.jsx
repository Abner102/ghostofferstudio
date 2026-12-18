import BusinessBrain from './BusinessBrain';
import { useEffect, useMemo, useState } from 'react';
import { Search, Sparkles, PlugZap, XCircle, Play, Pause, Settings2, RefreshCw } from 'lucide-react';
import { api, API_URL } from '../../lib/api';
import { EmptyState, ErrorBox, Modal, PageLoader, useApi } from '../../components/ui';
import { useSearchParams } from 'react-router-dom';

const money = (minor, currency) => new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(Number(minor) / 100);
function isQuestionVisible(question, questions, answers) {
  const rule = question.conditional_visibility || {};
  const dependency = rule.questionId || rule.dependsOn || rule.depends_on;
  if (!dependency) return true;
  const parent = questions.find((item) => item.id === dependency || item.title === dependency);
  if (!parent) return true;
  const actual = answers[parent.id]; const expected = rule.equals ?? rule.value; const operator = rule.operator || 'equals';
  if (operator === 'filled') return actual !== undefined && actual !== null && actual !== '' && (!Array.isArray(actual) || actual.length > 0);
  if (operator === 'not_equals') return actual !== undefined && String(actual) !== String(expected);
  if (operator === 'includes') return Array.isArray(actual) ? actual.includes(expected) : String(actual || '').includes(String(expected || ''));
  return expected === undefined ? Boolean(actual) : String(actual) === String(expected);
}

export default function AgentMarketplace() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { data, loading, error, reload } = useApi(() => api('/member/agents'));
  const [search, setSearch] = useState('');
  const [folder, setFolder] = useState('all');
  const [sort, setSort] = useState('name');
  const [selected, setSelected] = useState(null);
  const [subscriptions, setSubscriptions] = useState([]);
  const [form, setForm] = useState(null);
  const [answers, setAnswers] = useState({});
  const [task, setTask] = useState('');
  const [executions, setExecutions] = useState([]);
  const [connections, setConnections] = useState([]);
  const [message, setMessage] = useState('');
  const [thread,setThread]=useState(null);
  const [view, setView] = useState('marketplace');
  const [busy, setBusy] = useState(false);
  const [providerSetting, setProviderSetting] = useState(null);
  const [providerForm, setProviderForm] = useState({ provider: 'openai', model: '', api_key: '' });
  const refresh = async () => {
    const [sub, exec, conn] = await Promise.all([api('/member/agent-subscriptions'), api('/member/agent-executions'), api('/oauth/connections')]);
    setSubscriptions(sub.items); setExecutions(exec.items); setConnections(conn.items);
  };
  useEffect(() => { refresh().catch(() => {}); }, []);
  useEffect(() => {
    const reference = searchParams.get('reference');
    if (!reference) return;
    setBusy(true);
    api(`/payments/agent/verify/${encodeURIComponent(reference)}`).then((r) => {
      if(r.paid && r.billing?.agent_id){ window.location.replace('/dashboard/ai/workspace?agent='+r.billing.agent_id);return; }
      setMessage(r.paid ? 'Payment verified. Your agent subscription is active; complete setup to get started.' : 'Payment is being checked. Your subscription will activate after verification.');
      setSearchParams({}, { replace: true }); return refresh();
    }).catch((e) => setMessage(e.message)).finally(() => setBusy(false));
  }, [searchParams, setSearchParams]);
  useEffect(() => {
    if (!selected) { setForm(null); return; }
    api(`/member/agents/${selected.id}/questionnaire`).then((r) => { setForm(r); setAnswers(r.answers || {}); }).catch(() => setForm(null));
  }, [selected]);
  const folders = useMemo(() => [...new Map((data?.items || []).filter((a) => a.folder_id).map((a) => [a.folder_id, a.folder_name])).entries()], [data]);
  const items = useMemo(() => (data?.items || []).filter((a) =>
    (folder === 'all' || a.folder_id === folder) && `${a.name} ${a.description} ${a.capabilities.join(' ')}`.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => sort === 'price_asc' ? a.price_minor - b.price_minor : sort === 'price_desc' ? b.price_minor - a.price_minor : a.name.localeCompare(b.name)),
  [data, folder, search, sort]);

  useEffect(()=>{
    const requested=searchParams.get('agent');
    if(requested && data?.items) setSelected(data.items.find(a=>a.id===requested)||null);
  },[searchParams,data]);
  const current = subscriptions.find((s) => s.agent_id === selected?.id);
  useEffect(() => {
    if (!current?.access_basis) { setProviderSetting(null); setProviderForm({ provider: 'openai', model: '', api_key: '' }); return; }
    api(`/member/agent-subscriptions/${current.id}/model-provider`).then((setting) => {
      setProviderSetting(setting);
      setProviderForm({ provider: setting.provider || setting.available_providers[0]?.id || '', model: setting.model || '', api_key: '' });
    }).catch(() => setProviderSetting(null));
  }, [current?.id, current?.status]);
  const subscribe = async (period) => {
    setBusy(true); setMessage('');
    try { const r = await api(`/member/agents/${selected.id}/checkout`, { method: 'POST', body: { period } }); if (r.authorizationUrl) window.location.assign(r.authorizationUrl); else { window.location.assign('/dashboard/ai/workspace?agent='+selected.id); } }
    catch (e) { setMessage(e.message); } finally { setBusy(false); }
  };
  const saveAnswers = async () => { setBusy(true); try { await api(`/member/agents/${selected.id}/configuration`, { method: 'PUT', body: { answers } }); setMessage('Setup saved.'); await refresh(); } catch (e) { setMessage(e.message); } finally { setBusy(false); } };
  const control = async (action) => { setBusy(true); try { await api(`/member/agents/${selected.id}/${action}`, { method: 'POST', body: {} }); setMessage(`Agent ${action === 'activate' ? 'activated' : 'paused'}.`); await refresh(); } catch (e) { setMessage(e.message); } finally { setBusy(false); } };
  const saveProvider = async () => { if (!current) return; setBusy(true); setMessage(''); try { const saved = await api(`/member/agent-subscriptions/${current.id}/model-provider`, { method: 'PUT', body: providerForm }); setProviderSetting({ ...providerSetting,...saved, configured: true }); setProviderForm((v) => ({ ...v, api_key: '' })); setMessage('Provider settings saved securely.'); } catch (e) { setMessage(e.message); } finally { setBusy(false); } };
  const clearProvider = async () => { if (!current) return; setBusy(true); try { await api(`/member/agent-subscriptions/${current.id}/model-provider`, { method: 'DELETE' }); setProviderSetting((v) => ({ ...v, provider: null, model: '', configured: false })); setMessage('Saved provider credential removed.'); } catch (e) { setMessage(e.message); } finally { setBusy(false); } };
  const run = async () => { setBusy(true); try { const r = await api(`/member/agents/${selected.id}/run`, { method: 'POST', body: { task } }); setThread({...r,agent_id:selected.id});setSelected(null);setView('brain');setMessage(''); setTask(''); await refresh(); } catch (e) { setMessage(e.message); } finally { setBusy(false); } };
  const uploadSetupFile = async (question, file) => {
    if (!file) return; setBusy(true); setMessage('Uploading private setup file…');
    try {
      const sig = await api(`/member/agents/${selected.id}/files/signature`, { method: 'POST', body: { filename: file.name, content_type: file.type || 'application/octet-stream', bytes: file.size } });
      const form = new FormData(); form.append('file', file); form.append('api_key', sig.apiKey); form.append('timestamp', String(sig.timestamp)); form.append('signature', sig.signature); form.append('folder', sig.folder); form.append('type', sig.type);
      const response = await fetch(sig.uploadUrl, { method: 'POST', body: form }); const asset = await response.json(); if (!response.ok) throw new Error(asset.error?.message || 'Upload failed.');
      const saved = await api(`/member/agents/${selected.id}/files`, { method: 'POST', body: { public_id: asset.public_id, version: asset.version, signature: asset.signature, resource_type: asset.resource_type, type: asset.type, bytes: asset.bytes, format: asset.format, original_filename: asset.original_filename || file.name, content_type: file.type || 'application/octet-stream' } });
      setAnswers((v) => ({ ...v, [question.id]: saved.item.answer })); setMessage('Private setup file uploaded.');
    } catch (e) { setMessage(e.message); } finally { setBusy(false); }
  };

  if (loading) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  return (
    <div>
      <div className="mb-6"><h1 className="text-2xl font-bold text-slate-900">Ghost AI Agent Marketplace</h1><p className="mt-1 text-sm text-slate-600">Browse agents published by Ghost Offers Studio. Each agent runs on our private backend. Use an eligible MCP plan to connect ChatGPT or Claude. Individual agents may require a separate subscription.</p></div>
      {message && <p role="status" className="mb-4 rounded-lg bg-blue-50 p-3 text-sm text-blue-800">{message}</p>}
      <section className="card mb-5 space-y-3 p-4">
        <h2 className="font-semibold text-slate-900">Connect an AI platform</h2>
        <p className="text-sm text-slate-600">Copy a server URL into the remote MCP connector in your AI app. Sign in here and choose permissions. Connector availability depends on your plan.</p>
        <div className="flex flex-wrap gap-2">{[['ChatGPT','/mcp'],['Claude','/api/mcp/claude'],['Other MCP','/api/mcp/client']].map(([name,path])=>
          <button key={path} className="btn btn-outline btn-sm" onClick={async()=>{
            const url=(API_URL||window.location.origin)+path;
            try{await navigator.clipboard.writeText(url);setMessage(name+' URL copied.');}catch{setMessage(url);}
          }}>Copy {name} URL</button>)}</div>
      </section>
      <div className="mb-4 flex flex-wrap gap-2 border-b pb-3"><button className={`btn btn-sm ${view === 'marketplace' ? 'btn-green' : 'btn-outline'}`} onClick={() => setView('marketplace')}>Browse agents</button><button className={`btn btn-sm ${view==='brain'?'btn-green':'btn-outline'}`} onClick={()=>{setThread(null);setView('brain');}}>Business Brain & conversations</button><button className={`btn btn-sm ${view === 'mine' ? 'btn-green' : 'btn-outline'}`} onClick={() => setView('mine')}>My AI Agents ({subscriptions.filter(s=>s.access_basis).length})</button><button className={`btn btn-sm ${view === 'connections' ? 'btn-green' : 'btn-outline'}`} onClick={() => setView('connections')}>AI connections ({connections.filter((c) => c.status === 'active').length})</button></div>
      <a href="/dashboard/ai/plans" className="btn btn-outline btn-sm">Compare agent plans, included agents and tokens</a>
      {view==='brain'? <BusinessBrain start={thread} subscriptions={subscriptions.filter(s=>s.access_basis&&data.items.some(a=>a.id===s.agent_id))}/> : view === 'connections' ? <section className="card divide-y">{connections.map((c) => <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 p-4"><div><strong className="capitalize">{c.client_name || c.provider}</strong><p className="text-xs">{c.scopes?.join(" · ")}</p><p className="text-sm text-slate-500">{c.status} · connected {new Date(c.created_at).toLocaleDateString()} · last active {c.last_seen_at ? new Date(c.last_seen_at).toLocaleString() : 'not yet used'}</p></div>{c.status === 'active' && <button className="btn btn-outline btn-sm text-red-700" onClick={async () => { await api(`/oauth/connections/${c.id}`, { method: 'DELETE' }); await refresh(); }}>Revoke connection</button>}</div>)}{!connections.length && <EmptyState icon={PlugZap} title="No AI connections" text="Connect ChatGPT or Claude from the buttons above. Requires an active MCP subscription." />}</section> : view === 'mine' ? <section className="card divide-y">{subscriptions.length ? subscriptions.map((s) => <div key={s.id} className="flex flex-wrap items-center gap-3 p-4"><div className="min-w-0 flex-1"><h2 className="font-semibold text-slate-900">{s.name}</h2><p className="text-sm text-slate-600">{s.status} subscription · {s.execution_status} · {s.currency} {Number(s.price_minor).toLocaleString()} / {s.billing_period}</p><p className="text-xs text-slate-500">{s.current_period_end ? `Renews or expires ${new Date(s.current_period_end).toLocaleDateString()}` : 'No expiry date'}</p></div><button className="btn btn-outline btn-sm" onClick={() => setSelected(data.items.find((a) => a.id === s.agent_id))}>Manage agent</button>{!s.plan_assignment && ['active','trialing','past_due'].includes(s.status) && <button className="btn btn-outline btn-sm text-red-700" onClick={async () => { const result = await api(`/member/agent-subscriptions/${s.id}/cancel`, { method: 'POST', body: {} }); if (result.item?.manage_url) window.location.assign(result.item.manage_url); else setMessage(result.item?.cancel_at_period_end ? 'Cancellation requested. Access remains until the current billing period ends.' : 'Subscription cancelled.'); await refresh(); }}>Cancel</button>}</div>) : <EmptyState icon={Sparkles} title="No agent subscriptions" text="Browse the marketplace to choose an agent." />}</section> : <>
      <div className="mb-5 grid gap-3 sm:grid-cols-[1fr_auto_auto]">
        <div className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input className="input pl-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search agents and capabilities" /></div>
        <select className="input" value={folder} onChange={(e) => setFolder(e.target.value)}><option value="all">All categories</option>{folders.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
        <select className="input" value={sort} onChange={(e) => setSort(e.target.value)}><option value="name">Sort by name</option><option value="price_asc">Price: low to high</option><option value="price_desc">Price: high to low</option></select>
      </div>
      {items.length ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{items.map((agent) => <article key={agent.id} className="card overflow-hidden">
        <div className="flex aspect-[16/7] items-center justify-center bg-gradient-to-br from-slate-100 to-green-50">{agent.cover_url ? <img src={agent.cover_url} alt="" className="h-full w-full object-cover" /> : <Sparkles className="h-9 w-9 text-emerald-700" />}</div>
        <div className="p-5"><div className="flex items-center justify-between"><p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">{agent.folder_name || 'AI agent'}</p>{agent.subscription_status && <span className="rounded-full bg-blue-50 px-2 py-1 text-xs text-blue-800">{agent.subscription_status}</span>}</div><h2 className="mt-1 text-lg font-bold text-slate-900">{agent.name}</h2><p className="mt-2 line-clamp-3 text-sm text-slate-600">{agent.description}</p><p className="mt-2 text-xs text-slate-600">{agent.use_cases||agent.capabilities.join(' · ')}</p>
          <p className="mt-2 text-xs text-slate-500">Agent setup and workflows included · Workspace and MCP plans sold separately · Business interview required for personalization</p><p className="mt-1 text-xs">{agent.integrations?.join(' · ')}</p>
          <div className="mt-4 flex flex-wrap gap-1.5">{agent.capabilities.slice(0, 3).map((cap) => <span key={cap} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600">{cap}</span>)}</div>
          <div className="mt-5 flex items-end justify-between gap-3"><div><p className="text-xl font-bold text-slate-900">{agent.sales_mode==='exclusive'?'Included in plans':agent.sales_mode==='addon'?money(agent.addon_price,agent.currency)+' add-on':agent.plan_only ? agent.included_tier.toUpperCase() : Number(agent.price_minor) === 0 ? 'Free' : money(agent.price_minor, agent.currency)}</p><p className="text-xs text-slate-500">{agent.plan_only ? 'Membership required' : Number(agent.price_minor) === 0 ? 'No charge' : agent.billing_period.replace('_', ' ')}</p></div><button className="btn btn-outline" onClick={() => { setMessage(''); setSelected(agent); }}>View details</button></div>
        </div>
      </article>)}</div> : <EmptyState icon={Sparkles} title="No agents found" text={search || folder !== 'all' ? 'Try changing your search or category.' : 'New agents will appear here when published.'} />}
      </>}
      <Modal open={Boolean(selected)} onClose={() => setSelected(null)} title={selected?.name || 'Agent details'}>
        {selected && <div className="max-h-[70vh] space-y-4 overflow-y-auto pr-1"><p className="text-sm leading-6 text-slate-600">{selected.description}</p><h3 className="font-semibold text-slate-900">Capabilities</h3><ul className="list-inside list-disc space-y-1 text-sm text-slate-600">{selected.capabilities.map((cap) => <li key={cap}>{cap}</li>)}</ul>
          <div className="rounded-xl bg-slate-50 p-4"><p className="text-sm text-slate-500">Price</p><p className="text-xl font-bold text-slate-900">{selected.sales_mode==='exclusive'?'Included in plans':selected.sales_mode==='addon'?money(selected.addon_price,selected.currency)+' add-on':selected.plan_only ? selected.included_tier.toUpperCase()+' membership' : Number(selected.price_minor) === 0 ? 'Free' : `${money(selected.price_minor, selected.currency)} / ${selected.billing_period.replace('_', ' ')}`}</p>{selected.yearly_price_minor != null && <p className="text-sm">Yearly: {money(selected.yearly_price_minor, selected.currency)}</p>}{selected.usage_limit && <p className="mt-1 text-sm text-slate-600">Up to {selected.usage_limit} executions per billing period</p>}</div>
          {message && <p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-800">{message}</p>}
          {!current?.access_basis && selected.sales_mode==='exclusive'?<a className="btn btn-green" href="/dashboard/ai/plans">Compare plans</a>:!current?.access_basis && selected.plan_only ? <a href="/dashboard/upgrade" className="btn btn-green">View {selected.included_tier?.toUpperCase()} membership</a> : !current?.access_basis ? <div className="flex flex-wrap gap-2"><button className="btn btn-green" disabled={busy} onClick={() => subscribe(selected.billing_period === 'one_time' ? 'one_time' : selected.billing_period)}>{busy ? 'Please wait…' : selected.sales_mode==='addon'?'Buy add-on':Number(selected.price_minor) === 0 ? 'Start free' : 'Subscribe'}</button>{selected.sales_mode!=='addon' && selected.billing_period !== 'yearly' && (selected.yearly_price_minor != null) && <button className="btn btn-outline" disabled={busy} onClick={() => subscribe('yearly')}>Pay yearly</button>}</div> : <div className="rounded-xl border border-slate-200 p-4"><div className="flex items-center justify-between"><strong className="text-slate-900">Subscription: {current.status} · Agent: {current.execution_status}</strong><button className="btn btn-outline" disabled={busy} onClick={() => control(current.execution_status === 'active' ? 'pause' : 'activate')}>{current.execution_status === 'active' ? <><Pause className="mr-1 inline h-4 w-4" />Pause</> : <><Play className="mr-1 inline h-4 w-4" />Activate</>}</button></div>
            <a className="btn btn-outline btn-sm" href={'/dashboard/ai/workspace?agent='+selected.id}>Business interview and model settings</a>
            {(providerSetting?.byok||providerSetting?.configured||providerSetting?.server_provider_available)&&<section className="mt-4 rounded-lg bg-amber-50 p-3"><h3 className="font-semibold text-amber-950">Model provider for this agent</h3><p className="mt-1 text-xs leading-5 text-amber-900">Your ChatGPT or Claude account connection does not provide API credits to the Ghost AI backend. Agent model usage is billed separately by the model provider. Local workflows run without a key. Saving a key authorizes this provider to receive the request, setup answers, relevant business data and conversation context for model runs. Your key takes priority over a permitted server model. MCP requires a separate plan.</p><p className="mt-2 text-xs text-amber-950">{providerSetting?.server_provider_available ? `Ghost Offers Studio server provider is configured (${providerSetting.server_provider_type}).` : 'No server model is available.'}</p>
              {providerSetting?.server_provider_available && <label className="mt-2 flex gap-2 text-sm">
                <input type="checkbox" checked={providerSetting.server_approved} onChange={async e=>{
                  const allowed=e.target.checked;
                  try{await api('/member/brain/model/'+current.id,{method:'PUT',body:{model:allowed?providerSetting.server_provider_type:null}});
                    setProviderSetting({...providerSetting,server_approved:allowed});
                  }catch(err){setMessage(err.message);}
                }}/>Allow this server model to process my requests and relevant account context when I have no saved key.
              </label>}
              {providerSetting?.byok?<><div className="mt-3 grid gap-2 sm:grid-cols-2"><select className="input" value={providerForm.provider} onChange={(e) => setProviderForm({ ...providerForm, provider: e.target.value })}>{(providerSetting?.available_providers || []).filter((p) => p.id !== 'openai_compatible').map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select><input className="input" value={providerForm.model} onChange={(e) => setProviderForm({ ...providerForm, model: e.target.value })} placeholder="Provider model ID" /><input className="input sm:col-span-2" type="password" autoComplete="new-password" value={providerForm.api_key} onChange={(e) => setProviderForm({ ...providerForm, api_key: e.target.value })} placeholder={providerSetting?.configured ? 'Enter a new key to replace the saved one' : 'Provider API key'} /></div><div className="mt-2 flex gap-2"><button className="btn btn-outline btn-sm" disabled={busy || !providerForm.provider || !providerForm.api_key || !providerForm.model} onClick={saveProvider}>Save provider key</button>{providerSetting?.configured && <button className="btn btn-ghost btn-sm text-red-700" disabled={busy} onClick={clearProvider}>Remove saved key</button>}</div></>:providerSetting?.configured?<button className="btn btn-sm btn-outline" onClick={clearProvider}>Remove saved key</button>:null}<p className="mt-2 text-xs text-amber-900">These API keys are separate from ChatGPT Plus and Claude plans; check each provider's API billing before use. Ghost Offers Studio does not show customer-provided API charges in its usage totals.</p></section>}
            {form?.questions?.length > 0 && <section className="mt-4 space-y-3"><h3 className="font-semibold"><Settings2 className="mr-1 inline h-4 w-4" />Agent setup</h3>{form.questions.filter((q) => isQuestionVisible(q, form.questions, answers)).map((q) => <label key={q.id} className="block text-sm font-medium text-slate-700">{q.title}{q.is_required ? ' *' : ''}{q.description && <span className="block text-xs font-normal text-slate-500">{q.description}</span>}{q.field_type === 'single_choice' ? <select className="input mt-1" value={answers[q.id] || ''} onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}><option value="">Choose</option>{q.answer_options.map((v) => <option key={v}>{v}</option>)}</select> : q.field_type === 'multiple_choice' ? <select multiple className="input mt-1 min-h-24" value={answers[q.id] || []} onChange={(e) => setAnswers({ ...answers, [q.id]: [...e.target.selectedOptions].map((o) => o.value) })}>{q.answer_options.map((v) => <option key={v}>{v}</option>)}</select> : q.field_type === 'yes_no' ? <select className="input mt-1" value={String(answers[q.id] ?? '')} onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value === '' ? '' : e.target.value === 'true' })}><option value="">Choose</option><option value="true">Yes</option><option value="false">No</option></select> : q.field_type === 'file_upload' ? <div className="mt-1"><input className="input" type="file" accept=".txt,.md,.csv,.json,text/plain,text/markdown,text/csv,application/json" disabled={busy} onChange={(e) => uploadSetupFile(q, e.target.files?.[0])} /><p className="text-xs text-slate-500">TXT, Markdown, CSV or JSON, up to 2 MB. Its text will be sent to the private AI provider when you run this agent.</p></div> : q.field_type === 'long_text' ? <textarea className="input mt-1 min-h-20" value={answers[q.id] ?? ''} onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })} /> : <input className="input mt-1" type={q.field_type === 'number' ? 'number' : q.field_type === 'date' ? 'date' : q.field_type === 'url' ? 'url' : 'text'} value={answers[q.id] ?? ''} onChange={(e) => setAnswers({ ...answers, [q.id]: q.field_type === 'number' ? Number(e.target.value) : e.target.value })} />}</label>)}<button className="btn btn-outline" disabled={busy} onClick={saveAnswers}>Save setup</button></section>}
            <label className="mt-4 block text-sm font-medium">Run this agent<textarea className="input mt-1 min-h-24" value={task} onChange={(e) => setTask(e.target.value)} placeholder="Describe the task for your agent" /></label><button className="btn btn-green mt-2" disabled={busy || !task.trim() || current.execution_status !== 'active'} onClick={run}><Play className="mr-1 inline h-4 w-4" />Run agent</button>
            </div>}
          <section><h3 className="font-semibold">Recent runs</h3>{executions.filter((e) => e.agent_id === selected.id).slice(0, 5).map((e) => <div key={e.id} className="mt-2 rounded-lg border p-3 text-sm"><div className="flex justify-between"><span>{e.status}</span><button aria-label="Refresh runs" onClick={() => refresh()}><RefreshCw className="h-4 w-4" /></button></div><span className="text-xs text-slate-500">{new Date(e.created_at).toLocaleString()}</span></div>)}</section>
          <section className="border-t pt-3"><h3 className="font-semibold">Connect AI platforms · MCP plan</h3><p className="text-xs text-slate-500">An active MCP subscription is required. ChatGPT custom MCP connections require an eligible OpenAI workspace plan; Claude connector availability depends on your Claude plan.</p><div className="mt-2 flex flex-wrap gap-2"><button className="btn btn-outline btn-sm" onClick={() => navigator.clipboard?.writeText(`${API_URL || window.location.origin}/mcp`)}>COPY CHATGPT URL</button><button className="btn btn-outline btn-sm" onClick={() => navigator.clipboard?.writeText(`${API_URL || window.location.origin}/api/mcp/claude`)}>COPY CLAUDE URL</button></div>{connections.map((c) => <div key={c.id} className="mt-2 flex items-center justify-between text-sm"><span>{c.provider} · {c.status}</span><button className="text-red-700" onClick={async () => { await api(`/oauth/connections/${c.id}`, { method: 'DELETE' }); await refresh(); }}><XCircle className="h-4 w-4" /></button></div>)}<p className="mt-2 text-xs text-slate-500"><PlugZap className="mr-1 inline h-4 w-4" />Copy the server URL into your AI platform's remote MCP connector settings. Login and authorize on the Ghost Offers Studio page that opens during setup.</p></section>
        </div>}
      </Modal>
    </div>
  );
}
