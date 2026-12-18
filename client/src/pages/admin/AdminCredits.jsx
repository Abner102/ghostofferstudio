import { Link } from 'react-router-dom';
import { Panel, Cards, btn, primary } from './PlatformKit';
export default function AdminCredits() {
  return (
    <Panel
      path="/admin/platform/credits"
      title="AI Credit Management"
      description="View current Workspace balances and record additional credits. Each adjustment appears in the ledger and audit history."
    >
      {(d, act) => (
        <>
          <Link className={btn} to="/admin/studio?view=credits">
            Credit plans and top-ups
          </Link>
          <Cards search items={d.items}>
            {(r) => (
              <>
                <h2>{r.email}</h2>
                <p>{Number(r.balance).toLocaleString()} tokens</p>
                <form
                  className="space-y-2"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    const amount = Number(form.elements.amount.value);
                    if (
                      confirm('Grant ' + amount + ' tokens to ' + r.email + '?') &&
                      (await act({
                        id: r.id,
                        request: crypto.randomUUID(),
                        amount,
                        reason: form.elements.reason.value,
                      }))
                    )
                      form.reset();
                  }}
                >
                  <input
                    className="input"
                    required
                    name="amount"
                    type="number"
                    min="1"
                    max="100000000"
                    placeholder="Additional tokens"
                  />
                  <input
                    className="input"
                    required
                    minLength="4"
                    name="reason"
                    placeholder="Reason visible to customer"
                  />
                  <button className={btn}>Grant tokens</button>
                </form>
              </>
            )}
          </Cards>
        </>
      )}
    </Panel>
  );
}
