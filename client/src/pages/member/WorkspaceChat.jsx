import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Archive,
  ArchiveRestore,
  ArrowUp,
  AudioLines,
  Brain,
  CalendarClock,
  Copy,
  Download,
  FileText,
  History,
  Mail,
  Mic,
  NotebookPen,
  PanelRight,
  Paperclip,
  Pencil,
  PlugZap,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useToast } from '../../components/ui';
import { root, post, ChatTools } from './ChatTools';
import './workspace-chat.css';

const pending = (status) => ['queued', 'running'].includes(status);
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
function Button({ icon: Icon, label, caption, ...props }) {
  return (
    <button type="button" title={label} aria-label={label} {...props}>
      <Icon size={17} />
      {caption}
    </button>
  );
}
function CopyText({ value, label = 'Copy response' }) {
  const toast = useToast();
  return (
    <Button
      icon={Copy}
      label={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          toast('Copied');
        } catch {
          toast('Select and copy the text manually. Clipboard access is unavailable.', 'error');
        }
      }}
    />
  );
}
function download(turn) {
  const url = URL.createObjectURL(new Blob([turn.reply], { type: 'text/markdown;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'ghost-' + turn.id + '.md';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
const components = {
  img: ({ alt }) => <span>{alt}</span>,
  a: ({ children, href }) => (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ),
  pre: ({ children }) => (
    <div className="gc-code">
      <CopyText value={String(children.props?.children || '')} label="Copy code" />
      <pre>{children}</pre>
    </div>
  ),
  table: ({ children }) => (
    <div className="gc-table">
      <table>{children}</table>
    </div>
  ),
};
function Answer({ text }) {
  return (
    <div className="gc-answer">
      <Markdown skipHtml remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </Markdown>
    </div>
  );
}
function Progress({ project: p, decide, busy }) {
  return (
    <section className="gc-progress">
      <strong>Team report · {p.state === 'review' ? 'Ready for review' : p.state}</strong>
      <progress max={p.plan.length} value={p.step} aria-label="Steps complete" />
      {p.plan.map((a, i) => {
        const r = p.results[i];
        return (
          <details key={a.agent}>
            <summary>
              {a.name} · {a.role} ·{' '}
              {r
                ? 'Complete'
                : p.state !== 'running'
                  ? 'Stopped'
                  : i === p.step
                    ? p.execution_id
                      ? 'In progress'
                      : 'Queued'
                    : 'Waiting'}
            </summary>
            {r && (
              <>
                <Answer text={r.text} />
                <small>Matched sources · {r.sources.join(', ') || 'No matching quotations'}</small>
                {r.warnings.map((w) => (
                  <p key={w}>{w}</p>
                ))}
              </>
            )}
          </details>
        );
      })}
      {p.issue && <p role="alert">{p.issue}</p>}
      {p.state === 'review' && (
        <div className="gc-row">
          <button disabled={busy} onClick={() => decide(p, 'approve')}>
            Approve report and save to Business Brain
          </button>
          <button disabled={busy} onClick={() => decide(p, 'reject')}>
            Reject
          </button>
        </div>
      )}
    </section>
  );
}
const words = (text) =>
  new Set(
    (text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter(
      (w) =>
        ![
          'the',
          'and',
          'your',
          'you',
          'our',
          'that',
          'with',
          'agent',
          'for',
          'from',
          'this',
          'business',
          'about',
          'help',
          'what',
          'can',
          'are',
          'how',
        ].includes(w),
    ),
  );
function recommend(task, pool, limit) {
  const terms = words(task);
  return pool
    .map((a) => {
      const primary = words([a.name, a.specialty, ...(a.capabilities || [])].join(' '));
      const extra = words([a.description, a.use_cases].join(' '));
      return { a, score: [...terms].reduce((s, w) => s + (primary.has(w) ? 3 : extra.has(w) ? 1 : 0), 0) };
    })
    .filter((a) => a.score >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.a);
}
export default function WorkspaceChat({ data, agent, chooseAgent, load }) {
  const { user } = useAuth();
  const { roster, remaining, rules, extra, active } = data.workforce;
  const plan = data.passes.find((p) => p.active && p.kind === 'workspace');
  const agents = plan ? roster.filter((a) => a.enabled) : [];
  const connections = data.accounts.filter((c) => c.status === 'active' && c.agents.includes(agent?.id));
  const [params, setParams] = useSearchParams();
  const threadId = params.get('thread');
  const id = agent && params.get('agent') === agent.id && /^[0-9a-f-]{36}$/i.test(threadId) ? threadId : null;
  const pick = (thread, specialist = agent?.id) =>
    setParams(specialist ? { agent: specialist, ...(thread ? { thread } : {}) } : {}, { replace: true });
  const [history, setHistory] = useState(null),
    [query, search] = useState(''),
    [archive, filter] = useState(false),
    [skip, page] = useState(0);
  const [thread, setThread] = useState(null),
    [revision, reload] = useState(0),
    [frame, stream] = useState(null),
    [offset, older] = useState(0);
  const [showHistory, toggleHistory] = useState(!id),
    [info, toggleInfo] = useState(false),
    [panel, open] = useState(null);
  const [task, write] = useState(''),
    [docs, attach] = useState([]),
    [plugin, connect] = useState(null);
  const [onboardingStatus, setOnboardingStatus] = useState(''),
    [routeMessage, setRouteMessage] = useState(''),
    suppressAutoStart = useRef(false);
  const [team, setTeam] = useState([]),
    [teamMenu, showTeam] = useState(false),
    [listening, listen] = useState(false);
  const [busy, lock] = useState(false),
    [error, fail] = useState('');
  const input = useRef(),
    scroll = useRef(),
    follow = useRef(true),
    mic = useRef(),
    retry = useRef();
  const refresh = () => reload((n) => n + 1);
  const current = thread?.id === id ? thread : null;
  const turns = current?.turns || [],
    projects = current?.projects || [];
  const job = turns.find((t) => pending(t.status)),
    project = projects.find((p) => p.state === 'running');
  const waiting = !!(job || project);
  const teamPool = remaining && agent?.share_brain ? agents.filter((a) => a.share_brain && a.id !== agent.id) : [];
  const suggestions =
    docs.length || plugin || team.length ? [] : recommend(task, teamPool, Math.min(2, rules.teamSize - 1));
  const hasMail = turns.some((t) => t.emails?.some((m) => ['sending', 'sent', 'pending', 'queued'].includes(m.status)));
  const canWrite = plan && !current?.archived_at && (!id || current) && !offset;
  const doing = busy || waiting;
  const change = (threadId, specialist = agent?.id) => {
    if (!threadId) suppressAutoStart.current = true;
    mic.current?.abort();
    pick(threadId, specialist);
    older(0);
    setThread(null);
    stream(null);
    follow.current = true;
    write('');
    setTeam([]);
    attach([]);
    connect(null);
    showTeam(false);
    fail('');
    setRouteMessage('');
    toggleInfo(false);
    if (scroll.current?.clientWidth < 560) toggleHistory(false);
  };
  useEffect(() => () => mic.current?.abort(), []);
  useEffect(() => {
    if (!agent || !plan || id || data.adminWorkspace || suppressAutoStart.current) return;
    let cancelled = false;
    post('initialize', { agent: agent.id }).then((state) => {
      if (cancelled) return;
      setOnboardingStatus(state.status || (state.ready ? 'ready' : 'started'));
      if (state.conversation_id) pick(state.conversation_id);
    }).catch((e) => { if (!cancelled) fail(e.message); });
    return () => { cancelled = true; };
  }, [agent?.id, plan?.id, id, data.adminWorkspace]);
  async function finishOnboarding(skipped = false) {
    if (!agent || busy) return;
    lock(true);
    try {
      const state = await post('onboarding/complete', { agent: agent.id, skipped });
      setOnboardingStatus(state.status);
      refresh();
    } catch (e) {
      fail(e.message);
    } finally {
      lock(false);
    }
  }
  useEffect(() => {
    const c = new AbortController();
    const t = setTimeout(
      () =>
        api(root + 'threads?' + new URLSearchParams({ q: query, archive: Number(archive), skip }), {
          signal: c.signal,
        })
          .then(setHistory)
          .catch((e) => {
            if (!c.signal.aborted) fail(e.message);
          }),
      query ? 220 : 0,
    );
    return () => {
      clearTimeout(t);
      c.abort();
    };
  }, [query, archive, skip, revision]);
  useEffect(() => {
    if (!id) return;
    const c = new AbortController();
    let t;
    async function read() {
      try {
        const r = await api(root + 'threads/' + id + '?skip=' + offset, { signal: c.signal });
        if (c.signal.aborted) return;
        if(r.agent_id!==agent.id){fail('Choose the assistant for this conversation.');return}
        setThread(r);
        if (r.projects.some((p) => p.state === 'running') || r.turns.some((x) => pending(x.status)))
          t = setTimeout(read, 2200);
        else if (hasMail) t = setTimeout(read, 15000);
      } catch (e) {
        if (!c.signal.aborted) {
          if (e.status === 404 || e.status === 403) setThread(null);
          fail(e.message);
          if (!e.status) t = setTimeout(read, 5000);
        }
      }
    }
    read();
    return () => {
      clearTimeout(t);
      c.abort();
    };
  }, [id, revision, offset, hasMail]);
  useEffect(() => {
    if (current?.turns?.some((turn) => turn.onboarding) && !['ready', 'skipped'].includes(onboardingStatus))
      setOnboardingStatus((value) => value || 'learning');
  }, [current?.id, current?.turns?.length]);
  useEffect(() => {
    if (!job || job.source !== 'website') return;
    const c = new AbortController();
    async function receive() {
      while (!c.signal.aborted) {
        let terminal = false;
        try {
          await api(root + 'stream/' + job.id, {
            signal: c.signal,
            onFrame: (f) => {
              terminal = !pending(f.status);
              if (!c.signal.aborted) stream({ ...f, id: job.id });
            },
          });
        } catch {
          return;
        } // The history poll remains active when streaming is unavailable.
        if (terminal) {
          refresh();
          return;
        }
        await new Promise((r) => setTimeout(r, 500));
      }
    }
    receive();
    return () => c.abort();
  }, [job?.id]);
  const wasPending = useRef(false);
  useEffect(() => {
    if (!waiting && wasPending.current) {
      load();
      refresh();
    }
    wasPending.current = waiting;
  }, [waiting]);
  useEffect(() => {
    if (follow.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [current, frame]);
  const perform = async (fn) => {
    if (busy) return;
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
  async function mutate(body) {
    await api(root + 'threads/' + id, { method: body ? 'PATCH' : 'DELETE', body: body || undefined });
    if (!body || 'archived' in body) {
      change(null);
      page(0);
      toggleHistory(true);
    }
    refresh();
  }
  function decide(p, action) {
    return perform(async () => {
      await api('/member/studio/decision', { method: 'POST', body: { id: p.id, action } });
      refresh();
      load();
    });
  }
  function send(repeat) {
    if (!canWrite || doing) return;
    const message = repeat ? repeat.message : task.trim();
    if (!message) return;
    if (!repeat && team.length && message.length > 5000) {
      fail('Shorten the team request to 5,000 characters.');
      return;
    }
    const payload = {
      agent: agent?.id,
      conversation_id: id || undefined,
      task: message,
      documents: repeat ? repeat.documents || [] : docs.map((d) => d.id),
      plugin: (repeat ? repeat.plugin : plugin) || undefined,
      specialists: repeat ? [] : team,
    };
    if (repeat?.plugin && !confirm('Repeat the approved integration read for this response?')) return;
    const key = JSON.stringify(payload);
    if (retry.current?.key !== key) retry.current = { key, id: crypto.randomUUID() };
    perform(async () => {
      mic.current?.abort();
      const result = await post('send', { ...payload, request_key: retry.current.id });
      if (result.clarification || result.unavailable) {
        retry.current = null;
        setRouteMessage(result.clarification || result.unavailable);
        return;
      }
      retry.current = null;
      setRouteMessage('');
      pick(result.conversation_id, result.agent_id || agent?.id);
      if (current?.turns?.some((turn) => turn.onboarding)) setOnboardingStatus('learning');
      if (scroll.current?.clientWidth < 560) toggleHistory(false);
      filter(false);
      page(0);
      search('');
      follow.current = true;
      if (!repeat) {
        write('');
        attach([]);
        connect(null);
        setTeam([]);
        showTeam(false);
      }
      refresh();
    });
  }
  function dictate() {
    if (listening) {
      mic.current?.stop();
      return;
    }
    const rec = new Speech();
    mic.current = rec;
    rec.lang = navigator.language;
    rec.onresult = (e) => write((value) => (value + ' ' + e.results[0][0].transcript).trim().slice(0, 12000));
    rec.onerror = (e) => {
      if (e.error !== 'aborted') fail('Voice input unavailable. Check microphone access.');
    };
    rec.onend = () => listen(false);
    try {
      rec.start();
      listen(true);
    } catch {
      fail('Could not start voice input.');
    }
  }
  function prompt(value) {
    write(value);
    input.current?.focus();
  }
  function toggle(a) {
    setTeam((prev) => (prev.includes(a.id) ? prev.filter((x) => x !== a.id) : [...prev, a.id]));
  }
  function edit(kind, turn) {
    open({ kind, turn, title: current?.title });
  }
  const activeFrame = frame && frame.id === job?.id ? frame : null;
  const atHome = !id;
  return (
    <div className="gc-wrap">
      <section className="gc gc-full" aria-label="AI chat workspace">
        <header className="gc-head gc-row">
          <Button
            icon={History}
            caption="My conversations"
            label="My conversations"
            aria-expanded={showHistory}
            onClick={() => {
              toggleHistory(!showHistory);
              toggleInfo(false);
            }}
          />
          <Button
            icon={Plus}
            label="New chat"
            disabled={busy}
            onClick={() => {
              change(null, null);
              filter(false);
              search('');
              page(0);
            }}
          />
          {agent && <span className="gc-specialist">{agent.name}</span>}
          <Button
            icon={PanelRight}
            label="Intelligence panel"
            aria-expanded={info}
            onClick={() => {
              toggleInfo(!info);
              toggleHistory(false);
            }}
          />
        </header>
        <div className="gc-grid">
          {showHistory && (
            <aside className="gc-history">
              <button onClick={() => { suppressAutoStart.current = true; change(null, null); }}>
                <Plus size={15} /> New Chat
              </button>
              <Link to="/dashboard/ai/agents">My Agents</Link>
              <nav aria-label="My AI agents">
                {agents.map((a) => (
                <button key={a.id} type="button" aria-current={agent?.id === a.id ? 'page' : undefined}
                    onClick={() => { suppressAutoStart.current = false; chooseAgent(a.id); }}>
                    <Sparkles size={14} /> {a.name}
                    {a.execution_status === 'active' ? '' : ` · ${a.execution_status.replaceAll('_', ' ')}`}
                  </button>
                ))}
              </nav>
              <nav aria-label="Workspace tools">
                <Link to="/dashboard/ai/brain">My AI Brain</Link>
                <Link to="/dashboard/ai/brain#documents">Files and knowledge</Link>
                <Link to="/dashboard/ai/activity">Tasks and briefings</Link>
                <Link to="/dashboard/ai/plans">Subscription</Link>
                <Link to="/dashboard/ai/settings">Settings</Link>
              </nav>
              <strong>Recent Conversations</strong>
              <label className="gc-row">
                <Search size={16} />
                <input
                  type="search"
                  aria-label="Search conversations"
                  value={query}
                  maxLength={160}
                  placeholder="Search chats"
                  onChange={(e) => {
                    search(e.target.value);
                    page(0);
                  }}
                />
              </label>
              <div className="gc-row">
                {['Recent', 'Archived'].map((v, i) => (
                  <button
                    key={v}
                    aria-pressed={archive === !!i}
                    onClick={() => {
                      filter(!!i);
                      page(0);
                    }}
                  >
                    {v}
                  </button>
                ))}
              </div>
              <nav>
                    {history?.items.map((h) => (
                  <button key={h.id} disabled={busy} aria-current={id === h.id} onClick={() => {
                      if(id===h.id){refresh();toggleHistory(false)}
                      else change(h.id,h.agent_id)
                    }}>
                    {h.title}<small>{h.agent_name}</small>
                  </button>
                ))}
                {history && !history.items.length && (
                  <small>{query ? 'No matches' : 'No conversations here yet'}</small>
                )}
              </nav>
              {(!!skip || history?.more) && (
                <div className="gc-row">
                  <button disabled={!skip} onClick={() => page(skip - 25)}>
                    Previous
                  </button>
                  <button disabled={!history?.more} onClick={() => page(skip + 25)}>
                    Next
                  </button>
                </div>
              )}
            </aside>
          )}
          {info && (
            <aside className="gc-intel">
              <h3>Ghost Intelligence</h3>
              <p>
                {data.assigned?.label || 'No Workspace plan'} · {plan?.plan.name}
              </p>
              <Link to="/dashboard/ai/usage">{Number(data.balance).toLocaleString()} tokens available</Link>
              {plan && (
                <p>
                  {plan.executions} of {plan.plan.execution_limit} tasks used
                </p>
              )}
              <h4>
                Active agents · {active}
                {plan ? ' / ' + (rules.max + extra) : ''}
              </h4>
              <p>{agents.map((a) => a.name).join(', ') || 'None active'}</p>
              {data.running?.length > 0 && <h4>Tasks in progress</h4>}
              {data.running?.map((t) => (
                <p key={t.id}>
                  {t.name} · {t.status} · {t.title}
                </p>
              ))}
              <h4>Current conversation</h4>
              {project ? (
                <p>
                  {project.objective} · {project.plan.map((a) => a.name).join(', ')} · {project.step}/
                  {project.plan.length} complete
                </p>
              ) : (
                <p>{job ? agent.name + ' · ' + job.status + ' · ' + job.message : 'No running tasks'}</p>
              )}
              <Link to="/dashboard/ai/activity">All tasks and results →</Link>
              <h4>Briefings</h4>
              <Link to="/dashboard/ai/automation">Schedules and email status →</Link>
              <h4>Business Brain</h4>
              <Link to="/dashboard/ai/brain">
                {agent?.share_brain ? 'Connected' : 'Sharing off'} · Review knowledge
              </Link>
              <h4>Connected integrations</h4>
              <p>{connections.map((c) => c.label).join(', ') || 'None shared'}</p>
              <Link to="/dashboard/ai/plugins">Manage access →</Link>
            </aside>
          )}
          <div className="gc-main">
            {current?.turns?.some((turn) => turn.onboarding) && !['ready', 'skipped'].includes(onboardingStatus) && (
              <div className="gc-onboarding-status" role="status">
                <span>Agent setup · {onboardingStatus === 'started' ? 'Starting conversation' : 'Learning your business'}</span>
                <div className="gc-row">
                  <button disabled={busy} onClick={() => finishOnboarding(true)}>Skip setup</button>
                  <button disabled={busy} onClick={() => finishOnboarding(false)}>Mark agent ready</button>
                </div>
              </div>
            )}
            {current && (
              <div className="gc-row gc-title">
                <strong>{current.title}</strong>
                <Button icon={Pencil} label="Rename" onClick={() => edit('rename')} />
                <Button
                  icon={current.archived_at ? ArchiveRestore : Archive}
                  label={current.archived_at ? 'Restore' : 'Archive'}
                  disabled={doing}
                  onClick={() => perform(() => mutate({ archived: !current.archived_at }))}
                />
                <Button icon={Trash2} label="Delete" disabled={doing} onClick={() => edit('delete')} />
              </div>
            )}
            <div
              className="gc-scroll"
              ref={scroll}
              onScroll={(e) => {
                const el = e.currentTarget;
                follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 95;
              }}
            >
              {atHome ? (
                <div className="gc-welcome">
                  <span>
                    <Sparkles size={28} />
                  </span>
                  <small>GHOST INTELLIGENCE</small>
                  <h2>{agent ? 'What can I help you with?' : 'Welcome to your AI Workspace'}</h2>
                  <p>{agent
                    ? agent.name + ' · ' + (agent.specialty || 'Business assistant')
                    : 'Your business assistants are ready. What would you like to work on today?'}</p>
                  {!agent && !!agents.length && (
                    <div className="gc-agent-suggestions" aria-label="Available specialists">
                      {agents.map((specialist) => (
                        <button key={specialist.id} className="gc-agent-suggestion" onClick={() => {
                          suppressAutoStart.current = false;
                          chooseAgent(specialist.id);
                        }}>
                          <Sparkles size={16} />
                          <span><strong>{specialist.name}</strong><small>{specialist.specialty || specialist.description}</small></span>
                        </button>
                      ))}
                    </div>
                  )}
                  {routeMessage && <div className="gc-route-message" role="status"><p>{routeMessage}</p>{user?.role === 'super_admin' && <p className="mt-2">Admin setup: <Link to="/admin/ghost-ai?view=brain">publish an agent</Link> · <Link to="/admin/studio">assign it to a plan</Link> · <Link to="/admin/models">check model readiness</Link></p>}</div>}
                  {agent && plan && (
                    <div className="gc-row">
                      <Button icon={Mail} label="Draft an email" caption="Draft an email" onClick={() => prompt('Draft an email about ')} />
                      <Button icon={FileText} label="Prepare a report" caption="Prepare a report" onClick={() => prompt('Prepare a report with key findings and next steps for ')} />
                      <Button icon={CalendarClock} label="Plan my day" caption="Plan my day" onClick={() => prompt('Use my business priorities to plan my day. Flag assumptions and decisions I need to make.')} />
                    </div>
                  )}
                </div>
              ) : !current ? (
                <p>{error ? 'Conversation unavailable' : 'Loading conversation…'}</p>
              ) : (
                <>
                  {(current.more || !!offset) && (
                    <div className="gc-row">
                      <button disabled={!current.more} onClick={() => older(offset + 30)}>
                        Earlier messages
                      </button>
                      <button disabled={!offset} onClick={() => older(offset - 30)}>
                        Newer messages
                      </button>
                    </div>
                  )}
                  {turns.map((t) => {
                    const p = projects.find((p) => p.id === t.project);
                    const partial = t.id === activeFrame?.id ? activeFrame : null;
                    return (
                      <article key={t.id}>
                        {t.message && <div className="gc-user">{t.message}</div>}
                        {!!t.documents?.length && <small>{t.documents.length} attached documents</small>}
                        {p && <Progress project={p} {...{ decide, busy }} />}
                        <div className="gc-by">
                          <Sparkles size={16} />
                          {agent.name}
                          <time>{new Date(t.created_at).toLocaleString()}</time>
                        </div>
                        {t.reply ? (
                          <>
                            <Answer text={t.reply} />
                            <div className="gc-row gc-actions">
                              <CopyText value={t.reply} />
                              <Button icon={Download} label="Download Markdown" onClick={() => download(t)} />
                              {canWrite && (
                                <>
                                  <Button
                                    icon={RefreshCw}
                                    label={p ? 'Review team and regenerate' : 'Regenerate'}
                                    disabled={doing}
                                    onClick={() => {
                                      if (!p) return send(t);
                                      attach([]);
                                      connect(null);
                                      prompt(t.message);
                                      setTeam(
                                        teamPool
                                          .filter((a) => p?.plan.some((m) => m.agent === a.id))
                                          .slice(0, rules.teamSize - 1)
                                          .map((a) => a.id),
                                      );
                                      showTeam(true);
                                    }}
                                  />
                                  {agent.share_brain && (
                                    <Button
                                      icon={NotebookPen}
                                      label="Review and save memory"
                                      onClick={() => edit('memory', t)}
                                    />
                                  )}
                                  {t.source === 'website' && (
                                    <Button
                                      icon={Mail}
                                      label="Prepare email"
                                      caption="Email"
                                      onClick={() => edit('email', t)}
                                    />
                                  )}
                                </>
                              )}
                            </div>
                            {Array.isArray(t.tools) && t.tools.length > 0 && (
                              <small>Used · {t.tools.join(' · ').replaceAll('_', ' ')}</small>
                            )}
                            {t.integration && (
                              <details>
                                <summary>View integration result · {t.plugin?.operation}</summary>
                                <pre className="overflow-auto whitespace-pre-wrap text-xs">{t.integration}</pre>
                              </details>
                            )}
                            {t.emails?.map((m, i) => (
                              <p key={i}>
                                Email to {m.recipient} · {m.subject} ·{' '}
                                {m.status === 'sent' ? 'Accepted for delivery' : m.status}
                              </p>
                            ))}
                          </>
                        ) : pending(t.status) ? (
                          <>
                            <p role="status" className="gc-working">
                              {(partial?.status || t.status) === 'queued' ? 'Queued' : 'Working…'}
                            </p>
                            {partial?.text && <Answer text={partial.text} />}
                          </>
                        ) : (
                          <p role="status">
                            {t.status} {t.error_message}
                          </p>
                        )}
                      </article>
                    );
                  })}
                  {!offset &&
                    projects
                      .filter(
                        (p) =>
                          !turns.some((t) => t.project === p.id) &&
                          !p.results.some((r) => r.task === p.execution_id) &&
                          ['running', 'cancelled', 'failed'].includes(p.state),
                      )
                      .map((p) => (
                        <article key={p.id}>
                          <div className="gc-user">{p.objective}</div>
                          <Progress project={p} {...{ decide, busy }} />
                        </article>
                      ))}
                </>
              )}
            </div>

            {error && (
              <div role="alert" className="gc-row">
                {error}
                <button
                  onClick={() => {
                    fail('');
                    refresh();
                  }}
                >
                  Refresh
                </button>
              </div>
            )}
            {waiting && (
              <button
                disabled={busy}
                className="gc-stop"
                onClick={() =>
                  project
                    ? decide(project, 'cancel')
                    : perform(async () => {
                        await post('stop', { id: job.id });
                        refresh();
                      })
                }
              >
                <Square size={14} />
                Stop generation
              </button>
            )}
            {!plan ? (
              <Link className="gc-notice" to="/dashboard/ai/plans">
                Choose a Workspace plan to chat →
              </Link>
            ) : current?.archived_at ? (
              <p className="gc-notice">Restore this conversation to continue.</p>
            ) : (
              canWrite && (
                <div className="gc-compose">
                  {agent && !!suggestions.length && !teamMenu && (
                    <div className="gc-row">
                      <small>Suggested</small>
                      {suggestions.map((a) => (
                        <button
                          key={a.id}
                          onClick={() => {
                            toggle(a);
                            showTeam(true);
                          }}
                        >
                          <Plus size={14} />
                          {a.name}
                        </button>
                      ))}
                    </div>
                  )}
                  {agent && teamMenu && (
                    <div className="gc-options">
                      <p>
                        {agent.name} coordinates. Choose up to {rules.teamSize - 1} specialists. Each uses credits and a
                        task.
                      </p>
                      {teamPool.map((a) => (
                        <label key={a.id}>
                          <input
                            type="checkbox"
                            disabled={!team.includes(a.id) && team.length >= rules.teamSize - 1}
                            checked={team.includes(a.id)}
                            onChange={() => toggle(a)}
                          />{' '}
                          {a.name} · {a.specialty}
                        </label>
                      ))}
                    </div>
                  )}
                  <div className="gc-row">
                    {docs.map((d) => (
                      <button key={d.id} onClick={() => attach(docs.filter((x) => x.id !== d.id))}>
                        {d.name}
                        <X size={14} />
                      </button>
                    ))}
                    {plugin && (
                      <button onClick={() => connect(null)}>
                        {plugin.operation}
                        <X size={14} />
                      </button>
                    )}
                    {team.map((id) => (
                      <button key={id} onClick={() => setTeam(team.filter((x) => x !== id))}>
                        {teamPool.find((a) => a.id === id)?.name || 'Unavailable'}
                        <X size={14} />
                      </button>
                    ))}
                  </div>
                  <textarea
                    aria-label="Message"
                    ref={input}
                    rows={2}
                    value={task}
                    maxLength={team.length ? 5000 : 12000}
                    placeholder={agent ? 'Message ' + agent.name + '…' : 'Message your AI Workspace…'}
                    disabled={busy}
                    onChange={(e) => write(e.target.value)}
                    onKeyDown={(e) => {
                      if (
                        e.key === 'Enter' &&
                        !e.shiftKey &&
                        !e.nativeEvent.isComposing &&
                        window.matchMedia('(pointer:fine)').matches
                      ) {
                        e.preventDefault();
                        send();
                      }
                    }}
                  />
                  <div className="gc-row gc-bar">
                    {agent?.share_brain && (
                      <Button
                        icon={Paperclip}
                        label="Attach documents"
                        disabled={!!team.length}
                        onClick={() => edit('documents')}
                      />
                    )}
                    {agent && !!teamPool.length && rules.teamSize > 1 && (
                      <Button
                        icon={Users}
                        label="Choose collaborators"
                        aria-expanded={teamMenu}
                        disabled={!!docs.length || !!plugin}
                        onClick={() => showTeam(!teamMenu)}
                      />
                    )}
                    {agent?.share_brain && <Button icon={Brain} label="Business Brain" onClick={() => edit('memory')} />}
                    {agent && !!connections.length && (
                      <Button
                        icon={PlugZap}
                        label="Use integration"
                        disabled={!!team.length}
                        onClick={() => edit('plugin')}
                      />
                    )}
                    {agent && rules.automations && (
                      <Button icon={CalendarClock} label="Schedule briefing" onClick={() => edit('schedule')} />
                    )}
                    {Speech && (
                      <Button
                        icon={listening ? AudioLines : Mic}
                        label={listening ? 'Stop voice input' : 'Voice input'}
                        aria-pressed={listening}
                        onClick={dictate}
                      />
                    )}
                    <Button
                      className="gc-send"
                      icon={ArrowUp}
                      label="Send message"
                      disabled={doing || !task.trim() || listening}
                      onClick={() => send()}
                    />
                  </div>
                </div>
              )
            )}
            {canWrite && !data.assigned?.ready && (
              <p className="gc-notice" role="status">
                Ghost Intelligence has no ready model assigned. {user?.role === 'super_admin' ? <><Link to="/admin/models">Check model readiness</Link>; server provider credentials must be configured in the deployment.</> : 'Ask your workspace administrator to finish model setup.'}
              </p>
            )}
            {canWrite && (
              <small className="gc-notice">
                {listening
                  ? 'Listening…'
                  : agent?.share_brain
                    ? 'Business Brain connected'
                    : agent ? 'Business Brain sharing off' : 'Your request will be matched to an available specialist'}{' '}
                · Verify important details before acting.
              </small>
            )}
          </div>
        </div>
        {panel && (
          <ChatTools
            {...{ agent, panel, task, docs, refresh, mutate }}
            close={() => open(null)}
            selectDocs={attach}
            onPlugin={connect}
          />
        )}
      </section>
    </div>
  );
}
