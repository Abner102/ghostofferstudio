import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';

export async function checkBrowser(base, admin, member, email, staff) {
  const browser = await chromium.launch({ channel: process.env.BRAIN_BROWSER_CHANNEL || 'msedge', headless: true });
  const native = globalThis.fetch;
  globalThis.fetch = (url, ...args) =>
    String(url).startsWith('https://i.ytimg.com/')
      ? new Response(new Uint8Array([255, 216, 255, 217]), { headers: { 'content-type': 'image/jpeg' } })
      : String(url).startsWith('https://www.youtube.com/oembed?')
        ? Response.json({ title: 'Countdown test' })
        : native(url, ...args);
  try {
    for (const [token, path, width] of staff
      ? [[staff, '/operations', 390]]
      : [
          [admin, '/admin/ghost-ai?view=brain', 1280],
          [member, '/dashboard/live', 820],
          [member, '/dashboard/ai/brain', 390],
        ]) {
      const page = await browser.newPage({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.stack || e.message));
      await page.route('**/*', (route) =>
        route
          .request()
          .url()
          .startsWith(base + '/')
          ? route.continue()
          : route.abort(),
      );
      await page.route('https://www.youtube.com/iframe_api', (route) =>
        route.fulfill({
          contentType: 'application/javascript',
          body: `window.YT={
          ready:fn=>fn(),
          Player:class {
            constructor(frame,{events}){
              this.state=1;
              this.video={video_id:'abcdef12345'};
              window.samplePlayer=(video,state)=>{
                this.video=video; this.state=state; events.onStateChange({data:state});
              };
              queueMicrotask(events.onReady);
            }
            getPlayerState(){return this.state}
            getVideoData(){return this.video}
            destroy(){window.samplePlayer=null}
          }
        }`,
        }),
      );
      await page.addInitScript((t) => {
        if (window !== window.top) return;
        localStorage.setItem('gop_token', t);
        // Direct builds with VITE_API_URL set at the same isolated test server.
        const send = window.fetch.bind(window);
        window.fetch = (url, options) => {
          if (typeof url === 'string' && /^https?:/.test(url)) {
            const target = new URL(url);
            if (target.pathname.startsWith('/api/')) url = target.pathname + target.search;
          }
          return send(url, options);
        };
      }, token);
      await page.goto(base + path, { waitUntil: 'domcontentloaded' });
      page.setDefaultTimeout(10000);
      try {
        if (staff) {
          await page.getByText('My activity', { exact: true }).waitFor();
          assert.equal(await page.locator('nav button').count(), 3);
          await page.getByRole('button', { name: /support · reply/i }).click();
          await page.getByText('We can help.', { exact: true }).waitFor();
          assert.equal(await page.getByText(/admin permissions|refund|agent repository/i).count(), 0);
        } else if (token === admin) {
          await page.getByText('Advanced setup review, batch import, versions, and agent operations').click();
          const versions = page.getByLabel('Agent version history');
          const sales = await versions.locator('option').filter({ hasText: /^Sales / }).first().getAttribute('value');
          await versions.selectOption(sales);
          await page.getByText('sales', { exact: false }).first().waitFor({ state: 'attached' });
          await page.getByText('instructions.md', { exact: true }).click();
          const editor = page.locator('label').filter({ hasText: 'instructions.md' }).locator('textarea');
          await editor.waitFor();
          assert.match(await editor.inputValue(), /PRIVATE_SENTINEL/);
          await page.getByText('Runtime & connections').waitFor();
          await page.goto(base + '/admin/studio');
          assert.equal(await page.getByLabel('Basic model name').inputValue(),'Narab 1');
          assert.equal(await page.getByLabel('Free messages per day').inputValue(),'10');
          assert.match(await page.getByLabel('Claude setup').inputValue(),/Connectors/);
          await page.getByRole('button', { name: 'Save plan', exact: true }).waitFor();
          await page.getByLabel('Choose record').selectOption('basic');
          assert.equal(await page.getByLabel('Maximum active agents before paid add-ons').inputValue(), '2');
          await page.getByRole('button', { name: 'Subscription Analytics', exact: true }).click();
          await page.getByText('Subscriptions by package', { exact: true }).waitFor();
          await page.goto(base + '/admin/team?view=create');
          await page.getByRole('button', { name: 'Create and invite', exact: true }).waitFor();
          await page.getByRole('button', { name: 'Admin Activity Logs', exact: true }).click();
          await page.getByText('team.accepted', { exact: true }).first().waitFor();
          await page.goto(base + '/admin/youtube-live');
          await page.getByRole('button', { name: 'Schedule video' }).click();
          await page.setViewportSize({ width: 390, height: 840 });
          assert.ok(
            await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
            'Mobile schedule form overflows',
          );
          await page.setViewportSize({ width, height: 900 });
          assert.equal(await page.getByLabel('Video title').inputValue(), '');
          assert.equal(await page.getByText(/API key/i).count(), 0);
          await page.getByLabel('YouTube Live URL').fill('https://www.youtube.com/live/abcdef12345');
          await page.getByLabel('Audience').selectOption('selected');
          await page.getByLabel(/Member emails/).fill(email);
          await page.getByLabel('Time zone').selectOption('UTC');
          const wall = (seconds) => new Date(Date.now() + seconds * 1000).toISOString().slice(0, 19);
          await page.getByLabel('Start date and time').fill(wall(12));
          await page.getByLabel('End date and time').fill(wall(22));
          await page.getByRole('button', { name: 'Save schedule' }).click();
          await page.getByRole('heading', { name: 'Countdown test' }).waitFor();
        } else if (path === '/dashboard/live') {
          const live = page.locator('section[aria-label="YouTube Live"]');
          await live.getByText('Upcoming YouTube Live').waitFor();
          await live.getByText('Seconds').waitFor();
          await page.setViewportSize({ width: 390, height: 840 });
          assert.ok(
            await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
            'Mobile countdown overflows',
          );
          await page.setViewportSize({ width, height: 900 });
          await page.reload({ waitUntil: 'domcontentloaded' });
          await live.getByText('Seconds').waitFor();
          await live.locator('img').waitFor({ state: 'attached' });
          assert.equal(await live.locator('iframe').count(), 0);
          await live.locator('iframe').waitFor({ state: 'attached', timeout: 18000 });
          assert.match(
            await live.locator('iframe').getAttribute('src'),
            /youtube-nocookie\.com\/embed\/abcdef12345\?enablejsapi=1/,
          );
          await page.waitForFunction(() => window.samplePlayer);
          const sample = async (isLive, state = 1, video_id = 'abcdef12345') =>
            page.evaluate(({ isLive, state, video_id }) => window.samplePlayer({ video_id, isLive }, state), {
              isLive,
              state,
              video_id,
            });
          await live.getByText('Available', { exact: true }).waitFor();
          await sample(false);
          await sample(true, 1, 'other_video');
          assert.equal(await live.getByText('LIVE NOW').count(), 0);
          await sample(true);
          await live.getByText('LIVE NOW').waitFor();
          await sample(true, 0);
          await live.getByText('Available', { exact: true }).waitFor();
          await sample(true);
          await live.getByText('LIVE NOW').waitFor();
          await sample(false);
          await live.getByText('Available', { exact: true }).waitFor();
          assert.ok(
            await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
            'Tablet player overflows',
          );
          await live.waitFor({ state: 'detached', timeout: 15000 });
          assert.equal(await page.evaluate(() => window.samplePlayer), null);
          await page.goto(base + '/dashboard');
          await page.waitForURL(base + '/dashboard/ai/workspace');
          await page.getByText('What can I help you with?', {exact:true}).waitFor();
        } else {
          await page.getByRole('heading', { name: 'Business information', exact: true }).waitFor();
          await page.getByRole('button', { name: 'Conversations', exact: true }).click();
          const select = page.locator('select').filter({ has: page.locator('option', { hasText: 'brief oranges' }) });
          await select.selectOption({ label: 'brief oranges' });
          await page
            .getByText(/alice oranges cost 30/)
            .first()
            .waitFor();
          for (const [section, marker] of [
            ['plans', 'Plans & usage'],
            ['plugins', 'Gmail'],
            ['workspace', 'What can I help you with?'],
            ['agents', 'Your activated AI employees'],
            ['activity', 'View result'],
            ['conversations', 'Continue'],
            ['connections', 'Connection history'],
            ['usage', 'Payment history'],
            ['security', 'Active sessions'],
          ]) {
            await page.goto(base + '/dashboard/ai/' + section);
            await page.locator('main').getByText(marker, { exact: true }).first().waitFor();
            assert.ok(
              await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
              section + ' overflows',
            );
          }
        }
        assert.deepEqual(errors, []);
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
          'Page overflows at ' + width,
        );
      } catch (e) {
        console.log(path, errors, (await page.locator('body').innerText()).slice(0, 600));
        throw e;
      }
      await page.close();
    }
    console.log(
      staff
        ? 'PASS mobile Main Admin dashboard, support reply and restricted navigation'
        : 'PASS desktop and mobile scheduler, countdown reload, keyless title, player status, tablet player appearance and removal, mobile member dashboards',
    );
  } finally {
    globalThis.fetch = native;
    await browser.close();
  }
}
