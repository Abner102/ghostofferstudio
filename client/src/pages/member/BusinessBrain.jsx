import { useEffect, useState } from 'react';
import { BookOpen, MessagesSquare, NotebookPen, Send, Trash2 } from 'lucide-react';
import { api } from '../../lib/api';
import { fileData } from '../../lib/brain';
import { useToast } from '../../components/ui';

const tool = (name, body = {}) => api('/member/brain/tools/' + name, { method: 'POST', body });
const fields = {
  company: 'Company name',
  description: 'About the business',
  products: 'Products and services',
  pricing: 'Pricing',
  audience: 'Customers you want to reach',
  regions: 'Where you serve customers',
  goals: 'Business goals',
  challenges: 'Problems you want your AI team to help solve',
  preferences: 'How you prefer your AI team to help',
  brand: 'Brand voice',
  policies: 'Important policies',
  marketing: 'Marketing information',
  customers: 'Customer information your AI team may use',
  operations: 'How your business works',
  decisions: 'Important decisions',
  faq: 'Questions customers often ask',
  instructions: 'Guidance for your AI team',
};

export default function BusinessBrain({ subscriptions, start }) {
  const [selected, setSelected] = useState(start?.agent_id || subscriptions[0]?.agent_id);
  const [tab, setTab] = useState(start ? 'Conversations' : 'Business Brain');
  const [settings, setSettings] = useState(null);
  const [usage, setUsage] = useState([]);
  const toast = useToast();
  useEffect(() => {
    api('/member/brain')
      .then(setSettings)
      .catch((e) => toast(e.message, 'error'));
    tool('get_agent_usage')
      .then(setUsage)
      .catch((e) => toast(e.message, 'error'));
  }, []);
  const sub = subscriptions.find((s) => s.agent_id === selected);
  const stats = usage.find((s) => s.agent_id === selected);
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <aside className="card space-y-4 p-4">
        {sub ? (
          <label className="block text-sm font-semibold">
            AI employee
            <select className="input mt-2" value={selected} onChange={(e) => setSelected(e.target.value)}>
              {subscriptions.map((s) => (
                <option key={s.agent_id} value={s.agent_id}>{s.name}</option>
              ))}
            </select>
          </label>
        ) : (
          <div>
            <h2 className="font-semibold text-slate-900">My Business</h2>
            <p className="mt-1 text-sm text-slate-600">Add information your AI team can use when you activate an employee.</p>
          </div>
        )}
        {stats && (
          <div className="rounded-xl bg-slate-50 p-3 text-sm">
            <strong>
              {stats.used} / {stats.usage_limit ?? 'Unlimited'}
            </strong>{' '}
            runs
            <p className="text-xs text-slate-500">
              {stats.input_tokens + stats.output_tokens} credits · {sub.execution_status}
            </p>
          </div>
        )}
        <div className="flex flex-wrap gap-2 lg:flex-col">
          {[
            ['Business information', BookOpen],
            ...(sub ? [['Conversations', MessagesSquare], ['Saved preferences', NotebookPen]] : []),
          ].map(([name, Icon]) => (
            <button
              className={`btn btn-sm justify-start ${tab === (name === 'Business information' ? 'Business Brain' : name === 'Saved preferences' ? 'Memory' : name) ? 'btn-green' : 'btn-outline'}`}
              key={name}
              onClick={() => setTab(name === 'Business information' ? 'Business Brain' : name === 'Saved preferences' ? 'Memory' : name)}
            >
              <Icon size={16} />
              {name}
            </button>
          ))}
        </div>
      </aside>
      <div className="min-w-0 space-y-4">
        {tab === 'Business Brain' && settings && (
          <>
            <form
              className="card space-y-4 p-5"
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await api('/member/brain', { method: 'PUT', body: settings });
                  toast('Business Brain saved.');
                } catch (err) {
                  toast(err.message, 'error');
                }
              }}
            >
              <h2 className="text-xl font-semibold">Business information</h2>
              <p className="text-sm text-slate-600">
                Your AI employees use these details to give you more useful help. Don’t add passwords, API keys or private personal information.
              </p>
              {[
                ['Business overview', ['company', 'description']],
                ['Products and customers', ['products', 'pricing', 'audience', 'customers']],
                ['Goals and preferences', ['regions', 'goals', 'challenges', 'preferences', 'brand', 'marketing']],
                ['How the business works', ['policies', 'operations', 'decisions', 'faq', 'instructions']],
              ].map(([group, keys]) => (
                <fieldset key={group} className="grid gap-3 rounded-xl border border-slate-200 p-4 sm:grid-cols-2">
                  <legend className="px-1 text-sm font-semibold text-slate-800">{group}</legend>
                  {keys.map((key) => (
                    <label key={key} className="text-sm font-medium text-slate-700">
                      {fields[key]}
                      <textarea className="input mt-1 min-h-20" maxLength={2000} value={settings.profile[key] || ''} onChange={(e) => setSettings({ ...settings, profile: { ...settings.profile, [key]: e.target.value } })} />
                    </label>
                  ))}
                </fieldset>
              ))}
              {Object.entries(settings.profile.agent_context || {}).map(([slug, value]) => (
                <label key={slug} className="block text-sm font-medium">
                  Previous setup notes · {slug}
                  <textarea className="input mt-1" maxLength={12000} value={value} onChange={e =>
                    setSettings({ ...settings, profile: { ...settings.profile,
                      agent_context: { ...settings.profile.agent_context, [slug]: e.target.value } } })} />
                </label>
              ))}
              <details className="rounded-xl bg-slate-50 p-4">
                <summary className="cursor-pointer text-sm font-medium">Privacy and saved preferences</summary>
                <div className="mt-4 space-y-3">
                  <label className="flex gap-2 text-sm">
                    <input type="checkbox" checked={settings.memory_enabled} onChange={(e) => setSettings({ ...settings, memory_enabled: e.target.checked })} />
                    Save business facts and preferences from chat in empty profile fields and use saved memories.
                  </label>
                  <label className="flex gap-2 text-sm">
                    <input type="checkbox" checked={settings.allow_support} onChange={(e) => setSettings({ ...settings, allow_support: e.target.checked })} />
                    Allow Super Admin support to review this information until I turn this off.
                  </label>
                </div>
              </details>
              <button className="btn btn-green">Save business profile</button>
            </form>
            <Documents />
          </>
        )}
        {tab === 'Memory' && <Memory key={selected} agent_id={selected} />}
        {tab === 'Conversations' && (
          <Thread
            key={selected}
            agent_id={selected}
            active={sub.execution_status === 'active'}
            initial={selected === start?.agent_id ? start.conversation_id : ''}
          />
        )}
      </div>
    </div>
  );
}

function Documents() {
  const [preview, view] = useState(null);
  async function read(id, from = 1) {
    try {
      const r = await api('/member/command/documents/' + id + '?from=' + from);
      view({ id, from, chunks: r.chunks });
    } catch (err) {
      toast(err.message, 'error');
    }
  }
  const toast = useToast();
  const [docs, set] = useState([]);
  const [hits, show] = useState([]);
  const [offset, page] = useState(0);
  const load = () =>
    tool('list_business_documents', { offset })
      .then(set)
      .catch((e) => toast(e.message, 'error'));
  useEffect(() => {
    load();
  }, [offset]);
  useEffect(() => {
    if (docs.some((d) => ['queued', 'indexing'].includes(d.status))) {
      const t = setTimeout(load, 3000);
      return () => clearTimeout(t);
    }
  }, [docs]);
  return (
    <section id="documents" className="card space-y-4 p-5">
      <h2 className="font-bold">My documents</h2>
      <label className="block text-sm">
        Upload PDF, DOCX, TXT, Markdown, CSV, JSON or XLSX · 5 MiB each
        <input
          type="file"
          className="input mt-2"
          accept=".pdf,.docx,.txt,.md,.csv,.json,.xlsx"
          onChange={async (e) => {
            const file = e.target.files[0];
            e.target.value = '';
            if (!file) return;
            try {
              await tool('upload_business_document', { name: file.name, data: await fileData(file) });
              page(0);
              if (!offset) load();
            } catch (err) {
              toast(err.message, 'error');
            }
          }}
        />
      </label>
      {docs.map((d) => (
        <div key={d.id} className="flex items-center gap-3 border-t pt-3 text-sm">
          <button
            className="min-w-0 flex-1 break-all text-left text-brand-blue"
            disabled={d.status !== 'ready'}
            onClick={() => read(d.id)}
          >
            {d.name}
          </button>
          {d.status} · {Math.ceil(d.bytes / 1024)} KB
          <button
            aria-label={'Delete ' + d.name}
            onClick={async () => {
              if (!confirm('Delete this document and its search index?')) return;
              try {
                await tool('delete_business_document', { document_id: d.id });
                show([]);
                view(null);
                load();
              } catch (e) {
                toast(e.message, 'error');
              }
            }}
          >
            <Trash2 size={16} />
          </button>
        </div>
      ))}
      {preview && (
        <div className="rounded-xl bg-slate-50 p-3">
          <button className="btn btn-outline btn-sm" onClick={() => view(null)}>
            Close preview
          </button>
          <pre className="my-3 max-h-72 overflow-auto whitespace-pre-wrap break-words text-sm">
            {preview.chunks.map((c) => c.content).join('\n')}
          </pre>
          {preview.from > 1 && <button onClick={() => read(preview.id, preview.from - 10)}>Previous</button>}
          {preview.chunks.length === 10 && (
            <button className="ml-4" onClick={() => read(preview.id, preview.from + 10)}>
              Next excerpts
            </button>
          )}
        </div>
      )}
      <Pager {...{ offset, page }} count={docs.length} />
      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            show(await tool('search_business_knowledge', { query: e.target.elements.search.value }));
          } catch (err) {
            toast(err.message, 'error');
          }
        }}
      >
        <input className="input" name="search" required placeholder="Search indexed documents" />
        <button className="btn btn-outline">Search</button>
      </form>
      {hits.map((h) => (
        <p key={h.id + h.position} className="break-words text-sm">
          <strong>{h.name}</strong> · {h.content}
        </p>
      ))}
    </section>
  );
}

function Pager({ offset, page, count, size = 25 }) {
  return (
    (offset > 0 || count === size) && (
      <div className="flex gap-3 text-sm">
        <button disabled={!offset} onClick={() => page(offset - size)}>
          Newer
        </button>
        <button disabled={count < size} onClick={() => page(offset + size)}>
          Older
        </button>
      </div>
    )
  );
}

function Memory({ agent_id }) {
  const [rows, set] = useState([]);
  const [entry, edit] = useState({ key: '', value: '' });
  const [offset, page] = useState(0);
  const toast = useToast();
  const load = () =>
    tool('get_agent_memory', { agent_id, offset })
      .then(set)
      .catch((e) => toast(e.message, 'error'));
  useEffect(() => {
    load();
  }, [offset]);
  return (
    <section className="card space-y-4 p-5">
      <h2 className="font-bold">Agent memory</h2>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await tool('update_agent_memory', { agent_id, ...entry });
            edit({ key: '', value: '' });
            page(0);
            if (!offset) load();
          } catch (err) {
            toast(err.message, 'error');
          }
        }}
      >
        <input
          className="input"
          placeholder="Preference or decision"
          maxLength={100}
          required
          value={entry.key}
          onChange={(e) => edit({ ...entry, key: e.target.value })}
        />
        <textarea
          className="input"
          required
          maxLength={2000}
          placeholder="What should the agent remember?"
          value={entry.value}
          onChange={(e) => edit({ ...entry, value: e.target.value })}
        />
        <button className="btn btn-green">Save memory</button>
      </form>
      {rows.map((r) => (
        <div key={r.key} className="flex gap-3 border-t pt-3 text-sm">
          <button className="min-w-0 flex-1 break-words text-left" onClick={() => edit({ key: r.key, value: r.value })}>
            <strong>{r.key}</strong>
            <p>{r.value}</p>
          </button>
          <button
            aria-label={'Forget ' + r.key}
            onClick={async () => {
              try {
                await tool('delete_agent_memory', { agent_id, key: r.key });
                load();
              } catch (e) {
                toast(e.message, 'error');
              }
            }}
          >
            <Trash2 size={16} />
          </button>
        </div>
      ))}
      <Pager {...{ offset, page }} count={rows.length} />
    </section>
  );
}

export function Thread({ agent_id, initial, active }) {
  const toast = useToast();
  const [search, filter] = useState('');
  const [threads, setThreads] = useState([]);
  const [cid, choose] = useState(initial);
  const [messages, set] = useState([]);
  const [task, compose] = useState('');
  const [sending, busy] = useState(false);
  const [revision, refresh] = useState(0);
  const [offset, page] = useState(0);
  const [older, scroll] = useState(0);
  useEffect(() => {
    tool('list_conversations', { agent_id, offset })
      .then(setThreads)
      .catch((e) => toast(e.message, 'error'));
  }, [offset, revision]);
  useEffect(() => {
    if (!cid) {
      set([]);
      return;
    }
    let done = false,
      timer;
    const load = () =>
      tool('get_conversation_history', { conversation_id: cid, offset: older })
        .then((r) => {
          if (done) return;
          set(r.turns);
          if (r.turns.some((m) => ['queued', 'running'].includes(m.status))) timer = setTimeout(load, 2000);
        })
        .catch((e) => toast(e.message, 'error'));
    load();
    return () => {
      done = true;
      clearTimeout(timer);
    };
  }, [cid, revision, older]);
  const pending = messages.find((m) => ['queued', 'running'].includes(m.status));
  return (
    <section className="card space-y-4 p-5">
      <h2 className="font-bold">My conversations</h2>
      <p className="text-xs text-slate-500">
        Powered by Ghost Intelligence · Your requests and permitted business context may be processed by third-party AI
        services.
      </p>
      <input
        type="search"
        className="input"
        aria-label="Filter conversations"
        placeholder="Filter titles on this page"
        value={search}
        onChange={(e) => filter(e.target.value)}
      />
      <select
        className="input"
        value={cid}
        onChange={(e) => {
          choose(e.target.value);
          set([]);
          scroll(0);
          compose('');
        }}
      >
        <option value="">Start a new conversation</option>
        {threads
          .filter((t) => t.id === cid || t.title.toLowerCase().includes(search.toLowerCase()))
          .map((t) => (
            <option value={t.id} key={t.id}>
              {t.title}
            </option>
          ))}
      </select>
      <Pager {...{ offset, page }} count={threads.length} />
      {cid && <p className="break-all text-xs text-slate-500">Conversation ID · {cid}</p>}
      <Pager offset={older} page={scroll} size={20} count={messages.length} />
      {messages.map((m) => (
        <article className="space-y-2 break-words text-sm" key={m.id}>
          <p className="text-xs capitalize text-slate-500">
            {m.source} · {new Date(m.created_at).toLocaleString()}
          </p>
          <p className="whitespace-pre-wrap rounded-xl bg-slate-100 p-3">{m.message}</p>
          <p className="whitespace-pre-wrap border-l-2 border-emerald-500 pl-3">
            {m.reply ||
              m.error_message ||
              (m.status === 'running' ? 'Ghost Intelligence is processing your request.' : m.status)}
          </p>
          {m.reply && (
            <div className="flex flex-wrap gap-2">
              <button
                className="btn btn-outline btn-sm"
                onClick={() =>
                  navigator.clipboard
                    .writeText(m.reply)
                    .then(() => toast('Copied'))
                    .catch(() => toast('Unable to copy', 'error'))
                }
              >
                Copy
              </button>
              <button
                className="btn btn-outline btn-sm"
                onClick={() => {
                  const url = URL.createObjectURL(new Blob([m.reply], { type: 'text/plain' }));
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'Ghost-report.txt';
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                }}
              >
                Download
              </button>
              <button
                className="btn btn-outline btn-sm"
                disabled={!!pending || !active}
                onClick={() => compose(m.message)}
              >
                Reuse request
              </button>
            </div>
          )}
        </article>
      ))}
      {pending && (
        <button
          className="btn btn-outline btn-sm"
          onClick={async () => {
            try {
              await tool('cancel_agent_task', { task_id: pending.id });
              refresh((v) => v + 1);
            } catch (e) {
              toast(e.message, 'error');
            }
          }}
        >
          Cancel task
        </button>
      )}
      {active ? (
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            busy(true);
            try {
              const r = await tool('run_agent', {
                agent_id,
                task,
                conversation_id: cid || undefined,
                idempotency_key: crypto.randomUUID(),
              });
              choose(r.conversation_id);
              compose('');
              page(0);
              scroll(0);
              refresh((v) => v + 1);
            } catch (err) {
              toast(err.message, 'error');
            } finally {
              busy(false);
            }
          }}
        >
          <textarea
            className="input min-h-28"
            required
            maxLength={12000}
            value={task}
            onChange={(e) => compose(e.target.value)}
            placeholder="What would you like your agent to do?"
          />
          <button className="btn btn-green" disabled={sending || !!pending || !task.trim()}>
            <Send size={16} /> Send request
          </button>
          {(window.SpeechRecognition || window.webkitSpeechRecognition) && (
            <button
              type="button"
              className="btn btn-sm btn-outline ml-2"
              onClick={() => {
                const speech = new (window.SpeechRecognition || window.webkitSpeechRecognition)();
                speech.onresult = (e) => compose((v) => (v + ' ' + e.results[0][0].transcript).trim().slice(0, 12000));
                speech.onerror = () => toast('Voice input unavailable', 'error');
                speech.start();
              }}
            >
              Dictate
            </button>
          )}
        </form>
      ) : (
        <p>Activate this agent under My AI Agents to send a request.</p>
      )}
    </section>
  );
}
