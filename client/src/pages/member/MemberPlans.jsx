import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Bot, Check, Clock3, Copy, Cpu, FileText, MessagesSquare, Puzzle, Sparkles, Zap } from 'lucide-react';
import './member-plans.css';

const root='/dashboard/ai/';
const tierOrder=['basic','pro','premium'];
const rank=p=>tierOrder.includes(p.code)?tierOrder.indexOf(p.code):3;
const number=n=>Number(n).toLocaleString();
const cost=(amount,currency='NGN')=>new Intl.NumberFormat(undefined,{style:'currency',currency,minimumFractionDigits:0}).format(amount/100);
function Benefit({icon:Icon=Check,children}){
  return <li><Icon size={16} aria-hidden="true"/><span>{children}</span></li>;
}

export function TrialInvite({offer,start,busy}){
  return <div className="mp-invite">
    <div><strong>Try {offer.agents.length} {offer.agents.length===1?'agent':'agents'} free for {offer.trial_days} days</strong>
      <p>{offer.agents.map(a=>a.name).join(' · ')}</p>
      <p>{offer.trial_tasks} tasks in total · {offer.trial_plugins} connected accounts · No card or automatic renewal</p>
    </div>
    <button className="mp-action" disabled={busy} onClick={start}>Start free trial <ArrowRight size={16}/></button>
  </div>;
}

function Setup({data,active}){
  const [client,setClient]=useState('ChatGPT');
  const [result,setResult]=useState('');
  const path={ChatGPT:'/mcp',Claude:'/api/mcp/claude',Other:'/api/mcp/client'}[client];
  const url=data.endpoint?.replace(/\/$/,'')+path;
  return <details className="mp-setup" id="mcp-install">
    <summary>How to connect ChatGPT, Claude or another app</summary>
    <div className="mp-tabs">{['ChatGPT','Claude','Other'].map(name=>
      <button key={name} aria-pressed={name===client} onClick={()=>{setClient(name);setResult('')}}>{name}</button>)}</div>
    <ol>
      <li>{active?'Your account has MCP access.':'You’ll need an active MCP plan or a Workspace plan that includes MCP.'}</li>
      <li className="whitespace-pre-line">{data.offer.instructions[client]}</li>
      <li>Paste this address. Sign in to Ghost Offers Studio and review access before approving.</li>
    </ol>
    {data.endpoint && <div className="mp-url"><code>{url}</code><button onClick={async()=>{
      try{await navigator.clipboard.writeText(url);setResult('Copied')}catch{setResult('Select the address to copy it manually')}
    }}><Copy size={15}/>{result||'Copy address'}</button></div>}
    <Link to={root+'connections'}>Manage connections and permissions →</Link>
  </details>;
}

function PlanCard({p,data,annual,act,busy,active}){
  const remote=p.kind==='mcp', topup=p.kind==='topup';
  const current=active?.admin_access ? null : active;
  const switching=current && current.plan.code!==p.code;
  const down=switching && !current.plan.trial && p.agent_limit<current.plan.agent_limit;
  const free=p.kind==='workspace' && data.paymentRequired===false;
  const included=p.agents.slice(0,p.agent_limit);
  const year=annual&&!topup;
  const closed=p.enabled===false;
  const price=closed?'Coming soon':free?'Free access':cost(year?p.annual_total:p.total,p.options.currency);
  const pending=!remote&&!topup&&!included.length;
  const purchase={code:p.code,period:year?'annual':'monthly'};
  const action=topup?'Buy tokens':pending?'Team in preparation':free?'Activate free access':down?'Schedule downgrade':switching?'Switch plan':current?'Renew':'Subscribe';
  function buy(){
    if(switching && !confirm(free?'Switch plans for the rest of this free term? Usage carries over and credits will be adjusted.':down?
      'Schedule a downgrade at renewal? Your previous agents have '+(current.plan.options?.grace??7)+' grace days.':'Replace this service immediately?'))return;
    act('checkout',purchase);
  }
  return <article className={'mp-card '+(p.code==='pro'?'mp-pro':'')}>
    <div className="mp-name"><h3>{p.name}</h3>{p.code==='pro'&&<Sparkles size={19}/>}</div>
    <h4>{remote?'External apps':topup?number(p.tokens)+' tokens':p.intelligence}</h4>
    <p>{p.capabilities || p.options.features || (remote?'Work with your agents inside another AI app.':topup?'Add credits to your account.':'Work with a team of AI agents.')}</p>
    <div className="mp-cost">{price}{!closed&&!topup&&!free&&<small> / {year?'year':p.days+' days'}</small>}</div>
    {closed?<div className="mp-closed"><Clock3 size={15}/>Sales closed</div>:
      <button className="mp-action" disabled={busy || pending || (topup&&!data.passes.some(a=>a.active && a.kind==='workspace'))} onClick={buy}>{action}</button>}
    {!topup && <ul>
      <Benefit icon={Bot}>{remote||closed?'Up to '+p.agent_limit:included.length} {(!remote&&!closed?included.length:p.agent_limit)===1?'agent':'agents'}</Benefit>
      <Benefit icon={Zap}>{number(p.execution_limit)} tasks per {year?'year':p.days+' days'}</Benefit>
      <Benefit icon={Puzzle}>{p.plugin_limit} connected accounts</Benefit>
      {remote?<Benefit icon={MessagesSquare}>{number(p.request_limit)} requests per {year?'year':p.days+' days'}</Benefit>:<>
        {p.capabilities && p.options.features && <Benefit>{p.options.features}</Benefit>}
        {!closed && <Benefit icon={Cpu}>{number(p.tokens)} tokens</Benefit>}
        {p.options.storage!=null && <Benefit icon={FileText}>{p.options.storage} MB file storage</Benefit>}
        {p.options.include_mcp && <Benefit>MCP access included</Benefit>}
        {p.options.support && <Benefit>{p.options.support} support</Benefit>}
      </>}
    </ul>}
    {!remote && included.map(id=>{
      const a=data.listings.find(a=>a.id===id);
      return a && <details key={id}><summary>{a.name}</summary>{a.description}</details>;
    })}
    {!closed && !pending && !current && !remote && !topup && !data.superAdmin && !data.offer.tried && p.options.trial>0 && data.offer.trial_days>0 &&
      <button className="mp-link" disabled={busy} onClick={()=>act('checkout',{...purchase,trial:true})}>Try for {Math.min(p.options.trial,data.offer.trial_days)} days</button>}
  </article>;
}

export default function MemberPlans({data,act,busy}){
  const [annual,cycle]=useState(false);
  const {offer}=data;
  const workspace=data.passes.find(p=>p.active && p.kind==='workspace');
  const remote=data.passes.find(p=>p.active && p.kind==='mcp') || (workspace?.plan.options?.include_mcp && workspace);
  const trial=workspace?.plan.trial;
  const catalog=[...data.plans,...(data.previews||[])].sort((a,b)=>rank(a)-rank(b));
  const cards=kind=>catalog.filter(p=>p.kind===kind && (!annual||kind==='topup'||p.annual_total||p.enabled===false))
    .map(p=><PlanCard key={p.code} active={kind==='workspace'?workspace:kind==='mcp'?remote:null} {...{p,data,annual,act,busy}}/>);
  const hasAnnual=data.plans.some(p=>p.annual_total);
  const invite=!data.superAdmin && offer.eligible;
  return <section className="mp">
    <header>
      <h1>Plans &amp; usage</h1>
      <p>{data.superAdmin?'Workspace and connected app plans. Manage sales in Subscription Management.':'Chat for free every day. Add agents when you need help with a task.'}</p>
      <nav><a href="#workspace-plans">Workspace</a><a href="#mcp-plans">Connect apps · MCP</a></nav>
    </header>
    <section id="workspace-plans" aria-label="Workspace plans">
      {hasAnnual && <div className="mp-tabs"><button aria-pressed={!annual} onClick={()=>cycle(false)}>Standard</button><button aria-pressed={annual} onClick={()=>cycle(true)}>Annual</button></div>}
      <div className="mp-grid">
        {!data.superAdmin && <article className="mp-card mp-free">
          <div className="mp-name"><h3>Free</h3>{(!workspace||trial)&&<span>Current plan</span>}</div>
          <h4>{offer.labels.basic}</h4><p>Ask questions, brainstorm and write with your own business details.</p>
          <div className="mp-cost">₦0<small> / month</small></div>
          <Link className="mp-action" to={root+'workspace?free=1'}>Open free chat <ArrowRight size={16}/></Link>
          <ul>
            <Benefit icon={MessagesSquare}>{offer.daily_messages} messages per day</Benefit>
            <Benefit icon={FileText}>Files, photos and voice notes</Benefit>
            <Benefit icon={Clock3}>Private chat history</Benefit>
            {invite && <Benefit icon={Bot}><a className="mp-link" href="#agent-trial">{offer.trial_days}-day agent trial →</a></Benefit>}
          </ul>
          <div className="mp-progress"><progress value={offer.remaining} max={offer.daily_messages}/>{offer.remaining} left today · Resets at 00:00 UTC</div>
        </article>}
        {cards('workspace')}
      </div>
      {invite && <div id="agent-trial" className="scroll-mt-24"><TrialInvite {...{offer,busy}} start={()=>act('trial',{})}/></div>}
      {trial && <div className="mp-invite"><div><strong>Agent trial · {Math.max(0,workspace.plan.execution_limit-workspace.executions)} tasks left</strong>
        <p>Ends {new Date(workspace.ends).toLocaleString()} · No automatic renewal</p></div>
        <Link className="mp-action" to={root+'workspace'}>Open agents <ArrowRight size={16}/></Link></div>}
      <div className="mp-links"><Link to={root+'plugins'}><Puzzle size={16}/> Manage plugins</Link>
        {offer.tried&&!workspace&&<Link to={root+'workspace?work=1'}>Agent history →</Link>}
        {workspace && !trial && <span>{number(data.balance)} tokens available</span>}</div>
    </section>
    <section id="mcp-plans">
      <h2>Connect to ChatGPT or Claude <small>MCP</small></h2>
      <p>{offer.mcp_help}</p>
      {remote && <p>Included with {remote.plan.name} · {number(remote.requests)} requests used</p>}
      <div className="mp-grid mp-remote">{cards('mcp')}</div>
      <Setup data={data} active={remote}/>
    </section>
    {cards('topup').length>0 && <section><h2>Token top-ups</h2><div className="mp-grid">{cards('topup')}</div></section>}
  </section>;
}
