import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Users, ArrowUpRight, Network } from 'lucide-react';
import { api } from '../../lib/api';
import { useToast } from '../../components/ui';
const button = 'btn btn-outline btn-sm';
export default function Workforce({ data, act, busy, load }) {
  const { rules, roster, active, available, remaining, extra } = data.workforce;
  const plan = data.passes.find((p) => p.kind === 'workspace' && p.active);
  const running = data.projects.some((p) => p.state === 'running');
  const team = roster.filter((a) => a.enabled && a.share_brain);
  const [lead, setLead] = useState('');
  const [error, setError] = useState('');
  const toast = useToast();
  const coordinator = team.some((a) => a.id === lead) ? lead : team[0]?.id;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [running]);
  async function toggle(agent) {
    try {
      await api('/member/agents/' + agent.id + (agent.execution_status === 'active' ? '/pause' : '/activate'), {
        method: 'POST',
        body: {},
      });
      await load();
      toast('Employee access updated');
    } catch (e) {
      toast(e.message, 'error');
    }
  }
  return (
    <section className="space-y-4">
      <div className="overflow-hidden rounded-2xl bg-slate-950 p-5 text-white shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-emerald-300">
              <Users size={16} /> Your AI workforce
            </p>
            <h2 className="my-2 text-2xl font-bold">
              {plan ? active + ' of ' + (rules.max + extra) + ' agents active' : 'Choose a Workspace plan'}
            </h2>
            <p className="text-sm text-slate-300">
              {plan?.plan.name} {data.assigned && ' · ' + data.assigned.label}{' '}
              {plan && ' · ' + available + ' open plan slots · ' + extra + ' paid add-ons'}
            </p>
          </div>
          <Link to="/dashboard/ai/plans" className="btn btn-sm btn-green">
            Plans and upgrades <ArrowUpRight size={16} />
          </Link>
        </div>
        {plan && (
          <>
            <progress
              aria-label="Active agent slots"
              className="my-4 h-2 w-full accent-emerald-400"
              value={active}
              max={rules.max + extra}
            />
            <p className="text-xs text-slate-300">
              {plan.executions} of {plan.plan.execution_limit} tasks used · {rules.concurrent} simultaneous tasks ·{' '}
              {remaining} team projects left · Renews or expires {new Date(plan.ends).toLocaleDateString()}
            </p>
          </>
        )}
      </div>
      <details className="card p-4">
        <summary className="cursor-pointer font-semibold">My AI employees · {roster.length}</summary>
        {roster.map((a) => (
          <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-3">
            <span>
              <strong>{a.name}</strong> · {a.specialty}
              <br />
              <small>
                {a.extra ? 'Paid add-on' : a.basis} ·{' '}
                {a.enabled
                  ? 'Active'
                  : !a.eligible
                    ? 'Outside current plan'
                    : a.execution_status === 'active'
                      ? 'Outside slot limit'
                      : a.execution_status.replaceAll('_', ' ')}
              </small>
            </span>
            <button
              className={button}
              disabled={!a.eligible && a.execution_status !== 'active'}
              onClick={() => toggle(a)}
            >
              {a.execution_status === 'active' ? 'Pause' : 'Activate'}
            </button>
          </div>
        ))}
        <Link className="mt-3 inline-block font-medium text-emerald-700" to="/dashboard/agents">
          Marketplace, purchases and onboarding →
        </Link>
      </details>
      <details className="card p-4" open={running || data.projects.some((p) => p.state === 'review') || undefined}>
        <summary className="cursor-pointer font-semibold">Team projects · {data.projects.length}</summary>
        {remaining > 0 && team.length >= 2 ? (
          <form
            className="mt-4 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget),
                specialists = form.getAll('specialist');
              if (specialists.length >= rules.teamSize) {
                setError('Choose at most ' + (rules.teamSize - 1) + ' specialists.');
                return;
              }
              setError('');
              act('project', { lead: coordinator, specialists, objective: form.get('objective') });
            }}
          >
            <label className="block">
              Project brief
              <textarea
                name="objective"
                required
                minLength={5}
                maxLength={5000}
                className="input mt-1"
                placeholder="Describe your goal, audience and expected output"
              />
            </label>
            <label className="block">
              Coordinator
              <select className="input mt-1" value={coordinator} onChange={(e) => setLead(e.target.value)}>
                {team.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="space-y-1">
              <legend>Specialists · leave blank to match by expertise</legend>
              {team
                .filter((a) => a.id !== coordinator)
                .map((a) => (
                  <label className="block" key={a.id}>
                    <input type="checkbox" name="specialist" value={a.id} /> {a.name} · {a.specialty}
                  </label>
                ))}
            </fieldset>
            <p className="text-xs">
              Up to {rules.teamSize} employees share authorised findings. Each step uses task allowance and credits.
              Review the result before saving or emailing.
            </p>
            {error && <p role="alert">{error}</p>}
            <button className="btn btn-green btn-sm" disabled={busy}>
              <Network size={16} /> Start project
            </button>
          </form>
        ) : (
          <p className="mt-2">
            {remaining
              ? 'Activate two employees with Business Brain access to collaborate.'
              : 'No team projects available this term.'}
          </p>
        )}
        {data.projects.map((p) => (
          <article key={p.id} className="mt-5 min-w-0 space-y-3 break-words border-t pt-4">
            <p className="text-xs font-semibold uppercase tracking-wide">
              {p.state} · {p.step}/{p.plan.length} steps · {new Date(p.created_at).toLocaleDateString()}
            </p>
            <h3 className="font-bold">{p.objective}</h3>
            {p.plan.map((a, i) => (
              <details key={a.agent} className="rounded-lg border p-3">
                <summary>
                  {a.role} · {a.name} ·{' '}
                  {p.results[i] ? 'Complete' : i === p.step && p.state === 'running' ? 'Current step' : 'Pending'}
                </summary>
                {p.results[i] && (
                  <>
                    <p className="my-3 whitespace-pre-wrap">{p.results[i].text}</p>
                    <small>
                      Matched document quotations ·{' '}
                      {p.results[i].sources.join(', ') || 'None. Verify claims before use.'}
                    </small>
                    {p.results[i].warnings?.map((w) => (
                      <p className="mt-2 text-sm font-semibold text-amber-800" key={w}>
                        {w}
                      </p>
                    ))}
                  </>
                )}
              </details>
            ))}
            {p.issue && <p role="alert">{p.issue}</p>}
            {p.email_status && <p>Email · {p.email_status === 'sent' ? 'Accepted for delivery' : p.email_status}</p>}
            <div className="flex flex-wrap gap-2">
              {(p.state === 'running'
                ? ['cancel']
                : p.state === 'review'
                  ? ['approve', 'reject']
                  : p.state === 'approved' && !['sent', 'sending'].includes(p.email_status)
                    ? ['email']
                    : []
              ).map((action) => (
                <button
                  className={button}
                  key={action}
                  disabled={busy}
                  onClick={() => act('decision', { id: p.id, action })}
                >
                  {
                    {
                      approve: 'Approve and save to Business Brain',
                      reject: 'Reject',
                      email: 'Email report to my account',
                      cancel: 'Cancel project',
                    }[action]
                  }
                </button>
              ))}
            </div>
          </article>
        ))}
      </details>
    </section>
  );
}
