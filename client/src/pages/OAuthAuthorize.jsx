import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { ErrorBox, Logo, Spinner } from '../components/ui';

export default function OAuthAuthorize() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!user) return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  const resource = params.get('resource') || '';
  const provider = resource.endsWith('/claude') ? 'Claude' : resource.endsWith('/mcp') || resource.endsWith('/openai') ? 'ChatGPT' : 'AI client';
  const clientName = params.get('client_name') || 'the selected AI client';
  const approve = async (approved) => {
    setBusy(true); setError('');
    try {
      const r = await api('/oauth/authorize', { method: 'POST', body: {
        client_id: params.get('client_id'), redirect_uri: params.get('redirect_uri'), resource: params.get('resource'),
        code_challenge: params.get('code_challenge'), code_challenge_method: params.get('code_challenge_method'),
        state: params.get('state') || '', approved,
      } });
      window.location.assign(r.redirect);
    } catch (e) { setError(e.message); setBusy(false); }
  };
  return <main className="flex min-h-screen items-center justify-center bg-slate-50 p-4"><section className="card w-full max-w-lg p-7">
    <Logo /><h1 className="mt-7 text-2xl font-bold text-slate-900">Connect {provider}</h1>
    <p className="mt-3 text-sm leading-6 text-slate-600">{provider === 'ChatGPT' ? 'ChatGPT custom MCP connections require an eligible OpenAI workspace plan. Check your plan before continuing.' : 'Claude remote MCP connector availability depends on your Claude plan.'} <strong>{clientName}</strong> will be able to view your Ghost Offers Studio agent listings, subscription status and usage, and run agents you have subscribed to.</p>
    <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">Signed in as <strong>{user.email}</strong>. You can revoke this connection from your account or Ghost Offers Studio settings.</p>
    <ErrorBox error={error} />
    <div className="mt-6 flex gap-3"><button className="btn btn-green flex-1" disabled={busy} onClick={() => approve(true)}>{busy ? <Spinner className="h-4 w-4" /> : 'Allow connection'}</button><button className="btn btn-outline" disabled={busy} onClick={() => approve(false)}>Cancel</button></div>
    <button className="mt-4 text-sm text-slate-500 underline" onClick={() => navigate('/dashboard/agents')}>Return to the AI marketplace</button>
  </section></main>;
}
