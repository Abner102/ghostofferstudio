import { Link } from 'react-router-dom';
import { Panel, Cards, btn, primary } from './PlatformKit';
export default function AdminMcpManagement() {
  return (
    <Panel
      path="/admin/platform/mcp"
      title="MCP Management"
      description="Review OAuth permissions and revoke access. Connected assistants provide their own conversational model."
    >
      {(d, act) => (
        <>
          <p className="card p-4 text-sm">Remote MCP endpoint · {d.endpoint}</p>
          <Link to="/admin/studio" className={btn}>
            Manage MCP plans
          </Link>
          <Cards items={d.items} search>
            {(r) => (
              <>
                <h2>
                  {r.email} · {r.provider}
                </h2>
                <p>
                  {r.status} · {r.last_seen_at ? new Date(r.last_seen_at).toLocaleString() : 'No activity recorded'}
                </p>
                <p>{r.scopes.join(' · ')}</p>
                {r.status === 'active' && (
                  <button
                    className={btn}
                    onClick={() => confirm('Revoke this connection and its refresh tokens?') && act({ id: r.id })}
                  >
                    Revoke access
                  </button>
                )}
              </>
            )}
          </Cards>
        </>
      )}
    </Panel>
  );
}
