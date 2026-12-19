import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { ErrorBox, PageLoader } from './ui';
import WorkspaceChat from '../pages/member/WorkspaceChat';

export default function PlainAssistant() {
  const { user } = useAuth();
  const [data, set] = useState(null);
  const [error, fail] = useState('');
  async function load() {
    try {
      set({ ...await api('/admin/studio/assistant'), direct: true });
      fail('');
    } catch (e) { fail(e.message); }
  }
  useEffect(() => { load(); }, [user.id]);
  if (!data) return error ? <ErrorBox error={error} onRetry={load}/> : <PageLoader/>;
  return <WorkspaceChat key={user.id} data={data} load={load}/>;
}
