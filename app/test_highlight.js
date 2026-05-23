import puppeteer from 'puppeteer-core';
import * as chromeLauncher from 'chrome-launcher';

(async () => {
  console.log("Launching Chrome...");
  const chrome = await chromeLauncher.launch({
    chromeFlags: ['--headless=new', '--window-size=1280,800']
  });

  const browser = await puppeteer.connect({
    browserURL: `http://127.0.0.1:${chrome.port}`,
    defaultViewport: { width: 1280, height: 800 }
  });

  const page = await browser.newPage();
  page.on('console', msg => console.log('PAGE LOG:', msg.text()));
  console.log("Navigating to app...");
  await page.goto('http://localhost:5174/', { waitUntil: 'networkidle0', timeout: 30000 });

  console.log("Waiting for PDF text layer to load...");
  await page.waitForSelector('.editable-text-layer', { timeout: 15000 });

  console.log("Switching to base64.txt tab...");
  const base64Tab = await page.evaluateHandle(() => {
    const spans = Array.from(document.querySelectorAll('span'));
    return spans.find(s => s.textContent === 'base64.txt');
  });
  
  if (!base64Tab) {
    console.error("Could not find base64.txt tab");
    process.exit(1);
  }
  await base64Tab.click();

  console.log("Waiting for base64 inputs to appear...");
  await page.waitForFunction(() => {
    return document.querySelectorAll('input[type="text"]').length > 2; // more than just page input
  });

  console.log("Clicking the first base64 line input...");
  // Use native puppeteer click instead of evaluate focus to trigger React events properly
  await page.evaluate(() => {
    const inputs = Array.from(document.querySelectorAll('input[type="text"]'));
    if (inputs.length > 1) {
      inputs[1].id = "test-target-input";
    }
  });
  await page.click('#test-target-input');

  // Give it a small delay to let React update the state and re-render
  await new Promise(r => setTimeout(r, 3000));

  console.log("Checking PDF viewer highlights...");
  const highlightedSpans = await page.evaluate(() => {
    const spans = Array.from(document.querySelectorAll('.editable-text-layer'));
    console.log("Total spans in DOM:", spans.length);
    if (spans.length > 0) {
      console.log("Sample span 0:", spans[0].id, "bg:", spans[0].style.backgroundColor, "color:", spans[0].style.color);
    }
    return spans.filter(span => span.style.backgroundColor && span.style.backgroundColor !== 'transparent' && span.style.backgroundColor !== 'rgba(0, 0, 0, 0)').map(s => ({
      id: s.id,
      text: s.textContent,
      bg: span.style.backgroundColor
    }));
  });

  console.log(`Found ${highlightedSpans.length} highlighted text elements in the PDF viewer.`);
  if (highlightedSpans.length > 0) {
    console.log("Highlighted Elements:", highlightedSpans.slice(0, 5), highlightedSpans.length > 5 ? '...' : '');
    console.log("SUCCESS: Base64 highlighting is working across multiple elements!");
  } else {
    console.log("FAILURE: No elements were highlighted.");
  }

  await browser.disconnect();
  await chrome.kill();
  process.exit(0);
})().catch(err => {
  console.error("Test failed:", err);
  process.exit(1);
});
