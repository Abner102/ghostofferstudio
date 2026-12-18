import { useState, useEffect } from 'react';
import { api } from '../../lib/api';
import { PageLoader, ErrorBox } from '../../components/ui';
export default function ApiTokens() {
  const [items, set] = useState(null),
    [error, fail] = useState(''),
    [token, show] = useState(''),
    [busy, lock] = useState(false);
  async function load() {
    fail('');
    try {
      set((await api('/member/api-tokens')).items);
    } catch (e) {
      fail(e.message);
    }
  }
  useEffect(() => {
    load();
  }, []);
  async function post(path, body) {
    lock(true);
    fail('');
    try {
      const r = await api('/member/api-tokens' + path, { method: 'POST', body });
      show(r.token || '');
      await load();
    } catch (e) {
      fail(e.message);
    } finally {
      lock(false);
    }
  }
  return (
    <section className="space-y-5">
      <h1 className="text-2xl font-bold">API Tokens</h1>
      <p className="text-sm">Manage personal integration credentials. ChatGPT uses OAuth through MCP Access.</p>
      <ErrorBox error={error} onRetry={load} />
      {token && (
        <div className="card space-y-3 p-4">
          <b>Copy this secret now. It appears only once.</b>
          <input className="input font-mono" readOnly value={token} onFocus={(e) => e.target.select()} />
          <button className="btn btn-outline" onClick={() => show('')}>
            Dismiss
          </button>
        </div>
      )}
      <form
        className="card space-y-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          const d = new FormData(e.currentTarget);
          post('', {
            token_name: d.get('name'),
            permissions: d.getAll('permissions'),
            expires_at: d.get('expires') ? new Date(d.get('expires')).toISOString() : null,
          });
        }}
      >
        <label className="block">
          Token name
          <input required maxLength={100} className="input" name="name" />
        </label>
        <label className="block">
          Expiration · optional
          <input type="datetime-local" className="input" name="expires" />
        </label>
        <fieldset className="grid gap-2 sm:grid-cols-2">
          <legend className="font-semibold">Permissions</legend>
          {['read:profile', 'read:agents', 'read:subscriptions', 'read:brain', 'write:brain', 'execute:agents'].map(
            (p) => (
              <label key={p}>
                <input type="checkbox" name="permissions" value={p} /> {p}
              </label>
            ),
          )}
        </fieldset>
        <button className="btn btn-green" disabled={busy}>
          Create token
        </button>
      </form>
      {!items && !error && <PageLoader />}
      {items?.length === 0 && <p>No tokens created.</p>}
      {items?.map((r) => (
        <article className="card space-y-2 break-all p-4" key={r.id}>
          <h2 className="font-bold">
            {r.token_name} · {r.token_prefix}…
          </h2>
          <p>
            {r.status} · {r.permissions.join(', ')}
          </p>
          {r.expires_at && <p>Expires {new Date(r.expires_at).toLocaleString()}</p>}
          {r.status === 'active' && (
            <button
              className="btn btn-outline"
              disabled={busy}
              onClick={() => confirm('Revoke this token?') && post('/' + r.id + '/revoke', {})}
            >
              Revoke token
            </button>
          )}
        </article>
      ))}
    </section>
  );
}
