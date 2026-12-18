import { Link } from 'react-router-dom';
import { Panel, Cards, btn, primary } from './PlatformKit';
export default function AdminModels() {
  return (
    <Panel
      path="/admin/models"
      title="AI Model Management"
      description="Paid Workspace plans control native inference. MCP uses the external client’s model. Usage and estimated costs cover the last 30 days."
    >
      {(d, act) => (
        <>
          <div className="flex flex-wrap gap-2">
            <Link to="/admin/studio?view=models" className={primary}>
              Edit models, costs and limits
            </Link>
            <Link to="/admin/ghost-ai?view=brain" className={btn}>
              Provider permissions
            </Link>
          </div>
          <button
            className={primary}
            onClick={() => confirm('Run three billable tool checks?') && act({}, '/admin/studio/models/health')}
          >
            Test all three connections and tools
          </button>
          <Cards items={d.models}>
            {(m) => (
              <>
                <h2>
                  {m.label} · {m.code || 'Custom'}
                </h2>
                <p>
                  {m.provider} · {m.model}
                </p>
                <p>
                  {!m.configured
                    ? 'Server credential or endpoint required'
                    : !m.permitted
                      ? 'Provider disabled'
                      : !m.enabled
                        ? 'Model disabled'
                        : m.healthy === null
                          ? 'Configured · untested'
                          : m.healthy
                            ? 'Last check passed'
                            : 'Last check failed'}{' '}
                  {m.checked_at && new Date(m.checked_at).toLocaleString()}
                </p>
                <p>
                  {m.latency != null && m.latency + ' ms · '}
                  {m.successes} / {m.calls} successful · {m.tokens} tokens · USD {(m.cost / 1e6).toFixed(6)}
                </p>
                <button
                  className={btn}
                  disabled={!m.configured || !m.enabled || !m.permitted}
                  onClick={() =>
                    confirm('Send a short billable provider test?') && act({ id: m.id }, '/admin/studio/health')
                  }
                >
                  Test connection and tools
                </button>
              </>
            )}
          </Cards>
        </>
      )}
    </Panel>
  );
}
