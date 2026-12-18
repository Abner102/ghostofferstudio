import { Link } from 'react-router-dom';
import { Cards, Panel, btn, primary } from './admin/PlatformKit';
const date = (v) => (v ? new Date(v).toLocaleString() : '—');
const cash = (value, currency) => currency + ' ' + (Number(value) / 100).toFixed(2);
export function Automation({ admin = false }) {
  return (
    <Panel
      path={(admin ? '/admin' : '/member') + '/platform/automation'}
      title={admin ? 'Automation Management' : 'Automation'}
      description={
        admin
          ? 'Monitor scheduled agent runs and pause tasks. Only the owner can resume a task.'
          : 'Schedule a task once, daily or weekly. Each run uses your Workspace allowance and appears in Agent activity.'
      }
    >
      {(d, act) => (
        <>
          {!d.scheduler && <p>Scheduler disabled on the API server.</p>}
          {admin ? (
            <div className="flex flex-wrap gap-2">
              <Link className={btn} to="/admin/youtube-live">
                YouTube Live Scheduler
              </Link>
              <Link className={btn} to="/admin/content-videos">
                Scheduled videos
              </Link>
              <Link className={btn} to="/admin/campaigns">
                Email campaigns
              </Link>
            </div>
          ) : !d.active ? (
            <Link className={primary} to="/dashboard/ai/plans">
              Choose a Workspace plan
            </Link>
          ) : !d.agents.length ? (
            <Link className={primary} to="/dashboard/agents">
              Activate an agent first
            </Link>
          ) : (
            d.scheduler && (
              <form
                className="card grid min-w-0 gap-4 p-5 sm:grid-cols-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  const values = Object.fromEntries(new FormData(form));
                  values.email = values.email === 'on';
                  values.start = new Date(values.start).toISOString();
                  if (await act(values)) form.reset();
                }}
              >
                <label>
                  Task name
                  <input required name="name" maxLength={80} className="input" />
                </label>
                <label>
                  Agent
                  <select className="input" name="agent">
                    {d.agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Start · local time
                  <input className="input max-w-full" required name="start" type="datetime-local" />
                </label>
                <label>
                  Repeat
                  <select name="repeat" className="input">
                    <option value="once">Once</option>
                    <option value="daily">Every 24 hours</option>
                    <option value="weekly">Every 7 days</option>
                  </select>
                </label>
                <label className="sm:col-span-2">
                  Instructions
                  <textarea maxLength={12000} className="input" name="task" required />
                </label>
                <label>
                  <input type="checkbox" name="email" /> Email each completed report to my account
                </label>
                <button className={primary}>Schedule task</button>
              </form>
            )
          )}
          <Cards search items={d.items}>
            {(w) => (
              <>
                <h2>
                  {w.name} · {w.status}
                </h2>
                <p>
                  {w.agent} · {w.detail}
                </p>
                <p>
                  {w.trigger_type} · Next {date(w.next_run_at)}
                </p>
                <p>
                  {w.total_runs} dispatched · Latest {w.latest || '—'} {w.last_error}{' '}
                  {w.delivery && ' · Email ' + (w.delivery === 'sent' ? 'accepted for delivery' : w.delivery)}
                </p>
                {w.status !== 'completed' && (!admin || w.enabled) && (
                  <button
                    className={btn}
                    onClick={() =>
                      act(
                        { id: w.id, enabled: !w.enabled },
                        (admin ? '/admin' : '/member') + '/platform/automation/state',
                      )
                    }
                  >
                    {w.enabled ? 'Pause' : 'Resume'}
                  </button>
                )}
              </>
            )}
          </Cards>
          {!admin && (
            <Link className={btn} to="/dashboard/ai/activity">
              Agent activity
            </Link>
          )}
        </>
      )}
    </Panel>
  );
}
export function Affiliates({ admin = false }) {
  return (
    <Panel
      path={admin ? '/admin/affiliates' : '/member/affiliates'}
      title={admin ? 'Affiliate Management' : 'Affiliate Centre'}
      description="Verified Workspace sales qualify under the rules below. Referrals use the last eligible registration link within 30 days."
    >
      {(d, act) => {
        const a = d.people[0];
        const update = (action, x, status) => {
          const reference =
            status === 'paid' ? window.prompt('Enter the reference of the completed external transfer') : undefined;
          if (status === 'paid' && !reference) return;
          if (confirm('Set ' + x.email + ' ' + action + ' to ' + status + '?'))
            act({ action, id: x.id, status, reference });
        };
        return (
          <>
            <section className="card space-y-3 p-5">
              <h2 className="font-bold">Affiliate terms</h2>
              {admin ? (
                <form
                  className="space-y-2"
                  key={d.terms?.version}
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (confirm('Publish a new version and require reacceptance?'))
                      act({ action: 'terms', body: e.currentTarget.elements.body.value });
                  }}
                >
                  <textarea
                    aria-label="Affiliate terms"
                    required
                    minLength={20}
                    maxLength={40000}
                    className="input min-h-32"
                    name="body"
                    defaultValue={d.terms?.body}
                  />
                  <button className={primary}>Publish terms</button>
                </form>
              ) : !d.terms ? (
                <p>Applications open when the team publishes the terms.</p>
              ) : (
                <>
                  <p className="whitespace-pre-wrap text-sm">{d.terms.body}</p>
                  {(!a || !a.accepted || !a.verified_at) && !['suspended', 'rejected'].includes(a?.status) && (
                    <button className={primary} onClick={() => act({ action: 'apply', version: d.terms.version })}>
                      {a?.verified_at ? 'Accept updated terms' : 'Accept terms and email verification code'}
                    </button>
                  )}
                  {a && !a.verified_at && (
                    <form
                      className="space-y-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        act({ action: 'verify', code: e.currentTarget.elements.code.value });
                      }}
                    >
                      <label>
                        Eight-digit email code
                        <input className="input" name="code" pattern="[0-9]{8}" required />
                      </label>
                      <button className={btn}>Verify email</button>
                    </form>
                  )}
                  {a?.status === 'approved' && a.accepted && (
                    <label className="block">
                      Your referral link
                      <input
                        className="input"
                        readOnly
                        onFocus={(e) => e.target.select()}
                        value={window.location.origin + '/register?ref=' + a.referral_code}
                      />
                    </label>
                  )}
                </>
              )}
            </section>
            <h2 className="font-bold">{admin ? 'Applications' : 'Your application'}</h2>
            <Cards items={d.people} search={admin}>
              {(x) => (
                <>
                  <h2>
                    {x.email} · {x.status}
                  </h2>
                  <p>
                    {x.verified_at ? 'Email verified' : 'Unverified'} ·{' '}
                    {x.accepted ? 'Terms accepted' : 'Acceptance required'}
                  </p>
                  <p>
                    {x.visits} visits · {x.signups} signups
                  </p>
                  {admin && (
                    <div className="flex flex-wrap gap-2">
                      {x.status !== 'approved' && x.verified_at && x.accepted && (
                        <button className={btn} onClick={() => update('account', x, 'approved')}>
                          Approve
                        </button>
                      )}
                      {x.status === 'approved' && (
                        <button className={btn} onClick={() => update('account', x, 'suspended')}>
                          Suspend
                        </button>
                      )}
                      {x.status === 'pending' && (
                        <button className={btn} onClick={() => update('account', x, 'rejected')}>
                          Reject
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}
            </Cards>
            <h2 className="font-bold">Plan commissions</h2>
            <Cards items={d.rules}>
              {(r) => (
                <>
                  <h2>
                    {r.name} · {r.currency}
                  </h2>
                  {admin ? (
                    <form
                      className="grid gap-2 sm:grid-cols-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const v = Object.fromEntries(new FormData(e.currentTarget));
                        act({
                          action: 'rule',
                          code: r.code,
                          rate: Math.round(v.rate * 100),
                          minimum: Math.round(v.minimum * 100),
                          hold: Number(v.hold),
                          recurring: !!v.repeat,
                        });
                      }}
                    >
                      <label>
                        Rate %
                        <input
                          required
                          className="input"
                          name="rate"
                          type="number"
                          min="0"
                          max="100"
                          step="0.01"
                          defaultValue={(r.rate || 0) / 100}
                        />
                      </label>
                      <label>
                        Hold days
                        <input
                          required
                          className="input"
                          name="hold"
                          type="number"
                          min="0"
                          max="365"
                          defaultValue={r.hold_days ?? 14}
                        />
                      </label>
                      <label>
                        Minimum payout
                        <input
                          required
                          className="input"
                          name="minimum"
                          type="number"
                          min="0"
                          step="0.01"
                          defaultValue={(r.minimum || 0) / 100}
                        />
                      </label>
                      <label>
                        <input name="repeat" type="checkbox" defaultChecked={!!r.recurring} /> Include renewals
                      </label>
                      <button className={btn}>Save rule</button>
                    </form>
                  ) : (
                    <p>
                      {r.rate / 100}% · {r.recurring ? 'Includes renewals' : 'First payment only'} · {r.hold_days} day
                      hold · Minimum {cash(r.minimum, r.currency)}
                    </p>
                  )}
                </>
              )}
            </Cards>
            <h2 className="font-bold">Commission ledger</h2>
            <Cards items={d.commissions} search={admin}>
              {(x) => (
                <>
                  <h2>
                    {cash(x.commission_amount, x.currency)} · {x.status}
                  </h2>
                  <p>
                    {x.email} · {x.plan_code} · Eligible {date(x.eligible_at)}
                  </p>
                  {admin && x.status === 'pending' && (
                    <div className="flex gap-2">
                      <button className={btn} onClick={() => update('commission', x, 'approved')}>
                        Approve
                      </button>
                      <button className={btn} onClick={() => update('commission', x, 'rejected')}>
                        Reject
                      </button>
                    </div>
                  )}
                </>
              )}
            </Cards>
            <h2 className="font-bold">Withdrawals</h2>
            {!admin &&
              [
                ...new Set(
                  d.commissions.filter((c) => c.status === 'approved' && !c.withdrawal_id).map((x) => x.currency),
                ),
              ].map((currency) => (
                <button key={currency} className={primary} onClick={() => act({ action: 'withdraw', currency })}>
                  Request eligible {currency} balance
                </button>
              ))}
            {admin && (
              <p className="text-sm">
                Transfers are manual. Record the reference only after confirming payment externally.
              </p>
            )}
            <Cards items={d.withdrawals}>
              {(x) => (
                <>
                  <h2>
                    {x.email} · {cash(x.amount, x.currency)}
                  </h2>
                  <p>
                    {x.status} · {x.transaction_reference}
                  </p>
                  {admin && ['pending', 'approved'].includes(x.status) && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        className={btn}
                        onClick={() => update('withdrawal', x, x.status === 'pending' ? 'approved' : 'paid')}
                      >
                        {x.status === 'pending' ? 'Approve' : 'Record completed transfer'}
                      </button>
                      <button className={btn} onClick={() => update('withdrawal', x, 'rejected')}>
                        Reject
                      </button>
                    </div>
                  )}
                </>
              )}
            </Cards>
          </>
        );
      }}
    </Panel>
  );
}
