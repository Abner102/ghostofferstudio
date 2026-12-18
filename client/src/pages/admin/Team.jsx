import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ShieldCheck, LogOut } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { ErrorBox, PageLoader, useToast } from '../../components/ui';
const btn = 'btn btn-sm btn-outline',
  primary = 'btn btn-green btn-sm';
const clean = (s) => s.replaceAll('_', ' ').replace('.', ' · ');
const blank = { full_name: '', email: '', permissions: [], departments: '' };
const send = (url, body) => api(url, { method: 'POST', body });
function Records({ items, children }) {
  return (
    <div className="grid min-w-0 gap-3 text-sm">
      {!items.length && <p>No records in this view.</p>}
      {items.map((r, i) => (
        <article key={r.id || i} className="card grid min-w-0 gap-3 break-words p-4">
          <dl className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
            {Object.entries(r).map(([k, v]) => (
              <div className={'min-w-0 ' + (k === 'details' ? 'sm:col-span-2' : '')} key={k}>
                <dt className="text-xs capitalize text-slate-500">{clean(k)}</dt>
                <dd className="break-all">
                  {typeof v === 'object' && v ? (
                    <pre className="whitespace-pre-wrap text-xs">{JSON.stringify(v, null, 2)}</pre>
                  ) : (
                    String(v ?? '—')
                  )}
                </dd>
              </div>
            ))}
          </dl>
          {children?.(r)}
        </article>
      ))}
    </div>
  );
}
export function Invitation() {
  const [token] = useState(() => window.location.hash.slice(1)),
    [error, fail] = useState(''),
    [busy, lock] = useState(false),
    [done, set] = useState(false);
  useEffect(() => {
    window.history.replaceState(null, '', window.location.pathname);
  }, []);
  return (
    <main className="mx-auto max-w-md p-5 pt-20">
      <section className="card space-y-4 p-6">
        <ShieldCheck className="text-brand-blue" />
        <h1 className="text-xl font-bold">Ghost Offers administrator access</h1>
        {done ? (
          <Link to="/login" className={primary}>
            Password set · Sign in
          </Link>
        ) : (
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.target);
              const secret = f.get('secret');
              if (secret !== f.get('again')) return fail('Passwords must match.');
              lock(true);
              try {
                await send('/auth/admin-invitation', { secret, token });
                set(true);
              } catch (err) {
                fail(err.message);
              } finally {
                lock(false);
              }
            }}
          >
            <p>
              Use a unique password with at least 12 characters. You’ll also need an email code each time you sign in.
            </p>
            <ErrorBox error={error} />
            {['secret', 'again'].map((k) => (
              <label className="block" key={k}>
                {k === 'secret' ? 'New password' : 'Confirm password'}
                <input className="input" type="password" name={k} required minLength={12} autoComplete="new-password" />
              </label>
            ))}
            <button disabled={busy} className={primary}>
              Activate account
            </button>
          </form>
        )}
      </section>
    </main>
  );
}

export default function Team() {
  const [params, nav] = useSearchParams(),
    view = params.get('view') || 'accounts';
  const [data, set] = useState(null),
    [error, fail] = useState(''),
    [busy, lock] = useState(false),
    [form, edit] = useState(blank),
    [offset, page] = useState(0);
  const toast = useToast();
  async function load() {
    try {
      set(await api('/admin/team?offset=' + offset));
      fail('');
    } catch (e) {
      fail(e.message);
    }
  }
  useEffect(() => {
    load();
  }, [offset, view]);
  async function act(action, body) {
    if (
      !['create', 'edit'].includes(action) &&
      !confirm(
        action === 'delete'
          ? 'Remove all administrator access and disable this login? Historical records are retained.'
          : action === 'promote'
            ? 'Convert this customer into a Main Admin and send a secure invitation?'
            : 'Confirm ' + action + ' for this account?',
      )
    )
      return;
    lock(true);
    try {
      const r = await send('/admin/team', { ...body, action });
      toast(r.invited ? 'Invitation sent' : 'Administrator updated');
      edit(blank);
      nav({});
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      await load();
      lock(false);
    }
  }
  const choose = (r) => {
    edit({
      id: r.id,
      full_name: r.full_name,
      email: r.email,
      permissions: r.permissions,
      departments: r.departments.join(', '),
    });
    nav({ view: 'permissions' });
  };
  useEffect(() => {
    if (view === 'create') edit(blank);
  }, [view]);
  if (!data) return error ? <ErrorBox error={error} onRetry={load} /> : <PageLoader />;
  const selected = data.items.find((r) => r.id === form.id);
  return (
    <section className="space-y-5">
      <h1 className="text-2xl font-bold">Main Admin Management</h1>
      <nav className="flex flex-wrap gap-2">
        {Object.entries({
          accounts: 'Administrators',
          create: 'Create Main Admin',
          permissions: 'Admin Permissions',
          logs: 'Admin Activity Logs',
        }).map(([k, label]) => (
          <button key={k} className={view === k ? primary : btn} onClick={() => nav({ view: k })}>
            {label}
          </button>
        ))}
      </nav>
      <ErrorBox error={error} />
      {view === 'logs' ? (
        <>
          <Records items={data.logs} />
          <div className="flex gap-2">
            <button className={btn} disabled={!offset} onClick={() => page(offset - 200)}>
              Previous
            </button>
            <button disabled={data.logs.length < 200} className={btn} onClick={() => page(offset + 200)}>
              Next
            </button>
          </div>
        </>
      ) : view === 'accounts' ? (
        <>
          {!data.items.length && <p>Create a Main Admin to delegate specific duties.</p>}
          {data.items.map((r) => (
            <article key={r.id} className="card min-w-0 space-y-3 break-words p-5">
              <strong>
                {r.full_name} · {r.status}
              </strong>
              <p>
                {r.email} · {r.departments.join(', ')} · {r.permissions.length} permissions
              </p>
              <div className="flex flex-wrap gap-2">
                <button className={btn} onClick={() => choose(r)}>
                  Edit access
                </button>
                {Object.entries({
                  reset: 'Send secure invitation / reset',
                  ...(r.status === 'active'
                    ? { suspend: 'Suspend' }
                    : r.status === 'suspended'
                      ? { activate: 'Reactivate' }
                      : {}),
                  revoke: 'Revoke',
                  demote: 'Demote to customer',
                  delete: 'Delete Main Admin',
                }).map(([key, label]) => (
                  <button key={key} disabled={busy} className={btn} onClick={() => act(key, { id: r.id })}>
                    {label}
                  </button>
                ))}
              </div>
            </article>
          ))}
        </>
      ) : (
        <>
          {view === 'permissions' && (
            <select
              className="input"
              aria-label="Administrator"
              value={selected?.id || ''}
              onChange={(e) => {
                const a = data.items.find((r) => r.id === e.target.value);
                if (a) choose(a);
              }}
            >
              <option value="">Select administrator</option>
              {data.items.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.email}
                </option>
              ))}
            </select>
          )}
          {(view === 'create' || selected) && (
            <form
              className="card space-y-4 p-5 text-sm"
              onSubmit={(e) => {
                e.preventDefault();
                act(form.id ? 'edit' : e.nativeEvent.submitter?.value === 'promote' ? 'promote' : 'create', {
                  ...form,
                  departments: form.departments
                    .split(',')
                    .map((x) => x.trim())
                    .filter(Boolean),
                });
              }}
            >
              <p>
                Permissions start empty. Each change signs this administrator out. New accounts and email changes
                require a one-hour invitation.
              </p>
              {Object.entries({
                full_name: 'Full name',
                email: 'Email',
                departments: 'Departments, separated by commas',
              }).map(([k, label]) => (
                <label key={k} className="block">
                  {label}
                  <input
                    type={k === 'email' ? 'email' : 'text'}
                    className="input"
                    required={k !== 'departments'}
                    value={form[k]}
                    onChange={(e) => edit({ ...form, [k]: e.target.value })}
                  />
                </label>
              ))}
              <div className="grid gap-3 md:grid-cols-2">
                {Object.entries(data.groups).map(([group, perms]) => (
                  <fieldset key={group} className="rounded-xl border p-3">
                    <legend className="font-semibold">{group}</legend>
                    {perms.map((k) => (
                      <label className="my-2 block capitalize" key={k}>
                        <input
                          type="checkbox"
                          checked={form.permissions.includes(k)}
                          onChange={(e) =>
                            edit({
                              ...form,
                              permissions: e.target.checked
                                ? [...form.permissions, k]
                                : form.permissions.filter((v) => v !== k),
                            })
                          }
                        />{' '}
                        {clean(k)}
                      </label>
                    ))}
                  </fieldset>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <button className={primary} disabled={busy}>
                  {form.id ? 'Save changes' : 'Create and invite'}
                </button>
                {!form.id && (
                  <button value="promote" className={btn} disabled={busy}>
                    Promote existing customer
                  </button>
                )}
              </div>
            </form>
          )}
        </>
      )}
    </section>
  );
}
function operation(key, r) {
  switch (key) {
    case 'agents.publish':
      return ['Change publication', r.status === 'published' ? 'disabled' : 'published'];
    case 'agents.listings':
      return ['Edit description', null];
    case 'plans.manage':
    case 'plugins.manage':
      return [r.enabled ? 'Disable' : 'Enable', !r.enabled];
    case 'customers.suspend':
      return ['Suspend customer', true];
    case 'support.reply':
    case 'subscriptions.requests':
      return ['Reply', null];
    case 'support.manage':
      return ['Change ticket status', r.support_status === 'closed' ? 'open' : 'closed'];
    case 'customers.support':
    case 'plugins.assist':
      return [r.resolved ? 'Reopen' : 'Mark resolved', !r.resolved];
    case 'payments.refund':
      return ['Request full refund', true];
    default:
      return [];
  }
}
export function Operations() {
  const { user, logout } = useAuth(),
    [profile, set] = useState(null),
    [view, pick] = useState(''),
    [offset, page] = useState(0),
    [rows, show] = useState(null),
    [error, fail] = useState(''),
    [busy, lock] = useState(false);
  const toast = useToast();
  async function load() {
    try {
      fail('');
      show(null);
      const p = await api('/operations');
      set(p);
      if (view) show((await api('/operations/' + view + '?offset=' + offset)).items);
    } catch (e) {
      fail(e.message);
    }
  }
  useEffect(() => {
    load();
  }, [view, offset]);
  async function change(r) {
    const [label, value] = operation(view, r);
    const next = value ?? window.prompt(label, r.description || '');
    if (next === null || !confirm(label + ' for this record?')) return;
    lock(true);
    try {
      await send('/operations/' + view, {
        record: r.id || r.code || r.reference || r.provider,
        value: next,
        confirm: true,
      });
      toast('Updated');
      await load();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      lock(false);
    }
  }
  return (
    <main className="mx-auto max-w-6xl space-y-5 p-4 sm:p-8">
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-slate-900 p-6 text-white">
        <div>
          <p className="text-xs uppercase tracking-widest text-emerald-300">Ghost Offers Studio · Main Admin</p>
          <h1 className="text-xl font-semibold">{user.fullName}</h1>
          <p className="text-sm">{profile?.departments.join(' · ')}</p>
        </div>
        <button onClick={logout} className={primary}>
          <LogOut size={16} />
          Sign out
        </button>
      </header>
      <ErrorBox error={error} onRetry={load} />
      {profile && (
        <div className="grid items-start gap-5 md:grid-cols-[14rem_minmax(0,1fr)]">
          <nav className="card flex flex-wrap gap-2 p-3 md:flex-col">
            {['', ...profile.permissions].map((k) => (
              <button
                className={(view === k ? primary : btn) + ' justify-start capitalize'}
                key={k}
                onClick={() => {
                  pick(k);
                  page(0);
                }}
              >
                {clean(k) || 'Overview'}
              </button>
            ))}
          </nav>
          <section className="min-w-0 space-y-4">
            <h2 className="text-lg font-bold capitalize">{clean(view) || 'My activity'}</h2>
            {!view ? (
              <Records items={profile.history} />
            ) : rows ? (
              <>
                <Records items={rows}>
                  {(r) =>
                    operation(view, r)[0] && (
                      <button className={btn} disabled={busy} onClick={() => change(r)}>
                        {operation(view, r)[0]}
                      </button>
                    )
                  }
                </Records>
                <button className={btn} onClick={() => page(offset - 100)} disabled={!offset}>
                  Previous
                </button>
                <button className={btn} onClick={() => page(offset + 100)} disabled={rows.length < 100}>
                  Next
                </button>
              </>
            ) : (
              !error && <PageLoader />
            )}
          </section>
        </div>
      )}
    </main>
  );
}
