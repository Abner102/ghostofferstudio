import BrainAdmin from './BrainAdmin';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardList, FolderPlus, FolderUp, Pencil, Plus, Sparkles, Trash2, Files, Copy } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { ErrorBox, EmptyState, Field, Modal, Notice, PageLoader, Spinner, StatusPill, useApi, useToast } from '../../components/ui';
import { AdminTitle } from './adminKit';
import AgentQuestionnaireBuilder from './AgentQuestionnaireBuilder';

const BLANK_AGENT = {
  folder_id: '', slug: '', name: '', description: '', icon: 'sparkles', cover_url: '', capabilities: [],
  backend_agent_id: '', system_prompt: '', execution_config: {}, price_minor: 0, currency: 'NGN', billing_period: 'monthly',
  yearly_price_minor: '', trial_days: 0, usage_limit: '', status: 'draft',
};
const BLANK_FOLDER = { name: '', slug: '', description: '', parent_folder_id: '' };
const price = (minor, currency) => new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(Number(minor || 0) / 100);

export default function AdminGhostAi({ foldersOnly = false }) {
  const [params, setParams] = useSearchParams();
  const activeView = foldersOnly ? 'folders' : params.get('view') || 'agents';
  const [folders, setFolders] = useState([]);
  const [agents, setAgents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [editingAgent, setEditingAgent] = useState(null);
  const [questionnaireAgent, setQuestionnaireAgent] = useState(null);
  const [filesAgent, setFilesAgent] = useState(null);
  const [editingFolder, setEditingFolder] = useState(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [overview, setOverview] = useState(null);
  const [adminConnections, setAdminConnections] = useState([]);
  const [adminSubscriptions, setAdminSubscriptions] = useState([]);
  const [activity, setActivity] = useState([]);
  const [folderFiles, setFolderFiles] = useState(null);
  const folderPicker = useRef(null);
  const toast = useToast();

  const reload = async () => {
    setLoading(true); setError(null);
    try {
      const [f, a, o, c, s, x] = await Promise.all([
        api('/admin/ghost-ai/folders'), api('/admin/ghost-ai/agents'), api('/admin/ghost-ai/overview'),
        api('/admin/ghost-ai/connections'), api('/admin/ghost-ai/subscriptions'), api('/admin/ghost-ai/activity'),
      ]);
      setFolders(f.items); setAgents(a.items); setOverview(o); setAdminConnections(c.items); setAdminSubscriptions(s.items); setActivity(x.items);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  };
  useEffect(() => { reload(); }, []);

  const visibleAgents = useMemo(() => agents.filter((a) =>
    (status === 'all' || a.status === status) && `${a.name} ${a.description} ${a.slug}`.toLowerCase().includes(search.toLowerCase())), [agents, status, search]);
  const counts = useMemo(() => Object.fromEntries(['draft', 'published', 'disabled'].map((s) => [s, agents.filter((a) => a.status === s).length])), [agents]);

  const saveAgent = async (form) => {
    const body = {
      ...form,
      folder_id: form.folder_id || null,
      cover_url: form.cover_url || null,
      backend_agent_id: form.backend_agent_id || null,
      usage_limit: form.usage_limit === '' ? null : Number(form.usage_limit),
      price_minor: Math.round(Number(form.price_minor)),
      capabilities: form.capabilitiesText.split('\n').map((s) => s.trim()).filter(Boolean),
      execution_config: JSON.parse(form.executionConfigText || '{}'),
    };
    await api(`/admin/ghost-ai/agents${form.id ? `/${form.id}` : ''}`, { method: form.id ? 'PATCH' : 'POST', body });
    toast(form.id ? 'Agent saved.' : 'Agent created.'); setEditingAgent(null); await reload();
  };
  const saveFolder = async (form) => {
    const body = { name: form.name, slug: form.slug, description: form.description || null, parent_folder_id: form.parent_folder_id || null };
    await api(`/admin/ghost-ai/folders${form.id ? `/${form.id}` : ''}`, { method: form.id ? 'PATCH' : 'POST', body });
    toast(form.id ? 'Folder saved.' : 'Folder created.'); setEditingFolder(null); await reload();
  };
  const remove = async (kind, item) => {
    const label = kind === 'agent' ? 'agent' : 'folder';
    if (!window.confirm(`Delete ${label} “${item.name}”?`)) return;
    try { await api(`/admin/ghost-ai/${kind === 'agent' ? 'agents' : 'folders'}/${item.id}`, { method: 'DELETE' }); toast(`${label[0].toUpperCase()}${label.slice(1)} deleted.`); await reload(); }
    catch (e) { toast(e.message, 'error'); }
  };
  const duplicate = async (item) => { try { const r = await api(`/admin/ghost-ai/agents/${item.id}/duplicate`, { method: 'POST', body: {} }); toast('Draft copy created.'); await reload(); setEditingAgent({ ...r.item, cover_url: r.item.cover_url || '', backend_agent_id: r.item.backend_agent_id || '', folder_id: r.item.folder_id || '', usage_limit: r.item.usage_limit ?? '', capabilitiesText: (r.item.capabilities || []).join('\n'), executionConfigText: JSON.stringify(r.item.execution_config || {}, null, 2) }); } catch (e) { toast(e.message, 'error'); } };

  if (loading) return error ? <ErrorBox error={error} onRetry={reload} /> : <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;

  return (
    <div>
      <AdminTitle title="Ghost AI Management" subtitle="Manage real agent listings and their private backend links. New agents start as drafts; nothing is prefilled as operational."
        actions={activeView === 'folders'
          ? <button className="btn btn-green" onClick={() => setEditingFolder({ ...BLANK_FOLDER })}><FolderPlus className="h-4 w-4" /> New folder</button>
          : <div className="flex flex-wrap gap-2"><button className="btn btn-green" onClick={() => setEditingAgent({ ...BLANK_AGENT })}><Plus className="h-4 w-4" /> Create new agent</button><button className="btn btn-outline" onClick={() => folderPicker.current?.click()}><FolderUp className="h-4 w-4" /> Upload agent folder</button><input ref={folderPicker} type="file" className="sr-only" multiple webkitdirectory="" aria-label="Select an agent setup folder from your computer" onChange={(e) => { const files = [...e.target.files]; e.target.value = ''; if (files.length) { setFolderFiles(files); setParams({ view: 'brain' }); } }} /></div>} />
      <div className="mb-5 flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        <button className={`btn btn-sm ${activeView === 'overview' ? 'btn-green' : 'btn-outline'}`} onClick={() => { setParams({ view: 'overview' }); }}>Overview & operations</button>
        <button className={`btn btn-sm ${activeView==='brain'?'btn-green':'btn-outline'}`} onClick={()=>setParams({view:'brain'})}>Upload & Publish Agent</button>
        <button className={`btn btn-sm ${activeView === 'agents' ? 'btn-green' : 'btn-outline'}`} onClick={() => { setParams({}); }}>Agent management</button>
        <button className={`btn btn-sm ${activeView === 'folders' ? 'btn-green' : 'btn-outline'}`} onClick={() => { setParams({ view: 'folders' }); }}>Agent folders</button>
      </div>
      <Notice tone="blue">Publishing requires a backend agent ID. Agent prompts, execution settings and credentials stay on the server and are never included in customer catalog responses.</Notice>

      {activeView==='brain' ? <BrainAdmin agents={agents} refresh={reload} folderFiles={folderFiles} onFolderLoaded={() => setFolderFiles(null)}/> : activeView === 'overview' && overview ? <GhostAiOverview overview={overview} connections={adminConnections} subscriptions={adminSubscriptions} activity={activity} refresh={reload} /> : activeView === 'folders' ? (
        <section className="card mt-5 divide-y divide-slate-100">
          {folders.length ? folders.map((f) => (
            <div key={f.id} className="flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1"><p className="font-semibold text-slate-900">{f.name}</p><p className="text-xs text-slate-500">{f.slug} · {f.agent_count} agents{f.parent_folder_id ? ' · subfolder' : ''}</p>{f.description && <p className="mt-1 text-sm text-slate-600">{f.description}</p>}</div>
              <button className="btn btn-outline btn-sm" onClick={() => setEditingFolder({ ...f, description: f.description || '', parent_folder_id: f.parent_folder_id || '' })}><Pencil className="h-4 w-4" /> Edit</button>
              <button className="btn btn-ghost btn-sm text-red-600" onClick={() => remove('folder', f)} aria-label={`Delete ${f.name}`}><Trash2 className="h-4 w-4" /></button>
            </div>
          )) : <EmptyState icon={FolderPlus} title="No agent folders yet" text="Create folders to organize your marketplace agents." />}
        </section>
      ) : (
        <>
          <div className="my-5 grid gap-3 sm:grid-cols-3">
            {[['Draft', counts.draft], ['Published', counts.published], ['Disabled', counts.disabled]].map(([label, n]) => <div className="card p-4" key={label}><p className="text-sm text-slate-500">{label} agents</p><p className="mt-1 text-2xl font-bold text-slate-900">{n}</p></div>)}
          </div>
          <div className="mb-3 flex flex-wrap gap-2"><input className="input min-w-52 flex-1" placeholder="Search agents" value={search} onChange={(e) => setSearch(e.target.value)} /><select className="input w-auto" value={status} onChange={(e) => setStatus(e.target.value)}><option value="all">All statuses</option><option value="draft">Draft</option><option value="published">Published</option><option value="disabled">Disabled</option></select></div>
          <section className="card divide-y divide-slate-100">
            {visibleAgents.length ? visibleAgents.map((a) => (
              <div className="flex flex-wrap items-center gap-3 p-4" key={a.id}>
                <div className="flex h-12 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100">{a.cover_url ? <img src={a.cover_url} alt="" className="h-full w-full object-cover" /> : <Sparkles className="h-5 w-5 text-slate-500" />}</div>
                <div className="min-w-0 flex-1"><p className="font-semibold text-slate-900">{a.name}</p><p className="truncate text-xs text-slate-500">{a.slug} · {a.folder_name || 'Unfiled'} · {a.capabilities?.length || 0} capabilities</p><p className="mt-1 line-clamp-2 text-sm text-slate-600">{a.description || 'No description yet.'}</p></div>
                <div className="text-right"><p className="font-semibold text-slate-900">{price(a.price_minor, a.currency)}</p><p className="text-xs text-slate-500">{a.billing_period.replace('_', ' ')}</p></div>
                <StatusPill status={a.status} />
                <button className="btn btn-outline btn-sm" onClick={() => setQuestionnaireAgent(a)}><ClipboardList className="h-4 w-4" /> Questionnaire</button>
                <button className="btn btn-outline btn-sm" onClick={() => setFilesAgent(a)}><Files className="h-4 w-4" /> Private files</button>
                <button className="btn btn-outline btn-sm" onClick={() => duplicate(a)}><Copy className="h-4 w-4" /> Duplicate</button>
                <button className="btn btn-outline btn-sm" onClick={() => setEditingAgent({ ...a, cover_url: a.cover_url || '', backend_agent_id: a.backend_agent_id || '', folder_id: a.folder_id || '', usage_limit: a.usage_limit ?? '', capabilitiesText: (a.capabilities || []).join('\n'), executionConfigText: JSON.stringify(a.execution_config || {}, null, 2) })}><Pencil className="h-4 w-4" /> Edit</button>
                <button className="btn btn-ghost btn-sm text-red-600" onClick={() => remove('agent', a)} aria-label={`Delete ${a.name}`}><Trash2 className="h-4 w-4" /></button>
              </div>
            )) : <EmptyState icon={Sparkles} title="No agents found" text={search ? 'Try another search or status.' : 'Create a draft and connect it to a real backend agent before publishing.'} />}
          </section>
        </>
      )}
      <AgentEditor agent={editingAgent} folders={folders} onClose={() => setEditingAgent(null)} onSave={saveAgent} />
      <FolderEditor folder={editingFolder} folders={folders} onClose={() => setEditingFolder(null)} onSave={saveFolder} />
      {questionnaireAgent && <AgentQuestionnaireBuilder agent={questionnaireAgent} onClose={() => setQuestionnaireAgent(null)} />}
      {filesAgent && <AgentFiles agent={filesAgent} onClose={() => setFilesAgent(null)} />}
    </div>
  );
}

function AgentFiles({ agent, onClose }) {
  const [files, setFiles] = useState([]); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const load = async () => setFiles((await api(`/admin/ghost-ai/agents/${agent.id}/files`)).items);
  useEffect(() => { load().catch((e) => setError(e.message)); }, [agent.id]);
  const upload = async (file) => {
    if (!file) return;
    setBusy(true); setError('');
    try {
      const sig = await api(`/admin/ghost-ai/agents/${agent.id}/files/signature`, { method: 'POST', body: { filename: file.name, content_type: file.type || 'application/octet-stream', bytes: file.size } });
      const form = new FormData(); form.append('file', file); form.append('api_key', sig.apiKey); form.append('timestamp', String(sig.timestamp)); form.append('signature', sig.signature); form.append('folder', sig.folder); form.append('type', sig.type);
      const uploadResponse = await fetch(sig.uploadUrl, { method: 'POST', body: form }); const asset = await uploadResponse.json();
      if (!uploadResponse.ok) throw new Error(asset.error?.message || 'Private upload failed.');
      await api(`/admin/ghost-ai/agents/${agent.id}/files`, { method: 'POST', body: { public_id: asset.public_id, version: asset.version, signature: asset.signature, resource_type: asset.resource_type, type: asset.type, bytes: asset.bytes, format: asset.format, original_filename: asset.original_filename || file.name, content_type: file.type || 'application/octet-stream' } });
      await load();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const remove = async (file) => { if (!window.confirm(`Delete private file “${file.original_filename}”?`)) return; try { await api(`/admin/ghost-ai/agents/${agent.id}/files/${file.id}`, { method: 'DELETE' }); await load(); } catch (e) { setError(e.message); } };
  return <Modal open onClose={onClose} title={`Private files · ${agent.name}`} wide>
    <p className="mb-4 text-sm text-slate-600">Files stay in authenticated Cloudinary storage and are never exposed through customer listings or public download URLs. Only safe document types are accepted. Attachments are stored for private agent configuration; the current text model runner does not ingest file contents.</p>
    {error && <ErrorBox error={error} />}
    <label className="btn btn-green mb-4 inline-flex cursor-pointer">{busy ? <Spinner className="h-4 w-4" /> : 'Upload private file'}<input className="sr-only" type="file" accept=".pdf,.txt,.md,.csv,.json,.docx" disabled={busy} onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} /></label>
    <p className="mb-3 text-xs text-slate-500">PDF, TXT, Markdown, CSV, JSON, DOCX · up to 25 MB each. Cloudinary must be configured.</p>
    <div className="divide-y rounded-xl border">{files.map((f) => <div key={f.id} className="flex items-center justify-between gap-3 p-3 text-sm"><span className="min-w-0 flex-1 truncate">{f.original_filename} · {(Number(f.bytes) / 1024 / 1024).toFixed(2)} MB</span><button className="btn btn-ghost btn-sm text-red-700" onClick={() => remove(f)}><Trash2 className="h-4 w-4" />Remove</button></div>)}{!files.length && <p className="p-4 text-sm text-slate-500">No files uploaded for this agent.</p>}</div>
  </Modal>;
}

function GhostAiOverview({ overview, connections, subscriptions, activity, refresh }) {
  const [tab, setTab] = useState('activity');
  const [busy, setBusy] = useState('');
  const metric = (title, value, hint = '') => <div className="card p-4" key={title}><p className="text-xs text-slate-500">{title}</p><p className="mt-1 text-2xl font-bold text-slate-900">{value ?? 0}</p>{hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}</div>;
  const revoke = async (id) => { setBusy(id); try { await api(`/admin/ghost-ai/connections/${id}/revoke`, { method: 'POST', body: {} }); await refresh(); } finally { setBusy(''); } };
  return <div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {[
        ['Total agents', overview.agents.total], ['Published agents', overview.agents.published], ['Draft agents', overview.agents.drafts], ['Disabled agents', overview.agents.disabled],
        ['Agent subscribers', overview.subscriptions.customers], ['Active subscriptions', overview.subscriptions.active], ['Subscription records', overview.subscriptions.total], ['MRR (minor units)', overview.subscriptions.mrr_minor],
        ['Paid invoices', overview.revenue.paid_count], ['Total revenue (minor units)', overview.revenue.total_minor], ['Executions', overview.executions.total], ['Failed executions', overview.executions.failed],
        ['AI cost (micro USD)', overview.executions.cost_microusd], ['ChatGPT connections', connections.filter((c) => c.provider === 'chatgpt' && c.status === 'active').length], ['Claude connections', connections.filter((c) => c.provider === 'claude' && c.status === 'active').length],
      ].map(([title, value]) => metric(title, Number(value).toLocaleString()))}
    </div>
    <div className="mt-6 flex flex-wrap gap-2"><button className={`btn btn-sm ${tab === 'activity' ? 'btn-green' : 'btn-outline'}`} onClick={() => setTab('activity')}>Agent activity</button><button className={`btn btn-sm ${tab === 'subscriptions' ? 'btn-green' : 'btn-outline'}`} onClick={() => setTab('subscriptions')}>Customer subscriptions</button><button className={`btn btn-sm ${tab === 'connections' ? 'btn-green' : 'btn-outline'}`} onClick={() => setTab('connections')}>MCP integrations</button></div>
    {tab === 'activity' && <section className="card mt-3 overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead><tr className="border-b text-xs text-slate-500"><th className="p-3">Time</th><th>Customer</th><th>Agent</th><th>Source</th><th>Status</th><th>Tokens</th></tr></thead><tbody>{activity.map((x) => <tr className="border-b last:border-0" key={x.id}><td className="p-3">{new Date(x.created_at).toLocaleString()}</td><td>{x.email}</td><td>{x.agent_name}</td><td>{x.source}</td><td>{x.status}{x.error_message ? ` · ${x.error_message}` : ''}</td><td>{Number(x.input_tokens) + Number(x.output_tokens)}</td></tr>)}</tbody></table>{!activity.length && <p className="p-4 text-sm text-slate-500">No agent activity yet.</p>}</section>}
    {tab === 'subscriptions' && <section className="card mt-3 divide-y">{subscriptions.map((s) => <div key={s.id} className="flex flex-wrap justify-between gap-2 p-3 text-sm"><div><strong>{s.full_name}</strong> · {s.email}<p className="text-slate-500">{s.agent_name} · {s.billing_period} · {s.status} / {s.execution_status}</p></div><span>{s.currency} {Number(s.price_minor).toLocaleString()} · ends {s.current_period_end ? new Date(s.current_period_end).toLocaleDateString() : 'no expiry'}</span></div>)}{!subscriptions.length && <p className="p-4 text-sm text-slate-500">No subscriptions yet.</p>}</section>}
    {tab === 'connections' && <section className="card mt-3 divide-y">{connections.map((c) => <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"><div><strong>{c.provider}</strong> · {c.full_name} ({c.email})<p className="text-slate-500">{c.status} · connected {new Date(c.created_at).toLocaleString()} · last seen {c.last_seen_at ? new Date(c.last_seen_at).toLocaleString() : 'never'}</p></div>{c.status === 'active' && <button className="btn btn-outline btn-sm text-red-700" disabled={busy === c.id} onClick={() => revoke(c.id)}>{busy === c.id ? 'Revoking…' : 'Revoke'}</button>}</div>)}{!connections.length && <p className="p-4 text-sm text-slate-500">No AI app connections yet.</p>}</section>}
  </div>;
}

function AgentEditor({ agent, folders, onClose, onSave }) {
  const [form, setForm] = useState(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const toast = useToast();
  useEffect(() => { if (agent) setForm({ ...agent, capabilitiesText: agent.capabilitiesText ?? '', executionConfigText: agent.executionConfigText ?? '{}' }); else setForm(null); setError(''); }, [agent]);
  if (!form) return null;
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const save = async (e) => { e.preventDefault(); setBusy(true); setError(''); try { await onSave(form); } catch (e2) { setError(e2.message); toast(e2.message, 'error'); } finally { setBusy(false); } };
  return <Modal open onClose={onClose} title={form.id ? 'Edit agent' : 'Create agent'} wide
    footer={<><button className="btn btn-outline" onClick={onClose}>Cancel</button><button form="ghost-agent-form" className="btn btn-green" disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : 'Save agent'}</button></>}>
    <form id="ghost-agent-form" onSubmit={save} className="grid gap-4 sm:grid-cols-2">
      {error && <div className="sm:col-span-2"><ErrorBox error={error} /></div>}
      <Field label="Agent name"><input className="input" required value={form.name} onChange={(e) => set('name', e.target.value)} /></Field>
      <Field label="Unique agent ID (slug)"><input className="input" required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" value={form.slug} onChange={(e) => set('slug', e.target.value)} placeholder="business-research" /></Field>
      <Field label="Folder"><select className="input" value={form.folder_id || ''} onChange={(e) => set('folder_id', e.target.value)}><option value="">Unfiled</option>{folders.map((f) => <option value={f.id} key={f.id}>{f.name}</option>)}</select></Field>
      <Field label="Icon name"><input className="input" value={form.icon} onChange={(e) => set('icon', e.target.value)} /></Field>
      <div className="sm:col-span-2"><Field label="Description"><textarea className="input" rows={3} value={form.description} onChange={(e) => set('description', e.target.value)} /></Field></div>
      <Field label="Cover image URL"><input className="input" type="url" value={form.cover_url || ''} onChange={(e) => set('cover_url', e.target.value)} placeholder="https://" /></Field>
      <Field label="Backend agent ID" hint="Private ID from your agent engine. Required to publish."><input className="input" value={form.backend_agent_id || ''} onChange={(e) => set('backend_agent_id', e.target.value)} /></Field>
      <div className="sm:col-span-2"><Field label="Capabilities (one per line)"><textarea className="input" rows={4} value={form.capabilitiesText} onChange={(e) => set('capabilitiesText', e.target.value)} placeholder="Competitor research\nWeekly market summary" /></Field></div>
      <div className="sm:col-span-2"><Field label="Private agent instructions" hint="Sent only from the backend to your configured model provider. Never included in the customer catalog or MCP tool descriptions."><textarea className="input" rows={8} required={form.status === 'published'} value={form.system_prompt || ''} onChange={(e) => set('system_prompt', e.target.value)} /></Field></div>
          <Field label="Monthly price (minor units)" hint="For NGN, 1000000 = ₦10,000"><input className="input" type="number" min="0" step="1" value={form.price_minor} onChange={(e) => set('price_minor', e.target.value)} /></Field>
          <Field label="Yearly price (minor units, optional)" hint="Leave blank to offer monthly only"><input className="input" type="number" min="0" step="1" value={form.yearly_price_minor ?? ''} onChange={(e) => set('yearly_price_minor', e.target.value)} /></Field>
      <Field label="Currency"><input className="input" maxLength={3} value={form.currency} onChange={(e) => set('currency', e.target.value.toUpperCase())} /></Field>
      <Field label="Public skills overview"><textarea className="input" maxLength={1000} value={form.public_skills||''} onChange={e=>set('public_skills',e.target.value)}/></Field>
      <Field label="Public workflow overview"><textarea className="input" maxLength={1000} value={form.public_workflows||''} onChange={e=>set('public_workflows',e.target.value)}/></Field>
      <Field label="Included membership" hint="Publishing grants access automatically to eligible members.">
        <select className="input" value={form.included_tier||''} onChange={e=>setForm({...form,included_tier:e.target.value||null,plan_only:!!e.target.value&&!!form.plan_only})}>
          <option value="">Individual subscriptions only</option><option value="vip">VIP and VVIP</option><option value="vvip">VVIP only</option>
        </select>
      </Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!form.plan_only} disabled={!form.included_tier} onChange={e=>set('plan_only',e.target.checked)}/>Require this membership for new customers</label>
      <Field label="Billing period"><select className="input" value={form.billing_period} onChange={(e) => set('billing_period', e.target.value)}><option value="monthly">Monthly</option><option value="yearly">Yearly</option><option value="one_time">One time</option></select></Field>
      <Field label="Trial days (not applied at checkout)" hint="Paystack checkout currently charges immediately; this value is stored for future trial support."><input className="input" type="number" min="0" max="90" value={form.trial_days} onChange={(e) => set('trial_days', e.target.value)} /></Field>
      <Field label="Execution limit per billing period"><input className="input" type="number" min="1" value={form.usage_limit ?? ''} onChange={(e) => set('usage_limit', e.target.value)} placeholder="Unlimited" /></Field>
      <Field label="Status"><select className="input" value={form.status} onChange={(e) => set('status', e.target.value)}><option value="draft">Draft</option><option value="published">Published</option><option value="disabled">Disabled</option></select></Field>
      <div className="sm:col-span-2"><Field label="Execution settings (JSON; server only)"><textarea className="input font-mono text-xs" rows={5} value={form.executionConfigText} onChange={(e) => set('executionConfigText', e.target.value)} /></Field><p className="mt-1 text-xs text-slate-500">Do not put secrets or system prompts here. Configure secrets in the server environment.</p></div>
    </form>
  </Modal>;
}

function FolderEditor({ folder, folders, onClose, onSave }) {
  const [form, setForm] = useState(folder); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { setForm(folder); setError(''); }, [folder]);
  if (!form) return null;
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const save = async (e) => { e.preventDefault(); setBusy(true); setError(''); try { await onSave(form); } catch (e2) { setError(e2.message); } finally { setBusy(false); } };
  const possibleParents = folders.filter((f) => f.id !== form.id);
  return <Modal open onClose={onClose} title={form.id ? 'Edit folder' : 'New agent folder'}
    footer={<><button className="btn btn-outline" onClick={onClose}>Cancel</button><button form="ghost-folder-form" className="btn btn-green" disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : 'Save folder'}</button></>}>
    <form id="ghost-folder-form" onSubmit={save} className="space-y-4">{error && <ErrorBox error={error} />}
      <Field label="Folder name"><input className="input" required value={form.name} onChange={(e) => { const n = e.target.value; set('name', n); if (!form.id) set('slug', n.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')); }} /></Field>
      <Field label="Folder ID (slug)"><input className="input" required value={form.slug} onChange={(e) => set('slug', e.target.value)} /></Field>
      <Field label="Parent folder"><select className="input" value={form.parent_folder_id || ''} onChange={(e) => set('parent_folder_id', e.target.value)}><option value="">Top level</option>{possibleParents.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></Field>
      <Field label="Description"><textarea className="input" rows={2} value={form.description || ''} onChange={(e) => set('description', e.target.value)} /></Field>
    </form>
  </Modal>;
}
