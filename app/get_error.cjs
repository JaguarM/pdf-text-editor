const chromeLauncher = require('chrome-launcher');
const puppeteer = require('puppeteer-core');
const fs = require('fs');

(async () => {
  const chrome = await chromeLauncher.launch({
    chromeFlags: ['--headless', '--disable-gpu', '--no-sandbox']
  });

  const browser = await puppeteer.connect({
    browserURL: `http://127.0.0.1:${chrome.port}`,
    defaultViewport: null
  });

  const page = await browser.newPage();
  
  page.on('console', msg => console.log('BROWSER LOG:', msg.text()));
  page.on('pageerror', err => console.log('BROWSER ERROR:', err.message));
  
  await page.goto('http://localhost:5173', { waitUntil: 'networkidle2' }).catch(e => console.log(e));
  
  await new Promise(r => setTimeout(r, 2000));
  await browser.close();
  await chrome.kill();
})();
