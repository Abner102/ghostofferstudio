import { extract } from './business-brain.js';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { withTransaction } from '../db/pool.js';
import { badRequest, conflict, notFound, parse } from '../utils/http.js';
import { unpack, validatePath, decode, utf8 } from './brain-archive.js';

const manifest = z
  .object({
    slug: z
      .string()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .min(2)
      .max(100),
    name: z.string().trim().min(1).max(160),
    description: z.string().max(5000).default(''),
    capabilities: z.array(z.string().max(240)).max(40).default([]),
    execution_config: z.record(z.unknown()).default({}),
  })
  .passthrough();

const workflow = z
  .object({
    match: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
    steps: z.array(z.enum(['search_business_knowledge', 'read_memory', 'read_history'])).max(3),
    template: z.string().min(1).max(16000),
  })
  .strict();

export function jsonFile(body) {
  try {
    return JSON.parse(utf8(body));
  } catch {
    throw badRequest('Invalid JSON in agent package.');
  }
}

function classify(path, body) {
  const ext = path.split('.').pop().toLowerCase();
  if (body.length > 1024 * 1024) throw badRequest('Each agent file must be at most 1 MiB.');
  if (['py', 'js', 'mjs', 'cjs'].includes(ext)) return 'script';
  if (['pdf', 'docx', 'xlsx'].includes(ext)) return 'attachment';
  if (!['json', 'md', 'txt', 'csv', 'yaml', 'yml', 'toml'].includes(ext))
    throw badRequest('Unsupported agent file type.');
  utf8(body);
  if (ext === 'json') jsonFile(body);
  if (/^reference\//.test(path)) return 'knowledge';
  if (path === 'agent.json') return 'manifest';
  if (path === 'instructions.md') return 'instructions';
  if (path.startsWith('workflows/') && ext === 'json') {
    parse(workflow, jsonFile(body));
    return 'workflow';
  }
  const types = { skills: 'skill', workflows: 'guide', knowledge: 'knowledge', templates: 'template', tools: 'tool' };
  const group = path.split('/')[0];
  return Object.hasOwn(types, group) ? types[group] : 'config';
}

export async function saveVersion(client, agent, author, files) {
  const {
    rows: [version],
  } = await client.query(
    `INSERT INTO ai_versions(agent_id,revision,author,prompt,settings,backend_id)
    SELECT $1,coalesce(max(revision),0)+1,$2,$3,$4,$5 FROM ai_versions WHERE agent_id=$1 RETURNING id,revision`,
    [agent.id, author, agent.system_prompt, agent.execution_config, agent.backend_agent_id],
  );
  if (files) {
    const records = files.map(({ path, body }) => ({
      path,
      kind: classify(path, body),
      digest: createHash('sha256').update(body).digest('hex'),
      data: body.toString('base64'),
    }));
    await client.query(
      `INSERT INTO ai_sources SELECT $1,path,kind,digest,decode(data,'base64')
      FROM jsonb_to_recordset($2::jsonb) AS x(path text,kind text,digest text,data text)`,
      [version.id, JSON.stringify(records)],
    );
  } else if (agent.live_version) {
    await client.query(`INSERT INTO ai_sources SELECT $1,path,kind,digest,body FROM ai_sources WHERE version_id=$2`, [
      version.id,
      agent.live_version,
    ]);
  }
  await client.query(
    `UPDATE ai_agents SET live_version=$2,system_prompt=$3,execution_config=$4,backend_agent_id=$5,
    updated_at=now(),updated_by=$6 WHERE id=$1`,
    [agent.id, version.id, agent.system_prompt, agent.execution_config, agent.backend_agent_id, author],
  );
  return { ...version, agent_id: agent.id };
}

export async function versionAdminEdit(client, before, after, author) {
  if (
    before.system_prompt === after.system_prompt &&
    before.backend_agent_id === after.backend_agent_id &&
    isDeepStrictEqual(before.execution_config, after.execution_config)
  )
    return;
  if (!before.live_version && before.system_prompt) await saveVersion(client, before, author);
  let files;
  if (before.live_version) {
    files = (await client.query('SELECT path,body FROM ai_sources WHERE version_id=$1', [before.live_version])).rows;
    for (const file of files) {
      if (file.path === 'instructions.md') file.body = Buffer.from(after.system_prompt);
      if (file.path === 'agent.json')
        file.body = Buffer.from(
          JSON.stringify({ ...jsonFile(file.body), execution_config: after.execution_config }, null, 2),
        );
    }
  }
  after.live_version = (await saveVersion(client, after, author, files)).id;
}

function checkFiles(files) {
  if (!files.length || files.length > 200 || files.reduce((n, f) => n + f.body.length, 0) > 5 * 1024 * 1024)
    throw badRequest('Use up to 200 files and 5 MiB total.');
  const seen = new Set();
  for (const { path } of files) {
    validatePath(path);
    if (seen.has(path.toLowerCase())) throw badRequest('Duplicate path.');
    seen.add(path.toLowerCase());
  }
}

function definition(files) {
  checkFiles(files);
  const config = files.find((f) => f.path === 'agent.json');
  const prompt = files.find((f) => f.path === 'instructions.md');
  if (!config || !prompt) throw badRequest('Each agent needs agent.json and instructions.md.');
  const data = parse(manifest, jsonFile(config.body));
  const settings = { ...data.execution_config };
  for (const key of [
    'role',
    'purpose',
    'personality',
    'responsibilities',
    'restrictions',
    'approval_requirements',
    'output_formats',
    'memory_rules',
    'onboarding_questions',
    'required_integrations',
  ]) {
    if (data[key] !== undefined) settings[key] = data[key];
  }
  if (Buffer.byteLength(JSON.stringify(settings)) > 30000) throw badRequest('Reduce blueprint settings to 30 KB.');
  return {
    ...data,
    execution_config: settings,
    system_prompt: parse(z.string().trim().min(1).max(30000), utf8(prompt.body)),
  };
}

export async function ingest(input, author, { createOnly = false } = {}) {
  let files = input.map((f) => ({ path: f.path, body: decode(f.data) }));
  if (files.length === 1 && /\.zip$/i.test(files[0].path)) files = await unpack(files[0].body);
  checkFiles(files);
  // Normalize common layouts once. Preserve original binary attachments for admin review.
  for (const file of files) {
    file.path = file.path
      .replace(/(^|\/)(?:manifest|blueprint|agent)\.json$/i, '$1agent.json')
      .replace(/(^|\/)(?:instructions|system[-_]prompt|agent)\.(?:txt|md)$/i, '$1instructions.md')
      .replace(
        /(^|\/)(knowledge|workflows|skills|templates|tools)\//gi,
        (_, sep, dir) => sep + dir.toLowerCase() + '/',
      );
  }
  checkFiles(files);
  const roots = files.filter((f) => /(^|\/)agent\.json$/.test(f.path)).map((f) => f.path.slice(0, -10));
  if (!roots.length || roots.some((r) => roots.some((other) => r !== other && r.startsWith(other))))
    throw badRequest('Supply separate agent folders with one agent.json per folder.');
  if (files.some((f) => !roots.some((r) => f.path.startsWith(r))))
    throw badRequest('Place every file inside an agent folder.');
  for (const root of roots) {
    const attached = files.filter((f) => f.path.startsWith(root) && /\.(docx|pdf|xlsx)$/i.test(f.path));
    if (attached.length > 8) throw badRequest('Use at most eight binary references per blueprint.');
    for (const file of attached) {
      const path = root + 'reference/' + file.path.slice(root.length) + '.txt';
      const existing = files.find((f) => f.path === path);
      let body;
      try {
        body = Buffer.from(await extract({ name: file.path, body: file.body }));
      } catch {
        throw badRequest('Could not read ' + file.path);
      }
      if (existing) existing.body = body;
      else files.push({ path, body });
    }
  }
  checkFiles(files);
  return withTransaction(async (client) => {
    const results = [];
    for (const root of roots.sort()) {
      const bundle = files
        .filter((f) => f.path.startsWith(root))
        .map((f) => ({ ...f, path: f.path.slice(root.length) }));
      const data = definition(bundle);
      const created = await client.query(
        `INSERT INTO ai_agents(slug,name,description,capabilities,backend_agent_id,created_by,updated_by)
        VALUES ($1,$2,$3,$4,$5,$6,$6) ON CONFLICT(slug) DO NOTHING RETURNING id`,
        [data.slug, data.name, data.description, JSON.stringify(data.capabilities), 'studio:' + data.slug, author],
      );
      if (createOnly && !created.rowCount) throw conflict('This agent slug already exists. Change the generated slug before approval to protect the existing blueprint.');
      const {
        rows: [agent],
      } = await client.query('SELECT * FROM ai_agents WHERE slug=$1 FOR UPDATE', [data.slug]);
      if (results.some((v) => v.agent_id === agent.id)) throw badRequest('Duplicate agent slug.');
      if (!agent.live_version && agent.system_prompt) await saveVersion(client, agent, author);
      results.push(
        await saveVersion(
          client,
          {
            ...agent,
            system_prompt: data.system_prompt,
            backend_agent_id: agent.backend_agent_id || 'studio:' + data.slug,
            execution_config: data.execution_config,
          },
          author,
          bundle,
        ),
      );
    }
    return results;
  });
}

export async function changeVersion(agentId, versionId, author, edit) {
  return withTransaction(async (client) => {
    const {
      rows: [agent],
    } = await client.query(
      `SELECT a.*,v.prompt,v.settings,v.backend_id FROM ai_agents a
      JOIN ai_versions v ON v.agent_id=a.id WHERE a.id=$1 AND v.id=$2 FOR UPDATE OF a`,
      [agentId, versionId],
    );
    if (!agent) throw notFound();
    if (!edit) {
      if (agent.status === 'published' && (!agent.prompt || !agent.backend_id))
        throw badRequest('Unpublish before restoring an incomplete draft.');
      await client.query(
        `UPDATE ai_agents SET live_version=$2,system_prompt=$3,execution_config=$4,
        backend_agent_id=$5,updated_by=$6,updated_at=now() WHERE id=$1`,
        [agentId, versionId, agent.prompt, agent.settings, agent.backend_id, author],
      );
      return { id: versionId };
    }
    if (agent.live_version !== versionId) throw conflict('Refresh before editing the current revision.');
    const { rows: files } = await client.query('SELECT path,body FROM ai_sources WHERE version_id=$1 AND path<>$2', [
      versionId,
      edit.path,
    ]);
    if (edit.data !== null) files.push({ path: edit.path, body: decode(edit.data) });
    const data = definition(files);
    return saveVersion(
      client,
      { ...agent, system_prompt: data.system_prompt, execution_config: data.execution_config },
      author,
      files,
    );
  });
}
