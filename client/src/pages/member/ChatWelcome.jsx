import { Sparkles, Mail, FileText, CalendarClock } from 'lucide-react';
import { Button } from './ChatMessages';

export default function ChatWelcome({ agents, plan, prompt, startSetup, setup, children }) {
  return (
    <div className="gc-welcome">
      <span><Sparkles size={27}/></span>
      <small>GHOST OFFERS STUDIO</small>
      <h2>What can I help you with?</h2>
      <p>{!plan ? 'Choose a plan to start your private AI Workspace.'
        : !agents.length ? 'No specialists are available on this plan. Contact support.'
        : 'Tell me about your business and your goals, or start with a task.'}</p>
      {children}
      {plan && !!agents.length && !setup && <>
        <div className="gc-row">
          <Button icon={Mail} label="Draft an email" caption="Draft an email" onClick={() => prompt('Draft an email about ')} />
          <Button icon={FileText} label="Prepare a report" caption="Prepare a report" onClick={() => prompt('Prepare a report about ')} />
          <Button icon={CalendarClock} label="Plan my day" caption="Plan my day" onClick={() => prompt('Use my business priorities to plan my day.')} />
        </div>
        <div className="gc-capabilities">
          <strong>Included in {plan.plan.name}</strong>
          <p>{agents.map(a => a.capabilities?.[0] || (a.specialty !== 'General' && a.specialty) || a.name).join(' · ')}</p>
        </div>
        <button type="button" onClick={startSetup}>Introduce my business</button>
      </>}
    </div>
  );
}
