import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { PageLoader, ErrorBox, useToast } from '../../components/ui';

export const btn = 'btn btn-outline btn-sm',
  primary = 'btn btn-green btn-sm';
export function Panel({ title, description, path, children }) {
  const [data, set] = useState(null),
    [error, fail] = useState(''),
    [busy, lock] = useState(false),
    toast = useToast();
  async function load() {
    fail('');
    try {
      set(await api(path));
    } catch (e) {
      fail(e.message);
    }
  }
  useEffect(() => {
    set(null);
    load();
  }, [path]);
  async function act(body, url = path, method = 'POST') {
    lock(true);
    fail('');
    try {
      const result = await api(url, { body, method });
      if (result?.healthy === false) await load();
      if (result?.healthy === false)
        throw Error('Provider test failed. Check the model ID, provider permissions, billing and key.');
      await load();
      toast(result?.healthy ? 'Provider responded' : 'Saved');
      return true;
    } catch (e) {
      fail(e.message);
      toast(e.message, 'error');
      return false;
    } finally {
      lock(false);
    }
  }
  return (
    <section className="min-w-0 space-y-5 break-words" data-page={title}>
      <header className="flex flex-wrap items-start justify-between gap-3 rounded-2xl bg-slate-950 p-5 text-white sm:p-7">
        <div className="max-w-2xl">
          <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-emerald-300">Ghost Offers Studio</p>
          <h1 className="text-2xl font-bold">{title}</h1>
          <p className="mt-2 text-sm text-slate-300">{description}</p>
        </div>
        <button
          className="rounded-lg border border-slate-500 px-3 py-2 text-xs font-semibold"
          disabled={busy}
          onClick={load}
        >
          Refresh
        </button>
      </header>
      <ErrorBox error={error} onRetry={load} />
      {data ? (
        <fieldset className="min-w-0 space-y-4" disabled={busy}>
          {children(data, act)}
        </fieldset>
      ) : (
        !error && <PageLoader />
      )}
    </section>
  );
}
export function Cards({ items, children, search = false }) {
  const [term, filter] = useState('');
  const shown = items.filter((x) => JSON.stringify(x).toLowerCase().includes(term.trim().toLowerCase()));
  return (
    <div className="min-w-0 space-y-3">
      {search && (
        <input
          aria-label="Filter records"
          placeholder="Search records"
          className="input max-w-md"
          value={term}
          onChange={(e) => filter(e.target.value)}
        />
      )}
      {!shown.length ? (
        <p className="card p-5 text-sm text-slate-600">{term ? 'No matching records.' : 'No records yet.'}</p>
      ) : (
        <div className="grid min-w-0 gap-3 xl:grid-cols-2">
          {shown.map((x, i) => (
            <article
              key={x.id || i}
              className="card min-w-0 space-y-3 break-words p-5 text-sm [&_h2]:text-base [&_h2]:font-bold [&_p]:text-slate-600"
            >
              {children(x)}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
export function Metrics({ values }) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      {Object.entries(values).map(([k, v]) => (
        <div key={k} className="card p-4">
          <p className="text-2xl font-bold">{Number(v).toLocaleString()}</p>
          <p className="text-xs text-slate-600">{k}</p>
        </div>
      ))}
    </div>
  );
}
const counts = (c) => ({
  'Published agents': c.published,
  'Business Brains': c.brains,
  'Active terms': c.terms,
  'MCP connections': c.connected,
  'Queued tasks': c.queued,
  'Failed · 24h': c.failed,
});
export function Highlights() {
  const [d, set] = useState(null);
  useEffect(() => {
    api('/admin/platform/summary')
      .then(set)
      .catch((e) => set({ error: e.message }));
  }, []);
  return d?.counts ? (
    <div className="space-y-4">
      <Metrics values={counts(d.counts)} />
      <div className="flex flex-wrap gap-2">
        {[
          ['ghost-ai?view=brain', 'Import an agent'],
          ['models', 'Review models'],
          ['studio', 'Manage plans'],
          ['infrastructure', 'Service readiness'],
        ].map(([to, label]) => (
          <Link key={to} to={'/admin/' + to} className={btn}>
            {label}
          </Link>
        ))}
      </div>
    </div>
  ) : d ? (
    <ErrorBox error={d.error} />
  ) : (
    <PageLoader />
  );
}
export function Infrastructure() {
  return (
    <Panel
      path="/admin/platform/summary"
      title="Infrastructure Monitoring"
      description="Current API and database activity. Configuration indicates that settings are present. Use the provider tests to verify connectivity."
    >
      {(d) => (
        <>
          <Metrics values={counts(d.counts)} />
          <p className="text-sm">API revision · {d.revision || 'Unavailable in this environment'}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {Object.entries(d.setup).map(([name, ready]) => (
              <div className="card flex flex-wrap justify-between gap-2 p-4 text-sm" key={name}>
                {name}
                <strong className={ready ? 'text-emerald-700' : 'text-amber-700'}>
                  {ready ? 'Configured' : 'Setup required'}
                </strong>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Link className={btn} to="/admin/integrations">
              Integration settings
            </Link>
            <Link className={btn} to="/admin/models">
              Model tests
            </Link>
            <Link className={btn} to="/admin/ghost-ai?view=brain">
              Worker and indexing operations
            </Link>
          </div>
          <h2 className="font-bold">API activity · past 24 hours</h2>
          <Cards items={d.events}>
            {(r) => (
              <p>
                {r.operation} · {r.outcome} · {r.events}
              </p>
            )}
          </Cards>
        </>
      )}
    </Panel>
  );
}
