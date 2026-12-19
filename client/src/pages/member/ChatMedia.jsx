import { useEffect, useRef, useState } from 'react';
import { AudioLines, CircleStop, ImagePlus, Mic, PlayCircle, Trash2, X } from 'lucide-react';
import { api } from '../../lib/api';
import { fileData } from '../../lib/brain';
import { root, post } from './ChatTools';
import { Button } from './ChatMessages';

function waitFor(el, event) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(false), 10000);
    function finish(ok) {
      clearTimeout(timer);
      el.onerror = el['on' + event] = null;
      if (ok) resolve();
      else reject(Error('Could not decode this video. Try an MP4 or WebM clip.'));
    }
    el['on' + event] = () => finish(true);
    el.onerror = () => finish(false);
  });
}

async function preview(file, url) {
  const video = file.type.startsWith('video');
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (video) {
    const el = document.createElement('video');
    el.muted = true;
    el.preload = 'auto';
    const ready = waitFor(el,'loadeddata');
    el.src = url;
    try {
      await ready;
      if (!Number.isFinite(el.duration) || !el.duration) return;
      canvas.width = 960;
      canvas.height = Math.min(640,Math.max(1,Math.round(320 * el.videoHeight / el.videoWidth)));
      for (const [i, position] of [0.1,0.5,0.9].entries()) {
        const seek = waitFor(el,'seeked');
        el.currentTime = position * el.duration;
        await seek;
        ctx.drawImage(el,320*i,0,320,canvas.height);
      }
    } finally { el.removeAttribute('src'); el.load(); }
  } else {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1,960/Math.max(img.width,img.height));
    canvas.width = Math.max(1,Math.round(img.width*scale));
    canvas.height = Math.max(1,Math.round(img.height*scale));
    ctx.fillStyle='#fff';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(img,0,0,canvas.width,canvas.height);
  }
  for (const quality of [0.82,0.6,0.4]) {
    const data = canvas.toDataURL('image/jpeg',quality).split(',')[1];
    if (data && data.length <= 262144) return data;
  }
}

export function MediaPlayer({ item, url }) {
  if (item.mime.startsWith('image/')) return <img className="gc-preview" src={url} alt={item.name}/>;
  if (item.mime.startsWith('video/')) return <video className="gc-preview" playsInline controls src={url}/>;
  return <audio className="gc-preview" controls src={url}/>;
}

export function SavedMedia({ id }) {
  const [state,set] = useState(null);
  useEffect(() => () => { if (state?.url) URL.revokeObjectURL(state.url); }, [state]);
  async function show() {
    set({loading:true});
    try {
      const item = await api(root+'media/'+id);
      const bytes = Uint8Array.from(atob(item.body), c=>c.charCodeAt(0));
      set({item:{name:item.name,mime:item.mime},url:URL.createObjectURL(new Blob([bytes],{type:item.mime}))});
    } catch (e) { set({error:e.status===404?'Attachment deleted':e.message}); }
  }
  if (state?.url) return <div className="gc-file"><MediaPlayer {...state}/><Button icon={X} label="Close media" onClick={()=>set(null)}/></div>;
  return <button disabled={state?.loading} onClick={show}><PlayCircle size={16}/>{state?.error || (state?.loading ? 'Opening…':'Open media')}</button>;
}

export function ChatMedia({ voice, vision, select, close, write, direct }) {
  const dialog=useRef(), session=useRef(null);
  const [busy,wait]=useState(false), [error,fail]=useState(''), [library,list]=useState([]);
  const [file,pick]=useState(null), [url,setUrl]=useState(''), [recording,record]=useState(false);
  const [seconds,tick]=useState(0), [transcript,edit]=useState('');
  const Speech=window.SpeechRecognition || window.webkitSpeechRecognition;
  const [dictate,enable]=useState(false);
  useEffect(()=>{
    const el=dialog.current;
    el.showModal();
    const controller=new AbortController();
    api(root+'media',{signal:controller.signal}).then(r=>list(r.items)).catch(e=>{if(!controller.signal.aborted)fail(e.message);});
    return ()=>{
      controller.abort();
      const active=session.current;
      session.current=null;
      active?.recognition?.abort();
      active?.stream?.getTracks().forEach(track=>track.stop());
      el.close();
    };
  },[]);
  useEffect(()=>{
    if (!file) { setUrl(''); return; }
    const next=URL.createObjectURL(file);
    setUrl(next);
    return ()=>URL.revokeObjectURL(next);
  },[file]);
  useEffect(()=>{
    if(!recording)return;
    const timer=setInterval(()=>tick(s=>s+1),1000);
    const end=setTimeout(stop,120000);
    return ()=>{clearInterval(timer);clearTimeout(end);};
  },[recording]);
  function stop(){
    const active=session.current;
    if(active?.recorder?.state==='recording')active.recorder.stop();
    active?.recognition?.stop();
    active?.stream?.getTracks().forEach(t=>t.stop());
    record(false);
  }
  async function start(){
    if(!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return fail('Recording is unavailable here. You can upload an audio file instead.');
    const active={};
    session.current=active;
    fail('');wait(true);edit('');tick(0);
    try {
      const stream=await navigator.mediaDevices.getUserMedia({audio:true});
      if(session.current!==active){stream.getTracks().forEach(t=>t.stop());return;}
      active.stream=stream;
      const recorder=active.recorder=new MediaRecorder(stream,{audioBitsPerSecond:64000});
      const parts=[];
      recorder.ondataavailable=e=>{if(e.data.size)parts.push(e.data);};
      recorder.onstop=()=>{
        if(session.current!==active)return;
        stop();
        const type=recorder.mimeType.split(';')[0];
        const ext=type==='audio/mp4'?'m4a':type==='audio/ogg'?'ogg':'webm';
        if(parts.length)pick(new File(parts,'Voice note '+Date.now()+'.'+ext,{type}));
        else fail('No sound recorded. Please try again.');
      };
      recorder.start();
      record(true);
      if(dictate && Speech){
        const recognition=active.recognition=new Speech();
        recognition.lang=navigator.language;
        recognition.continuous=true;
        recognition.onresult=e=>{if(session.current===active)edit(Array.from(e.results,r=>r[0].transcript).join(' ').slice(0,3000));};
        recognition.onerror=()=>{if(session.current===active)fail('Dictation stopped. You can type a description for this recording.');};
        try { recognition.start(); } catch { fail('Dictation unavailable. Type a short transcript.'); }
      }
    } catch { stop(); fail('Could not record. Allow microphone access in your browser or upload an audio file.'); }
    finally {wait(false);}
  }
  function attach(item){
    select(item);
    if(transcript.trim()) write(s=>(s+' '+transcript.trim()).trim().slice(0,direct?3000:12000));
    close();
  }
  async function upload(){
    wait(true);fail('');
    try {
      const data=await fileData(file);
      const frame=!file.type.startsWith('audio/') && vision ? await preview(file,url) : undefined;
      if(vision && !file.type.startsWith('audio/') && !frame) throw Error('Preview unavailable. Try a smaller image or a clip with a known duration.');
      const saved=await post('media',{name:file.name,mime:file.type,data,preview:frame});
      attach(saved);
    } catch(e){fail(e.message);}
    finally {wait(false);}
  }
  async function remove(item){
    if(!confirm('Delete this file from your private library and all chat previews?'))return;
    try {
      await api(root+'media/'+item.id,{method:'DELETE'});
      list(items=>items.filter(i=>i.id!==item.id));
      select(current=>current?.id===item.id?null:current);
    } catch(e){fail(e.message);}
  }
  const audio=file?.type.startsWith('audio/');
  return <dialog className="gc-modal" ref={dialog} aria-label={voice?'Voice note':'Media library'} onCancel={e=>busy?e.preventDefault():close()}>
    <header><h2>{voice?'Voice note':'Photos, videos & audio'}</h2><Button icon={X} label="Close" disabled={busy} onClick={close}/></header>
    <div className="gc-library">
      {!file && voice && <>
        <button className="gc-record" disabled={busy} onClick={recording?stop:start}>
          {recording?<><CircleStop/>Stop recording · {Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</>:<><Mic/>Start recording</>}
        </button>
        {Speech && <label><input type="checkbox" disabled={recording||busy} checked={dictate} onChange={e=>enable(e.target.checked)}/> Transcribe with browser speech recognition</label>}
        <small>Up to 2 minutes. Optional dictation may send audio to your browser’s speech service.</small>
      </>}
      {!file && !recording && <label className="gc-upload"><ImagePlus size={22}/>Choose a file
        <input type="file" disabled={busy} accept="image/png,image/jpeg,image/webp,video/mp4,video/webm,audio/webm,audio/mp4,audio/ogg"
          onChange={e=>{fail('');pick(e.target.files[0] || null);}}/>
        <small>JPG, PNG, WebP, MP4, WebM, M4A or OGG · 5 MiB</small>
      </label>}
      {file && <>
        <strong>{file.name}</strong>
        {url && <MediaPlayer item={{mime:file.type,name:file.name}} url={url}/>}
        {audio && <label>Transcript or description<textarea className="input" placeholder="What should the AI know?" maxLength={3000} value={transcript} onChange={e=>edit(e.target.value)}/></label>}
        <div className="gc-row"><button disabled={busy} onClick={()=>{pick(null);edit('');fail('');}}>Discard</button>
          <button className="gc-record" disabled={busy||!url} onClick={upload}>{busy?'Uploading…':'Upload and attach'}</button></div>
      </>}
      <small>Uploads stay in your private library until deleted. {vision?'When sent, the AI receives a resized image or three video frames.':'This model uses your written description of images and videos.'} Audio requires a transcript or written description.</small>
      {error && <div role="alert">{error}</div>}
      {!voice && !file && library.length>0 && <><strong>Your media</strong>{library.map(item=><div className="gc-row" key={item.id}>
        <button onClick={()=>attach(item)}><AudioLines size={16}/>{item.name}</button><Button icon={Trash2} label={'Delete '+item.name} onClick={()=>remove(item)}/>
      </div>)}</>}
    </div>
  </dialog>;
}
