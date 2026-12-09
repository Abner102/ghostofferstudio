import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, MailX } from 'lucide-react';
import { api } from '../lib/api';
import { ErrorBox, Logo, Spinner } from '../components/ui';

/** Opened from the link at the bottom of campaign emails. Asks before unsubscribing. */
export default function Unsubscribe() {
  const [params] = useSearchParams();
  const e = params.get('e') || '';
  const t = params.get('t') || '';
  const [state, setState] = useState({ busy: false, done: null, error: null });

  const confirm = async () => {
    setState({ busy: true, done: null, error: null });
    try {
      const r = await api(`/public/unsubscribe?e=${encodeURIComponent(e)}&t=${encodeURIComponent(t)}`, { method: 'POST' });
      setState({ busy: false, done: r.email, error: null });
    } catch (error) {
      setState({ busy: false, done: null, error });
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
      <div className="card w-full max-w-md p-8 text-center">
        <div className="mb-6 flex justify-center"><Logo /></div>
        {state.done ? (
          <>
            <CheckCircle2 className="mx-auto mb-3 h-12 w-12 text-green-600" />
            <h1 className="text-xl font-bold text-slate-900">You are unsubscribed</h1>
            <p className="mt-2 text-sm text-slate-600">{state.done} will no longer receive marketing emails from Ghost Offers Partner. You will still get emails about your account and payments.</p>
          </>
        ) : (
          <>
            <MailX className="mx-auto mb-3 h-12 w-12 text-slate-400" />
            <h1 className="text-xl font-bold text-slate-900">Unsubscribe from marketing emails?</h1>
            <p className="mt-2 text-sm text-slate-600">You will stop receiving announcements and offers by email. Emails about your account and payments will still be sent.</p>
            {state.error && <div className="mt-4 text-left"><ErrorBox error={state.error} /></div>}
            {e && t ? (
              <button className="btn btn-green mt-6 w-full" onClick={confirm} disabled={state.busy}>{state.busy ? <Spinner className="h-4 w-4" /> : null} Unsubscribe</button>
            ) : (
              <p className="mt-4 text-sm text-red-600">This link is incomplete. Please use the link from your email.</p>
            )}
          </>
        )}
        <Link to="/" className="mt-6 inline-block text-sm text-brand-blue underline">Go to the website</Link>
      </div>
    </div>
  );
}
