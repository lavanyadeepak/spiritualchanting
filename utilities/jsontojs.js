// Downloads the production JSON and writes it as a JS data file.
// Usage: node utilities/jsontojs.js [output-file]
const fs = require('fs');
const path = require('path');

const URL_JSON = 'https://raw.githubusercontent.com/lavanyadeepak/lavanyadeepak.github.io/refs/heads/master/chants.prod.json';
const out = process.argv[2] || path.join(__dirname, '..', 'chants', 'data', 'chants.data.prod.js');

(async () => {
  const res = await fetch(URL_JSON);
  if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
  const data = await res.json();
  fs.writeFileSync(out, `var chantsData = ${JSON.stringify(data, null, 2)};`);
  console.log(`Wrote ${data.length} chants to ${out}`);
})().catch(err => { console.error(err.message); process.exit(1); });
