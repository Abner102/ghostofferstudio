import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

export async function adminChatBrowser(base, admin) {
  const browser = await chromium.launch({channel: process.env.BRAIN_BROWSER_CHANNEL || 'msedge', headless:true,
    args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
  try {
    const page = await browser.newPage({serviceWorkers:'block', viewport:{width:1360,height:768}});
    const errors = [];
    page.on('pageerror',e=>{errors.push(e.message); console.error('Admin chat render error', e.message);});
    page.on('response', r=>{ if(r.status()>=400) console.error('Admin chat request failed', r.status(), new URL(r.url()).pathname); });
    await page.route('**/*',r=>r.request().url().startsWith(base+'/') ? r.continue() : r.abort());
    await page.addInitScript(t=>{
      localStorage.setItem('gop_token',t);
      const send = window.fetch.bind(window);
      window.fetch=(url,opts)=>{
        const target=new URL(url,location.href);
        return send(target.pathname.startsWith('/api/') ? target.pathname+target.search : url,opts);
      };
    },admin.token);
    page.setDefaultTimeout(15000);
    const button = name=>page.getByRole('button',{name,exact:true}).first();
    const message = page.getByLabel('Message',{exact:true});
    await page.goto(base+'/admin/ghost-ai');
    assert.match(await page.locator('.gc-welcome h1').innerText(),/Hello, /);
    await page.getByLabel('Search conversations').waitFor();
    await button('My business').click();
    assert.match(await message.inputValue(),/my business/);
    await button('Plugins').click();
    await page.getByRole('link',{name:'Open Agent work'}).waitFor();
    await button('Cancel').click();
    await button('Voice note').click();
    await button('Start recording').click();
    const stop=page.getByRole('button',{name:/Stop recording/});
    await stop.waitFor();
    await page.waitForTimeout(1200);
    await stop.click();
    await page.locator('dialog audio').waitFor();
    await page.getByLabel('Transcript or description').fill('A voice note about my business.');
    await button('Upload and attach').click();
    await page.locator('dialog').waitFor({state:'hidden'});
    assert.match(await message.inputValue(),/voice note/);
    await button('Send message').click();
    await button('Open media').click();
    await page.locator('article audio').waitFor();
    await page.reload();
    await page.locator('.gc-answer').first().waitFor();
    await button('New chat').click();
    await button('Photos, videos and audio').click();
    const input=page.locator('dialog input[type=file]');
    await input.setInputFiles({name:'logo.png',mimeType:'image/png',
      buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')});
    await page.locator('dialog img').waitFor();
    await button('Upload and attach').click();
    await page.locator('dialog').waitFor({state:'hidden'});
    await page.locator('.gc-compose').getByText('logo.png',{exact:true}).waitFor();
    await message.fill('Review this logo');
    await button('Send message').click();
    await button('Open media').click();
    await page.locator('article img').waitFor();
    await button('New chat').click();
    await button('Photos, videos and audio').click();
    const video=await page.evaluate(async()=>{
      const canvas=document.createElement('canvas'),stream=canvas.captureStream(10);
      const recorder=new MediaRecorder(stream,{mimeType:'video/webm'});
      const done=new Promise(resolve=>recorder.ondataavailable=async e=>resolve(Array.from(new Uint8Array(await e.data.arrayBuffer()))));
      recorder.start();
      canvas.getContext('2d').fillRect(30,30,90,90);
      await new Promise(resolve=>setTimeout(resolve,500));
      recorder.stop();
      stream.getTracks().forEach(t=>t.stop());
      return done;
    });
    await input.setInputFiles({name:'clip.webm',mimeType:'video/webm',buffer:Buffer.from(video)});
    await page.locator('dialog video').waitFor();
    await button('Upload and attach').click();
    await page.locator('dialog').waitFor({state:'hidden'});
    await page.locator('.gc-compose').getByText('clip.webm',{exact:true}).waitFor();
    await button('New chat').click();
    for(const width of [1360,820,390]){
      await page.setViewportSize({width,height:820});
      await page.waitForTimeout(200);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    }
    assert.deepEqual(errors,[]);
    console.log('PASS direct admin greeting, business prompt, plugins, microphone fixture, private audio replay, image and video uploads, history and reload');
  } finally { await browser.close(); }
}
