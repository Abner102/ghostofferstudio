import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown, ArrowUp, Bold, FileText, Film, Heading2, ImageIcon, Italic, Link2, List, ListOrdered, Pencil, Plus, Quote,
  Search, Trash2, Underline, Upload, X,
} from 'lucide-react';
import { api } from '../../lib/api';
import { stillImage } from '../../components/VideoPlayer';
import { bytes, formatDateTime, fromLocalInput, toLocalInput } from '../../lib/format';
import { uploadFile, validateFile } from '../../lib/upload';
import {
  EmptyState, ErrorBox, Field, Modal, PageLoader, Spinner, StatusPill, TierBadge, Toggle, useApi, useToast,
} from '../../components/ui';

export const AdminTitle = ({ title, subtitle, actions }) => (
  <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
    <div>
      <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
      {subtitle && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
    </div>
    {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
  </div>
);

// ---------------------------------------------------------------- Upload with progress

export function UploadButton({ kind = 'any', onUploaded, label = 'Upload', className = 'btn btn-outline btn-sm', privateUpload = false }) {
  const input = useRef(null);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState(null);
  const abort = useRef(null);
  const toast = useToast();

  const accept = { image: 'image/jpeg,image/png,image/webp,image/gif,image/avif', video: 'video/*', document: '.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.csv,.txt,.zip', any: '' }[kind];

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    const problem = await validateFile(file, kind).catch((err) => err.message);
    if (problem) { setError(problem); return; }
    abort.current = new AbortController();
    setProgress(0);
    try {
      const item = await uploadFile(file, { onProgress: setProgress, signal: abort.current.signal, private: privateUpload });
      toast(`${file.name} uploaded.`);
      onUploaded?.(item);
    } catch (err) {
      setError(err.message);
    } finally {
      setProgress(null);
    }
  };

  return (
    <div className="inline-flex flex-col gap-1">
      <input ref={input} type="file" className="hidden" accept={accept} onChange={onFile} />
      {progress === null ? (
        <button type="button" className={className} onClick={() => input.current.click()}><Upload className="h-4 w-4" /> {label}</button>
      ) : (
        <div className="flex min-w-48 items-center gap-2">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full bg-brand-green transition-all" style={{ width: `${progress}%` }} />
          </div>
          <span className="w-10 text-xs tabular-nums text-slate-600">{progress}%</span>
          <button type="button" className="text-slate-400 hover:text-red-600" onClick={() => abort.current?.abort()} aria-label="Cancel upload"><X className="h-4 w-4" /></button>
        </div>
      )}
      {error && <p className="max-w-xs text-xs text-red-600">{error}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- Media picker

export function MediaPicker({ open, onClose, kind = 'image', onPick }) {
  const [search, setSearch] = useState('');
  const { data, loading, error, reload } = useApi(
    () => (open ? api(`/admin/media?${kind !== 'any' ? `kind=${kind}&` : ''}search=${encodeURIComponent(search)}`) : Promise.resolve({ items: [] })),
    [open, kind, search],
  );
  return (
    <Modal open={open} onClose={onClose} title="Media library" wide>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Search files" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <UploadButton kind={kind} label="Upload new" className="btn btn-green btn-sm" onUploaded={(item) => { onPick(item); onClose(); }} />
      </div>
      {loading ? <PageLoader /> : error ? <ErrorBox error={error} onRetry={reload} /> : data.items.length === 0 ? (
        <EmptyState icon={ImageIcon} title="No files yet" text="Upload a file to get started." />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          {data.items.map((m) => (
            <button key={m.id} type="button" onClick={() => { onPick(m); onClose(); }}
              className="group overflow-hidden rounded-xl border border-slate-200 text-left hover:ring-2 hover:ring-brand-blue">
              <MediaThumb asset={m} />
              <div className="p-2">
                <p className="truncate text-xs font-medium text-slate-800">{m.title || m.original_filename}</p>
                <p className="text-[11px] text-slate-500">{m.format?.toUpperCase()} · {bytes(m.bytes)}</p>
              </div>
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}

export function MediaThumb({ asset, className = 'aspect-video' }) {
  const Icon = asset.kind === 'video' ? Film : asset.kind === 'document' ? FileText : ImageIcon;
  return (
    <div className={`relative flex items-center justify-center bg-slate-100 ${className}`}>
      {asset.thumbnail_url || asset.kind === 'image'
        ? <img src={asset.thumbnail_url || asset.url} alt={asset.alt_text || ''} className="h-full w-full object-cover" loading="lazy" />
        : <Icon className="h-8 w-8 text-slate-400" />}
      {asset.kind === 'video' && <Film className="absolute bottom-1.5 right-1.5 h-4 w-4 text-white drop-shadow" />}
    </div>
  );
}

/**
 * A URL field with upload, choose-from-library and preview. Used for every image, video and
 * file the admin manages. External links (YouTube, Vimeo, Drive) can also be pasted.
 */
export function MediaField({ label, value, onChange, kind = 'image', hint, onAsset }) {
  const [picker, setPicker] = useState(false);
  const pick = (asset) => {
    // A video chosen for a picture field uses its still frame, so it shows as an image.
    onChange(kind === 'image' && asset.kind === 'video' ? asset.thumbnail_url || stillImage(asset.url) : asset.url);
    onAsset?.(asset);
  };
  return (
    <Field label={label} hint={hint || (kind === 'video' ? 'Upload a video file or paste a YouTube, Vimeo or Google Drive link.' : undefined)}>
      <div className="space-y-2">
        <div className="flex gap-2">
          <input className="input" value={value || ''} onChange={(e) => onChange(e.target.value)} placeholder="https://" />
          {value && <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange('')} aria-label="Remove"><X className="h-4 w-4" /></button>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <UploadButton kind={kind} onUploaded={pick} label={value ? 'Replace' : 'Upload'} />
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPicker(true)}><ImageIcon className="h-4 w-4" /> Library</button>
        </div>
        {value && kind === 'image' && <img src={stillImage(value)} alt="" className="h-24 rounded-lg border border-slate-200 object-cover" />}
      </div>
      <MediaPicker open={picker} onClose={() => setPicker(false)} kind={kind} onPick={pick} />
    </Field>
  );
}

// ---------------------------------------------------------------- Rich text editor

const TOOLS = [
  [Bold, 'bold'], [Italic, 'italic'], [Underline, 'underline'], [Heading2, 'formatBlock', 'h3'],
  [List, 'insertUnorderedList'], [ListOrdered, 'insertOrderedList'], [Quote, 'formatBlock', 'blockquote'],
];

/**
 * A small rich-text editor. The server sanitizes the HTML when it is saved.
 * `extra(exec)` can add more toolbar buttons; exec('insertHTML', html) inserts at the last cursor position.
 */
export function RichTextEditor({ value, onChange, label, hint, minHeight = 120, extra }) {
  const ref = useRef(null);
  const range = useRef(null);
  useEffect(() => {
    if (ref.current && ref.current.innerHTML !== (value || '')) ref.current.innerHTML = value || '';
  }, [value]);
  const saveRange = () => {
    const sel = window.getSelection();
    if (sel?.rangeCount && ref.current?.contains(sel.anchorNode)) range.current = sel.getRangeAt(0).cloneRange();
  };
  const exec = (cmd, arg) => {
    ref.current.focus();
    if (range.current) {
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range.current);
    }
    document.execCommand(cmd, false, arg);
    saveRange();
    onChange(ref.current.innerHTML);
  };
  return (
    <Field label={label} hint={hint}>
      <div className="overflow-hidden rounded-lg border border-slate-300 focus-within:border-brand-blue focus-within:ring-2 focus-within:ring-blue-100">
        <div className="flex flex-wrap gap-1 border-b border-slate-200 bg-slate-50 p-1">
          {TOOLS.map(([Icon, cmd, arg]) => (
            <button key={cmd + (arg || '')} type="button" className="rounded p-1.5 text-slate-600 hover:bg-white" onMouseDown={(e) => e.preventDefault()} onClick={() => exec(cmd, arg)} aria-label={cmd}>
              <Icon className="h-4 w-4" />
            </button>
          ))}
          <button type="button" className="rounded p-1.5 text-slate-600 hover:bg-white" onMouseDown={(e) => e.preventDefault()} aria-label="Link"
            onClick={() => { const url = window.prompt('Link address (https://…)'); if (url?.trim()) exec('createLink', /^([a-z][a-z0-9+.-]*:|[/#{])/i.test(url.trim()) ? url.trim() : `https://${url.trim()}`); }}>
            <Link2 className="h-4 w-4" />
          </button>
          {extra?.(exec)}
          <button type="button" className="ml-auto rounded px-2 text-xs text-slate-500 hover:bg-white" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('formatBlock', 'p')}>Normal text</button>
        </div>
        <div ref={ref} contentEditable suppressContentEditableWarning className="rich-text px-3 py-2 text-sm outline-none" style={{ minHeight }}
          onInput={(e) => { saveRange(); onChange(e.currentTarget.innerHTML); }} onKeyUp={saveRange} onMouseUp={saveRange} onBlur={saveRange}
          onPaste={(e) => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); }} />
      </div>
    </Field>
  );
}

// ---------------------------------------------------------------- List editors

export function StringListEditor({ label, value = [], onChange, placeholder }) {
  const set = (i, v) => onChange(value.map((x, j) => (j === i ? v : x)));
  const move = (i, d) => {
    const next = [...value];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange(next);
  };
  return (
    <Field label={label}>
      <div className="space-y-2">
        {value.map((v, i) => (
          <div key={i} className="flex gap-1">
            <input className="input" value={v} onChange={(e) => set(i, e.target.value)} placeholder={placeholder} />
            <button type="button" className="btn btn-ghost btn-sm" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up"><ArrowUp className="h-4 w-4" /></button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={i === value.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><ArrowDown className="h-4 w-4" /></button>
            <button type="button" className="btn btn-ghost btn-sm text-red-600" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label="Remove"><Trash2 className="h-4 w-4" /></button>
          </div>
        ))}
        <button type="button" className="btn btn-outline btn-sm" onClick={() => onChange([...value, ''])}><Plus className="h-4 w-4" /> Add</button>
      </div>
    </Field>
  );
}

/** Edits a list of objects (benefits, FAQ items, banners, images). Supports reordering. */
export function ObjectListEditor({ label, value = [], onChange, blank, render, itemLabel = (it, i) => `Item ${i + 1}` }) {
  const update = (i, patch) => onChange(value.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const move = (i, d) => {
    const next = [...value];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange(next);
  };
  return (
    <div>
      {label && <p className="label">{label}</p>}
      <div className="space-y-3">
        {value.map((item, i) => (
          <div key={i} className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <p className="truncate text-sm font-semibold text-slate-700">{itemLabel(item, i)}</p>
              <div className="flex shrink-0 gap-1">
                <button type="button" className="btn btn-ghost btn-sm" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up"><ArrowUp className="h-4 w-4" /></button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={i === value.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><ArrowDown className="h-4 w-4" /></button>
                <button type="button" className="btn btn-ghost btn-sm text-red-600" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label="Delete"><Trash2 className="h-4 w-4" /></button>
              </div>
            </div>
            <div className="space-y-3">{render(item, (patch) => update(i, patch), i)}</div>
          </div>
        ))}
        <button type="button" className="btn btn-outline btn-sm" onClick={() => onChange([...value, { ...blank }])}><Plus className="h-4 w-4" /> Add</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Generic form fields

export function FormField({ f, value, onChange, context }) {
  const set = (v) => onChange(f.name, v);
  switch (f.type) {
    case 'textarea':
      return <Field label={f.label} hint={f.hint}><textarea className="input" rows={f.rows || 4} value={value ?? ''} onChange={(e) => set(e.target.value)} /></Field>;
    case 'richtext':
      return <RichTextEditor label={f.label} hint={f.hint} value={value || ''} onChange={set} />;
    case 'select':
      return (
        <Field label={f.label} hint={f.hint}>
          <select className="input" value={value ?? ''} onChange={(e) => set(e.target.value)}>
            {f.allowEmpty && <option value="">{f.emptyLabel || 'None'}</option>}
            {(typeof f.options === 'function' ? f.options(context) : f.options).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
      );
    case 'tier':
      return (
        <Field label={f.label || 'Who can access'} hint={f.hint || 'Members at this level and above can access it.'}>
          <select className="input" value={value ?? 'free'} onChange={(e) => set(e.target.value)}>
            <option value="free">Everyone (Free, VIP, VVIP)</option>
            <option value="vip">VIP and VVIP</option>
            <option value="vvip">VVIP only</option>
          </select>
        </Field>
      );
    case 'checkbox':
      return <Toggle checked={Boolean(value)} onChange={set} label={f.label} />;
    case 'datetime':
      return <Field label={f.label} hint={f.hint}><input type="datetime-local" className="input" value={toLocalInput(value)} onChange={(e) => set(fromLocalInput(e.target.value))} /></Field>;
    case 'date':
      return <Field label={f.label} hint={f.hint}><input type="date" className="input" value={value ? String(value).slice(0, 10) : ''} onChange={(e) => set(e.target.value || null)} /></Field>;
    case 'number':
      return <Field label={f.label} hint={f.hint}><input type="number" className="input" value={value ?? ''} onChange={(e) => set(e.target.value === '' ? null : Number(e.target.value))} /></Field>;
    case 'image':
    case 'video':
    case 'document':
      return <MediaField label={f.label} hint={f.hint} kind={f.type} value={value} onChange={set}
        onAsset={(a) => { onChange('media_asset_id', a.id); if (f.thumbnailField && a.thumbnail_url) onChange(f.thumbnailField, a.thumbnail_url); if (f.typeField) onChange(f.typeField, a.format); }} />;
    case 'list':
      return <StringListEditor label={f.label} value={value || []} onChange={set} />;
    default:
      return <Field label={f.label} hint={f.hint}><input type={f.type === 'url' ? 'url' : 'text'} className="input" value={value ?? ''} onChange={(e) => set(e.target.value)} placeholder={f.placeholder} /></Field>;
  }
}

// ---------------------------------------------------------------- CRUD manager

/**
 * Lists, creates, edits and deletes records through an admin endpoint.
 * fields: form definition; columns: [label, row => node]
 */
export function CrudManager({ endpoint, title, subtitle, fields, columns, defaults = {}, context, query = '', canCreate = true, canDelete = () => true, transform = (x) => x }) {
  const { data, loading, error, reload } = useApi(() => api(`${endpoint}${query}`), [endpoint, query]);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({});
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState(null);
  const toast = useToast();

  const open = (row) => {
    setEditing(row || {});
    setForm(row ? { ...row } : { ...defaults });
    setFormError(null);
  };
  const onChange = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setFormError(null);
    const body = {};
    for (const f of fields) if (form[f.name] !== undefined) body[f.name] = form[f.name] === '' && f.type !== 'text' && f.type !== 'textarea' ? null : form[f.name];
    if (form.media_asset_id !== undefined) body.media_asset_id = form.media_asset_id;
    for (const f of fields) if (f.thumbnailField && form[f.thumbnailField] !== undefined) body[f.thumbnailField] = form[f.thumbnailField];
    try {
      if (editing.id) await api(`${endpoint}/${editing.id}`, { method: 'PATCH', body: transform(body) });
      else await api(endpoint, { method: 'POST', body: transform(body) });
      toast('Saved.');
      setEditing(null);
      reload();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (row) => {
    if (!window.confirm(`Delete "${row.title || 'this item'}"? This cannot be undone.`)) return;
    try {
      await api(`${endpoint}/${row.id}`, { method: 'DELETE' });
      toast('Deleted.');
      reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const togglePublish = async (row) => {
    try {
      await api(`${endpoint}/${row.id}`, { method: 'PATCH', body: { is_published: !row.is_published } });
      toast(row.is_published ? 'Unpublished.' : 'Published.');
      reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  return (
    <div>
      {title && <AdminTitle title={title} subtitle={subtitle} actions={canCreate && <button className="btn btn-green" onClick={() => open(null)}><Plus className="h-4 w-4" /> Add new</button>} />}
      {!title && canCreate && <div className="mb-3 flex justify-end"><button className="btn btn-green btn-sm" onClick={() => open(null)}><Plus className="h-4 w-4" /> Add new</button></div>}
      {loading ? <PageLoader /> : error ? <ErrorBox error={error} onRetry={reload} /> : data.items.length === 0 ? (
        <EmptyState title="Nothing here yet" text={canCreate ? 'Use "Add new" to create the first one.' : undefined} />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
              <tr>{columns.map(([l]) => <th key={l} className="p-3 font-semibold">{l}</th>)}<th className="p-3 text-right">Actions</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.items.map((row) => (
                <tr key={row.id} className="align-top hover:bg-slate-50/60">
                  {columns.map(([l, render]) => <td key={l} className="p-3">{render(row)}</td>)}
                  <td className="whitespace-nowrap p-3 text-right">
                    {'is_published' in row && <button className="btn btn-ghost btn-sm" onClick={() => togglePublish(row)}>{row.is_published ? 'Unpublish' : 'Publish'}</button>}
                    <button className="btn btn-ghost btn-sm" onClick={() => open(row)} aria-label="Edit"><Pencil className="h-4 w-4" /></button>
                    {canDelete(row) && <button className="btn btn-ghost btn-sm text-red-600" onClick={() => remove(row)} aria-label="Delete"><Trash2 className="h-4 w-4" /></button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Modal open={Boolean(editing)} onClose={() => setEditing(null)} title={editing?.id ? 'Edit' : 'Add new'} wide
        footer={<><button type="button" className="btn btn-outline" onClick={() => setEditing(null)}>Cancel</button><button form="crud-form" className="btn btn-green" disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : 'Save'}</button></>}>
        <form id="crud-form" onSubmit={save} className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2"><ErrorBox error={formError} /></div>
          {fields.filter((f) => !f.hidden?.(form)).map((f) => (
            <div key={f.name} className={f.half ? '' : 'sm:col-span-2'}>
              <FormField f={f} value={form[f.name]} onChange={onChange} context={context} />
            </div>
          ))}
        </form>
      </Modal>
    </div>
  );
}

export const cols = {
  title: ['Title', (r) => <span className="font-medium text-slate-900">{r.title}</span>],
  tier: ['Access', (r) => <TierBadge tier={r.min_tier} />],
  published: ['Status', (r) => <StatusPill status={r.is_published ? 'published' : 'draft'} />],
  day: ['Day', (r) => (r.day_number ? `Day ${r.day_number}` : '—')],
  created: ['Uploaded', (r) => <span className="text-xs text-slate-500">{formatDateTime(r.created_at)}</span>],
};

/** All program days, for "which day does this belong to" selects. */
export function useProgramDays() {
  const [days, setDays] = useState([]);
  useEffect(() => {
    let alive = true;
    (async () => {
      const { items } = await api('/admin/programs');
      const all = await Promise.all(items.map((p) => api(`/admin/programs/${p.id}`)));
      if (alive) {
        setDays(all.flatMap((p) => p.days.map((d) => ({ ...d, program_title: p.item.title, program_id: p.item.id }))));
      }
    })().catch(() => {});
    return () => { alive = false; };
  }, []);
  return days;
}

export const dayOptions = (days) => days.map((d) => [d.id, `${d.program_title}: Day ${d.day_number} (${d.title})`]);
