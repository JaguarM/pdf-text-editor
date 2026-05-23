/**
 * Utility to compare two PDFs binary-wise and structure-wise.
 * Run: node compare_pdfs.cjs <original.pdf> <downloaded.pdf>
 */
const fs = require('fs');

function main() {
  const args = process.argv.slice(2);
  if (args.length < 2) {
    console.log('Usage: node compare_pdfs.cjs <original.pdf> <downloaded.pdf>');
    return;
  }

  const origPath = args[0];
  const newPath = args[1];

  if (!fs.existsSync(origPath)) {
    console.error(`Original file not found: ${origPath}`);
    return;
  }
  if (!fs.existsSync(newPath)) {
    console.error(`Downloaded file not found: ${newPath}`);
    return;
  }

  const origBytes = fs.readFileSync(origPath);
  const newBytes = fs.readFileSync(newPath);

  console.log(`Original size:   ${origBytes.length} bytes`);
  console.log(`Downloaded size: ${newBytes.length} bytes`);
  
  if (origBytes.length === newBytes.length) {
    let exactMatch = true;
    for (let i = 0; i < origBytes.length; i++) {
      if (origBytes[i] !== newBytes[i]) {
        console.log(`❌ Files differ at byte ${i} (0x${i.toString(16)})`);
        exactMatch = false;
        break;
      }
    }
    if (exactMatch) {
      console.log('✅ SUCCESS: Files are BYTE-IDENTICAL.');
      return;
    }
  } else if (newBytes.length > origBytes.length) {
    // Check if it's a pure append (incremental update)
    let exactPrefix = true;
    for (let i = 0; i < origBytes.length; i++) {
      if (origBytes[i] !== newBytes[i]) {
        exactPrefix = false;
        console.log(`❌ Prefix differs at byte ${i} (0x${i.toString(16)}).`);
        console.log(`Original: 0x${origBytes[i].toString(16)}, New: 0x${newBytes[i].toString(16)}`);
        break;
      }
    }
    if (exactPrefix) {
      console.log('✅ Prefix is BYTE-IDENTICAL. The new file is a pure INCREMENTAL UPDATE.');
      const appended = newBytes.slice(origBytes.length);
      console.log(`Appended data size: ${appended.length} bytes`);
      console.log('\nAppended content:\n' + appended.toString('latin1'));
    } else {
      console.log('❌ Files are different sizes AND differ in the prefix. (e.g. pdf-lib full rewrite)');
    }
  } else {
    console.log('❌ Downloaded file is smaller. (e.g. pdf-lib full rewrite)');
  }
}

main();
