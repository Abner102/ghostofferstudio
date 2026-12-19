import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Archive, ArchiveRestore, Download, History, Mail, NotebookPen, PanelRight,
  Pencil, Plus, RefreshCw, Sparkles, Square, Trash2 } from 'lucide-react';
import { Mic, Puzzle, Bot, LockKeyhole } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { ChatMedia, SavedMedia } from './ChatMedia';
import { api } from '../../lib/api';
import { useToast } from '../../components/ui';
import { root, post, ChatTools } from './ChatTools';
import { Answer, Button, CopyText, download, Progress } from './ChatMessages';
import ChatHistory from './ChatHistory';
import ChatComposer from './ChatComposer';
import ChatWelcome from './ChatWelcome';
import { pending, useChatStream } from './useChatStream';
import './workspace-chat.css';

export default function WorkspaceChat({ data, load, free = false, startTrial, starting }) {
  const toast = useToast();
  const { user } = useAuth();
  const direct = !!data.direct || free;
  const member = user.role === 'member';
  const offer = data.offer;
  const workspace = '/dashboard/ai/workspace';
  const plans = '/dashboard/ai/plans';
  const historyRoot = free ? '/member/studio/free/' : direct ? '/admin/studio/assistant/' : root;
  const { roster = [], remaining, rules = {}, extra, active } = data.workforce || {};
  const plan = data.passes?.find(p => p.active && p.kind === 'workspace');
  const trial = !free && plan?.plan.trial;
  const tasks = trial ? Math.max(0,plan.plan.execution_limit - plan.executions) : null;
  const agents = !direct && plan ? roster.filter(a => a.enabled) : [];
  const [params, setParams] = useSearchParams();
  const id = /^[a-f0-9-]{36}$/i.test(params.get('thread')) ? params.get('thread') : null;
  const explicit = params.get('agent');
  const pick = thread => setParams({ ...(free ? {free:'1'} : {}), ...(thread ? {thread} : {}) }, { replace: true });
  const [thread, setThread] = useState(null), [revision, reload] = useState(0), [offset, older] = useState(0);
  const [showHistory, toggleHistory] = useState(!id && window.innerWidth >= 900),
    [info, toggleInfo] = useState(false), [panel, open] = useState(() => params.get('plugins') === '1' ? {kind:'plugin'} : null);
  const [media, selectMedia] = useState(null);
  const [sending, setSending] = useState('');
  const [task, write] = useState(''), [docs, attach] = useState([]), [plugin, connect] = useState(null);
  const [setup, setSetup] = useState(null), [editing, setEditing] = useState(false);
  const [busy, lock] = useState(false), [error, fail] = useState('');
  const input = useRef(), scroll = useRef(), follow = useRef(true), retry = useRef();
  const refresh = () => reload(n => n + 1);
  const current = thread?.id === id ? thread : null;
  const agent = agents.find(a => a.id === (current?.agent_id || explicit));
  const connections = (data.accounts || []).filter(c => c.status === 'active' && c.agents.includes(agent?.id));
  const turns = current?.turns || [], projects = current?.projects || [];
  const job = turns.find(t => pending(t.status)), project = projects.find(p => p.state === 'running');
  const waiting = !!(job || project);
  const activeFrame = useChatStream(job, refresh);
  const hasMail = turns.some(t => t.emails?.some(m => ['sending','sent','pending','queued'].includes(m.status)));
  const canWrite = (direct || (plan && agents.length > 0)) && !current?.archived_at && (!id || current) && !offset;
  const doing = busy || waiting;
  const atHome = !id;
  function reset() {
    write(''); attach([]); connect(null); selectMedia(null); setEditing(false); setSetup(null);
    retry.current = null;
  }
  function change(next) {
    pick(next);
    older(0);
    setThread(null);
    follow.current = true;
    reset();
    fail('');
    toggleInfo(false);
    if (window.innerWidth < 900) toggleHistory(false);
    refresh();
  }
  useEffect(() => {
    if (!id) return;
    const c = new AbortController();
    let t;
    async function read() {
      try {
        const r = await api(historyRoot + 'threads/' + id + '?skip=' + offset, { signal: c.signal });
        if (c.signal.aborted) return;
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
  const wasPending = useRef(false);
  useEffect(() => {
    if (!waiting && wasPending.current) {
      load();
      refresh();
    }
    wasPending.current = waiting;
  }, [waiting]);
  useEffect(() => {
    if (current && follow.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [current, activeFrame]);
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
    await api(historyRoot + 'threads/' + id, { method: body ? 'PATCH' : 'DELETE', body: body || undefined });
    if (!body || 'archived' in body) {
      change(null);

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
  async function startSetup() {
    await perform(async () => {
      const state = await api(root + 'onboarding');
      if (!state.question) return toast('Business setup complete. Edit your answers in My Business.');
      reset();
      setSetup(state);
    });
    input.current?.focus();
  }
  function answer(skip = false) {
    perform(async () => {
      const state = await post('onboarding', { step: setup.step, answer: skip ? '' : task.trim(), skip });
      write('');
      setSetup(state.question ? state : null);
      if (!state.question) toast('Business setup complete');
    });
  }
  function send(repeat) {
    if (!canWrite || doing) return;
    if (setup) return answer();
    const message = repeat ? repeat.message : task.trim();
    if (!message) return;
    const read = repeat ? repeat.plugin : plugin;
    const { agent_id, ...operation } = read || {};
    if (repeat && read && !confirm('Repeat the integration read for this response?')) return;
    const payload = {
      agent: read ? (repeat?.agent_id || agent_id || agent?.id) : (!id ? agent?.id : undefined),
      conversation_id: id || undefined,
      task: message,
      documents: repeat ? repeat.documents || [] : docs.map(d => d.id),
      plugin: read ? operation : undefined,
      media: repeat ? repeat.media || undefined : media?.id,
    };
    const key = JSON.stringify(payload);
    if (retry.current?.key !== key) retry.current = { key, id: crypto.randomUUID() };
    perform(async () => {
      let result;
      if (direct) {
        setSending(message);
        try {
          result = await api(historyRoot.slice(0,-1), { method:'POST', body:{
            message, conversation_id:payload.conversation_id, media:payload.media, documents:payload.documents,
          } });
        } finally { setSending(''); load(); }
      } else result = await post('send', { ...payload, request_key: retry.current.id });
      if (result.saved?.length) toast('Saved in My Business · ' + result.saved.join(', '));
      retry.current = null;
      pick(result.conversation_id);
      if (window.innerWidth < 900) toggleHistory(false);
      follow.current = true;
      if (!repeat) reset();
      refresh();
    });
  }
  function prompt(value) {
    write(value);
    input.current?.focus();
  }
  function edit(kind, turn) {
    open({ kind, turn, title: current?.title });
  }
  const composer = free && !offer.remaining ? (
    <p className="gc-notice">Your free messages refresh at midnight UTC. <Link to={plans}>View your options</Link></p>
  ) : tasks === 0 || (!direct && !plan) ? (
    <Link className="gc-notice" to={workspace+'?free=1'}>{tasks === 0 ? 'All trial tasks used' : 'Agent history'} · Continue in free chat →</Link>
  ) : current?.archived_at ? <p className="gc-notice">Restore this conversation to continue.</p>
    : canWrite ? (
      <ChatComposer key={id || 'home'} {...{input, task, write, docs, attach, plugin, connect, agent,
        agents, direct, media, selectMedia, plan, send, busy, doing, edit, fail, rules, setup, editing}}
        endSetup={reset} skip={() => answer(true)} cancelEdit={reset} />
    ) : null;
  const limit = plan?.plan.options?.attachments ?? 3;
  const mediaAllowed = canWrite && !setup && docs.length < limit;
  return (
    <div className="gc-wrap">
      <section className="gc gc-full" aria-label="AI chat workspace">
        <header className="gc-head gc-row">
          <Button icon={History} caption={<span>History</span>} label="My conversations" aria-expanded={showHistory}
            onClick={() => { toggleHistory(!showHistory); toggleInfo(false); }} />
          <Button icon={Plus} label="New chat" disabled={busy} onClick={() => change(null)} />
          <div className="gc-brand">{member ? free ? offer.labels.basic : data.assigned?.label || 'Agent history' : 'Ghost Intelligence'}</div>
          {member && <Link aria-label="Plans & usage" className="gc-work" to={plans}><Sparkles size={16}/><span>Plans &amp; usage</span></Link>}
          {data.direct && <Link className="gc-work" to="/dashboard/ai/workspace"><Bot size={18}/><span>Agent work</span></Link>}
          {data.adminAccess && <Link className="gc-work" to="/admin/ghost-ai"><LockKeyhole size={17}/><span>Private chat</span></Link>}
          {(direct || (plan && plan.plan.options?.integration_reads !== false)) && <Button icon={Puzzle} label="Plugins" caption={<span>Plugins</span>}
            disabled={doing || !!setup} onClick={()=>edit('plugin')}/>}
          {mediaAllowed && <Button icon={Mic} className="gc-voice" label="Voice note" caption={<span>Voice note</span>}
            disabled={doing} onClick={()=>edit('voice')}/>}
          {!direct && <Button icon={PanelRight} label="Intelligence panel" aria-expanded={info}
            onClick={() => { toggleInfo(!info); toggleHistory(false); }} />}
        </header>
        <div className="gc-grid">
          {showHistory && <ChatHistory {...{id, revision, change, busy, fail, historyRoot}} business={data.business}/>}
          {info && (
            <aside className="gc-intel">
              <h3>Ghost Intelligence</h3>
              <p>
                {data.assigned?.label || 'No Workspace plan'} · {plan?.plan.name}
              </p>
              {!data.adminAccess && !trial && <Link to="/dashboard/ai/usage">{Number(data.balance).toLocaleString()} tokens available</Link>}
              {plan && !data.adminAccess && (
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
                <p>{job ? 'Ghost Offers Studio' + ' · ' + job.status + ' · ' + job.message : 'No running tasks'}</p>
              )}
              <Link to="/dashboard/ai/activity">All tasks and results →</Link>
              <h4>Briefings</h4>
              <Link to="/dashboard/ai/automation">Schedules and email status →</Link>
              <h4>Business Brain</h4>
              <Link to="/dashboard/ai/brain">
                {agents.some(a => a.share_brain) ? 'Connected' : 'Sharing off'} · Review knowledge
              </Link>
              <h4>Connected integrations</h4>
              <p>{connections.map((c) => c.label).join(', ') || 'None shared'}</p>
              <Link to="/dashboard/ai/plugins">Manage access →</Link>
            </aside>
          )}
          <div className="gc-main">
            {trial && <div className="gc-trial-status">
              <Link to={plans}>Agent trial · {tasks} tasks left</Link>
              <Link to={workspace+'?free=1'}>Free chat →</Link>
            </div>}
            {current?.turns.some(t => t.onboarding) && agent &&
              ['started','learning'].includes(current.onboarding_status) && (
              <div className="gc-onboarding-status">
                Optional setup · Your answers are saved when memory is enabled.
                <button disabled={busy} onClick={() => perform(async () => {
                  await post('onboarding/complete', {agent: agent.id, skipped: true});
                  refresh();
                })}>Finish setup</button>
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
              {atHome && !sending ? (
                <ChatWelcome {...{agents, plan, prompt, startSetup, setup, direct, user}} business={data.business}>
                  {composer}
                  {free && offer.eligible && <div className="gc-trial">
                    <Bot size={21}/><div><strong>Try {offer.agents.length} {offer.agents.length===1?'agent':'agents'} for {offer.trial_days} days</strong>
                    <p>{offer.trial_tasks} tasks in total · No card needed</p></div>
                    <button disabled={starting} onClick={startTrial}>Start free trial</button>
                  </div>}
                  {trial && <div className="gc-team">
                    {agents.map(a=><button key={a.id} aria-pressed={agent?.id===a.id} onClick={()=>setParams(agent?.id===a.id ? {} : {agent:a.id})}><Bot size={16}/>{a.name}</button>)}
                  </div>}
                </ChatWelcome>
              ) : atHome ? null : !current ? (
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
                        {t.message && <div className="gc-user">{t.message}
                          {canWrite && t.source === 'website' && <Button icon={Pencil} label="Edit message" disabled={doing}
                            onClick={() => { reset(); setEditing(true); prompt(t.message); }} />}
                        </div>}
                        {t.media && <SavedMedia id={t.media}/>}
                        {!!t.documents?.length && <small>{t.documents.length} attached documents</small>}
                        {p && <Progress project={p} {...{ decide, busy }} />}
                        <div className="gc-by">
                          <Sparkles size={16} />
                          Ghost Offers Studio
                          <time>{new Date(t.created_at).toLocaleString()}</time>
                        </div>
                        {t.reply ? (
                          <>
                            <Answer text={t.reply} />
                            <div className="gc-row gc-actions">
                              <CopyText value={t.reply} />
                              <Button icon={Download} label="Download Markdown" onClick={() => download(t)} />
                              {canWrite && t.message && (
                                <>
                                  <Button
                                    icon={RefreshCw}
                                    label="Regenerate" disabled={doing} onClick={() => send(t)} />
                                  {agents.some(a => a.id === t.agent_id && a.share_brain) && (
                                    <Button
                                      icon={NotebookPen}
                                      label="Review and save memory"
                                      onClick={() => edit('memory', t)}
                                    />
                                  )}
                                  {agent && t.source === 'website' && plan?.plan.options?.chat_email !== false && (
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
              {sending && <article><div className="gc-user">{sending}</div><p role="status" className="gc-working">Thinking…</p></article>}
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
            {!atHome && composer}
            {free ? <small className="gc-notice">
              {!plan && !data.assigned?.ready && 'Chat temporarily unavailable · '}
              {offer.remaining} of {offer.daily_messages} free messages left today · <Link to={plans}>Plans &amp; usage</Link>
              {(plan || offer.tried) && <> · <Link to={workspace+(plan ? '' : '?work=1')}>{plan?'Agent work':'Agent history'}</Link></>}
            </small> : direct ? <small className="gc-notice">{data.ready ? data.remaining_today + ' messages left today' : 'AI unavailable · Check AI Model Management'} · <Link to="/dashboard/ai/brain">{data.memoryEnabled ? 'My Business' : 'Memory off'}</Link></small> : canWrite && <small className="gc-notice">
              {member && <><Link to={workspace+'?free=1'}>Free chat</Link> · </>}
              {!data.assigned?.ready ? 'AI service unavailable. Contact support.' :
                <>{remaining > 0 && rules.teamSize > 1 && 'Multi-part requests may use several tasks. '}
                <Link to="/dashboard/ai/brain">{data.memoryEnabled ? 'Chat can save business facts. Review memory' : 'Memory off · Manage settings'}</Link></>}
            </small>}
          </div>
        </div>
        {['voice','media'].includes(panel?.kind) ?
          <ChatMedia voice={panel.kind === 'voice'} select={selectMedia} vision={data.vision} write={write} direct={direct} close={()=>open(null)}/>
          : panel && <ChatTools {...{panel, task, docs, refresh, mutate, direct, free}} reads={free ? [] : data.reads}
          agent={panel.turn ? agents.find(a => a.id === panel.turn.agent_id) : agent}
          limit={limit - Number(!!media)} close={() => open(null)} selectDocs={attach} onPlugin={connect} />}
      </section>
    </div>
  );
}
