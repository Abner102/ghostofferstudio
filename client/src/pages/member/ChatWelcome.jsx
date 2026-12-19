import { Mail, ChartNoAxesCombined, CalendarDays, Store, ArrowUpRight } from 'lucide-react';

function StudioMark() {
  return <svg className="gc-mark" viewBox="0 0 108 108" aria-hidden="true">
    <defs>
      <linearGradient id="ribbon" x1="0" x2="1" y1="0" y2="1">
        <stop stopColor="#50dabc"/><stop offset=".45" stopColor="#059677"/><stop offset="1" stopColor="#123e52"/>
      </linearGradient>
    </defs>
    {Array.from({length:24},(_,i)=><ellipse key={i} cx="54" cy="54" rx="45" ry="24"
      transform={'rotate('+(i*7.5)+' 54 54)'} stroke="url(#ribbon)" strokeWidth="1.6" fill="none"/>)}
    <path fill="#078568" d="M54 38Q55 53 70 54Q55 55 54 70Q53 55 38 54Q53 53 54 38Z"/>
  </svg>;
}

const suggestions = [
  [Store,'My business','Summarize what you know about my business, our audience and goals. Ask me about any missing details.'],
  [Mail,'Draft an email','Help me write a professional email about '],
  [ChartNoAxesCombined,'Prepare a report','Prepare a clear business report about '],
  [CalendarDays,'Plan my day','Use my business priorities to plan my day.'],
];

export default function ChatWelcome({ agents, plan, prompt, startSetup, setup, children, user, business, direct }) {
  const first = user?.fullName?.trim().split(/\s+/)[0];
  const available=direct || !!agents.length;
  return (
    <div className="gc-welcome">
      <StudioMark/>
      <h1>Hello{first && <>, <em>{first}</em></>}</h1>
      <h2>What can I help you with?</h2>
      {!available && <p>{!plan ? 'Choose a plan to start your private AI Workspace.' :
        user?.role==='super_admin' ? 'Publish a specialist in Agent setup to start agent work.' : 'No specialists are available on this plan. Contact support.'}</p>}
      {children}
      {available && !setup && <>
        <div className="gc-suggestions">
          {suggestions.map(([Icon,label,value])=><button key={label} aria-label={label} onClick={()=>prompt(value)}>
            <Icon size={20}/><span>{label}</span><ArrowUpRight size={14}/>
          </button>)}
        </div>
        <div className="gc-business">
          {business && <span>Working with <strong>{business}</strong></span>}
          <button onClick={startSetup}>{business?'Update business details':'Introduce my business'}</button>
          <button onClick={()=>prompt('What is Ghost Offers Studio and what can I use it for?')}>About Ghost Offers Studio</button>
        </div>
        {!direct && <details className="gc-capabilities"><summary>Included in {plan.plan.name}</summary>
          {agents.map(a => a.capabilities?.[0] || (a.specialty !== 'General' && a.specialty) || a.name).join(' · ')}
        </details>}
      </>}
    </div>
  );
}
