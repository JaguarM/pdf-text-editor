/**
 * Headless browser test for the PDF Editor.
 * Loads the app, waits for the PDF to render, clicks "Save PDF" without making edits.
 * Then compares the downloaded PDF to the original.
 * Run: node test_ui.cjs
 */
const puppeteer = require('puppeteer');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

async function main() {
  const downloadDir = path.join(__dirname, 'downloads');
  if (!fs.existsSync(downloadDir)) fs.mkdirSync(downloadDir);

  // Clear previous downloads
  const files = fs.readdirSync(downloadDir);
  for (const f of files) fs.unlinkSync(path.join(downloadDir, f));

  console.log('Launching browser...');
  const browser = await puppeteer.launch({
    headless: "new"
  });
  
  const page = await browser.newPage();
  const client = await page.target().createCDPSession();
  await client.send('Page.setDownloadBehavior', {
    behavior: 'allow',
    downloadPath: downloadDir
  });

  console.log('Navigating to app...');
  await page.goto('http://localhost:5173/');

  console.log('Waiting for PDF to render...');
  await page.waitForSelector('.pdf-wrapper', { timeout: 15000 });
  await page.waitForSelector('.editable-text-layer', { timeout: 15000 });
  
  // Wait a bit for all pages to load and extract text
  await new Promise(r => setTimeout(r, 2000));

  console.log('Clicking Save PDF button (no edits made)...');
  
  // Find a button containing "Save" or "Save PDF"
  const saveBtns = await page.$$('button.dark-button');
  let saveBtn = null;
  for (const btn of saveBtns) {
    const text = await page.evaluate(el => el.textContent, btn);
    if (text.includes('Save')) {
      saveBtn = btn;
      break;
    }
  }

  if (!saveBtn) {
    console.error('Save button not found!');
    await browser.close();
    return;
  }
  
  await saveBtn.click();
  
  console.log('Waiting for download...');
  let downloadedFile = null;
  for (let i = 0; i < 30; i++) {
    await new Promise(r => setTimeout(r, 500));
    const currentFiles = fs.readdirSync(downloadDir);
    const pdfs = currentFiles.filter(f => f.endsWith('.pdf'));
    if (pdfs.length > 0) {
      // Check if it's finished downloading (no .crdownload)
      const downloading = currentFiles.some(f => f.endsWith('.crdownload'));
      if (!downloading) {
        downloadedFile = path.join(downloadDir, pdfs[0]);
        break;
      }
    }
  }

  await browser.close();

  if (!downloadedFile) {
    console.error('Download did not complete!');
    return;
  }

  console.log(`\nDownloaded to: ${downloadedFile}`);
  console.log('Comparing with original...\n');
  
  const originalFile = path.join(__dirname, 'public', 'sample.pdf');
  
  try {
    const output = execSync(`node compare_pdfs.cjs "${originalFile}" "${downloadedFile}"`);
    console.log(output.toString());
  } catch (e) {
    console.error('Compare script failed:', e.message);
  }
}

main().catch(console.error);
