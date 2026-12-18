import { useState, useEffect } from 'react';
import { Archive, FolderUp, RefreshCw } from 'lucide-react';
import { api } from '../../lib/api';
import { fileData } from '../../lib/brain';
import { useToast } from '../../components/ui';

const request = (path, body, method = 'POST') =>
  api('/admin/ghost-ai/brain' + path, { body, method: body === undefined ? 'GET' : method });
const button = 'btn btn-sm btn-outline';
const size = (n) => (n / 1024).toFixed(1) + ' KB';

export default function BrainAdmin({ agents, refresh }) {
  const [agent, pick] = useState(agents[0]?.id || '');
  const [busy, set] = useState(false);
  const toast = useToast();
  async function upload(e) {
    const input = [...e.target.files];
    e.target.value = '';
    if (
      !input.length ||
      !confirm(
        'Import these agents? New activations use the latest revision. Existing versioned employees stay pinned. New listings start as drafts.',
      )
    )
      return;
    set(true);
    try {
      if (input.length > 200 || input.reduce((n, f) => n + f.size, 0) > 5242880)
        throw Error('Select at most 200 files totaling 5 MiB.');
      const files = await Promise.all(
        input.map(async (f) => ({ path: f.webkitRelativePath || f.name, data: await fileData(f) })),
      );
      const result = await request('/import', { files });
      toast('Saved ' + result.items.length + ' agent revisions.');
      await refresh();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      set(false);
    }
  }
  return (
    <div className="mt-5 grid min-w-0 gap-5">
      <section className="card space-y-3 p-5">
        <h2 className="text-lg font-bold">Import agent folders</h2>
        <p className="max-w-3xl text-sm text-slate-600">
          Include agent.json or manifest.json with instructions.md or system_prompt.txt. PDF, DOCX and XLSX references
          are extracted as private text. Use skills, workflows and knowledge subfolders. Scripts are stored only. Up to
          200 files and 5 MiB per import.
        </p>
        <div className="flex flex-wrap gap-2">
          <label className={button}>
            <FolderUp size={16} />
            Choose folder
            <input type="file" className="sr-only" disabled={busy} multiple webkitdirectory="" onChange={upload} />
          </label>
          <label className={button}>
            <Archive size={16} />
            Choose ZIP or files
            <input type="file" className="sr-only" disabled={busy} multiple onChange={upload} />
          </label>
          {busy && <span role="status">Validating files…</span>}
        </div>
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
