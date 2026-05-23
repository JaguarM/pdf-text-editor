const chromeLauncher = require('chrome-launcher');
const puppeteer = require('puppeteer-core');

(async () => {
  console.log("🚀 Launching Chrome in headless mode...");
  const chrome = await chromeLauncher.launch({
    chromeFlags: ['--headless', '--disable-gpu', '--no-sandbox']
  });

  const browser = await puppeteer.connect({
    browserURL: `http://127.0.0.1:${chrome.port}`,
    defaultViewport: { width: 1280, height: 800 }
  });

  const page = await browser.newPage();
  page.on('console', msg => console.log('[BROWSER]', msg.text()));
  page.on('pageerror', err => console.error('[ERROR]', err.message));

  console.log("📄 Navigating to app...");
  await page.goto('http://localhost:5174/', { waitUntil: 'networkidle2', timeout: 45000 });

  console.log("⏳ Waiting for PDF text extraction...");
  await new Promise(r => setTimeout(r, 8000));

  // --- Measure base64.txt tab switch ---
  console.log("\n📊 MEASURING: base64.txt tab switch...");
  const b64Start = await page.evaluate(() => performance.now());
  
  const base64Tab = await page.evaluateHandle(() => {
    return Array.from(document.querySelectorAll('span')).find(s => s.textContent.trim() === 'base64.txt');
  });
  if (base64Tab) await base64Tab.click();
  
  // Wait for the virtual list to render
  await page.waitForFunction(() => {
    // react-window renders a container div with role or specific structure
    return document.querySelectorAll('input[type="text"]').length > 5;
  }, { timeout: 10000 });
  
  const b64End = await page.evaluate(() => performance.now());
  const b64Latency = b64End - b64Start;
  console.log(`✅ base64.txt tab switch: ${b64Latency.toFixed(1)}ms`);

  await new Promise(r => setTimeout(r, 1000));

  // --- Measure decoded.txt tab switch ---
  console.log("\n📊 MEASURING: decoded.txt tab switch...");
  const decStart = await page.evaluate(() => performance.now());

  const decodedTab = await page.evaluateHandle(() => {
    return Array.from(document.querySelectorAll('span')).find(s => s.textContent.trim() === 'decoded.txt');
  });
  if (decodedTab) await decodedTab.click();

  // Wait for the virtual list to render
  await page.waitForFunction(() => {
    // The decoded editor should have rendered some span elements
    const container = document.querySelector('[style*="will-change"]') || 
                      document.querySelector('[style*="overflow: auto"]');
    return container !== null || document.querySelectorAll('span[title]').length > 10;
  }, { timeout: 10000 });

  const decEnd = await page.evaluate(() => performance.now());
  const decLatency = decEnd - decStart;
  console.log(`✅ decoded.txt tab switch: ${decLatency.toFixed(1)}ms`);

  // --- Get DOM node counts ---
  await new Promise(r => setTimeout(r, 500));
  const domCount = await page.evaluate(() => document.querySelectorAll('*').length);
  console.log(`📦 Total DOM nodes: ${domCount}`);

  // --- Summary ---
  console.log("\n" + "=".repeat(50));
  console.log("📊 PERFORMANCE COMPARISON (AFTER OPTIMIZATION)");
  console.log("=".repeat(50));
  console.log("");
  console.log("                    BEFORE      AFTER       IMPROVEMENT");
  console.log(`  base64.txt tab:   295.4ms     ${b64Latency.toFixed(1).padStart(6)}ms     ${((1 - b64Latency/295.4) * 100).toFixed(0)}% faster`);
  console.log(`  decoded.txt tab:  2334.3ms    ${decLatency.toFixed(1).padStart(6)}ms     ${((1 - decLatency/2334.3) * 100).toFixed(0)}% faster`);
  console.log(`  DOM nodes:        81,155+     ${String(domCount).padStart(6)}`);
  console.log("");
  console.log("=".repeat(50));

  await browser.close();
  await chrome.kill();
  process.exit(0);
})().catch(err => {
  console.error("❌ Failed:", err);
  process.exit(1);
});
