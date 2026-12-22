// Test d’intégration de la page autonome, séparé des tests sans navigateur.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');

const dashboard = pathToFileURL(resolve(__dirname, '../N55.html')).href;
const views = ['dials', 'boost', 'perf', 'graphs', 'session'];

test('Interface de démonstration dans Chrome', async t => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());

  for (const [width, height] of [[1280, 480], [800, 480], [390, 844]]) {
    const format = `${width}x${height}`;
    await t.test(format, async screen => {
      const page = await browser.newPage({
        viewport: { width, height },
        reducedMotion: 'reduce',
        offline: true,
      });
      screen.after(() => page.close());
      page.setDefaultTimeout(5000);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));

      await page.goto(dashboard);
      await page.evaluate(async () => {
        await document.fonts.ready;
        await document.querySelector('#car').decode();
      });
      assert.equal(await page.locator('#dials').isVisible(), true);
      for (const id of views) {
        const tab = page.locator(`[data-tab="${id}"]`);
        if (id !== 'dials') await tab.click();
        await page.locator(`#${id}`).waitFor({ state: 'visible' });
        await page.screenshot({
          path: `build/previews/${format}-${id}.png`,
          animations: 'disabled',
        });
        assert.equal(await tab.getAttribute('aria-pressed'), 'true');
        assert.equal(await page.locator('main > section:visible').count(), 1);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        assert.ok(overflow <= 1, `${id} déborde de ${overflow} px en largeur`);
        if (id === 'boost') {
          assert.equal(await page.locator('#boostGrid > button:visible').count(), 9);
        }
      }

      await page.locator('[data-tab="dials"]').click();
      await page.locator('#flap').click();
      await page.locator('#modal').waitFor({ state: 'visible' });
      await page.locator('#close').click();
      assert.equal(await page.locator('#modal').isVisible(), false);
      assert.deepEqual(errors, []);
    });
  }
});
