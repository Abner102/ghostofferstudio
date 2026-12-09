// Super Admin: the feature catalogue members see on their dashboard (open and locked cards).
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowUp, Eye, EyeOff, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import { api } from '../../lib/api';
import { naira } from '../../lib/format';
import { ErrorBox, Field, Modal, Notice, PageLoader, Spinner, TierBadge, Toggle, useApi, useToast } from '../../components/ui';
import { CARD_ICONS } from '../../components/FeatureCatalogue';
import { AdminTitle, MediaField, StringListEditor } from './adminKit';

const BLANK = { title: '', description: '', benefits: [], icon: 'sparkles', image_url: '', required_tier: 'vip', permission_key: '', link_path: '', is_visible: true, is_active: true };
const TIER_TEXT = { free: 'Free features', vip: 'VIP features', vvip: 'VVIP features' };

export default function AdminFeatureCards() {
  const { data, loading, error, reload } = useApi(() => api('/admin/feature-cards'));
  const [items, setItems] = useState(null);
  const [editing, setEditing] = useState(null);
  const toast = useToast();
  useEffect(() => { if (data) setItems(data.items); }, [data]);
  if (loading || !items) return error ? <ErrorBox error={error} onRetry={reload} /> : <PageLoader />;

  const price = (tier) => { const p = data.plans.find((x) => x.tier === tier); return p ? naira(Number(p.price_kobo) / 100) : '—'; };

  const move = async (tier, idx, dir) => {
    const group = items.filter((i) => i.required_tier === tier);
    const a = group[idx]; const b = group[idx + dir];
    if (!b) return;
    const next = [...items];
    const ia = next.indexOf(a); const ib = next.indexOf(b);
    [next[ia], next[ib]] = [next[ib], next[ia]];
    setItems(next);
    try { await api('/admin/feature-cards/order', { method: 'POST', body: { ids: next.map((i) => i.id) } }); } catch (e) { toast(e.message, 'error'); reload(); }
  };

  const quick = async (item, patch, msg) => {
    try {
      await api(`/admin/feature-cards/${item.id}`, { method: 'PUT', body: toBody({ ...item, ...patch }) });
      toast(msg);
      reload();
    } catch (e) { toast(e.message, 'error'); }
  };

  const remove = async (item) => {
    if (!window.confirm(`Delete the "${item.title}" card? This cannot be undone.`)) return;
    try { await api(`/admin/feature-cards/${item.id}`, { method: 'DELETE', body: { confirm: true } }); toast('Card deleted.'); reload(); } catch (e) { toast(e.message, 'error'); }
  };

  return (
    <div>
      <AdminTitle title="Feature catalogue" subtitle="The feature cards every member sees on their dashboard. Members see locked cards for what an upgrade unlocks."
        actions={<button className="btn btn-green" onClick={() => setEditing({ ...BLANK })}><Plus className="h-4 w-4" /> Add card</button>} />
      <div className="mb-6 space-y-3">
        <Notice tone="blue">
          Cards only show text and images. Videos, meeting links, downloads and community invitations stay protected and open only for members whose membership allows them.
          Prices come from the membership plans: VIP {price('vip')}, VVIP {price('vvip')}. Change the VIP price in <Link className="font-semibold underline" to="/admin/memberships">Memberships & VVIP</Link>.
        </Notice>
        {!data.vvipActive && <Notice tone="gold">VVIP is not activated, so VVIP cards are hidden from every member (only VVIP members already granted access can see them). They appear automatically once you turn on VVIP sales in Feature controls.</Notice>}
      </div>
      {['free', 'vip', 'vvip'].map((tier) => {
        const group = items.filter((i) => i.required_tier === tier);
        return (
          <section key={tier} className="mb-8">
            <h2 className="mb-3 flex items-center gap-2 font-semibold text-slate-900">{TIER_TEXT[tier]} <span className="text-xs font-normal text-slate-500">{group.length} card(s){tier !== 'free' ? ` · upgrade price ${price(tier)}` : ''}</span></h2>
            <div className="card divide-y divide-slate-100">
              {group.map((item, idx) => {
                const Icon = CARD_ICONS[item.icon] || Sparkles;
                return (
                  <div key={item.id} className={`flex flex-wrap items-center gap-3 p-3 text-sm ${item.is_visible ? '' : 'opacity-60'}`}>
                    <div className="flex h-12 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100">
                      {item.image_url ? <img src={item.image_url} alt="" className="h-full w-full object-cover" /> : <Icon className="h-6 w-6 text-slate-600" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-slate-900">{item.title} {!item.is_visible && <span className="text-xs text-slate-500">(hidden)</span>} {!item.is_active && <span className="text-xs text-amber-700">(coming soon)</span>}</p>
                      <p className="truncate text-xs text-slate-500">{item.description}</p>
                    </div>
                    <TierBadge tier={item.required_tier} />
                    <button className="btn btn-ghost btn-sm" disabled={idx === 0} onClick={() => move(tier, idx, -1)} aria-label="Move up"><ArrowUp className="h-4 w-4" /></button>
                    <button className="btn btn-ghost btn-sm" disabled={idx === group.length - 1} onClick={() => move(tier, idx, 1)} aria-label="Move down"><ArrowDown className="h-4 w-4" /></button>
                    <button className="btn btn-ghost btn-sm" onClick={() => quick(item, { is_visible: !item.is_visible }, item.is_visible ? 'Card hidden.' : 'Card shown.')} aria-label={item.is_visible ? 'Hide' : 'Show'}>{item.is_visible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}</button>
                    <button className="btn btn-ghost btn-sm" onClick={() => setEditing({ ...item, description: item.description || '', image_url: item.image_url || '', permission_key: item.permission_key || '', link_path: item.link_path || '' })} aria-label="Edit"><Pencil className="h-4 w-4" /></button>
                    {!item.card_key && <button className="btn btn-ghost btn-sm text-red-600" onClick={() => remove(item)} aria-label="Delete"><Trash2 className="h-4 w-4" /></button>}
                  </div>
                );
              })}
              {!group.length && <p className="p-4 text-sm text-slate-500">No cards.</p>}
            </div>
          </section>
        );
      })}
      <CardEditor card={editing} meta={data} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />
    </div>
  );
}

const toBody = (c) => ({
  title: c.title, description: c.description || null, benefits: c.benefits || [], icon: c.icon, image_url: c.image_url || null,
  required_tier: c.required_tier, permission_key: c.permission_key || null, link_path: c.link_path || null,
  is_visible: c.is_visible, is_active: c.is_active,
});

function CardEditor({ card, meta, onClose, onSaved }) {
  const [form, setForm] = useState(card);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const toast = useToast();
  useEffect(() => { setForm(card); setErr(null); }, [card]);
  if (!card || !form) return null;
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      if (form.id) await api(`/admin/feature-cards/${form.id}`, { method: 'PUT', body: toBody(form) });
      else await api('/admin/feature-cards', { method: 'POST', body: toBody(form) });
      toast('Card saved.');
      onSaved();
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={form.id ? 'Edit feature card' : 'Add feature card'} wide
      footer={<><button className="btn btn-outline" onClick={onClose}>Cancel</button><button form="card-form" className="btn btn-green" disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : 'Save'}</button></>}>
      <form id="card-form" onSubmit={save} className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><ErrorBox error={err} /></div>
        <div className="sm:col-span-2"><Field label="Feature name"><input className="input" value={form.title} onChange={(e) => set('title', e.target.value)} required minLength={2} /></Field></div>
        <div className="sm:col-span-2"><Field label="Short description"><textarea className="input" rows={3} value={form.description} onChange={(e) => set('description', e.target.value)} /></Field></div>
        <div className="sm:col-span-2"><StringListEditor label="Benefits (shown when a member opens a locked card)" value={form.benefits} onChange={(v) => set('benefits', v)} /></div>
        <Field label="Membership required">
          <select className="input" value={form.required_tier} onChange={(e) => set('required_tier', e.target.value)}>
            <option value="free">Free (everyone)</option><option value="vip">VIP</option><option value="vvip">VVIP</option>
          </select>
        </Field>
        <Field label="Also requires permission" hint="Optional. The card opens only when this permission is on for the member's level.">
          <select className="input" value={form.permission_key} onChange={(e) => set('permission_key', e.target.value)}>
            <option value="">None</option>
            {meta.permissions.map((p) => <option key={p.permission_key} value={p.permission_key}>{p.permission_key}</option>)}
          </select>
        </Field>
        <Field label="Icon">
          <div className="flex flex-wrap gap-1.5">
            {meta.icons.map((k) => { const I = CARD_ICONS[k] || Sparkles; return (
              <button key={k} type="button" onClick={() => set('icon', k)} title={k} className={`rounded-lg border p-2 ${form.icon === k ? 'border-brand-green bg-green-50' : 'border-slate-200'}`}><I className="h-4 w-4" /></button>
            ); })}
          </div>
        </Field>
        <MediaField label="Image (optional, replaces the icon)" value={form.image_url} onChange={(v) => set('image_url', v)} />
        <Field label="Opens this member page" hint="For members who have access, e.g. /dashboard/library. Outside links are not allowed.">
          <input className="input" value={form.link_path} onChange={(e) => set('link_path', e.target.value)} placeholder="/dashboard/program" />
        </Field>
        <div className="space-y-3 pt-6">
          <Toggle checked={form.is_visible} onChange={(v) => set('is_visible', v)} label="Show this card to members" />
          <Toggle checked={form.is_active} onChange={(v) => set('is_active', v)} label="Feature is active (off shows “Coming soon”)" />
        </div>
      </form>
    </Modal>
  );
}
