import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from 'lucide-react';
import { api } from '../../lib/api';
import { ErrorBox, Field, Modal, PageLoader, Spinner, Toggle, useToast } from '../../components/ui';

const TYPES = [
  ['short_text', 'Short text'], ['long_text', 'Long text'], ['single_choice', 'Single choice'], ['multiple_choice', 'Multiple choice'],
  ['yes_no', 'Yes / No'], ['number', 'Number'], ['date', 'Date'], ['file_upload', 'File upload'], ['url', 'Website URL'],
];
const makeQuestion = (n) => ({ field_type: 'short_text', title: `Question ${n}`, description: '', is_required: false, answer_options: [], validation: {}, conditional_visibility: {}, sort_order: n * 10, validationText: '{}', conditionText: '{}' });

export default function AgentQuestionnaireBuilder({ agent, onClose }) {
  const [form, setForm] = useState(null); const [error, setError] = useState(''); const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false); const [preview, setPreview] = useState(false);
  const toast = useToast();
  useEffect(() => {
    let live = true;
    api(`/admin/ghost-ai/agents/${agent.id}/questionnaire`).then((r) => {
      if (!live) return;
      setForm({ questionnaire_id: r.questionnaire?.id, title: r.questionnaire?.title || `${agent.name} setup`, description: r.questionnaire?.description || '', status: r.questionnaire?.status || 'draft',
        questions: r.questions.map((q) => ({ ...q, validationText: JSON.stringify(q.validation || {}, null, 2), conditionText: JSON.stringify(q.conditional_visibility || {}, null, 2) })) });
    }).catch((e) => setError(e.message)).finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [agent]);
  if (loading) return <Modal open onClose={onClose} title={`Questionnaire · ${agent.name}`} wide><PageLoader /></Modal>;
  if (!form) return <Modal open onClose={onClose} title={`Questionnaire · ${agent.name}`} wide><ErrorBox error={error || 'Questionnaire could not be loaded.'} /></Modal>;
  const setQuestion = (index, key, value) => setForm((f) => ({ ...f, questions: f.questions.map((q, i) => i === index ? { ...q, [key]: value } : q) }));
  const move = (index, direction) => setForm((f) => { const questions = [...f.questions]; const next = index + direction; if (next < 0 || next >= questions.length) return f; [questions[index], questions[next]] = [questions[next], questions[index]]; return { ...f, questions: questions.map((q, i) => ({ ...q, sort_order: i * 10 })) }; });
  const save = async (status) => {
    setBusy(true); setError('');
    try {
      const questions = form.questions.map(({ validationText, conditionText, ...q }, i) => ({
        ...q, sort_order: i * 10, answer_options: q.answer_options || [],
        validation: JSON.parse(validationText || '{}'), conditional_visibility: JSON.parse(conditionText || '{}'),
      }));
      const data = await api(`/admin/ghost-ai/agents/${agent.id}/questionnaire`, { method: 'PUT', body: { title: form.title, description: form.description, status, questions } });
      setForm((f) => ({ ...f, questionnaire_id: data.questionnaire.id, status, questions: data.questions.map((q) => ({ ...q, validationText: JSON.stringify(q.validation || {}, null, 2), conditionText: JSON.stringify(q.conditional_visibility || {}, null, 2) })) }));
      toast(status === 'published' ? 'Questionnaire published.' : 'Questionnaire saved.');
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const footer = <><button className="btn btn-outline" onClick={onClose}>Close</button><button className="btn btn-outline" onClick={() => save('draft')} disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : 'Save draft'}</button><button className="btn btn-green" onClick={() => save('published')} disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : 'Publish questionnaire'}</button></>;
  return <Modal open onClose={onClose} title={`Questionnaire · ${agent.name}`} wide footer={footer}>
    <div className="space-y-4">
      {error && <ErrorBox error={error} />}
      <div className="flex justify-end"><button className="btn btn-outline btn-sm" onClick={() => setPreview((v) => !v)}>{preview ? 'Edit questions' : 'Preview questionnaire'}</button></div>
      {!preview ? <>
        <Field label="Questionnaire title"><input className="input" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} /></Field>
        <Field label="Description"><textarea className="input" rows={2} value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} /></Field>
        {form.questions.map((q, i) => <section className="rounded-xl border border-slate-200 p-4" key={q.id || `new-${i}`}>
          <div className="mb-3 flex items-center justify-between"><p className="font-semibold text-slate-800">Question {i + 1}</p><div className="flex gap-1"><button type="button" className="btn btn-ghost btn-sm" disabled={!i} onClick={() => move(i, -1)} aria-label="Move up"><ArrowUp className="h-4 w-4" /></button><button type="button" className="btn btn-ghost btn-sm" disabled={i === form.questions.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><ArrowDown className="h-4 w-4" /></button><button type="button" className="btn btn-ghost btn-sm" onClick={() => setForm((f) => ({ ...f, questions: [...f.questions.slice(0, i + 1), { ...q, id: undefined, title: `${q.title} (copy)` }, ...f.questions.slice(i + 1)] }))} aria-label="Duplicate"><Copy className="h-4 w-4" /></button><button type="button" className="btn btn-ghost btn-sm text-red-600" onClick={() => setForm((f) => ({ ...f, questions: f.questions.filter((_, n) => n !== i) }))} aria-label="Delete"><Trash2 className="h-4 w-4" /></button></div></div>
          <div className="grid gap-3 sm:grid-cols-2"><Field label="Question"><input className="input" value={q.title} onChange={(e) => setQuestion(i, 'title', e.target.value)} /></Field><Field label="Answer type"><select className="input" value={q.field_type} onChange={(e) => setQuestion(i, 'field_type', e.target.value)}>{TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field><div className="sm:col-span-2"><Field label="Help text"><input className="input" value={q.description} onChange={(e) => setQuestion(i, 'description', e.target.value)} /></Field></div>
            {['single_choice', 'multiple_choice'].includes(q.field_type) && <div className="sm:col-span-2"><Field label="Answer options (one per line)"><textarea className="input" rows={3} value={(q.answer_options || []).join('\n')} onChange={(e) => setQuestion(i, 'answer_options', e.target.value.split('\n').map((s) => s.trim()).filter(Boolean))} /></Field></div>}
            <div><Toggle checked={q.is_required} onChange={(v) => setQuestion(i, 'is_required', v)} label="Required question" /></div>
            <Field label="Validation (JSON)"><textarea className="input font-mono text-xs" rows={2} value={q.validationText} onChange={(e) => setQuestion(i, 'validationText', e.target.value)} /></Field>
            <div className="sm:col-span-2"><Field label="Conditional visibility (JSON)" hint="Optional rule object, e.g. {&quot;questionId&quot;:&quot;…&quot;,&quot;equals&quot;:&quot;Yes&quot;}"><textarea className="input font-mono text-xs" rows={2} value={q.conditionText} onChange={(e) => setQuestion(i, 'conditionText', e.target.value)} /></Field></div>
          </div>
        </section>)}
        <button className="btn btn-outline" onClick={() => setForm((f) => ({ ...f, questions: [...f.questions, makeQuestion(f.questions.length + 1)] }))}><Plus className="h-4 w-4" /> Add question</button>
      </> : <div className="rounded-xl bg-slate-50 p-5"><h3 className="font-bold text-slate-900">{form.title}</h3><p className="mt-1 text-sm text-slate-600">{form.description}</p><div className="mt-4 space-y-4">{form.questions.map((q, i) => <div key={q.id || i}><p className="mb-1 text-sm font-medium text-slate-800">{q.title}{q.is_required && <span className="text-red-600"> *</span>}</p>{q.description && <p className="mb-1 text-xs text-slate-500">{q.description}</p>}<input disabled className="input bg-white" placeholder={TYPES.find(([v]) => v === q.field_type)?.[1] || q.field_type} /></div>)}{!form.questions.length && <p className="text-sm text-slate-500">Add questions to preview this form.</p>}</div></div>}
    </div>
  </Modal>;
}
