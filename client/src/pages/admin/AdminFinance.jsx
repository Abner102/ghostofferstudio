import { Link } from 'react-router-dom';
import { Panel, Cards, btn, primary } from './PlatformKit';
export default function AdminFinance() {
  return (
    <Panel
      path="/admin/platform/finance"
      title="Finance and Revenue"
      description="Transactions grouped by product, currency and settlement status. Pending payments are kept separate from receipts."
    >
      {(d, act) => (
        <>
          <div className="flex flex-wrap gap-2">
            <Link className={btn} to="/admin/payments">
              Membership payments
            </Link>
            <Link className={btn} to="/admin/studio?view=payments">
              Studio invoices and refunds
            </Link>
            <Link className={btn} to="/admin/studio?view=analytics">
              Subscription analytics
            </Link>
          </div>
          <Cards items={d.items}>
            {(r) => (
              <>
                <h2 className="capitalize">
                  {r.product} · {r.status}
                </h2>
                <p>
                  {r.currency} {(r.total / 100).toFixed(2)} · {r.receipts} transactions
                </p>
              </>
            )}
          </Cards>
          <h2 className="font-bold">Estimated provider expenses</h2>
          <Cards items={d.expenses}>
            {(r) => (
              <p>
                {r.label} · {r.calls} calls · USD {(r.cost / 1e6).toFixed(6)}
              </p>
            )}
          </Cards>
        </>
      )}
    </Panel>
  );
}
