import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { X, Check, Mail, FileText, CalendarClock, NotebookPen } from 'lucide-react';
import { api } from '../../lib/api';
import { useToast } from '../../components/ui';
import { fileData } from '../../lib/brain';

export const root = '/member/studio/chat/';
export const post = (path, body) => api(root + path, { method: 'POST', body });
export const tool = (name, body = {}) => api('/member/brain/tools/' + name, { method: 'POST', body });
const heading = {
  memory: 'Business Brain',
  email: 'Review email',
  schedule: 'Schedule a briefing',
  documents: 'Attach documents',
  plugin: 'Use a connected account',
  rename: 'Rename conversation',
  delete: 'Delete conversation',
};
export function ChatTools({ panel, close, agent, refresh, selectDocs, docs, onPlugin, task, mutate, limit = 3, reads, direct, free }) {
  const dialog = useRef(null);
  const { kind, turn } = panel;
  const [error, fail] = useState(''),
    [working, lock] = useState(false);
  const [draft, preview] = useState(null),
    [previous, remember] = useState(null),
    [list, setList] = useState(null);
  const [checked, select] = useState(docs),
    [note, setNote] = useState({ key: '', value: turn?.reply?.slice(0, 2000) || '' });
  const [connection, choose] = useState(''),
    [page, setPage] = useState(0);
  const toast = useToast();
  const id = agent?.id;
  const resource = {
    memory: 'get_agent_memory',
    documents: 'list_business_documents',
  }[kind];
  useEffect(() => {
    const d = dialog.current;
    d.showModal();
    return () => d.close();
  }, []);
  useEffect(() => {
    if (!resource) return;
    let stale = false,
      t;
    async function load() {
      try {
        const data = await tool(
          resource,
          kind === 'documents'
            ? { offset: page }
            : kind === 'memory'
              ? { agent_id: id, offset: page }
              : { agent_id: id },
        );
        if (stale) return;
        const items = data.items || data;
        setList(items);
        if (kind === 'documents') {
          select((prev) => prev.map((p) => items.find((r) => r.id === p.id) || p));
          if (items.some((x) => ['indexing', 'queued'].includes(x.status))) t = setTimeout(load, 1800);
        }
      } catch (e) {
        if (!stale) fail(e.message);
      }
    }
    load();
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [resource, id, page, working]);
  const run = async (fn) => {
    fail('');
    lock(true);
    try {
      await fn();
    } catch (e) {
      fail(e.message);
    } finally {
      lock(false);
    }
  };
  const option = reads?.find((x) => x.connection_id === connection);
  async function submit(e) {
    e.preventDefault();
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    await run(async () => {
      if (kind === 'documents') selectDocs(checked);
      if (kind === 'plugin')
        onPlugin({ agent_id:option.agent_id, connection_id: option.connection_id, operation: option.operation, input: fields.input || '' });
      if (kind === 'memory') {
        await tool('update_agent_memory', { agent_id: id, ...note });
        toast('Memory saved for ' + agent.name);
      }
      if (kind === 'email') {
        if (!draft) {
          const saved = await post('draft', { execution: turn.id, ...fields });
          remember(saved);
          preview(saved);
          return;
        }
        const r = await post('approve', { draft: draft.id, approved: true });
        toast(
          r.status === 'sent' ? 'Accepted for delivery' : 'Email ' + r.status,
          r.status === 'sent' ? 'success' : 'error',
        );
        refresh();
      }
      if (kind === 'schedule') {
        await api('/member/platform/automation', {
          method: 'POST',
          body: { ...fields, agent: id, start: new Date(fields.start).toISOString(), email: fields.email === 'on' },
        });
        toast('Briefing scheduled');
      }
      if (kind === 'rename' || kind === 'delete') await mutate(kind === 'delete' ? null : { title: fields.title });
      close();
    });
  }
  const ready =
    !working && (kind !== 'plugin' || option) && (kind !== 'documents' || checked.every((d) => d.status === 'ready'));
  const action = {
    memory: 'Approve and save',
    documents: 'Attach selection',
    email: draft ? 'Approve and send' : 'Review draft',
    schedule: 'Schedule briefing',
    plugin: 'Use for this request',
    rename: 'Save title',
    delete: 'Delete conversation',
  }[kind];
  return (
    <dialog ref={dialog} onCancel={close} className="gc-modal" aria-label={heading[kind]}>
      <header>
        <h2>{heading[kind]}</h2>
        <button type="button" aria-label="Close" onClick={close}>
          <X size={19} />
        </button>
      </header>
      <form onSubmit={submit}>
        {kind === 'delete' && (
          <p>
            Delete “{panel.title}” and its chat messages? This cannot be undone. Separate team reports, saved knowledge
            and usage records remain.
          </p>
        )}
        {kind === 'rename' && (
          <label>
            Title
            <input className="input" required name="title" defaultValue={panel.title} maxLength={100} />
          </label>
        )}
        {kind === 'memory' && (
          <>
            <p>
              Save a note for {agent.name}. Review shared business facts in My Business.
            </p>
            <label>
              Memory name
              <input
                className="input"
                required
                maxLength={100}
                value={note.key}
                onChange={(e) => setNote({ ...note, key: e.target.value })}
              />
            </label>
            <label>
              Business information
              <textarea
                className="input"
                required
                rows={5}
                maxLength={2000}
                value={note.value}
                onChange={(e) => setNote({ ...note, value: e.target.value })}
              />
            </label>
            {turn?.reply?.length > 2000 && (
              <small>Review the first 2,000 characters or replace them with a shorter fact.</small>
            )}
            <strong>Saved memories</strong>
            {list?.map((n) => (
              <div key={n.key} className="gc-row">
                <button type="button" onClick={() => setNote({ key: n.key, value: n.value })}>
                  <NotebookPen size={15} /> {n.key} · {n.value.slice(0, 60)}
                </button>
                <button
                  type="button"
                  aria-label={'Delete ' + n.key}
                  onClick={() =>
                    confirm('Delete this memory?') &&
                    run(() => tool('delete_agent_memory', { agent_id: id, key: n.key }))
                  }
                >
                  <X size={16} />
                </button>
              </div>
            ))}
            <Link to="/dashboard/ai/brain">Review shared profile, documents and permissions →</Link>
          </>
        )}
        {kind === 'documents' && (
          <>
            <p>
              Upload to your private Business Brain, then attach up to {limit} indexed files. Your assistant receives excerpts.
            </p>
            <label>
              Upload a file
              <input
                type="file"
                className="input"
                accept=".pdf,.docx,.xlsx,.md,.csv,.txt,.json"
                disabled={working || checked.length >= limit}
                onChange={(e) => {
                  const f = e.target.files[0];
                  e.target.value = '';
                  if (!f) return;
                  run(async () => {
                    if (f.size > 5 * 1024 * 1024) throw Error('Maximum file size is 5 MB.');
                    const item = await tool('upload_business_document', { name: f.name, data: await fileData(f) });
                    select((prev) => [...prev, item]);
                    setPage(0);
                  });
                }}
              />
            </label>
            <small>PDF, Word, Excel, CSV, TXT, Markdown or JSON · 5 MB</small>
            {list?.map((d) => {
              const marked = checked.some((x) => x.id === d.id);
              return (
                <label key={d.id} className="gc-row">
                  <input
                    type="checkbox"
                    checked={marked}
                    disabled={!marked && (d.status !== 'ready' || checked.length >= limit)}
                    onChange={() => select(marked ? checked.filter((x) => x.id !== d.id) : [...checked, d])}
                  />
                  <FileText size={15} />
                  {d.name} · {d.status}
                </label>
              );
            })}
          </>
        )}
        {kind === 'plugin' && (
          <>
            {free ? <p>Plugins let your agents read information from apps you choose. Open Plugins to connect an account and choose which agents can use it.</p> : direct ? <>
              <p>Use Agent work to read from an approved account, schedule a briefing or review an email before sending. Your private admin chat stays separate.</p>
              <Link className="gc-record" to="/dashboard/ai/workspace?plugins=1">Open Agent work</Link>
            </> : !reads?.length ? <p>No apps are available for this chat. Connect an account and grant access to an included specialist.</p> : <>
            <p>Permit one read for this request. The result becomes context for the reply.</p>
            <select
              className="input"
              required
              aria-label="Integration"
              value={connection}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">Choose account</option>
              {reads.map((x) => (
                <option key={x.connection_id} value={x.connection_id}>
                  {x.provider} · {x.label}
                </option>
              ))}
            </select>
            {option && <p>{option.hint}</p>}
            {['sheets', 'notion'].includes(option?.provider) && (
              <input
                key={connection}
                className="input"
                name="input"
                placeholder={option.hint}
                maxLength={250}
                required
              />
            )}
            </>}
            <Link to="/dashboard/ai/plugins">Connect or manage apps →</Link>
          </>
        )}
        {resource && !list && !error && <p>Loading…</p>}
        {resource && list?.length === 0 && <p>No records available.</p>}
        {['documents', 'memory'].includes(kind) && (page > 0 || list?.length === 25) && (
          <div className="gc-row">
            <button type="button" disabled={!page} onClick={() => setPage(page - 25)}>
              Previous
            </button>
            <button type="button" disabled={list?.length !== 25} onClick={() => setPage(page + 25)}>
              Next
            </button>
          </div>
        )}
        {kind === 'email' && (
          <div key={draft?.id || 'edit'} className="space-y-3">
            <p>
              <Mail size={16} className="inline" />{' '}
              {draft
                ? 'Check the exact message below before sending.'
                : 'Edit this plain-text email. Nothing is sent until you approve it.'}
            </p>
            <label>
              Recipient
              <input
                name="recipient"
                className="input"
                required
                type="email"
                defaultValue={previous?.recipient}
                readOnly={!!draft}
              />
            </label>
            <label>
              Subject
              <input
                name="subject"
                required
                maxLength={160}
                className="input"
                defaultValue={previous?.subject || (turn.message || 'Workspace reply').replace(/\s+/g, ' ').slice(0, 100)}
                readOnly={!!draft}
              />
            </label>
            <label>
              Message
              <textarea
                name="body"
                className="input"
                required
                maxLength={64000}
                rows={9}
                defaultValue={previous?.body || turn.reply}
                readOnly={!!draft}
              />
            </label>
            {draft && (
              <button type="button" onClick={() => preview(null)}>
                Edit draft
              </button>
            )}
          </div>
        )}
        {kind === 'schedule' && (
          <>
            <p>
              <CalendarClock size={15} className="inline" /> Each run uses your Workspace allowance and appears in task
              history.
            </p>
            <Link to="/dashboard/ai/automation">Manage schedules and review email status →</Link>
            <label>
              Briefing name
              <input name="name" className="input" defaultValue={agent.name + ' briefing'} maxLength={80} required />
            </label>
            <label>
              Instructions
              <textarea
                name="task"
                className="input"
                rows={4}
                maxLength={12000}
                required
                defaultValue={task || 'Prepare my business briefing with priorities and items requiring my attention.'}
              />
            </label>
            <label>
              Start in local time
              <input name="start" type="datetime-local" className="input" required />
            </label>
            <label>
              Repeat
              <select name="repeat" className="input">
                <option value="once">Once</option>
                <option value="daily">Every 24 hours</option>
                <option value="weekly">Every 7 days</option>
              </select>
            </label>
            <label>
              <input type="checkbox" name="email" /> Approve email delivery to my account after each completed run
            </label>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" onClick={close}>
            Cancel
          </button>
          {(kind !== 'plugin' || !!reads?.length) && <button className="btn btn-green" type="submit" disabled={!ready}>
            {working ? (
              'Working…'
            ) : (
              <>
                <Check size={16} />
                {action}
              </>
            )}
          </button>}
        </footer>
      </form>
    </dialog>
  );
}
