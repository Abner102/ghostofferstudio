import { useEffect, useRef, useState } from 'react';
import { ArrowUp, AudioLines, Brain, CalendarClock, Mic, Paperclip, Images, X } from 'lucide-react';
import { Button } from './ChatMessages';

const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
export default function ChatComposer({
  input, task, write, docs, attach, plugin, connect, agent, agents, direct, media, selectMedia, plan,
  send, busy, doing, edit, fail, rules, setup, endSetup, skip, editing, cancelEdit,
}) {
  const [listening, listen] = useState(false);
  const mic = useRef();
  useEffect(() => () => mic.current?.abort(), []);
  function dictate() {
    if (listening) {
      mic.current?.stop();
      return;
    }
    const rec = new Speech();
    mic.current = rec;
    rec.lang = navigator.language;
    rec.onresult = (e) => write((value) => (value + ' ' + e.results[0][0].transcript).trim().slice(0, setup ? 2000 : direct ? 3000 : 12000));
    rec.onerror = (e) => {
      if (e.error !== 'aborted') fail('Voice input unavailable. Check microphone access.');
    };
    rec.onend = () => listen(false);
    try {
      rec.start();
      listen(true);
    } catch {
      fail('Could not start voice input.');
    }
  }
  const limit = plan?.plan.options?.attachments ?? 3;
  const files = docs.length + Number(!!media);
  return (
    <div className="gc-compose">
      {setup && <div className="gc-row">
        <strong>{setup.question}</strong>
        <button disabled={busy} onClick={skip}>Skip question</button>
        <button disabled={busy} onClick={endSetup}>Back to chat</button>
      </div>}
      {editing && <div className="gc-row">
        <small>Editing a copy. Your original message stays in this conversation.</small>
        <Button icon={X} label="Cancel edit" onClick={cancelEdit}/>
      </div>}
      <div className="gc-row">
        {media && <button disabled={busy} onClick={()=>selectMedia(null)}>{media.name}<X size={14}/></button>}
        {docs.map(d => <button key={d.id} disabled={busy} onClick={() => attach(docs.filter(x => x.id !== d.id))}>
          {d.name}<X size={14}/>
        </button>)}
        {plugin && <button disabled={busy} onClick={() => connect(null)}>{plugin.operation}<X size={14}/></button>}
      </div>
      <textarea aria-label="Message" ref={input} rows={2} value={task}
        maxLength={setup ? 2000 : direct ? 3000 : 12000} placeholder={setup ? 'Your answer…' : 'Ask a question or describe a task…'}
        disabled={busy} onChange={e => write(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing &&
              !listening && window.matchMedia('(pointer:fine)').matches) {
            e.preventDefault();
            send();
          }
        }}
      />
      <div className="gc-row gc-bar">
        {!setup && <>
          {limit>0 && (direct || agents.some(a => a.share_brain)) &&
            <Button icon={Paperclip} label="Attach documents" caption={<span>Files</span>} disabled={busy||files>=limit} onClick={() => edit('documents')} />}
          {limit>0 && <Button icon={Images} label="Photos, videos and audio" caption={<span>Media</span>} disabled={busy||files>=limit}
            onClick={()=>edit('media')}/>}
          {agent?.share_brain && <Button icon={Brain} label="Business Brain" onClick={() => edit('memory')} />}
          {agent && rules.automations &&
            <Button icon={CalendarClock} label="Schedule briefing" onClick={() => edit('schedule')} />}
        </>}
        {Speech && <Button icon={listening ? AudioLines : Mic} label={listening ? 'Stop voice input' : 'Voice input'}
          aria-pressed={listening} disabled={busy} onClick={dictate} />}
        <Button className="gc-send" icon={ArrowUp} label={setup ? 'Save answer' : 'Send message'}
          disabled={doing || !task.trim() || listening} onClick={() => send()} />
      </div>
    </div>
  );
}
