import { useState, useEffect } from 'react';
import { api } from '../../lib/api';
import { root } from './ChatTools';

export const pending = status => ['queued','running'].includes(status);

export function useChatStream(job, refresh) {
  const [frame, stream] = useState(null);
  useEffect(() => {
    if (!job || job.source !== 'website') return;
    const c = new AbortController();
    async function receive() {
      while (!c.signal.aborted) {
        let terminal = false;
        try {
          await api(root + 'stream/' + job.id, {
            signal: c.signal,
            onFrame: (f) => {
              terminal = !pending(f.status);
              if (!c.signal.aborted) stream({ ...f, id: job.id });
            },
          });
        } catch {
          return;
        } // The history poll remains active when streaming is unavailable.
        if (terminal) {
          refresh();
          return;
        }
        await new Promise((r) => setTimeout(r, 500));
      }
    }
    receive();
    return () => c.abort();
  }, [job?.id]);
  return frame?.id === job?.id ? frame : null;
}
