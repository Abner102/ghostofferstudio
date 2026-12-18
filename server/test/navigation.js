import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
export async function navigation(base, admin, member) {
  const browser = await chromium.launch({ channel: process.env.BRAIN_BROWSER_CHANNEL || 'msedge', headless: true });
  const issues = [];
  try {
    for (const [role, token, root] of [
      ['Admin', admin, '/admin'],
      ['Member', member, '/dashboard'],
    ]) {
      const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 1380, height: 920 } });
      page.setDefaultTimeout(10000);
      let current = root;
      page.on('pageerror', (e) => issues.push([current, e.message]));
      page.on('response', (r) => {
        if (r.url().startsWith(base + '/api/') && r.status() >= 400)
          issues.push([current, r.status(), r.url().split('?')[0]]);
      });
      await page.route('**/*', (r) =>
        r
          .request()
          .url()
          .startsWith(base + '/')
          ? r.continue()
          : r.abort(),
      );
      await page.addInitScript((t) => {
        localStorage.setItem('gop_token', t);
        const original = window.fetch.bind(window);
        window.pending = 0;
        window.fetch = async (url, opts) => {
          if (typeof url === 'string' && /^https?:/.test(url)) {
            const u = new URL(url);
            if (u.pathname.startsWith('/api/')) url = u.pathname + u.search;
          }
          window.pending++;
          try {
            return await original(url, opts);
          } finally {
            window.pending--;
          }
        };
      }, token);
      await page.goto(base + root);
      const nav = page.locator('nav[aria-label="' + role + '"]').first();
      await nav.waitFor();
      const links = await nav
        .locator('a')
        .evaluateAll((list, root) => list.map((x) => x.getAttribute('href')).filter((x) => x.startsWith(root)), root);
      assert.ok(links.length > 20);
      const unique = [...new Set(links)];
      console.log(role, unique.length, 'destinations');
      for (const path of unique) {
        current = path;
        try {
          await page.setViewportSize({ width: 1380, height: 920 });
          const link = nav.locator('a[href="' + path + '"]').first();
          if (!(await link.isVisible())) {
            const more = nav.locator('details > summary').first();
            if (await more.count()) {
              await more.click();
              await nav.locator('details').evaluate((details) => { details.open = true; });
              await link.waitFor({ state: 'visible' });
            }
          }
          await link.click();
          await page.waitForURL(base + path);
          await page.waitForFunction(
            () =>
              window.pending === 0 &&
              document.querySelector('main')?.innerText.trim().length > 5 &&
              !document.querySelector('main [aria-label="Loading dashboard"]'),
          );
          await page.waitForTimeout(140);
          const body = await page.locator('main').innerText();
          if (
            /this page does not exist|something went wrong|request failed|cannot reach the server|invalid API response|try again later/i.test(
              body,
            )
          )
            issues.push([path, body.slice(0, 140)]);
          for (const width of [820, 390]) {
            await page.setViewportSize({ width, height: 920 });
            await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
            const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
            if (overflow > 2) issues.push([path, width, overflow]);
          }
        } catch (e) {
          issues.push([path, e.message.slice(0, 180)]);
          await page.goto(base + root);
        }
      }
      await page.setViewportSize({ width: 390, height: 900 });
      await page.getByRole('button', { name: 'Open menu' }).first().click();
      await page
        .locator('nav[aria-label="' + role + '"]:visible')
        .first()
        .waitFor();
      await page.close();
    }
    console.log('Route issues', JSON.stringify(issues));
    assert.equal(issues.length, 0);
    console.log('PASS admin and customer sidebar routes at desktop, tablet and mobile widths');
  } finally {
    await browser.close();
  }
}
