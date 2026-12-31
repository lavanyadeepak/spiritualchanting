const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');

// ─── Your data ────────────────────────────────────────────────
const chants = []

// ─── Config ───────────────────────────────────────────────────
const DOWNLOAD_DIR = path.join(__dirname, 'chants');   // change if you want
const CONCURRENCY = 4;                                 // parallel downloads
const TIMEOUT_MS = 60000;

// ─── Helpers ──────────────────────────────────────────────────
function sanitize(name) {
  return name
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || 'unnamed';
}

function getExtension(url, contentType) {
  if (contentType?.includes('mpeg') || contentType?.includes('mp3')) return '.mp3';
  if (contentType?.includes('wav')) return '.wav';
  if (contentType?.includes('ogg')) return '.ogg';
  if (contentType?.includes('aac') || contentType?.includes('m4a')) return '.m4a';
  // fallback – most jukehost links are mp3
  return '.mp3';
}

function download(url, dest) {
  return new Promise((resolve, reject) => {
    const protocol = url.startsWith('https') ? https : http;
    const file = fs.createWriteStream(dest);

    const req = protocol.get(url, { timeout: TIMEOUT_MS }, (res) => {
      // Follow one redirect
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        file.close();
        fs.unlinkSync(dest);
        return download(res.headers.location, dest).then(resolve).catch(reject);
      }

      if (res.statusCode !== 200) {
        file.close();
        fs.unlinkSync(dest);
        return reject(new Error(`HTTP ${res.statusCode}`));
      }

      res.pipe(file);
      file.on('finish', () => {
        file.close();
        resolve(res.headers['content-type']);
      });
    });

    req.on('error', (err) => {
      file.close();
      if (fs.existsSync(dest)) fs.unlinkSync(dest);
      reject(err);
    });

    req.on('timeout', () => {
      req.destroy();
      file.close();
      if (fs.existsSync(dest)) fs.unlinkSync(dest);
      reject(new Error('Timeout'));
    });
  });
}

// ─── Main ─────────────────────────────────────────────────────
async function main() {
  if (!fs.existsSync(DOWNLOAD_DIR)) {
    fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });
  }

  console.log(`Downloading ${chants.length} files → ${DOWNLOAD_DIR}\n`);

  let completed = 0;
  let failed = 0;

  // Simple concurrency pool
  const queue = [...chants];
  const workers = Array.from({ length: CONCURRENCY }, async () => {
    while (queue.length) {
      const item = queue.shift();
      const safeName = sanitize(item.chantname);
      const categoryDir = path.join(DOWNLOAD_DIR, sanitize(item.category || 'Other'));
      if (!fs.existsSync(categoryDir)) fs.mkdirSync(categoryDir, { recursive: true });

      // temporary name, we may rename after knowing content-type
      let dest = path.join(categoryDir, `${safeName}.mp3`);

      // Skip if already exists
      if (fs.existsSync(dest) && fs.statSync(dest).size > 10_000) {
        completed++;
        console.log(`[SKIP] ${item.chantname}`);
        continue;
      }

      try {
        process.stdout.write(`[....] ${item.chantname} ... `);
        const contentType = await download(item.chanturl, dest);

        // Rename if needed
        const ext = getExtension(item.chanturl, contentType);
        if (ext !== '.mp3') {
          const newDest = path.join(categoryDir, `${safeName}${ext}`);
          fs.renameSync(dest, newDest);
          dest = newDest;
        }

        completed++;
        console.log(`OK (${(fs.statSync(dest).size / 1024).toFixed(0)} KB)`);
      } catch (err) {
        failed++;
        console.log(`FAIL → ${err.message}`);
        if (fs.existsSync(dest)) fs.unlinkSync(dest);
      }
    }
  });

  await Promise.all(workers);

  console.log(`\nDone. ${completed} succeeded, ${failed} failed.`);
}

main().catch(console.error);