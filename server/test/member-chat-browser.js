import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

export async function memberChatBrowser(base,member){
  const browser=await chromium.launch({channel:process.env.BRAIN_BROWSER_CHANNEL||'msedge',headless:true});
  try {
    const page=await browser.newPage({serviceWorkers:'block',viewport:{width:1360,height:768}});
    page.setDefaultTimeout(18000);
    const errors=[];
    page.on('pageerror',e=>{errors.push(e.message);console.error('Member page error',e.message)});
    await page.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort());
    await page.addInitScript(token=>{
      localStorage.setItem('gop_token',token);
      const send=window.fetch.bind(window);
      window.fetch=(url,opts)=>{
        const target=new URL(url,location.href);
        return send(target.pathname.startsWith('/api/') ? target.pathname+target.search : url,opts);
      };
    },member.token);
    const go=path=>page.goto(base+'/dashboard/ai/'+path);
    const button=name=>page.getByRole('button',{name,exact:true}).first();
    const usable=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await go('workspace');
    await page.getByRole('heading',{name:'Hello, Abner'}).waitFor();
    await button('Start free trial').waitFor();
    await page.getByLabel('Message',{exact:true}).fill('Hello');
    await button('Send message').click();
    await page.locator('.gc-answer').first().waitFor();
    await page.reload();
    await page.locator('.gc-answer').first().waitFor();
    await go('plans');
    for(const name of ['Narab 1','Narab 2','Narab 3'])await page.getByText(name,{exact:true}).first().waitFor();
    await page.locator('.mp-setup summary').click();
    await button('Claude').click();
    assert.match(await page.locator('.mp-url code').innerText(),/\/api\/mcp\/claude$/);
    for(const width of [1360,820,390]){
      await page.setViewportSize({width,height:820});
      await usable();
    }
    await button('Start free trial').click();
    await page.locator('.gc-trial-status').waitFor();
    await button('Writing assistant').click();
    await button('Plugins').click();
    await page.getByRole('link',{name:/Connect or manage apps/}).waitFor();
    await button('Cancel').click();
    await usable();
    await page.locator('.gc-trial-status a').last().click();
    await page.getByText(/9 of 10 free messages/).waitFor();
    assert.deepEqual(errors,[]);
    console.log('PASS member greeting, free message and history, plans, MCP setup, trial and plugins');
  } finally {await browser.close()}
}
