import { query, withTransaction } from '../db/pool.js';
import { enqueueAgentExecution } from './agent-engine.js';
import { passFor } from './studio-billing.js';

export async function dispatchScheduledTasks() {
  let sent = 0;
  for (let i = 0; i < 20; i++) {
    const result = await withTransaction(async (c) => {
      const {
        rows: [w],
      } = await c.query(
        `SELECT * FROM workflows WHERE type='agent_task' AND status='active' AND enabled AND next_run_at<=now() ORDER BY next_run_at LIMIT 1 FOR UPDATE SKIP LOCKED`,
      );
      if (!w) return null;
      await c.query('SAVEPOINT enqueue');
      let job;
      try {
        if (!(await passFor(w.user_id, 'workspace', c, true))) throw Error('expired');
        job = await enqueueAgentExecution(
          {
            userId: w.user_id,
            agentId: w.agent_id,
            task: w.description,
            source: 'website',
            idempotency_key: 'auto-' + w.id + '-' + w.next_run_at.getTime(),
          },
          (fn) => fn(c),
        );
      } catch (err) {
        if (err.code) throw err;
        await c.query('ROLLBACK TO SAVEPOINT enqueue');
        await c.query(
          "UPDATE workflows SET enabled=false,status='paused',last_error='Check plan, agent activation and execution allowance.' WHERE id=$1",
          [w.id],
        );
        return false;
      }
      await c.query(
        "INSERT INTO workflow_executions(workflow_id,user_id,status,agent_execution_id,started_at) VALUES($1,$2,'queued',$3,now())",
        [w.id, w.user_id, job.id],
      );
      await c.query(
        `UPDATE workflows SET enabled=$2,status=CASE WHEN $2 THEN 'active' ELSE 'completed' END,last_run_at=now(),total_runs=total_runs+1,
 next_run_at=CASE WHEN $2 THEN next_run_at+interval '1 day'*(floor(extract(epoch FROM now()-next_run_at)/86400)+1) END,last_error=NULL WHERE id=$1`,
        [w.id, w.trigger_type === 'daily'],
      );
      return true;
    });
    if (result === null) break;
    if (result) sent++;
  }
  await query(
    `UPDATE workflow_executions w SET status=e.status,completed_at=e.finished_at FROM ai_agent_executions e WHERE w.agent_execution_id=e.id AND w.completed_at IS NULL AND e.status<>w.status`,
  );
  return sent;
}
