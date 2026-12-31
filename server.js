const express = require('express');
const fs = require('fs');
const path = require('path');
const database = require('./database');
const { listEnvironments, listItems, listPlaybackChants } = database;

const ROOT = __dirname;
const CHANTS = path.join(ROOT, 'chants');
const PORT = process.env.PORT || 3080;
const ENVIRONMENT = process.env.CHANT_ENVIRONMENT
  || (process.env.NODE_ENV === 'production' ? 'Production' : 'Local');
const SKIP = new Set(['data', 'error']);
const AUDIO = /\.(mp3|m4a|ogg|wav)$/i;

function isLoopback(req) {
  const address = req.socket.remoteAddress || '';
  return address === '::1' || address === '127.0.0.1'
    || address.startsWith('::ffff:127.');
}

function localOnly(req, res, next) {
  if (!isLoopback(req)) {
    return res.status(403).json({ error: 'The chant manager is only available on this computer.' });
  }
  res.set('Cache-Control', 'no-store');
  next();
}

function checkSameOrigin(req, res, next) {
  const origin = req.get('origin');
  if (origin) {
    try {
      if (new URL(origin).host !== req.get('host')) {
        return res.status(403).json({ error: 'Cross-origin changes are not allowed.' });
      }
    } catch {
      return res.status(403).json({ error: 'Invalid request origin.' });
    }
  }
  next();
}

function scan(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    if (dir === CHANTS && SKIP.has(entry.name)) return [];
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return scan(full);
    return AUDIO.test(entry.name) ? [full] : [];
  });
}

const title = s => s.replace(/[-_]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
const normalise = url => {
  const clean = url.replace(/^\.?\//, '');
  try { return decodeURIComponent(clean); } catch { return clean; }
};

function allChants(environmentName = ENVIRONMENT) {
  const listed = listPlaybackChants(environmentName);
  const known = new Set(listed.map(chant => normalise(chant.chanturl)));
  const found = environmentName.toLowerCase() === 'local' ? scan(CHANTS)
    .map(file => path.relative(ROOT, file).split(path.sep))
    .filter(parts => !known.has(parts.join('/')))
    .map(parts => ({
      chantname: title(path.parse(parts.at(-1)).name),
      chanturl: './' + parts.map(encodeURIComponent).join('/'),
      category: parts.length > 2 ? title(parts[1]) : 'General',
      textualOrigin: 'Not specified',
      likelyRecordingSource: 'Added from local folder — verify before distribution',
      copyrightStatus: 'Verify Recording'
    })) : [];
  return [...listed, ...found];
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function requiredText(value, label, maxLength = 4000) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > maxLength) {
    throw new HttpError(400, `${label} is required and must be at most ${maxLength} characters.`);
  }
  return value.trim();
}

function optionalText(value, label, maxLength = 4000) {
  if (value == null || value === '') return '';
  return requiredText(value, label, maxLength);
}

function positiveId(value, label) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new HttpError(400, `${label} must be a positive integer.`);
  }
  return id;
}

function getEnvironment(id) {
  const environment = database.db.prepare(`
    SELECT EnvironmentId AS id FROM Environments WHERE EnvironmentId = ?
  `).get(id);
  if (!environment) throw new HttpError(404, 'Environment not found.');
  return environment.id;
}

function ensureUniqueEnvironmentName(name, excludingId) {
  const existing = database.db.prepare(`
    SELECT EnvironmentId FROM Environments
    WHERE EnvironmentName = ? COLLATE NOCASE
  `).get(name);
  if (existing && existing.EnvironmentId !== excludingId) {
    throw new HttpError(409, 'An environment with that name already exists.');
  }
}

function getCategoryId(name) {
  let category = database.db.prepare(`
    SELECT CategoryId FROM Categories WHERE CategoryName = ? COLLATE NOCASE
  `).get(name);
  if (!category) {
    database.db.prepare('INSERT INTO Categories (CategoryName) VALUES (?)').run(name);
    category = database.db.prepare(`
      SELECT CategoryId FROM Categories WHERE CategoryName = ? COLLATE NOCASE
    `).get(name);
  }
  return category.CategoryId;
}

function saveChant(data, chantId) {
  const name = requiredText(data.chantName, 'Chant name', 300);
  const category = requiredText(data.category, 'Category', 150);
  const textualOrigin = optionalText(data.textualOrigin, 'Textual origin');
  const recordingSource = optionalText(data.likelyRecordingSource, 'Recording source');
  const copyrightStatus = optionalText(data.copyrightStatus, 'Copyright status', 500);
  const categoryId = getCategoryId(category);

  if (chantId) {
    database.db.prepare(`
      UPDATE Chantings
      SET ChantName = ?, CategoryId = ?, TextualOrigin = ?,
          LikelyRecordingSource = ?, CopyrightStatus = ?
      WHERE ChantId = ?
    `).run(name, categoryId, textualOrigin, recordingSource, copyrightStatus, chantId);
    return chantId;
  }

  const existing = database.db.prepare('SELECT ChantId FROM Chantings WHERE ChantName = ?').get(name);
  if (existing) {
    database.db.prepare(`
      UPDATE Chantings
      SET CategoryId = ?, TextualOrigin = ?, LikelyRecordingSource = ?, CopyrightStatus = ?
      WHERE ChantId = ?
    `).run(categoryId, textualOrigin, recordingSource, copyrightStatus, existing.ChantId);
    return existing.ChantId;
  }

  return database.db.prepare(`
    INSERT INTO Chantings
      (ChantName, CategoryId, TextualOrigin, LikelyRecordingSource, CopyrightStatus)
    VALUES (?, ?, ?, ?, ?)
  `).run(name, categoryId, textualOrigin, recordingSource, copyrightStatus).lastInsertRowid;
}

const app = express();
app.use(express.json({ limit: '32kb' }));

app.get('/chants/data/chants.data.js', (req, res) => {
  res.set('Cache-Control', 'no-store').type('application/javascript')
    .send(`var chantsData = ${JSON.stringify(allChants(), null, 2)};`);
});

app.get('/admin', localOnly, (req, res) => {
  res.sendFile(path.join(ROOT, 'admin.html'));
});
app.get('/admin.js', localOnly, (req, res) => {
  res.sendFile(path.join(ROOT, 'admin.js'));
});
app.get('/admin.css', localOnly, (req, res) => {
  res.sendFile(path.join(ROOT, 'admin.css'));
});

app.use('/api', localOnly, checkSameOrigin);

app.get('/api/environments', (req, res) => {
  res.json(listEnvironments());
});

app.post('/api/environments', (req, res) => {
  const name = requiredText(req.body?.name, 'Environment name', 100);
  ensureUniqueEnvironmentName(name);
  const result = database.db.prepare('INSERT INTO Environments (EnvironmentName) VALUES (?)').run(name);
  res.status(201).json({ id: result.lastInsertRowid, name });
});

app.put('/api/environments/:id', (req, res) => {
  const id = positiveId(req.params.id, 'Environment ID');
  const name = requiredText(req.body?.name, 'Environment name', 100);
  ensureUniqueEnvironmentName(name, id);
  const result = database.db.prepare(`
    UPDATE Environments SET EnvironmentName = ? WHERE EnvironmentId = ?
  `).run(name, id);
  if (!result.changes) throw new HttpError(404, 'Environment not found.');
  res.json({ id, name });
});

app.delete('/api/environments/:id', (req, res) => {
  const id = positiveId(req.params.id, 'Environment ID');
  const environment = getEnvironment(id);
  const items = database.db.prepare(`
    SELECT COUNT(*) AS count FROM ChantItems WHERE ChantEnvironmentItemId = ?
  `).get(environment).count;
  if (items) throw new HttpError(409, 'Remove this environment’s chant items before deleting it.');
  database.db.prepare('DELETE FROM Environments WHERE EnvironmentId = ?').run(id);
  res.status(204).end();
});

app.get('/api/items', (req, res) => {
  res.json(listItems());
});

app.post('/api/items', (req, res) => {
  const body = req.body || {};
  const environmentId = getEnvironment(positiveId(body.environmentId, 'Environment ID'));
  const chantURL = requiredText(body.chantURL, 'Chant URL', 2048);
  const item = database.db.transaction(() => {
    const chantId = saveChant(body);
    const result = database.db.prepare(`
      INSERT INTO ChantItems (ChantId, ChantEnvironmentItemId, ChantURL)
      VALUES (?, ?, ?)
    `).run(chantId, environmentId, chantURL);
    return result.lastInsertRowid;
  })();
  res.status(201).json(listItems().find(row => row.id === item));
});

app.put('/api/items/:id', (req, res) => {
  const id = positiveId(req.params.id, 'Chant item ID');
  const existing = database.db.prepare('SELECT ChantId FROM ChantItems WHERE ChantItemId = ?').get(id);
  if (!existing) throw new HttpError(404, 'Chant item not found.');

  const body = req.body || {};
  const environmentId = getEnvironment(positiveId(body.environmentId, 'Environment ID'));
  const chantURL = requiredText(body.chantURL, 'Chant URL', 2048);
  database.db.transaction(() => {
    saveChant(body, existing.ChantId);
    database.db.prepare(`
      UPDATE ChantItems
      SET ChantEnvironmentItemId = ?, ChantURL = ?
      WHERE ChantItemId = ?
    `).run(environmentId, chantURL, id);
  })();
  res.json(listItems().find(row => row.id === id));
});

app.delete('/api/items/:id', (req, res) => {
  const id = positiveId(req.params.id, 'Chant item ID');
  const result = database.db.prepare('DELETE FROM ChantItems WHERE ChantItemId = ?').run(id);
  if (!result.changes) throw new HttpError(404, 'Chant item not found.');
  res.status(204).end();
});

for (const page of ['index.html', 'attribution.html']) {
  app.get(page === 'index.html' ? ['/', '/index.html'] : '/' + page,
    (req, res) => res.sendFile(path.join(ROOT, page)));
}
app.use('/assets', express.static(path.join(ROOT, 'assets')));
app.use('/chants', (req, res, next) => {
  if (/\.(?:db|db-wal|db-shm)$/i.test(req.path)) return res.sendStatus(404);
  next();
});
app.use('/chants', express.static(CHANTS));

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body must be valid JSON.' });
  }
  if (err.code && err.code.startsWith('SQLITE_CONSTRAINT')) {
    return res.status(409).json({ error: 'That name or environment entry already exists.' });
  }
  console.error(err);
  res.status(500).json({ error: 'The request could not be completed.' });
});

let server;

function closeDatabase() {
  if (server) server.close(() => database.close());
  else database.close();
}
process.on('SIGINT', closeDatabase);
process.on('SIGTERM', closeDatabase);

database.initializeDatabase().then(() => {
  database.assertMigrated();
  if (!listEnvironments().some(environment => environment.name.toLowerCase() === ENVIRONMENT.toLowerCase())) {
    throw new Error(`Unknown CHANT_ENVIRONMENT "${ENVIRONMENT}".`);
  }
  server = app.listen(PORT, () => {
    console.log(`Byte Shrine: http://localhost:${PORT} (${ENVIRONMENT})`);
  });
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
app.get('/api/download', (req, res) => {
  const environmentId = positiveId(req.query.environmentId, 'Environment ID');
  const environment = database.db.prepare(`SELECT EnvironmentId AS id, EnvironmentName AS name FROM Environments WHERE EnvironmentId = ?`).get(environmentId);
  if (!environment) throw new HttpError(404, 'Environment not found.');
  const chants = allChants(environment.name);
  const slug = environment.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'environment';
  res.set('Content-Disposition', `attachment; filename="chant-${slug}.json"`);
  res.set('Cache-Control', 'no-store');
  res.type('application/json').send(`${JSON.stringify(chants, null, 2)}\n`);
});
app.get('/admin-download.js', localOnly, (req, res) => { res.sendFile(path.join(ROOT, 'admin-download.js')); });
