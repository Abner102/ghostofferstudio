// Starts the backend (server) and the frontend (client) together in one terminal.
// Usage, from this folder:  npm run dev      Stop both with Ctrl+C.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const apps = [
  { name: 'api', dir: 'server', color: '\x1b[36m' },
  { name: 'web', dir: 'client', color: '\x1b[35m' },
];
const children = [];
let stopping = false;

for (const app of apps) {
  const child = spawn('npm', ['run', 'dev'], { cwd: path.join(root, app.dir), shell: true, env: process.env });
  const label = `${app.color}[${app.name}]\x1b[0m `;
  const pipe = (stream, out) => {
    let rest = '';
    stream.on('data', (chunk) => {
      const lines = (rest + chunk).split(/\r?\n/);
      rest = lines.pop();
      for (const line of lines) out.write(`${label}${line}\n`);
    });
  };
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  child.on('exit', (code) => {
    if (!stopping) {
      console.log(`${label}stopped (exit code ${code}). Stopping the other one too.`);
      stopAll(code ?? 1);
    }
  });
  children.push(child);
}

console.log('Starting backend on http://localhost:4000 and website on http://localhost:5173 (Ctrl+C stops both)');

function stopAll(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const c of children) {
    if (c.exitCode !== null) continue;
    // On Windows, end the whole process tree (npm -> node/vite).
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(c.pid), '/T', '/F'], { stdio: 'ignore' });
    else c.kill('SIGINT');
  }
  setTimeout(() => process.exit(code), 1500);
}
process.on('SIGINT', () => stopAll(0));
process.on('SIGTERM', () => stopAll(0));
