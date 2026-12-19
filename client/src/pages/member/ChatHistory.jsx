import { useState, useEffect } from 'react';
import { Plus, Search } from 'lucide-react';
import { api } from '../../lib/api';
import { root } from './ChatTools';

export default function ChatHistory({ id, revision, change, busy, fail }) {
  const [history, setHistory] = useState(null),
    [query, search] = useState(''),
    [archive, filter] = useState(false),
    [skip, page] = useState(0);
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
  return (
    <aside className="gc-history" aria-label="Conversation history">
      <button disabled={busy} onClick={() => { search(''); filter(false); page(0); change(null); }}>
        <Plus size={16}/> New chat
      </button>
      <strong>Conversations</strong>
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
        {history?.items.map(h => (
          <button key={h.id} disabled={busy} aria-current={id === h.id} onClick={() => change(h.id)}>
            {h.title}
          </button>
        ))}
        {history && !history.items.length && <small>{query ? 'No matches' : 'No conversations here yet'}</small>}
      </nav>
      {(!!skip || history?.more) && (
        <div className="gc-row">
          <button disabled={!skip} onClick={() => page(skip - 25)}>Previous</button>
          <button disabled={!history?.more} onClick={() => page(skip + 25)}>Next</button>
        </div>
      )}
    </aside>
  );
}
