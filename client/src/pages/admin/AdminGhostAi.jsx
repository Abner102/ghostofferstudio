import { useState } from 'react';
import { ArrowUp, Bot, RotateCcw } from 'lucide-react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { api } from '../../lib/api';

const suggestions = [
  'How do I use Ghost Offers Studio?',
  'Help me plan a task for my business.',
  'Explain what I can do in the admin dashboard.',
];

export default function AdminGhostAi() {
  const [turns, setTurns] = useState([]);
  const [message, setMessage] = useState('');
  const [remaining, setRemaining] = useState(20);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function send(value = message) {
    const text = value.trim();
    if (!text || busy || remaining < 1) return;
    setMessage(''); setError(''); setBusy(true);
    const history = turns.slice(-10).map(({ role, content }) => ({ role, content }));
    try {
      const result = await api('/admin/studio/assistant', { method: 'POST', body: { message: text, history } });
      setTurns((items) => [...items, { role: 'user', content: text }, { role: 'assistant', content: result.reply }]);
      setRemaining(result.remaining_today);
    } catch (e) { setMessage(text); setError(e.message); }
    finally { setBusy(false); }
  }

  return <main className="mx-auto flex min-h-[calc(100dvh-12rem)] max-w-4xl flex-col gap-5 py-3">
    <header className="flex items-start gap-3">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-emerald-800"><Bot size={22} /></span>
      <div><p className="text-xs font-semibold uppercase tracking-[.15em] text-emerald-800">Your AI</p><h1 className="mt-1 text-2xl font-semibold text-slate-950">Chat</h1><p className="mt-1 text-sm text-slate-600">Ask anything, get help with the platform, or work through a task. Just type naturally.</p></div>
    </header>

    <section className="flex min-h-[45vh] flex-1 flex-col gap-4 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 sm:p-6" aria-live="polite">
      {!turns.length && <div className="m-auto w-full max-w-xl text-center"><h2 className="text-lg font-semibold text-slate-900">What would you like help with?</h2><div className="mt-5 grid gap-2 text-left sm:grid-cols-3">{suggestions.map((item) => <button key={item} type="button" onClick={() => send(item)} disabled={busy} className="rounded-xl border border-slate-200 p-3 text-sm text-slate-700 hover:border-emerald-300 hover:bg-emerald-50">{item}</button>)}</div></div>}
      {turns.map((turn, i) => <article key={i} className={`max-w-[92%] rounded-2xl px-4 py-3 text-sm leading-6 ${turn.role === 'user' ? 'ml-auto whitespace-pre-wrap bg-emerald-700 text-white' : 'bg-slate-100 text-slate-800'}`}><div className="mb-1 text-xs font-semibold opacity-70">{turn.role === 'user' ? 'You' : 'Your AI'}</div>{turn.role === 'user' ? turn.content : <Markdown remarkPlugins={[remarkGfm]}>{turn.content}</Markdown>}</article>)}
      {busy && <p className="text-sm text-slate-500">Thinking…</p>}
    </section>

    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {remaining < 1 && <p className="text-sm text-amber-800">You’ve used today’s 20 free messages. You can chat again tomorrow.</p>}
    <form className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm" onSubmit={(e) => { e.preventDefault(); send(); }}>
      <textarea className="input min-h-20 resize-y border-0 focus:ring-0" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={3000} placeholder="Message your AI…" aria-label="Message your AI" />
      <div className="mt-2 flex items-center justify-between gap-3 border-t border-slate-100 pt-2"><span className="text-xs text-slate-500">{remaining} messages left today</span><button className="btn btn-green" disabled={busy || !message.trim() || remaining < 1} aria-label="Send message">{busy ? 'Thinking…' : <><ArrowUp size={17} /> Send</>}</button></div>
    </form>
    {turns.length > 0 && <button type="button" className="self-start text-xs text-slate-500 hover:text-slate-800" onClick={() => { setTurns([]); setError(''); }}><RotateCcw className="mr-1 inline h-3 w-3" />New chat</button>}
    <p className="text-center text-xs text-slate-400">Your AI can explain and draft things, but it cannot change account settings or perform external actions.</p>
  </main>;
}
