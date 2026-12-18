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
          <div className="grid gap-3 lg:grid-cols-3">
            {['basic', 'pro', 'premium'].map((code) => (
              <label key={code} className="card p-4 font-semibold capitalize">
                {code}
                <select
                  className="input mt-2"
                  value={d.models.find((m) => m.code === code)?.id || ''}
                  onChange={(e) => act({ modelId: e.target.value }, '/admin/models/tier-assignments/' + code, 'PUT')}
                >
                  {d.models
                    .filter((m) =>
                      code === 'premium'
                        ? m.provider === 'anthropic' && /^claude-.*sonnet/.test(m.model)
                        : m.provider === 'openrouter' && m.model.startsWith(code === 'basic' ? 'qwen/' : 'deepseek/'),
                    )
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.model}
                      </option>
                    ))}
                </select>
              </label>
            ))}
          </div>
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
                  {m.successes} / {m.calls} successful · {m.tokens} tokens · USD {(m.cost / 1e6).toFixed(6)}
                </p>
                <button
                  className={btn}
                  disabled={!m.configured || !m.enabled || !m.permitted}
                  onClick={() =>
                    confirm('Send a short billable provider test?') && act({ id: m.id }, '/admin/studio/health')
                  }
                >
                  Test connection
                </button>
              </>
            )}
          </Cards>
        </>
      )}
    </Panel>
  );
}
