import { useEffect, useMemo, useState } from 'react';
import { Copy, ExternalLink, Eye, History, MessageCircle, RotateCcw, Save, Send, Trash2, Undo2, Upload } from 'lucide-react';
import { api } from '../../lib/api';
import { bytes, formatDateTime } from '../../lib/format';
import {
  EmptyState, ErrorBox, Field, Modal, Notice, PageLoader, Spinner, StatusPill, Toggle, useApi, useToast,
} from '../../components/ui';
import VideoPlayer from '../../components/VideoPlayer';
import {
  AdminTitle, MediaField, MediaThumb, ObjectListEditor, RichTextEditor, StringListEditor, UploadButton,
} from './adminKit';

// ---------------------------------------------------------------- Section definitions
// [key, label, type, options]. Types: text, textarea, rich, image, number, list, objects, select

const POSITION = [['center', 'Centre'], ['top', 'Top'], ['bottom', 'Bottom'], ['left', 'Left'], ['right', 'Right']];

const SPECS = {
  branding: [
    ['siteName', 'Website name'], ['poweredBy', 'Powered-by line'], ['tagline', 'Tagline'],
    ['logoUrl', 'Company logo', 'image'], ['faviconUrl', 'Browser tab icon', 'image'],
    ['supportEmail', 'Support email'], ['supportWhatsapp', 'Support WhatsApp number'],
  ],
  navigation: [
    ['home', 'Home'], ['benefits', 'Benefits'], ['program', 'Program'], ['membership', 'Membership'], ['faq', 'FAQ'],
    ['login', 'Log in button'], ['register', 'Register button'], ['dashboard', 'Dashboard button'], ['logout', 'Log out'],
  ],
  landing: [
    ['heroBadge', 'Hero badge'], ['heroTitle', 'Hero headline', 'textarea'], ['heroSubtitle', 'Hero paragraph', 'textarea'],
    ['heroPrimaryButton', 'Primary button label'], ['heroSecondaryButton', 'Secondary button label'],
    ['heroImages', 'Moving background images', 'objects', {
      blank: { url: '', alt: '', position: 'center', fit: 'cover', overlay: 70 },
      label: (it, i) => `Image ${i + 1}${it.alt ? `: ${it.alt}` : ''}`,
      fields: [['url', 'Image', 'image'], ['alt', 'Description (for accessibility)'], ['position', 'Focus position', 'select', POSITION],
        ['fit', 'Display', 'select', [['cover', 'Fill the screen'], ['contain', 'Show whole image']]], ['overlay', 'Darkness overlay (0–100)', 'number']],
    }],
    ['slideSeconds', 'Seconds per background image', 'number'],
    ['countdownLabel', 'Countdown label'],
    ['missionTitle', 'Mission heading'], ['missionHtml', 'Mission text', 'rich'],
    ['benefitsTitle', 'Benefits heading'], ['benefitsSubtitle', 'Benefits subheading'],
    ['benefits', 'Benefits', 'objects', {
      blank: { title: '', text: '', imageUrl: '' }, label: (it) => it.title || 'New benefit',
      fields: [['title', 'Title'], ['text', 'Text', 'textarea'], ['imageUrl', 'Image (optional)', 'image']],
    }],
    ['programTitle', 'Program section heading'], ['programSubtitle', 'Program section subheading'],
    ['plansTitle', 'Membership section heading'], ['plansSubtitle', 'Membership section subheading'],
    ['ctaTitle', 'Closing call-to-action heading'], ['ctaText', 'Closing call-to-action text'], ['ctaButton', 'Closing button label'],
  ],
  banners: [
    ['items', 'Banners', 'objects', {
      blank: { imageUrl: '', title: '', text: '', buttonLabel: '', buttonUrl: '', position: 'center' }, label: (it) => it.title || 'New banner',
      fields: [['imageUrl', 'Banner image', 'image'], ['position', 'Image focus', 'select', POSITION], ['title', 'Title'], ['text', 'Text', 'textarea'], ['buttonLabel', 'Button label'], ['buttonUrl', 'Button link']],
    }],
  ],
  faq: [
    ['title', 'Section heading'],
    ['items', 'Questions', 'objects', {
      blank: { question: '', answerHtml: '' }, label: (it) => it.question || 'New question',
      fields: [['question', 'Question'], ['answerHtml', 'Answer', 'rich']],
    }],
  ],
  footer: [
    ['aboutHtml', 'About text', 'rich'],
    ['links', 'Footer links', 'objects', { blank: { label: '', url: '' }, label: (it) => it.label || 'New link', fields: [['label', 'Label'], ['url', 'Link']] }],
    ['copyright', 'Copyright line'],
  ],
  auth: [
    ['registerTitle', 'Registration page heading'], ['registerSubtitle', 'Registration page text'], ['registerButton', 'Registration button'],
    ['loginTitle', 'Login page heading'], ['loginSubtitle', 'Login page text'], ['loginButton', 'Login button'],
  ],
  onboarding: [
    ['welcomeTitle', 'Welcome page heading'], ['welcomeSubtitle', 'Welcome page text'],
    ['opportunityTitle', 'Opportunity heading'], ['opportunityHtml', 'Opportunity explanation', 'rich'], ['continueButton', 'Continue button'],
    ['membershipTitle', 'Membership page heading'], ['membershipSubtitle', 'Membership page text'],
    ['programExplanationHtml', 'Four-day program explanation', 'rich'], ['skipButton', 'Skip (Free) button'], ['skipNote', 'Note under skip button'],
    ['programIntroTitle', 'Program introduction heading'],
    ['vipWelcomeTitle', 'VIP welcome heading'], ['vipWelcomeHtml', 'Personal welcome message', 'rich'],
    ['privateSessionsHtml', 'Private sessions explanation', 'rich'], ['demonstrationsHtml', 'Practical demonstrations explanation', 'rich'],
    ['liveSessionsHtml', 'How to access live sessions', 'rich'], ['recordingsHtml', 'How to access recordings', 'rich'],
    ['preparation', 'Preparation instructions', 'list'],
  ],
  dashboard: [
    ['freeWelcome', 'Free dashboard welcome ({{name}} = first name)', 'textarea'],
    ['vipWelcome', 'VIP dashboard welcome', 'textarea'], ['vvipWelcome', 'VVIP dashboard welcome', 'textarea'],
    ['upgradeTitle', 'Upgrade section heading'], ['upgradeText', 'Upgrade section text', 'textarea'], ['communityTitle', 'Community section heading'],
  ],
  highfield: [
    ['url', 'Highfield registration link'], ['label', 'Button label'], ['description', 'Instructions', 'textarea'],
  ],
};

function SpecField({ spec, value, onChange }) {
  const [, label, type = 'text', opts] = spec;
  switch (type) {
    case 'rich': return <RichTextEditor label={label} value={value || ''} onChange={onChange} />;
    case 'textarea': return <Field label={label}><textarea className="input" rows={3} value={value || ''} onChange={(e) => onChange(e.target.value)} /></Field>;
    case 'image': return <MediaField label={label} kind="image" value={value || ''} onChange={onChange} />;
    case 'number': return <Field label={label}><input type="number" className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} /></Field>;
    case 'list': return <StringListEditor label={label} value={value || []} onChange={onChange} />;
    case 'select': return <Field label={label}><select className="input" value={value || ''} onChange={(e) => onChange(e.target.value)}>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>;
    case 'objects': return (
      <ObjectListEditor label={label} value={value || []} onChange={onChange} blank={opts.blank} itemLabel={opts.label}
        render={(item, update) => opts.fields.map((f) => <SpecField key={f[0]} spec={f} value={item[f[0]]} onChange={(v) => update({ [f[0]]: v })} />)} />
    );
    default: return <Field label={label}><input className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value)} /></Field>;
  }
}

// ---------------------------------------------------------------- CMS page

export function Content() {
  const { data, loading, error, reload } = useApi(() => api('/admin/cms/sections'));
  const [active, setActive] = useState('landing');
  const [value, setValue] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(null);
  const [versions, setVersions] = useState(null);
  const toast = useToast();

  const sections = useMemo(() => (data?.items || []).filter((s) => s.mode === 'draft' || s.key === 'highfield'), [data]);
  const section = sections.find((s) => s.key === active);

  useEffect(() => {
    if (section) {
      setValue(structuredClone(section.draft || section.published || {}));
      setDirty(false);
    }
  }, [section]);

  const choose = (key) => {
    if (dirty && !window.confirm('You have unsaved changes. Leave this section without saving?')) return;
    setActive(key);
  };

  const run = async (key, fn, msg) => {
    setBusy(key);
    try {
      const r = await fn();
      if (msg) toast(msg);
      await reload();
      return r;
    } catch (err) {
      toast(err.message, 'error');
      return null;
    } finally {
      setBusy(null);
    }
  };

  const saveDraft = () => run('draft', async () => {
    await api(`/admin/cms/sections/${active}/draft`, { method: 'PUT', body: { value } });
    setDirty(false);
  }, section.mode === 'live' ? 'Saved and live.' : 'Draft saved. Visitors still see the published version.');

  const preview = async () => {
    const win = window.open('about:blank', '_blank');
    if (dirty) {
      const ok = await run('draft', () => api(`/admin/cms/sections/${active}/draft`, { method: 'PUT', body: { value } }));
      if (ok === null) { win?.close(); return; }
      setDirty(false);
    }
    if (win) win.location.href = '/?preview=1';
  };

  const publish = () => run('publish', async () => {
    await api(`/admin/cms/sections/${active}/publish`, { method: 'POST', body: dirty ? { value } : {} });
    setDirty(false);
  }, 'Published. The website now shows these changes.');

  const discard = () => window.confirm('Discard the draft and go back to the published version?')
    && run('discard', () => api(`/admin/cms/sections/${active}/draft`, { method: 'DELETE' }), 'Draft discarded.');
  const unpublish = () => window.confirm('Hide this section from the website?')
    && run('unpublish', () => api(`/admin/cms/sections/${active}/unpublish`, { method: 'POST' }), 'Section hidden from the website.');

  const openVersions = async () => {
    setVersions({ loading: true });
    try {
      setVersions(await api(`/admin/cms/sections/${active}/versions`));
    } catch (err) {
      setVersions({ error: err.message });
    }
  };
  const restore = (v) => run('restore', async () => {
    await api(`/admin/cms/sections/${active}/restore/${v.id}`, { method: 'POST' });
    setVersions(null);
  }, section.mode === 'live' ? 'Earlier version restored.' : 'Earlier version loaded as a draft. Preview it, then publish.');

  if (loading) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;

  return (
    <div>
      <AdminTitle title="Website content" subtitle="Edit every headline, paragraph, button, image and FAQ. Save a draft, preview it, then publish."
        actions={<a href="/?preview=1" target="_blank" rel="noopener noreferrer" className="btn btn-outline"><Eye className="h-4 w-4" /> Preview website</a>} />
      <div className="grid gap-6 lg:grid-cols-[230px_1fr]">
        <nav className="card h-fit p-2" aria-label="Sections">
          {sections.map((s) => (
            <button key={s.key} onClick={() => choose(s.key)}
              className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm ${active === s.key ? 'bg-brand-blue text-white' : 'text-slate-700 hover:bg-slate-50'}`}>
              <span>{s.label}</span>
              {s.draft && <span className={`h-2 w-2 rounded-full ${active === s.key ? 'bg-gold-300' : 'bg-gold-500'}`} title="Unpublished draft" />}
              {!s.is_published && <span className="text-[10px] uppercase opacity-75">hidden</span>}
            </button>
          ))}
        </nav>

        {section && value && (
          <div className="min-w-0">
            <div className="card sticky top-14 z-10 mb-4 flex flex-wrap items-center justify-between gap-3 p-3 lg:top-2">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-semibold text-slate-900">{section.label}</span>
                {section.mode === 'live' ? <StatusPill status="live" />
                  : dirty ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Unsaved changes</span>
                    : section.draft ? <span className="rounded-full bg-gold-100 px-2 py-0.5 text-xs font-semibold text-gold-700">Draft not published</span>
                      : <StatusPill status={section.is_published ? 'published' : 'draft'} />}
                {section.published_at && <span className="text-xs text-slate-500">Published {formatDateTime(section.published_at)}</span>}
              </div>
              <div className="flex flex-wrap gap-2">
                <button className="btn btn-ghost btn-sm" onClick={openVersions}><History className="h-4 w-4" /> History</button>
                {section.mode === 'live' ? (
                  <button className="btn btn-green btn-sm" disabled={busy || !dirty} onClick={saveDraft}>{busy === 'draft' ? <Spinner className="h-4 w-4" /> : <><Save className="h-4 w-4" /> Save</>}</button>
                ) : (
                  <>
                    {section.draft && !dirty && <button className="btn btn-ghost btn-sm" disabled={busy} onClick={discard}><Undo2 className="h-4 w-4" /> Discard draft</button>}
                    <button className="btn btn-outline btn-sm" disabled={busy || !dirty} onClick={saveDraft}>{busy === 'draft' ? <Spinner className="h-4 w-4" /> : <><Save className="h-4 w-4" /> Save draft</>}</button>
                    <button className="btn btn-outline btn-sm" disabled={busy} onClick={preview}><Eye className="h-4 w-4" /> Preview</button>
                    <button className="btn btn-green btn-sm" disabled={busy || (!dirty && !section.draft && section.is_published)} onClick={publish}>{busy === 'publish' ? <Spinner className="h-4 w-4" /> : <><Send className="h-4 w-4" /> Publish</>}</button>
                    {section.unpublishable && section.is_published && <button className="btn btn-ghost btn-sm text-red-600" disabled={busy} onClick={unpublish}>Unpublish</button>}
                  </>
                )}
              </div>
            </div>
            {['onboarding', 'dashboard', 'auth'].includes(active) && (
              <div className="mb-4"><Notice tone="slate">These texts appear on member pages. Preview shows the public website; after publishing, open the member pages to check them.</Notice></div>
            )}
            <div className="card space-y-5 p-5 sm:p-6">
              {(SPECS[active] || []).map((spec) => (
                <SpecField key={spec[0]} spec={spec} value={value[spec[0]]} onChange={(v) => { setValue((cur) => ({ ...cur, [spec[0]]: v })); setDirty(true); }} />
              ))}
            </div>
          </div>
        )}
      </div>

      <Modal open={Boolean(versions)} onClose={() => setVersions(null)} title="Published versions">
        {versions?.loading ? <PageLoader /> : versions?.error ? <ErrorBox error={versions.error} /> : versions?.items?.length === 0 ? <p className="text-sm text-slate-500">No earlier versions yet.</p> : (
          <ul className="divide-y divide-slate-100">
            {versions?.items?.map((v, i) => (
              <li key={v.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                <span><span className="block font-medium">{formatDateTime(v.published_at)} {i === 0 && <span className="text-xs text-brand-green">(current)</span>}</span><span className="text-xs text-slate-500">{v.published_by || 'system'}{v.note ? ` · ${v.note}` : ''}</span></span>
                {i > 0 && <button className="btn btn-outline btn-sm" disabled={busy} onClick={() => restore(v)}><RotateCcw className="h-4 w-4" /> Restore</button>}
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------- Media library

export function MediaLibrary() {
  const [kind, setKind] = useState('');
  const { data, loading, error, reload } = useApi(() => api(`/admin/media${kind ? `?kind=${kind}` : ''}`), [kind]);
  const rules = useApi(() => api('/admin/media/rules'));
  const [open, setOpen] = useState(null);
  const toast = useToast();

  const remove = async (m) => {
    if (!window.confirm(`Delete "${m.title || m.original_filename}" from storage? Pages that use it will show a broken image or video.`)) return;
    try {
      await api(`/admin/media/${m.id}`, { method: 'DELETE' });
      toast('Deleted.');
      setOpen(null);
      reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  const saveMeta = async () => {
    try {
      await api(`/admin/media/${open.id}`, { method: 'PATCH', body: { title: open.title || '', alt_text: open.alt_text || '' } });
      toast('Saved.');
      reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  return (
    <div>
      <AdminTitle title="Media library" subtitle="Images, videos and documents stored in Cloudinary. Only details and links are kept in the database."
        actions={<UploadButton kind="any" label="Upload file" className="btn btn-green" onUploaded={() => reload()} />} />
      {rules.data && !rules.data.configured && <div className="mb-4"><Notice tone="gold">Uploads are switched off until the Cloudinary keys are added to the server. You can still paste links to videos and images.</Notice></div>}
      {rules.data?.configured && (
        <p className="mb-4 text-xs text-slate-500">
          Limits: images {rules.data.rules.image.maxMb} MB ({rules.data.rules.image.formats.join(', ')}) · videos {rules.data.rules.video.maxMb} MB ({rules.data.rules.video.formats.join(', ')}) · documents {rules.data.rules.document.maxMb} MB ({rules.data.rules.document.formats.join(', ')}). Large videos upload in parts with a progress bar.
        </p>
      )}
      <div className="mb-4 flex flex-wrap gap-2">
        {[['', 'All'], ['image', 'Images'], ['video', 'Videos'], ['document', 'Documents']].map(([k, l]) => (
          <button key={k} className={`btn btn-sm ${kind === k ? 'btn-blue' : 'btn-outline'}`} onClick={() => setKind(k)}>{l}</button>
        ))}
      </div>
      {loading ? <PageLoader /> : error ? <ErrorBox error={error} onRetry={reload} /> : data.items.length === 0 ? <EmptyState icon={Upload} title="No files yet" /> : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {data.items.map((m) => (
            <button key={m.id} className="card overflow-hidden text-left transition hover:shadow-md" onClick={() => setOpen({ ...m })}>
              <MediaThumb asset={m} />
              <div className="p-3">
                <p className="truncate text-sm font-medium text-slate-900">{m.title || m.original_filename}</p>
                <p className="text-xs text-slate-500">{m.format?.toUpperCase()} · {bytes(m.bytes)}</p>
              </div>
            </button>
          ))}
        </div>
      )}
      <Modal open={Boolean(open)} onClose={() => setOpen(null)} title={open?.title || 'File'} wide
        footer={open && <><button className="btn btn-danger" onClick={() => remove(open)}><Trash2 className="h-4 w-4" /> Delete</button><button className="btn btn-green" onClick={saveMeta}>Save details</button></>}>
        {open && (
          <div className="space-y-4">
            {open.kind === 'video' ? <VideoPlayer url={open.url} poster={open.thumbnail_url} />
              : open.kind === 'image' ? <img src={open.url} alt={open.alt_text || ''} className="max-h-[50vh] w-full rounded-xl bg-slate-100 object-contain" />
                : <a href={open.url} target="_blank" rel="noopener noreferrer" className="btn btn-outline"><ExternalLink className="h-4 w-4" /> Open document</a>}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Title"><input className="input" value={open.title || ''} onChange={(e) => setOpen({ ...open, title: e.target.value })} /></Field>
              <Field label="Alternative text (describes the image)"><input className="input" value={open.alt_text || ''} onChange={(e) => setOpen({ ...open, alt_text: e.target.value })} /></Field>
            </div>
            <Field label="Link">
              <div className="flex gap-2"><input className="input font-mono text-xs" readOnly value={open.url} /><button type="button" className="btn btn-outline btn-sm" onClick={() => { navigator.clipboard.writeText(open.url); toast('Link copied.'); }}><Copy className="h-4 w-4" /></button></div>
            </Field>
            <p className="text-xs text-slate-500">{open.original_filename} · {bytes(open.bytes)}{open.width ? ` · ${open.width}×${open.height}` : ''}{open.duration_seconds ? ` · ${Math.round(open.duration_seconds / 60)} min` : ''} · uploaded {formatDateTime(open.created_at)}</p>
          </div>
        )}
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------- WhatsApp communities

const COMMUNITIES = [
  ['public', 'Public WhatsApp channel', 'Free, VIP and VVIP members', 'Shown on every member dashboard.'],
  ['vip', 'VIP WhatsApp channel', 'VIP and VVIP members', 'Free members see a locked preview of the benefits.'],
  ['vvip', 'VVIP WhatsApp community', 'Verified VVIP members only', 'Never sent to Free or VIP members.'],
];

export function Community() {
  const { data, loading, error, reload } = useApi(() => api('/admin/cms/sections'));
  const [value, setValue] = useState(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  useEffect(() => {
    if (data) setValue(structuredClone(data.items.find((s) => s.key === 'community')?.published || {}));
  }, [data]);

  if (loading || !value) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;

  const set = (tier, patch) => setValue({ ...value, [tier]: { url: '', active: false, ...value[tier], ...patch } });
  const save = async () => {
    setBusy(true);
    try {
      await api('/admin/cms/sections/community/draft', { method: 'PUT', body: { value } });
      toast('Community links saved. Member dashboards are updated.');
      reload();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <AdminTitle title="WhatsApp communities" subtitle="Links are sent only to members whose verified membership allows them. Changes apply immediately."
        actions={<button className="btn btn-green" disabled={busy} onClick={save}>{busy ? <Spinner className="h-4 w-4" /> : <><Save className="h-4 w-4" /> Save changes</>}</button>} />
      <div className="grid gap-5 lg:grid-cols-3">
        {COMMUNITIES.map(([tier, name, who, note]) => {
          const c = value[tier] || {};
          const live = c.active && c.url;
          return (
            <div key={tier} className={`card p-5 ${tier === 'vvip' ? 'ring-2 ring-gold-300' : ''}`}>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="flex items-center gap-2 font-semibold text-slate-900"><MessageCircle className="h-5 w-5 text-brand-green" /> {name}</h2>
                <StatusPill status={live ? 'active' : c.url ? 'draft' : 'pending'} />
              </div>
              <p className="text-sm text-slate-600"><strong>Access:</strong> {who}</p>
              <p className="mb-4 text-xs text-slate-500">{note}</p>
              <Field label="Link" hint="Must start with https://">
                <input className="input" value={c.url || ''} onChange={(e) => set(tier, { url: e.target.value })} placeholder="https://chat.whatsapp.com/…" />
              </Field>
              <div className="mt-4"><Toggle checked={Boolean(c.active)} onChange={(v) => set(tier, { active: v })} label={c.active ? 'Active' : 'Inactive'} /></div>
              <p className="mt-3 text-xs text-slate-500">{live ? 'Members with access can see and open this link.' : 'Members see "The link will be shared soon".'}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
