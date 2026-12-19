import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';

export async function checkChat(base, token, agent) {
  const browser = await chromium.launch({ channel: process.env.BRAIN_BROWSER_CHANNEL || 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 830 }, serviceWorkers: 'block' });
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('response', (r) => {
      if (r.status() >= 400 && r.url().includes('/studio/chat/')) errors.push(r.status() + ' ' + r.url());
    });
    await page.route('**/*', (route) =>
      route
        .request()
        .url()
        .startsWith(base + '/')
        ? route.continue()
        : route.abort(),
    );
    await page.addInitScript((t) => {
      localStorage.setItem('gop_token', t);
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async value => { window.copiedReply = value; } },
      });
      const request = window.fetch.bind(window);
      window.fetch = (url, opts) => {
        const target = new URL(url, location.href);
        return request(target.pathname.startsWith('/api/') ? target.pathname + target.search : url, opts);
      };
    }, token);
    await page.goto(base + '/dashboard');
    const button = (name) => page.getByRole('button', { name, exact: true }).first();
    const panel = page.locator('.gc');
    try {
      await panel.getByRole('heading', {name: 'What can I help you with?'}).waitFor();
      await button('My conversations').click();
      await page.getByLabel('Search conversations').fill('Stream a test report');
      await button('Stream a test report').click();
      await panel.locator('.gc-answer strong').getByText('Quarterly').waitFor();
      await page.reload();
      await panel.locator('.gc-answer strong').getByText('Quarterly').waitFor();
      await button('Copy response').click();
      assert.match(await page.evaluate(() => window.copiedReply), /Quarterly/);
      await button('Edit message').click();
      assert.equal(await page.getByLabel('Message', { exact: true }).inputValue(), 'Stream a test report');
      await button('Cancel edit').click();
      await button('Prepare email').click();
      await page.getByLabel('Recipient').fill('nobody@example.com');
      await button('Review draft').click();
      await button('Approve and send').waitFor();
      assert.equal(await page.getByLabel('Recipient').inputValue(), 'nobody@example.com');
      assert.equal(await page.getByLabel('Recipient').isEditable(), false);
      await button('Cancel').click();
      for (const name of ['Attach documents', 'Business Brain', 'Schedule briefing']) {
        await panel.getByRole('button', { name, exact: true }).click();
        await panel.getByRole('dialog').waitFor();
        await panel.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
      }
      const dialog=panel.getByRole('dialog');
      await button('Review and save memory').click();
      await dialog.getByLabel('Memory name').fill('Workspace preference');
      await dialog.getByLabel('Business information').fill('Use brief summaries.');
      await button('Approve and save').click();
      await dialog.waitFor({state:'hidden'});
      await panel.getByRole('button',{name:'Business Brain',exact:true}).click();
      await dialog.getByText(/Workspace preference · Use brief summaries/).click();
      assert.equal(await dialog.getByLabel('Business information').inputValue(),'Use brief summaries.');
      await button('Cancel').click();
      await button('Rename').click();
      await dialog.getByLabel('Title').fill('Reviewed test');
      await button('Save title').click();
      await panel.locator('.gc-title strong').getByText('Reviewed test').waitFor();
      const regenerated = page.waitForResponse(r => r.url().endsWith('/studio/chat/send'));
      await button('Regenerate').click();
      assert.equal((await regenerated).status(), 202);
      const { runAgentWorkerTick } = await import('../src/services/agent-engine.js');
      await runAgentWorkerTick();
      await panel.locator('.gc-answer strong').getByText('Quarterly').nth(1).waitFor();
      assert.equal(await panel.locator('.gc-user').filter({ hasText: 'Stream a test report' }).count(), 2);
      await button('Intelligence panel').click();
      await panel.getByText('Connected integrations').waitFor();
      for (const width of [390, 820, 1380]) {
        await page.setViewportSize({ width, height: 900 });
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
          'Chat overflow at ' + width,
        );
      }
      await button('New chat').click();
      await panel.getByText('Working with Bob', {exact:true}).waitFor();
      await button('Update business details').click();
      await button('Skip question').waitFor();
      await button('Back to chat').click();
      await button('Attach documents').click();
      const uploaded=page.waitForResponse(r=>r.url().endsWith('/tools/upload_business_document'));
      await dialog.locator('input[type=file]').setInputFiles({name:'chat-sample.txt',mimeType:'text/plain',buffer:Buffer.from('Approved test attachment')});
      assert.ok((await uploaded).ok());
      const {indexDocument}=await import('../src/services/business-brain.js');
      for(let i=0;i<4;i++)await indexDocument();
      await dialog.getByText(/chat-sample.txt · ready/).waitFor();
      await button('Attach selection').click();
      await panel.getByText('chat-sample.txt',{exact:true}).waitFor();
      await button('Draft an email').click();
      await page.getByLabel('Message', { exact: true }).fill('Test interruption');
      await button('Send message').click();
      await button('Stop generation').click();
      await panel.getByText('cancelled', { exact: true }).waitFor();
      assert.deepEqual(errors, []);
      console.log('PASS responsive workspace, Markdown, search, memory, rename, upload, tools, draft review, task submission and stop');
    } catch (e) {
      console.log('Chat test', errors, (await panel.innerText({ timeout: 2000 }).catch(() => '')).slice(-650));
      throw e;
    }
  } finally {
    await browser.close();
  }
}
