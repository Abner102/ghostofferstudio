import { Link } from 'react-router-dom';
import { Panel, Cards, btn, primary } from './PlatformKit';
export default function AdminBrainManagement() {
  return (
    <Panel
      path="/admin/platform/brains"
      title="Business Brain Management"
      description="Account-level indexing and memory status. Private documents and conversations stay with their owner."
    >
      {(d, act) => (
        <Cards items={d.items} search>
          {(r) => (
            <>
              <h2>{r.email}</h2>
              <p>
                {r.documents} documents · {r.memories} memories · Memory {r.memory_enabled ? 'enabled' : 'off'}
              </p>
              <p>Updated {new Date(r.updated_at).toLocaleString()}</p>
              {Number(r.failed) > 0 && (
                <button className={btn} onClick={() => act({ id: r.user_id })}>
                  Retry {r.failed} failed documents
                </button>
              )}
            </>
          )}
        </Cards>
      )}
    </Panel>
  );
}
