import { sendEmail } from './email.js';
import { limits } from './workforce.js';
import { query, withTransaction } from '../db/pool.js';
import { enqueueAgentExecution } from './agent-engine.js';
import { passFor } from './studio-billing.js';

import { switches } from './platform-features.js';
export async function dispatchScheduledTasks() {
  const f=await switches();
  if(!f.ai_chatbot || !f.ai_agents)return;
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
        await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [w.user_id]);
        if (!limits((await passFor(w.user_id, 'workspace', c, true))?.plan).automations) throw Error('expired');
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
 next_run_at=CASE WHEN $2 THEN next_run_at+interval '1 day'*$3::int*(floor(extract(epoch FROM now()-next_run_at)/(86400*$3::int))+1) END,last_error=NULL WHERE id=$1`,
        [w.id, ['daily', 'weekly'].includes(w.trigger_type), w.trigger_type === 'weekly' ? 7 : 1],
      );
      return true;
    });
    if (result === null) break;
    if (result) sent++;
  }
  await query(
    `UPDATE workflow_executions w SET status=e.status,completed_at=e.finished_at FROM ai_agent_executions e WHERE w.agent_execution_id=e.id AND w.completed_at IS NULL AND e.status<>w.status`,
  );
  const { rows: reports } = await query(`UPDATE workflow_executions h SET output_data='{"email":"sending"}'
    FROM workflows w,ai_agent_executions e,users u WHERE w.id=h.workflow_id AND h.agent_execution_id=e.id
    AND w.user_id=h.user_id AND e.user_id=h.user_id AND u.id=h.user_id AND u.is_active
    AND w.trigger_config->>'email'='true' AND w.status<>'paused' AND e.status='succeeded'
    AND h.output_data->>'email' IS NULL AND ai_access_basis(e.subscription_id) IS NOT NULL
    RETURNING h.id,h.user_id,u.email,e.result_data->>'text' AS body`);
  for (const report of reports) {
    let status = 'failed';
    try {
      status = await sendEmail({
        to: report.email,
        userId: report.user_id,
        text: report.body,
        subject: 'Your scheduled Ghost Intelligence briefing',
        template: 'briefing:'+report.id,
        idempotencyKey: 'briefing-' + report.id,
      });
    } catch {}
    await query('UPDATE workflow_executions SET output_data=$2 WHERE id=$1', [report.id, { email: status }]);
  }
  return sent;
}
