import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Copy } from 'lucide-react';
import { useToast } from '../../components/ui';

export function Button({ icon: Icon, label, caption, ...props }) {
  return (
    <button type="button" title={label} aria-label={label} {...props}>
      <Icon size={17} />
      {caption}
    </button>
  );
}
export function CopyText({ value, label = 'Copy response' }) {
  const toast = useToast();
  return (
    <Button
      icon={Copy}
      label={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          toast('Copied');
        } catch {
          toast('Select and copy the text manually. Clipboard access is unavailable.', 'error');
        }
      }}
    />
  );
}
export function download(turn) {
  const url = URL.createObjectURL(new Blob([turn.reply], { type: 'text/markdown;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'ghost-' + turn.id + '.md';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
const components = {
  img: ({ alt }) => <span>{alt}</span>,
  a: ({ children, href }) => (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ),
  pre: ({ children }) => (
    <div className="gc-code">
      <CopyText value={String(children.props?.children || '')} label="Copy code" />
      <pre>{children}</pre>
    </div>
  ),
  table: ({ children }) => (
    <div className="gc-table">
      <table>{children}</table>
    </div>
  ),
};
export function Answer({ text }) {
  return (
    <div className="gc-answer">
      <Markdown skipHtml remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </Markdown>
    </div>
  );
}
export function Progress({ project: p, decide, busy }) {
  return (
    <section className="gc-progress">
      <strong>Team report · {p.state === 'review' ? 'Ready for review' : p.state}</strong>
      <progress max={p.plan.length} value={p.step} aria-label="Steps complete" />
      {p.plan.map((a, i) => {
        const r = p.results[i];
        return (
          <details key={a.agent}>
            <summary>
              {a.name} · {a.role} ·{' '}
              {r
                ? 'Complete'
                : p.state !== 'running'
                  ? 'Stopped'
                  : i === p.step
                    ? p.execution_id
                      ? 'In progress'
                      : 'Queued'
                    : 'Waiting'}
            </summary>
            {r && (
              <>
                <Answer text={r.text} />
                <small>Matched sources · {r.sources.join(', ') || 'No matching quotations'}</small>
                {r.warnings.map((w) => (
                  <p key={w}>{w}</p>
                ))}
              </>
            )}
          </details>
        );
      })}
      {p.issue && <p role="alert">{p.issue}</p>}
      {p.state === 'review' && (
        <div className="gc-row">
          <button disabled={busy} onClick={() => decide(p, 'approve')}>
            Approve report and save to Business Brain
          </button>
          <button disabled={busy} onClick={() => decide(p, 'reject')}>
            Reject
          </button>
        </div>
      )}
    </section>
  );
}
