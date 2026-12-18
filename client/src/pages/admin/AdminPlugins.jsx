import { Link } from 'react-router-dom';
import { Panel, Cards, btn, primary } from './PlatformKit';
export default function AdminPlugins() {
  return (
    <Panel
      path="/admin/platform/plugins"
      title="Plugin Marketplace"
      description="Manage read permissions and availability. Customer credentials remain encrypted on the server."
    >
      {(d, act) => (
        <>
          <Link className={btn} to="/admin/studio?view=plugins">
            Set operating costs
          </Link>
          <Cards items={d.items}>
            {(r) => (
              <>
                <h2>
                  {r.name} · {r.accounts} connections
                </h2>
                <p>{r.hint}</p>
                <p>
                  {r.configured ? 'OAuth configured' : 'OAuth credentials required'} ·{' '}
                  {r.enabled ? 'Enabled' : 'Disabled'}
                </p>
                <p>Redirect · {r.redirect}</p>
                <button
                  className={btn}
                  disabled={!r.configured && !r.enabled}
                  onClick={() =>
                    act({ provider: r.provider, cost: r.cost, enabled: !r.enabled }, '/admin/studio/plugin')
                  }
                >
                  {r.enabled ? 'Disable' : 'Enable'}
                </button>
              </>
            )}
          </Cards>
        </>
      )}
    </Panel>
  );
}
