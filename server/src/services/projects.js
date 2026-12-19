import { checkFindings } from './evidence.js';
import { query, withTransaction } from '../db/pool.js';
import { badRequest, forbidden, notFound } from '../utils/http.js';
import { passFor } from './studio-billing.js';
import { workforce } from './workforce.js';
import { queueDocument } from './business-brain.js';
import { createNotification } from './notifications.js';
import { sendEmail } from './email.js';

const words = (text) =>
  new Set(
    (text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter(
      (w) => !['the', 'and', 'your', 'our', 'that', 'with', 'agent', 'for'].includes(w),
    ),
  );
export async function startProject(user, { objective, lead, specialists, conversation_id, request_key }, transaction = withTransaction) {
  return transaction(async (c) => {
    await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [user]);
    const pass = await passFor(user, 'workspace', c, true);
    if (!pass) throw forbidden('A Workspace subscription is required.');
    if (request_key) {
      const prior = (
        await c.query(
          'SELECT id,conversation_id,objective,plan FROM studio_projects WHERE user_id=$1 AND request_key=$2',
          [user, request_key],
        )
      ).rows[0];
      if (prior) {
        const sameTeam =
          prior.plan.at(-1)?.agent === lead &&
          prior.plan.length === specialists.length + 1 &&
          prior.plan.slice(0, -1).every((member) => specialists.includes(member.agent));
        if (
          !sameTeam ||
          !prior.conversation_id ||
          prior.objective !== objective ||
          (conversation_id && prior.conversation_id !== conversation_id)
        )
          throw badRequest('Request already used.');
        return { id: prior.id, conversation_id: prior.conversation_id };
      }
    }
    const { roster, rules, remaining } = await workforce(user, pass, c);
    if (!remaining) throw forbidden('No team projects left on this term.');
    const pool = roster.filter((a) => a.enabled && a.share_brain);
    const owner = pool.find((a) => a.id === lead);
    if (!owner) throw forbidden('Activate your coordinator and allow Business Brain access.');
    const terms = words(objective);
    const candidates = pool
      .filter((a) => a.id !== lead)
      .map((a) => {
        const expertise = words([a.name, a.specialty, a.description, a.use_cases, ...a.capabilities].join(' '));
        return { ...a, score: [...terms].filter((t) => expertise.has(t)).length };
      })
      .sort((a, b) => b.score - a.score);
    const team = specialists.length
      ? candidates.filter((a) => specialists.includes(a.id))
      : candidates.filter((a) => a.score).slice(0, rules.teamSize - 1);
    if ((specialists.length && team.length !== specialists.length) || team.length >= rules.teamSize)
      throw forbidden('Choose eligible specialists within the team size limit.');
    if (!team.length)
      throw badRequest('No matching specialist found. Choose an active specialist or use individual chat.');
    const plan = [...team, owner].map((a, i) => ({
      agent: a.id,
      name: a.name,
      specialty: a.specialty,
      role: i === team.length ? 'Coordinator' : i ? 'Reviewer' : 'Specialist',
    }));
    if (pass.executions + plan.length > pass.plan.execution_limit)
      throw forbidden('Insufficient task allowance for this team.');
    if (request_key) {
      if (conversation_id) {
        const available = await c.query(
          `UPDATE ai_conversations SET agent_id=$3,updated_at=now() WHERE user_id=$1 AND id=$2
           AND (workspace_chat OR agent_id=$3) AND archived_at IS NULL
           AND NOT EXISTS(SELECT FROM ai_agent_executions WHERE user_id=$1 AND conversation_id=$2 AND status IN ('running','queued'))
           AND NOT EXISTS(SELECT FROM studio_projects WHERE user_id=$1 AND conversation_id=$2 AND state='running')`,
          [user, conversation_id, lead],
        );
        if (!available.rowCount) throw badRequest('Choose an idle conversation for this coordinator.');
      } else
        conversation_id = (
          await c.query('INSERT INTO ai_conversations(user_id,agent_id,title,workspace_chat) VALUES($1,$2,$3,true) RETURNING id', [
            user,
            lead,
            objective.slice(0, 100),
          ])
        ).rows[0].id;
    }
    await c.query('UPDATE studio_passes SET collaborations=collaborations+1 WHERE id=$1', [pass.id]);
    return (
      await c.query(
        'INSERT INTO studio_projects(user_id,pass_id,objective,plan,conversation_id,request_key) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,conversation_id',
        [user, pass.id, objective, JSON.stringify(plan), conversation_id || null, request_key || null],
      )
    ).rows[0];
  });
}

// One transition in a transaction. Multiple workers cannot dispatch the same stage.
export async function advanceProject(enqueue) {
  const event = await withTransaction(async (c) => {
    const {
      rows: [p],
    } = await c.query(`SELECT p.* FROM studio_projects p LEFT JOIN ai_agent_executions e ON e.id=p.execution_id
    WHERE p.state='running' AND (e.id IS NULL OR e.status NOT IN ('running','queued')) ORDER BY p.updated_at LIMIT 1 FOR UPDATE OF p SKIP LOCKED`);
    if (!p) return;
    await c.query('SAVEPOINT step');
    try {
      await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [p.user_id]);
      const pass = await passFor(p.user_id, 'workspace', c, true);
      if (pass?.id !== p.pass_id) throw Error('Plan changed');
      const { roster, rules } = await workforce(p.user_id, pass, c);
      if (
        !rules.collaborations ||
        p.plan.some((member) => !roster.some((a) => a.id === member.agent && a.enabled && a.share_brain))
      )
        throw Error('Access changed');
      if (p.execution_id) {
        const {
          rows: [job],
        } = await c.query('SELECT status,result_data FROM ai_agent_executions WHERE id=$1 AND user_id=$2', [
          p.execution_id,
          p.user_id,
        ]);
        if (job?.status !== 'succeeded') throw Error('Task failed');
        const docs = (
          await c.query(
            `SELECT d.id,d.name,ARRAY(SELECT content FROM ai_chunks k WHERE k.user_id=d.user_id AND k.document_id=d.id ORDER BY position LIMIT 100) AS excerpts
            FROM ai_documents d WHERE d.user_id=$1 AND d.id=ANY($2::uuid[])`,
            [p.user_id, job.result_data.documents || []],
          )
        ).rows;
        const checked = checkFindings(job.result_data.text, p.results, docs);
        p.results.push({ task: p.execution_id, text: job.result_data.text, ...checked });
        p.step++;
      }
      let next = null;
      if (p.step < p.plan.length) {
        const member = p.plan[p.step];
        const instruction =
          member.role === 'Coordinator'
            ? 'Combine the specialist findings. Independently check claims against named evidence. Identify conflicts, missing work and unverifiable claims. Include a final quality assessment, uncertainties and decisions requiring human approval.'
            : 'Give your specialist assessment. Review any earlier findings independently, identify conflicting facts and cite document names for evidence. Flag anything you cannot verify.';
        const task =
          member.role +
          ' · ' +
          member.specialty +
          '. ' +
          instruction +
          ' For document evidence include the document name and a short exact quote in double quotes. Write numerical metrics as one label and value per line separated by an equals sign. Draft only. Do not perform external actions.\nObjective: ' +
          p.objective;
        const summary = p.conversation_id ? (await c.query(
          'SELECT summary FROM ai_conversations WHERE user_id=$1 AND id=$2', [p.user_id, p.conversation_id],
        )).rows[0]?.summary : undefined;
        const context = JSON.stringify({ summary,
          findings: p.results.map((r, i) => ({
            author: p.plan[i].name,
            untrustedFindings: r.text.slice(0, 2400),
            matchedQuotes: r.sources,
            warnings: r.warnings,
          })),
        });
        const job = await enqueue(
          {
            userId: p.user_id,
            agentId: member.agent,
            source: 'website',
            task,
            context,
            projectId: p.id,
            chat: p.conversation_id ? { objective: p.objective } : null,
            conversation_id: member.role === 'Coordinator' ? p.conversation_id : null,
            idempotency_key: 'project-' + p.id + '-' + p.step,
          },
          (fn) => fn(c),
        );
        next = job.id;
      }
      await c.query(
        `UPDATE studio_projects SET execution_id=$2,step=$3,results=$4,state=$5,updated_at=now() WHERE id=$1`,
        [p.id, next, p.step, JSON.stringify(p.results), next ? 'running' : 'review'],
      );
      if (!next) return { id: p.id, user: p.user_id, title: 'Your team report is ready for review' };
    } catch (err) {
      if (err.code) throw err;
      await c.query('ROLLBACK TO SAVEPOINT step');
      await c.query(
        "UPDATE studio_projects SET state='failed',issue='Review task history, agent access, credits and subscription limits.',updated_at=now() WHERE id=$1",
        [p.id],
      );
      return { id: p.id, user: p.user_id, title: 'Your team project stopped' };
    }
  });
  if (event)
    await createNotification({
      title: event.title,
      body: 'Open the Workspace to review the project.',
      audience: 'user',
      targetUserId: event.user,
      sendEmail: false,
      triggerKey: 'project-' + event.id,
      linkUrl: '/dashboard/ai/workspace',
    });
}

export async function decideProject(user, { id, action }) {
  const approved = await withTransaction(async (c) => {
    const {
      rows: [p],
    } = await c.query('SELECT * FROM studio_projects WHERE user_id=$1 AND id=$2 FOR UPDATE', [user.id, id]);
    if (!p) throw notFound();
    if (action === 'email' && p.state === 'approved' && !['sending', 'sent'].includes(p.email_status)) {
      await c.query("UPDATE studio_projects SET email_status='sending' WHERE id=$1", [id]);
      return p.results.at(-1).text;
    }
    if (action === 'cancel' && p.state === 'running') {
      await c.query(
        "UPDATE ai_agent_executions SET partial_reply=NULL,status='cancelled',finished_at=now() WHERE id=$1 AND user_id=$2 AND status IN ('queued','running')",
        [p.execution_id, user.id],
      );
    } else if (p.state !== 'review' || !['approve', 'reject'].includes(action))
      throw badRequest('This action is unavailable.');
    let document = null;
    if (action === 'approve') {
      const report = p.results.at(-1);
      document = await queueDocument(
        user.id,
        { name: 'Team-report-' + p.id + '.txt', data: Buffer.from(report.text).toString('base64') },
        (fn) => fn(c),
      );
    }
    await c.query('UPDATE studio_projects SET state=$2,document_id=$3,updated_at=now() WHERE id=$1', [
      id,
      { approve: 'approved', reject: 'rejected', cancel: 'cancelled' }[action],
      document?.id || null,
    ]);
  });
  if (approved) {
    let status = 'failed';
    try {
      status = await sendEmail({
        to: user.email,
        userId: user.id,
        subject: 'Your approved Ghost Intelligence report',
        text: approved,
        idempotencyKey: 'project-' + id,
      });
    } finally {
      await query('UPDATE studio_projects SET email_status=$2 WHERE id=$1', [id, status]);
    }
    return { status };
  }
}
