const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const fs = require('node:fs');

const viewports = [
  [1920, 930], [1440, 900], [1366, 768], [1200, 800],
  [1120, 800], [1024, 768], [1000, 800], [768, 1024],
  [430, 932], [390, 844], [375, 667], [320, 568],
];

async function main() {
  const browser = await chromium.launch({ headless: true });
  const failures = [];
  fs.mkdirSync('layout-screenshots', { recursive: true });
  try {
    for (const [width, height] of viewports) {
      const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(pathToFileURL(path.resolve(__dirname, '../index.html')).href, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      const result = await page.evaluate(() => {
        const box = selector => document.querySelector(selector).getBoundingClientRect();
        const fits = (inner, outer, slack=1) => inner.left >= outer.left-slack &&
          inner.right <= outer.right+slack && inner.top >= outer.top-slack && inner.bottom <= outer.bottom+slack;
        const overlaps = (a,b) => Math.min(a.right,b.right)-Math.max(a.left,b.left)>1 &&
          Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1;
        const issues = [];
        const check = (condition, message) => { if (!condition) issues.push(message); };
        const hero = box('.hero'), copy=box('.hero-content'), visual=box('.hero-visual'),
          metrics=box('.metric-strip'), intro=box('#organization'), header=box('.site-header');
        check(!overlaps(copy, visual), 'hero copy overlaps globe');
        check(fits(copy, hero), 'copy escapes hero');
        check(fits(visual, hero), 'globe escapes hero');
        check(metrics.top>=Math.max(hero.bottom,copy.bottom,visual.bottom)-1, 'statistics overlap hero');
        check(intro.top>=metrics.bottom-1, 'organization overlaps statistics');
        check(hero.top>=header.bottom-1, 'hero overlaps header');
        check(document.documentElement.scrollWidth<=innerWidth+1, 'horizontal page overflow');
        check(fits(box('#globe-canvas'), visual), 'canvas escapes globe region');
        const circles = [...document.querySelectorAll('.dept-node,.globe-core')];
        const caption = box('.globe-caption');
        for (let i=0;i<circles.length;i++) {
          const outer=circles[i].getBoundingClientRect();
          check(fits(outer,visual), 'circle clipped: '+circles[i].className);
          check(!overlaps(outer,caption), 'circle overlaps caption');
          for(let j=i+1;j<circles.length;j++) {
            check(!overlaps(outer,circles[j].getBoundingClientRect()), 'circles overlap: '+circles[i].className+' / '+circles[j].className);
          }
          for(const label of circles[i].querySelectorAll('strong,b,small')) {
            const range=document.createRange(); range.selectNodeContents(label);
            for(const rect of range.getClientRects()) {
              check(fits(rect,outer), 'label extends outside circle: '+label.textContent);
            }
          }
        }
        for (const selector of ['.metric-strip div','.department-grid article','.hero-signals > span']) {
          for(const item of document.querySelectorAll(selector)) {
            for(const child of item.querySelectorAll('strong,small,h3,p,span')) {
              check(fits(child.getBoundingClientRect(),item.getBoundingClientRect()),'text escapes container: '+child.textContent);
            }
          }
        }
        return issues;
      });
      if(width===1920||width===1366||width===390||width===320||result.length) {
        await page.screenshot({path:'layout-screenshots/'+width+'x'+height+'.png',fullPage:true});
      }
      // Verify that department nodes and keyboard-accessible cards still select the right department.
      await page.locator('.dept-node.research').click();
      assert.equal(await page.locator('.dept-insight strong').textContent(), 'Research & Intelligence');
      assert.equal(await page.locator('.dept-node.research').getAttribute('aria-pressed'), 'true');
      await page.locator('[data-card="operations"]').focus();
      await page.keyboard.press('Enter');
      assert.equal(await page.locator('.dept-insight strong').textContent(), 'Operations & Corporate Services');
      if(width<=1120){
        await page.locator('.menu-toggle').click();
        assert.equal(await page.locator('.menu-toggle').getAttribute('aria-expanded'),'true');
        await page.locator('.nav a[href="#top"]').click();
        assert.equal(await page.locator('.menu-toggle').getAttribute('aria-expanded'),'false');
      }
      if(result.length||errors.length) failures.push({viewport:width+'x'+height,issues:[...result,...errors]});
      console.log(width+'x'+height, result.length||errors.length?'FAIL':'PASS', [...result,...errors]);
      await page.close();
    }
  } finally {
    await browser.close();
  }
  assert.deepEqual(failures,[], 'Responsive layout regressions');
}
main().catch(error=>{console.error(error);process.exitCode=1});
