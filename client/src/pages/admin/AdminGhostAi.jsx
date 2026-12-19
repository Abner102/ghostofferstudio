import PlainAssistant from '../../components/PlainAssistant';
import { lazy } from 'react';
import { useSearchParams } from 'react-router-dom';

const AgentRepository = lazy(() => import('./AgentRepository'));

export default function AdminGhostAi() {
  const [params] = useSearchParams();
  if (params.has('view')) return <AgentRepository />;
  return <PlainAssistant compact />;
}
