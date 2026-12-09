// Shared tools for the email composer and announcements: member checkbox picker, pasted list,
// attachments from the media library and the personalization help.
import { useEffect, useState } from 'react';
import { ClipboardList, FileText, Paperclip, Search, Users, X } from 'lucide-react';
import { api } from '../../lib/api';
import { Modal, Spinner, TierBadge, useToast } from '../../components/ui';
import { MediaPicker } from './adminKit';

const GROUPS = [
  ['all', 'All members'], ['free', 'Free'], ['vip', 'VIP'], ['vvip', 'VVIP'], ['active', 'Active'], ['incomplete', 'Registration not completed'],
];
const num = (n) => Number(n || 0).toLocaleString();

/**
 * Paginated, searchable member list with checkboxes. "Select all" takes every member matching the
 * current search and group (all pages). Calls onAdd([{ userId, email, name }]) with the selection.
 */
export function MemberPickerModal({ open, onClose, onAdd, already = [] }) {
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState('all');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [picked, setPicked] = useState(new Map());
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const limit = 25;

  useEffect(() => { if (open) { setPicked(new Map()); setPage(1); } }, [open]);
  useEffect(() => { setPage(1); }, [search, group]);
  useEffect(() => {
    if (!open) return undefined;
    setLoading(true);
    const t = setTimeout(() => {
      api(`/admin/campaigns/members?search=${encodeURIComponent(search.trim())}&group=${group}&page=${page}&limit=${limit}`)
        .then(setData).catch((err) => toast(err.message, 'error')).finally(() => setLoading(false));
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, search, group, page]);

  const has = new Set(already.map((x) => String(x.email).toLowerCase()));
  const toggle = (u) => setPicked((m) => {
    const next = new Map(m);
    if (next.has(u.id)) next.delete(u.id); else next.set(u.id, { userId: u.id, email: u.email, name: u.full_name });
    return next;
  });
  const items = data?.items || [];
  const selectable = items.filter((u) => !u.blocked && !has.has(u.email));
  const pageAllPicked = selectable.length > 0 && selectable.every((u) => picked.has(u.id));
  const togglePage = () => setPicked((m) => {
    const next = new Map(m);
    for (const u of selectable) {
      if (pageAllPicked) next.delete(u.id); else next.set(u.id, { userId: u.id, email: u.email, name: u.full_name });
    }
    return next;
  });
  const selectAll = async () => {
    setBusy(true);
    try {
      const r = await api(`/admin/campaigns/members/all?search=${encodeURIComponent(search.trim())}&group=${group}`);
      setPicked((m) => {
        const next = new Map(m);
        for (const u of r.items) if (!has.has(u.email)) next.set(u.userId, u);
        return next;
      });
      toast(`${num(r.items.length)} member(s) selected.`);
    } catch (err) { toast(err.message, 'error'); } finally { setBusy(false); }
  };
  const pages = data ? Math.max(1, Math.ceil(data.total / limit)) : 1;

  return (
    <Modal open={open} onClose={onClose} title="Select members" wide
      footer={<>
        <span className="mr-auto text-sm text-slate-600"><strong className="tabular-nums">{num(picked.size)}</strong> selected</span>
        <button className="btn btn-outline" onClick={onClose}>Cancel</button>
        <button className="btn btn-green" disabled={!picked.size} onClick={() => { onAdd([...picked.values()]); onClose(); }}>Add {num(picked.size)}</button>
      </>}>
      <div className="mb-3 flex flex-wrap gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
          <input className="input pl-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or email" />
        </div>
        <select className="input w-auto" value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Group">
          {GROUPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
        <label className="inline-flex items-center gap-2"><input type="checkbox" checked={pageAllPicked} onChange={togglePage} disabled={!selectable.length} /> This page</label>
        <button type="button" className="btn btn-ghost btn-sm" onClick={selectAll} disabled={busy || !data?.total}>{busy ? <Spinner className="h-4 w-4" /> : null} Select all {data ? num(data.total) : ''} matching</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPicked(new Map())} disabled={!picked.size}>Clear selection</button>
      </div>
      <div className="max-h-[50vh] divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
        {loading && !data ? <div className="p-6"><Spinner /></div> : items.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">No members match.</p>
        ) : items.map((u) => {
          const added = has.has(u.email);
          return (
            <label key={u.id} className={`flex items-center gap-3 p-2.5 text-sm ${u.blocked || added ? 'opacity-50' : 'cursor-pointer hover:bg-slate-50'}`}>
              <input type="checkbox" disabled={!!u.blocked || added} checked={picked.has(u.id) || added} onChange={() => toggle(u)} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-slate-900">{u.full_name}</span>
                <span className="block truncate text-xs text-slate-500">{u.email}{u.blocked ? ` · ${u.blocked}` : added ? ' · already added' : ''}</span>
              </span>
              {u.role === 'super_admin' ? <span className="text-xs text-slate-500">Admin</span> : <TierBadge tier={u.tier} />}
            </label>
          );
        })}
      </div>
      {data && pages > 1 && (
        <div className="mt-3 flex items-center justify-between text-sm text-slate-600">
          <span>Page {page} of {pages} · {num(data.total)} member(s)</span>
          <span className="flex gap-2">
            <button className="btn btn-outline btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
            <button className="btn btn-outline btn-sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
          </span>
        </div>
      )}
    </Modal>
  );
}

/** Paste addresses separated by commas, semicolons, spaces or new lines. Shows invalid ones and duplicates. */
export function PasteListModal({ open, onClose, onAdd, allowExternal = true }) {
  const [text, setText] = useState('');
  const [result, setResult] = useState(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  useEffect(() => { if (open) { setText(''); setResult(null); setConsent(false); } }, [open]);

  const check = async () => {
    setBusy(true);
    try { setResult(await api('/admin/campaigns/parse-list', { method: 'POST', body: { text } })); } catch (err) { toast(err.message, 'error'); } finally { setBusy(false); }
  };
  const members = result?.items.filter((x) => x.member) || [];
  const external = result?.items.filter((x) => !x.member) || [];
  const add = () => {
    const list = [
      ...members.map((x) => ({ userId: x.userId, email: x.email, name: x.name })),
      ...(allowExternal && consent ? external.map((x) => ({ email: x.email, consent: true })) : []),
    ];
    if (!list.length) { toast('Nothing to add.', 'error'); return; }
    onAdd(list);
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title="Paste a list of email addresses" wide
      footer={<>
        <button className="btn btn-outline" onClick={onClose}>Cancel</button>
        {!result
          ? <button className="btn btn-blue" disabled={!text.trim() || busy} onClick={check}>{busy ? <Spinner className="h-4 w-4" /> : null} Check list</button>
          : <button className="btn btn-green" onClick={add}>Add {num(members.length + (allowExternal && consent ? external.length : 0))}</button>}
      </>}>
      {!result ? (
        <>
          <p className="mb-2 text-sm text-slate-600">One per line, or separated by commas, semicolons or spaces. Duplicates are removed automatically.</p>
          <textarea className="input min-h-[200px] font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} placeholder={'ada@example.com\nbola@example.com, chidi@example.com'} />
        </>
      ) : (
        <div className="space-y-3 text-sm">
          <div className="grid gap-2 sm:grid-cols-4">
            <div className="rounded-lg bg-green-50 p-3"><p className="text-xs text-green-800">Valid</p><p className="text-xl font-bold tabular-nums text-green-800">{num(result.items.length)}</p></div>
            <div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-600">Registered members</p><p className="text-xl font-bold tabular-nums">{num(members.length)}</p></div>
            <div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-600">Duplicates removed</p><p className="text-xl font-bold tabular-nums">{num(result.duplicates)}</p></div>
            <div className="rounded-lg bg-red-50 p-3"><p className="text-xs text-red-700">Invalid</p><p className="text-xl font-bold tabular-nums text-red-700">{num(result.invalidCount)}</p></div>
          </div>
          {result.invalid.length > 0 && (
            <div><p className="mb-1 font-medium text-red-700">These are not valid addresses and will be skipped:</p>
              <p className="break-all rounded-lg bg-red-50 p-2 font-mono text-xs text-red-800">{result.invalid.join(', ')}{result.invalidCount > result.invalid.length ? ' …' : ''}</p></div>
          )}
          {result.items.some((x) => x.blocked) && (
            <p className="text-xs text-amber-700">{result.items.filter((x) => x.blocked).length} address(es) unsubscribed, bounced or opted out. They are added but will be skipped when sending.</p>
          )}
          {external.length > 0 && (allowExternal ? (
            <label className="flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
              <input type="checkbox" className="mt-0.5" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              <span>{num(external.length)} address(es) are not registered. Tick to confirm these people agreed to receive emails from Ghost Offers Partner; otherwise only registered members are added.</span>
            </label>
          ) : <p className="text-xs text-slate-500">{num(external.length)} address(es) are not registered members and are left out.</p>)}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setResult(null)}>Edit list</button>
        </div>
      )}
    </Modal>
  );
}

/** Chosen recipients as chips. Long lists are summarised so the page stays fast. */
export function RecipientChips({ list, onChange, show = 30 }) {
  const [all, setAll] = useState(false);
  if (!list.length) return null;
  const visible = all ? list : list.slice(0, show);
  return (
    <div className="mt-3">
      <div className="mb-2 flex items-center justify-between text-xs text-slate-600">
        <span><Users className="mr-1 inline h-3.5 w-3.5" />{num(list.length)} chosen individually</span>
        <button type="button" className="font-medium text-red-600 hover:underline" onClick={() => onChange([])}>Clear all</button>
      </div>
      <ul className="flex max-h-48 flex-wrap gap-2 overflow-y-auto">
        {visible.map((p) => (
          <li key={p.email} className="inline-flex max-w-full items-center gap-1 rounded-full bg-slate-100 py-1 pl-3 pr-1 text-xs text-slate-700">
            <span className="truncate">{p.name || p.email}{!p.userId ? ' (external)' : ''}</span>
            <button type="button" className="rounded-full p-0.5 hover:bg-slate-200" aria-label={`Remove ${p.email}`} onClick={() => onChange(list.filter((x) => x.email !== p.email))}><X className="h-3.5 w-3.5" /></button>
          </li>
        ))}
      </ul>
      {list.length > show && <button type="button" className="mt-1 text-xs text-brand-blue hover:underline" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${num(list.length)}`}</button>}
    </div>
  );
}

/** Merge new recipients into a list without duplicates (by email). */
export function mergeRecipients(list, add) {
  const seen = new Set(list.map((x) => String(x.email).toLowerCase()));
  const out = [...list];
  for (const p of add) {
    const k = String(p.email).toLowerCase();
    if (!seen.has(k)) { seen.add(k); out.push(p); }
  }
  return out;
}

/** Recipient source buttons: checkbox member list and pasted list. */
export function RecipientSourceButtons({ list, onChange, allowExternal = true }) {
  const [picker, setPicker] = useState(false);
  const [paste, setPaste] = useState(false);
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-outline btn-sm" onClick={() => setPicker(true)}><Users className="h-4 w-4" /> Select members</button>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => setPaste(true)}><ClipboardList className="h-4 w-4" /> Paste a list</button>
      </div>
      <MemberPickerModal open={picker} onClose={() => setPicker(false)} already={list} onAdd={(add) => onChange(mergeRecipients(list, add))} />
      <PasteListModal open={paste} onClose={() => setPaste(false)} allowExternal={allowExternal} onAdd={(add) => onChange(mergeRecipients(list, add))} />
    </>
  );
}

/** Up to 5 files from the media library, attached to every email. */
export function AttachmentsField({ value = [], onChange, disabled }) {
  const [picker, setPicker] = useState(false);
  const toast = useToast();
  const add = (asset) => {
    if (value.length >= 5) { toast('At most 5 attachments.', 'error'); return; }
    if (asset.delivery_type && asset.delivery_type !== 'upload') { toast('Private files cannot be attached. Upload a normal (public) file.', 'error'); return; }
    if (value.some((a) => a.url === asset.url)) return;
    const ext = asset.format ? `.${asset.format}` : '';
    const base = asset.original_filename || asset.title || 'attachment';
    onChange([...value, { filename: base.toLowerCase().endsWith(ext.toLowerCase()) ? base : `${base}${ext}`, url: asset.url }]);
  };
  return (
    <div>
      <p className="label">Attachments (optional)</p>
      {value.length > 0 && (
        <ul className="mb-2 space-y-1">
          {value.map((a) => (
            <li key={a.url} className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm">
              <FileText className="h-4 w-4 shrink-0 text-slate-400" /><span className="min-w-0 flex-1 truncate">{a.filename}</span>
              {!disabled && <button type="button" className="rounded p-1 hover:bg-slate-200" aria-label={`Remove ${a.filename}`} onClick={() => onChange(value.filter((x) => x.url !== a.url))}><X className="h-3.5 w-3.5" /></button>}
            </li>
          ))}
        </ul>
      )}
      {!disabled && value.length < 5 && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPicker(true)}><Paperclip className="h-4 w-4" /> Attach a file</button>}
      <p className="mt-1 text-xs text-slate-500">Files come from the media library. Keep them small (under ~10 MB in total) so emails are delivered.</p>
      <MediaPicker open={picker} onClose={() => setPicker(false)} kind="any" onPick={add} />
    </div>
  );
}

export const PLACEHOLDERS = [
  ['{{name}}', 'First name'], ['{{email}}', 'Email address'], ['{{membership}}', 'Free, VIP or VVIP'], ['{{registration_date}}', 'Date they registered'],
];

export function PlaceholderHelp() {
  return (
    <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
      <p className="mb-1 font-medium text-slate-700">Personalize: these are replaced for each person (subject, heading and message).</p>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {PLACEHOLDERS.map(([k, l]) => <span key={k}><code className="rounded bg-white px-1 text-slate-800">{k}</code> {l}</span>)}
      </div>
    </div>
  );
}
