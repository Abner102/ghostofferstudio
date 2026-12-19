import { useState, useEffect } from 'react';
import { Archive, FolderUp, RefreshCw } from 'lucide-react';
import { api } from '../../lib/api';
import { fileData } from '../../lib/brain';
import { useToast } from '../../components/ui';

const request = (path, body, method = 'POST') =>
  api('/admin/ghost-ai/brain' + path, { body, method: body === undefined ? 'GET' : method });
const button = 'btn btn-sm btn-outline';
const size = (n) => (n / 1024).toFixed(1) + ' KB';

export default function BrainAdmin({ agents, refresh, folderFiles = null, onFolderLoaded }) {
  const [agent, pick] = useState(agents[0]?.id || '');
  const [busy, set] = useState(false);
  const [selection, selectFiles] = useState([]);
  const [analysis, setAnalysis] = useState(null);
  const [batch, setBatch] = useState(null);
  const [batchImported, setBatchImported] = useState(null);
  const [preview, setPreview] = useState(null);
  const [sample, setSample] = useState('');
  const [imported, setImported] = useState(null);
  const [integrationCheck, setIntegrationCheck] = useState(null);
  const [setupSlug, setSetupSlug] = useState('');
  const toast = useToast();
  useEffect(() => {
    if (!folderFiles?.length) return;
    if (folderFiles.length > 200 || folderFiles.reduce((n, file) => n + file.size, 0) > 5 * 1024 * 1024 - 100 * 1024) {
      toast('Select at most 200 files totaling 4.9 MiB.', 'error');
      onFolderLoaded?.();
      return;
    }
    selectFiles(folderFiles.map((file) => ({ file, path: file.webkitRelativePath || file.name })));
    setAnalysis(null); setBatch(null); setBatchImported(null); setPreview(null); setImported(null); setIntegrationCheck(null);
    onFolderLoaded?.();
  }, [folderFiles]);
  async function choose(e) {
    const input = [...e.target.files];
    e.target.value = '';
    if (!input.length) return;
    if (input.length > 200 || input.reduce((n, f) => n + f.size, 0) > 5 * 1024 * 1024 - 100 * 1024) return toast('Select at most 200 files totaling 4.9 MiB.', 'error');
    setAnalysis(null); setBatch(null); setBatchImported(null); setPreview(null); setImported(null); setIntegrationCheck(null);
    selectFiles(input.map((file) => ({ file, path: file.webkitRelativePath || file.name })));
  }
  async function analyse() {
    set(true);
    try {
      const files = await Promise.all(selection.map(async ({ file, path }) => ({ path, data: await fileData(file) })));
      const markdownBatch = (files.length === 1 && /\.zip$/i.test(files[0].path)) ||
        (files.length > 1 && files.every((f) => /\.(?:md|markdown)$/i.test(f.path)));
      if (markdownBatch) {
        const result = await request('/setup/analyze-batch', { files });
        if (result.batch_supported !== false) {
          setBatch(result); setAnalysis(null);
          toast(`${result.reports.length} setup files are ready for review${result.duplicates_skipped || result.other_files_skipped ? `; skipped ${result.duplicates_skipped} duplicates and ${result.other_files_skipped} other files` : ''}.`);
          return;
        }
      }
      const result = await request('/setup/analyze', { files });
      setAnalysis(result); setSetupSlug(result.analysis.slug || 'new-agent');
      toast('Agent setup analysis is ready for review.');
    } catch (err) { toast(err.message, 'error'); }
    finally { set(false); }
  }
  async function approveBatch() {
    if (!batch?.reports?.length || !confirm(`Save all ${batch.reports.length} agent setups as private drafts? They will not be visible to customers until individually tested and published.`)) return;
    set(true);
    try {
      const result = await request('/setup/approve-batch', { packages: batch.reports.map((r) => ({ files: r.package, slug: r.analysis.slug })) });
      setBatchImported(result.items); if (result.items[0]) { setImported(result.items[0]); pick(result.items[0].agent_id); }
      await refresh(); toast(`${result.items.length} private agent drafts were saved.`);
    } catch (err) { toast(err.message, 'error'); }
    finally { set(false); }
  }
  async function approve() {
    if (!analysis || !confirm('Approve this blueprint for a private test draft? It will not be visible to customers yet.')) return;
    set(true);
    try {
      const result = await request('/setup/approve', { files: analysis.package, slug: setupSlug });
      setImported(result.items[0]); pick(result.items[0].agent_id); await refresh();
      toast('Approved blueprint saved as a private draft.');
    } catch (err) { toast(err.message, 'error'); }
    finally { set(false); }
  }
  async function test(task) {
    if (!imported) return;
    set(true);
    try {
      const result = await request(`/versions/${imported.id}/preview`, { tier: 'premium', task });
      setPreview({ task, ...result });
    } catch (err) { toast(err.message, 'error'); }
    finally { set(false); }
  }
  async function publish() {
    if (!imported || !preview || !confirm('Publish this tested agent to the marketplace?')) return;
    set(true);
    try {
      await request('/setup/publish', { agent_id: imported.agent_id });
      toast('Agent published to the marketplace.'); setImported(null); await refresh();
    } catch (err) { toast(err.message, 'error'); }
    finally { set(false); }
  }
  async function testIntegrations() {
    if (!analysis) return;
    set(true);
    try { setIntegrationCheck(await request('/setup/integrations', { required: analysis.analysis.required_integrations })); }
    catch (err) { toast(err.message, 'error'); }
    finally { set(false); }
  }
  return (
    <div className="mt-5 grid min-w-0 gap-5">
      <section className="card space-y-3 p-5">
        <h2 className="text-lg font-bold">Create and Publish an Agent</h2>
        <p className="max-w-3xl text-sm text-slate-600">
          Follow four steps: choose a folder or ZIP, analyse it, approve the draft, then test and publish. Uploaded scripts are never run. Up to 200 files and 4.9 MiB per upload.
        </p>
        <div className="flex flex-wrap gap-2">
          <label className={`${button} btn-green`}>
            <FolderUp size={16} /> Browse Computer · Select Agent Setup Folder
            <input type="file" className="sr-only" disabled={busy} multiple webkitdirectory="" onChange={choose} />
          </label>
          <label className={button}>
            <Archive size={16} />
            Choose ZIP archive
            <input type="file" className="sr-only" disabled={busy} accept=".zip,application/zip" onChange={choose} />
          </label>
          {selection.length > 0 && <button className={button} disabled={busy} onClick={() => { selectFiles([]); setAnalysis(null); setBatch(null); setBatchImported(null); setImported(null); }}>Remove selection</button>}
          {selection.length > 0 && <button className="btn btn-green btn-sm" disabled={busy} onClick={analyse}>{busy ? 'Analysing setup…' : 'Analyse Setup Files'}</button>}
          {busy && <span role="status">Uploading files securely and analysing…</span>}
        </div>
        {selection.length > 0 && <div className="max-h-48 overflow-auto rounded-lg border p-3 text-xs"><p className="mb-2 font-semibold">{selection[0].path.split('/')[0]} · {selection.length} files · {(selection.reduce((n, x) => n + x.file.size, 0) / 1024).toFixed(1)} KB</p>{selection.map((x) => <p key={x.path} className="break-all">{x.path}</p>)}</div>}
        {batch && <div className="space-y-4 rounded-xl border border-amber-300 bg-amber-50/50 p-4 text-sm">
          <div><h3 className="text-lg font-bold">Review agent setups · {batch.reports.length} agents</h3>
            <p>Each Markdown file becomes a separate private draft. Exact duplicate files are skipped ({batch.duplicates_skipped}); other file types skipped: {batch.other_files_skipped}. Review the generated identities and instructions before saving.</p></div>
          <div className="grid gap-3 md:grid-cols-2">{batch.reports.map((r) => <article className="rounded-lg border bg-white p-3" key={r.analysis.slug}>
            <h4 className="font-bold">{r.analysis.name || r.analysis.slug}</h4><p className="text-xs text-slate-500">{r.files[0]?.path} · {r.analysis.slug}</p>
            <p className="mt-2">{r.analysis.description}</p>
            <p className="mt-2"><strong>Purpose:</strong> {r.analysis.role || r.analysis.responsibilities?.slice(0, 2).join('; ') || 'Review generated instructions'}</p>
            <details className="mt-2"><summary className="cursor-pointer font-semibold">Review generated instructions</summary><pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded bg-slate-50 p-2 text-xs">{r.analysis.generated_instructions}</pre></details>
            {r.analysis.warnings?.length > 0 && <p className="mt-2 text-amber-800">{r.analysis.warnings.join(' · ')}</p>}
          </article>)}</div>
          {batchImported && <p role="status" className="font-semibold text-emerald-800">Saved {batchImported.length} private drafts. Select each draft below to test it before publishing.</p>}
          {!batchImported && <button className="btn btn-green" disabled={busy} onClick={approveBatch}>{busy ? 'Saving drafts…' : `Approve ${batch.reports.length} Setups as Private Drafts`}</button>}
        </div>}
        {analysis && <SetupReport analysis={analysis.analysis} files={analysis.files} busy={busy} imported={imported} preview={preview} integrationCheck={integrationCheck} testIntegrations={testIntegrations} sample={sample} setSample={setSample} slug={setupSlug} setSlug={setSetupSlug} approve={approve} test={test} publish={publish} />}
      </section>
      {agent && (
        <section className="card min-w-0 space-y-4 p-5">
          <label className="block font-semibold">
            Agent version history
            <select className="input mt-2" value={agent} onChange={(e) => pick(e.target.value)}>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {a.status}
                </option>
              ))}
            </select>
          </label>
          <Versions key={agent} agent={agent} refresh={refresh} />
          <form
            className="flex flex-wrap items-end gap-2 border-t pt-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const data = Object.fromEntries(new FormData(e.target));
              try {
                await request('/grant', { agent_id: agent, email: data.email, days: Number(data.days) });
                toast('Access granted.');
                await refresh();
              } catch (err) {
                toast(err.message, 'error');
              }
            }}
          >
            <label className="text-sm">
              Customer email
              <input className="input" required type="email" name="email" />
            </label>
            <label className="text-sm">
              Days of access
              <input className="input" name="days" type="number" min="1" max="3650" required defaultValue="30" />
            </label>
            <button className={button}>Grant access</button>
          </form>
        </section>
      )}
      <Operations />
    </div>
  );
}

function SetupReport({ analysis: a, files, busy, imported, preview, integrationCheck, testIntegrations, sample, setSample, slug, setSlug, approve, test, publish }) {
  const list = (title, items) => <div><h3 className="font-semibold">{title}</h3>{items?.length ? <ul className="list-disc pl-5">{items.map((x, i) => <li key={i}>{typeof x === 'string' ? x : JSON.stringify(x)}</li>)}</ul> : <p className="text-slate-500">None detected.</p>}</div>;
  const cases = [
    ['Preview Agent', `A customer asks: “${a.role || a.name} — what work can you help me with?” Explain your role and ask one useful follow-up.`],
    ['Start Test Conversation', 'I am a sample customer. Introduce yourself and help me with a simple task that fits your role.'],
    ['Test Onboarding', `Start the specialised onboarding for this agent. Ask the first unanswered question. Existing sample customer data: business name Example Co; audience local small businesses.`],
    ['Test Business Brain', 'Use only the provided sample Business Brain: Example Co serves local small businesses. Explain which relevant fact you used and what information is missing.'],
    ['Test Agent Workflow', `Follow your operating procedure to complete a sample ${a.role || 'business'} task. Show steps and the deliverable; do not perform external actions.`],
  ];
  return <div className="space-y-4 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 text-sm">
    <h3 className="text-lg font-bold">Agent Setup Testing Centre</h3>
    <div className="grid gap-2 sm:grid-cols-3" aria-label="Agent publishing steps">
      <div className="rounded-lg bg-white p-3"><strong>1. Review</strong><p className="text-xs text-slate-600">Check the agent details below.</p></div>
      <div className={`rounded-lg p-3 ${imported ? 'bg-white' : 'bg-emerald-100'}`}><strong>2. Approve draft</strong><p className="text-xs text-slate-600">{imported ? 'Private draft saved.' : 'Save a private draft to continue.'}</p></div>
      <div className={`rounded-lg p-3 ${preview ? 'bg-emerald-100' : 'bg-white'}`}><strong>3. Test, then publish</strong><p className="text-xs text-slate-600">{preview ? 'Test complete. Ready to publish.' : 'Run one sample test to enable publishing.'}</p></div>
    </div>
    <p><strong>{a.name || 'Unnamed agent'}</strong> · {a.description || 'No description detected.'}</p>
    {!imported && <label className="block font-medium">Marketplace slug<input className="input mt-1" value={slug} maxLength={100} pattern="[a-z0-9]+(?:-[a-z0-9]+)*" onChange={(e) => setSlug(e.target.value)} /><span className="text-xs text-slate-500">Choose a unique slug. Existing agent blueprints cannot be overwritten.</span></label>}
    {!imported ? <button className="btn btn-green" disabled={busy} onClick={approve}>Approve Setup and Save Draft</button> : <>
      <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); test(sample); }}><label className="block font-medium">Step 3: Test with a sample task<textarea className="input mt-1 min-h-20" maxLength={3000} required value={sample} onChange={(e) => setSample(e.target.value)} placeholder="Describe a simple task for this agent. Use sample data only." /></label><button className={button} disabled={busy || !sample.trim()}>{busy ? 'Testing…' : 'Run Test Conversation'}</button></form>
      <div className="space-y-2 rounded-lg border border-emerald-300 bg-white p-4"><p className="font-semibold">Step 4: Publish your agent</p><p className="text-xs text-slate-600">Publishing makes this agent available in the customer marketplace.</p><button className="btn btn-green w-full justify-center py-3 text-base" disabled={busy || !preview} onClick={publish}>{busy ? 'Please wait…' : preview ? 'Publish Agent to Marketplace' : 'Run a test above to enable publishing'}</button></div>
    </>}
    <p className="text-xs text-slate-600">Sandbox tests use sample data and the configured Ghost Intelligence gateway. They do not send emails, call external integrations, or publish content. Integration requirements below are detected from setup files and are not live-tested here.</p>
    <div className="grid gap-3 md:grid-cols-2">{list('Responsibilities', a.responsibilities)}{list('Skills', a.skills)}{list('Workflows', a.workflows)}{list('Onboarding questions', a.onboarding_questions)}{list('Required integrations', a.required_integrations)}{list('Required tools', a.required_tools)}{list('Business Brain requirements', a.business_brain_requirements)}{list('Permissions', a.permissions)}</div>
    <div><h3 className="font-semibold">Files ({files.length})</h3><div className="max-h-32 overflow-auto">{files.map((f) => <p key={f.path} className="break-all">{f.path} · {size(f.bytes)} · {f.readable ? 'Read' : 'Not readable'}</p>)}</div></div>
    {a.warnings?.length > 0 && list('Warnings', a.warnings)}
    <details><summary className="cursor-pointer font-semibold">Generated instructions</summary><pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded bg-white p-3 text-xs">{a.generated_instructions || 'No instructions generated.'}</pre></details>
    {imported && <details className="rounded-lg bg-white p-3"><summary className="cursor-pointer font-semibold">Optional: run more tests</summary><div className="mt-3 flex flex-wrap gap-2">{cases.map(([label, task]) => <button key={label} className={button} disabled={busy} onClick={() => test(task)}>{label}</button>)}<button className={button} disabled={busy} onClick={testIntegrations}>Test Integrations</button></div></details>}
    {integrationCheck && <div className="rounded-lg bg-white p-3"><strong>Integration configuration check</strong><p className="text-xs text-slate-500">Checks supported providers and server OAuth credential presence only. It does not connect to a customer account or perform a live integration action.</p>{integrationCheck.items.map((x) => <p key={x.name}>{x.name} · {x.supported ? x.configured ? 'Configured' : 'Needs configuration' : 'Unsupported'} · {x.mode}</p>)}</div>}
    {imported && <p>Private draft saved · Revision {imported.revision}.</p>}
    {preview && <div className="rounded-lg bg-white p-3"><strong>{preview.mode} · {preview.task}</strong><p className="mt-2 whitespace-pre-wrap">{preview.text}</p><p className="mt-2 text-xs text-slate-500">Sandbox result · no external action was performed.</p></div>}
  </div>;
}

function Versions({ agent, refresh }) {
  const [versions, set] = useState([]);
  const [current, select] = useState('');
  const [compare, against] = useState('');
  const [path, choose] = useState('');
  const [content, edit] = useState('');
  const [busy, wait] = useState(false);
  const toast = useToast();
  useEffect(() => {
    request('/agents/' + agent)
      .then(({ items }) => {
        set(items);
        select(items.find((v) => v.active)?.id);
        against(items.find((v) => !v.active)?.id || '');
      })
      .catch((e) => toast(e.message, 'error'));
  }, [agent]);
  const [preview, setPreview] = useState(null);
  const version = versions.find((v) => v.id === current);
  const other = versions.find((v) => v.id === compare);
  if (!version) return <p className="text-sm">No imported package selected.</p>;
  const files = [
    ...version.files,
    ...(other?.files || []).filter((f) => !version.files.some((x) => x.path === f.path)),
  ];
  async function change(operation, payload = {}) {
    if (
      !confirm(operation === 'restore' ? 'Restore this revision for future runs?' : 'Save and activate a new revision?')
    )
      return;
    wait(true);
    try {
      await request('/versions/' + current + '/' + operation, { agent_id: agent, ...payload });
      toast('Revision saved.');
      await refresh();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <div className="flex flex-wrap items-end gap-3 text-sm">
        <label>
          Revision
          <select
            className="input"
            value={current}
            onChange={(e) => {
              select(e.target.value);
              choose('');
              edit('');
            }}
          >
            {versions.map((v) => (
              <option key={v.id} value={v.id}>
                v{v.revision} {v.active ? '· Active' : ''} · {new Date(v.created_at).toLocaleString()} · {size(v.bytes)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Compare with
          <select className="input" value={compare} onChange={(e) => against(e.target.value)}>
            <option value="">None</option>
            {versions.map((v) => (
              <option key={v.id} value={v.id}>
                v{v.revision}
              </option>
            ))}
          </select>
        </label>
        {!version.active && (
          <button className={button} disabled={busy} onClick={() => change('restore')}>
            Restore revision
          </button>
        )}
      </div>
      <form
        className="space-y-2"
        key={current}
        onSubmit={async (e) => {
          e.preventDefault();
          if (!confirm('Test with sample data only? AI previews use billable credits.')) return;
          wait(true);
          try {
            setPreview({
              ...(await request(
                '/versions/' + current + '/preview',
                Object.fromEntries(new FormData(e.currentTarget)),
              )),
              current,
            });
          } catch (err) {
            toast(err.message, 'error');
          } finally {
            wait(false);
          }
        }}
      >
        <label>
          Blueprint test
          <textarea
            name="task"
            className="input"
            required
            maxLength={3000}
            placeholder="Sample task without private customer data"
          />
        </label>
        <select aria-label="Test intelligence tier" className="input" name="tier">
          {['basic', 'pro', 'premium'].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <button disabled={busy} className={button}>
          Preview revision
        </button>
        {preview?.current === current && (
          <p className="whitespace-pre-wrap break-words">
            {preview.mode} · {preview.text}
          </p>
        )}
      </form>
      {version.active && Number(version.previous_instances) > 0 && (
        <button
          type="button"
          className={button}
          disabled={busy}
          onClick={async () => {
            if (
              !confirm(
                'Update compatible idle employees to this published revision? Changes to integration requirements or onboarding are skipped.',
              )
            )
              return;
            wait(true);
            try {
              const r = await request('/versions/' + current + '/migrate', {});
              toast(r.updated + ' employees updated');
              await refresh();
            } catch (e) {
              toast(e.message, 'error');
            } finally {
              wait(false);
            }
          }}
        >
          Review update for {version.previous_instances} earlier instances
        </button>
      )}
      <div className="max-h-80 divide-y overflow-auto rounded-xl border">
        {files.map((f) => {
          const prev = other?.files.find((x) => x.path === f.path);
          const removed = !version.files.includes(f);
          return (
            <button
              key={f.path}
              disabled={removed || busy || f.kind === 'attachment'}
              className="flex w-full flex-wrap gap-2 p-3 text-left text-xs hover:bg-slate-50 disabled:text-slate-400"
              onClick={async () => {
                wait(true);
                try {
                  const result = await request('/versions/' + current + '?path=' + encodeURIComponent(f.path));
                  choose(f.path);
                  edit(result.text);
                } catch (e) {
                  toast(e.message, 'error');
                } finally {
                  wait(false);
                }
              }}
            >
              <strong className="min-w-0 flex-1 break-all">{f.path}</strong>
              {f.kind} · {size(f.bytes)}{' '}
              {other && (removed ? 'Removed' : !prev ? 'Added' : prev.digest !== f.digest ? 'Changed' : 'Unchanged')}
            </button>
          );
        })}
      </div>
      {path && (
        <label className="block break-all text-sm">
          {path}
          <textarea
            className="input mt-1 min-h-56 font-mono"
            readOnly={!version.active}
            value={content}
            onChange={(e) => edit(e.target.value)}
          />
        </label>
      )}
      {version.active && version.files.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {path && (
            <>
              <button
                className={button}
                disabled={busy}
                onClick={async () => change('edit', { path, data: await fileData(new Blob([content])) })}
              >
                Save as new revision
              </button>
              <button className={button} disabled={busy} onClick={() => change('edit', { path, data: null })}>
                Remove file
              </button>
            </>
          )}
          <label className={button}>
            Add or replace file
            <input
              type="file"
              disabled={busy}
              className="sr-only"
              onChange={async (e) => {
                const file = e.target.files[0];
                e.target.value = '';
                if (!file) return;
                const target = prompt('Relative path within this agent', file.name);
                try {
                  if (target) await change('edit', { path: target, data: await fileData(file) });
                } catch (err) {
                  toast(err.message, 'error');
                }
              }}
            />
          </label>
        </div>
      )}
    </>
  );
}

function Operations() {
  const [data, set] = useState(null);
  const [support, inspect] = useState(null);
  const toast = useToast();
  const load = () =>
    request('/operations')
      .then(set)
      .catch((err) => toast(err.message, 'error'));
  useEffect(() => {
    load();
  }, []);
  const update = async (body) => {
    try {
      await request('/policy', body, 'PUT');
      await load();
      toast('Policy saved.');
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  if (!data)
    return (
      <button className={button} onClick={load}>
        Load monitoring
      </button>
    );
  return (
    <section className="card min-w-0 space-y-5 p-5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">Runtime & connections</h2>
        <button className={button} onClick={load}>
          <RefreshCw size={16} />
          Refresh
        </button>
      </div>
      <p className="break-all">{data.endpoint}</p>
      <details>
        <summary className="cursor-pointer font-semibold">{data.tools.length} MCP tools</summary>
        <p className="mt-2 break-words font-mono text-xs">{data.tools.join(' · ')}</p>
      </details>
      <h3 className="font-semibold">Model permissions</h3>
      <p>
        Enabled providers still require configuration and authorization. Hosted APIs may bill separately. Cost estimates
        exclude customer keys.
      </p>
      {data.providers.map((p) => (
        <label key={p.provider} className="flex flex-wrap items-center gap-2">
          <input
            type="checkbox"
            checked={p.enabled}
            onChange={(e) => update({ provider: p.provider, enabled: e.target.checked })}
          />
          {p.label} · {p.model || 'No server model'} · {p.usage?.runs || 0} runs · {p.usage?.tokens || 0} tokens · USD{' '}
          {((p.usage?.cost || 0) / 1000000).toFixed(4)}
        </label>
      ))}
      <form
        className="space-y-2 border-t pt-4"
        onSubmit={(e) => {
          e.preventDefault();
          const days = Number(e.target.elements.days.value) || null;
          if (!days || confirm('Delete eligible history, memories and keys on the next retention sweep?'))
            update({ days });
        }}
      >
        <label>
          Days to keep conversations, memory and provider keys after cancellation or expiry. Leave blank to retain
          indefinitely.
          <input className="input mt-2" name="days" min="30" max="3650" type="number" defaultValue={data.days || ''} />
        </label>
        <button className={button}>Save retention</button>
      </form>
      {['jobs', 'businesses', 'events'].map((group) => (
        <details key={group}>
          <summary className="cursor-pointer font-semibold capitalize">
            {group} · {data[group].length}
          </summary>
          <div className="mt-3 max-h-80 divide-y overflow-auto">
            {data[group].map((row, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2 py-2">
                {Object.entries(row)
                  .filter(([k, v]) => k !== 'id' && v !== null)
                  .map(([k, v]) => (
                    <span key={k} className="break-all text-xs">
                      <strong>{k}</strong> {Array.isArray(v) ? v.join(', ') : String(v)}
                    </span>
                  ))}
                {group === 'businesses' && row.support && (
                  <button
                    className={button}
                    onClick={async () => {
                      try {
                        inspect(await request('/support/' + row.id));
                      } catch (err) {
                        toast(err.message, 'error');
                      }
                    }}
                  >
                    Inspect with consent
                  </button>
                )}
                {group === 'jobs' && ['running', 'queued'].includes(row.status) && (
                  <button
                    className={button}
                    onClick={async () => {
                      try {
                        await request('/cancel/' + row.id, {});
                        load();
                      } catch (e) {
                        toast(e.message, 'error');
                      }
                    }}
                  >
                    Cancel
                  </button>
                )}
              </div>
            ))}
          </div>
        </details>
      ))}
      {support && (
        <div>
          <button className={button} onClick={() => inspect(null)}>
            Close preview
          </button>
          <pre className="whitespace-pre-wrap break-words text-xs">{JSON.stringify(support, null, 2)}</pre>
        </div>
      )}
    </section>
  );
}
