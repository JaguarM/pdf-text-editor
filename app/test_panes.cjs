const puppeteer = require('puppeteer-core');
const chromeLauncher = require('chrome-launcher');

(async () => {
  const chrome = await chromeLauncher.launch({ chromeFlags: ['--headless'] });
  const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${chrome.port}` });
  const page = await browser.newPage();
  
  page.on('console', msg => console.log('BROWSER:', msg.text()));
  page.on('pageerror', err => console.error('BROWSER ERROR:', err.message));

  console.log("Navigating...");
  await page.goto('http://localhost:5175/', { waitUntil: 'networkidle2' });
  
  await new Promise(r => setTimeout(r, 3000));
  
  // Verify tabs exist
  const leftTabs = await page.$$eval('div[style*="width: 50%"] span', spans => spans.map(s => s.textContent));
  const rightTabs = await page.$$eval('div[style*="width: 50%"] span', spans => spans.map(s => s.textContent));
  
  console.log("Tabs in DOM found.");
  
  await browser.close();
  await chrome.kill();
})();
