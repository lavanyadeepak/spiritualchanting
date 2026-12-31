const fs = require('fs');
const path = require('path');
const database = require('../database');
let db;

const root = path.join(__dirname, '..');
const localManifest = path.join(root, 'chants', 'data', 'chants.data.js');
const productionManifest = path.join(root, 'chants', 'data', 'chant.prod.json');

function readLocalManifest() {
  const source = fs.readFileSync(localManifest, 'utf8');
  const match = source.match(/^\s*(?:var|let|const)\s+chantsData\s*=\s*(\[[\s\S]*\])\s*;?\s*$/);
  if (!match) {
    throw new Error(`Could not read the chantsData array from ${localManifest}`);
  }
  return JSON.parse(match[1]);
}

function readProductionManifest() {
  return JSON.parse(fs.readFileSync(productionManifest, 'utf8'));
}

function validateManifest(entries, source) {
  if (!Array.isArray(entries)) {
    throw new Error(`${source} must contain an array of chants.`);
  }
  for (const [index, chant] of entries.entries()) {
    if (!chant || typeof chant.chantname !== 'string' || !chant.chantname.trim()
      || typeof chant.chanturl !== 'string' || !chant.chanturl.trim()
      || typeof chant.category !== 'string' || !chant.category.trim()) {
      throw new Error(`${source} has an invalid chant at item ${index + 1}.`);
    }
  }
}

const createItemsTable = `
  CREATE TABLE ChantItems (
    ChantItemId INTEGER PRIMARY KEY AUTOINCREMENT,
    ChantId INTEGER NOT NULL REFERENCES Chantings(ChantId) ON DELETE CASCADE,
    ChantEnvironmentItemId INTEGER NOT NULL
      REFERENCES Environments(EnvironmentId) ON DELETE RESTRICT,
    ChantURL TEXT NOT NULL,
    UNIQUE (ChantId, ChantEnvironmentItemId)
  )
`;

const hasTable = name => Boolean(db.prepare(
  "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?"
).get(name));
const columnNames = table => db.prepare(`PRAGMA table_info("${table}")`)
  .all().map(column => column.name);

function migrateSchema() {
  if (!hasTable('Chantings') || !hasTable('Environments') || !hasTable('Categories')) {
    throw new Error('The database must contain Chantings, Environments, and Categories tables.');
  }

  const itemExists = hasTable('ChantItems');
  const itemColumns = itemExists ? columnNames('ChantItems') : [];
  const itemCount = itemExists
    ? db.prepare('SELECT COUNT(*) AS count FROM ChantItems').get().count
    : 0;
  if (itemExists && !itemColumns.includes('ChantId') && itemCount !== 0) {
    throw new Error(
      'ChantItems has rows but no ChantId column, so the existing URLs cannot be mapped safely.'
    );
  }

  if (columnNames('Chantings').includes('ChantURL')) {
    db.exec('ALTER TABLE Chantings DROP COLUMN ChantURL');
  }

  if (itemExists && itemColumns.includes('ChantId')) {
    db.exec('ALTER TABLE ChantItems RENAME TO ChantItems_legacy');
  } else if (itemExists) {
    db.exec('DROP TABLE ChantItems');
  }

  db.exec(createItemsTable);

  if (itemExists && itemColumns.includes('ChantId')) {
    db.exec(`
      INSERT INTO ChantItems (ChantItemId, ChantId, ChantEnvironmentItemId, ChantURL)
      SELECT ChantItemId, ChantId, ChantEnvironmentItemId, ChantURL
      FROM ChantItems_legacy
    `);
    db.exec('DROP TABLE ChantItems_legacy');
  }
}

function environmentId(name) {
  const environment = db.prepare(`
    SELECT EnvironmentId FROM Environments
    WHERE EnvironmentName = ? COLLATE NOCASE
  `).get(name);
  if (!environment) {
    throw new Error(`Required environment "${name}" was not found in Environments.`);
  }
  return environment.EnvironmentId;
}

function importEntries(entries, envId) {
  const getCategory = db.prepare(`
    SELECT CategoryId FROM Categories WHERE CategoryName = ? COLLATE NOCASE
  `);
  const addCategory = db.prepare('INSERT INTO Categories (CategoryName) VALUES (?)');
  const getChant = db.prepare('SELECT ChantId FROM Chantings WHERE ChantName = ?');
  const addChant = db.prepare(`
    INSERT INTO Chantings
      (ChantName, CategoryId, TextualOrigin, LikelyRecordingSource, CopyrightStatus)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(ChantName) DO NOTHING
  `);
  const addItem = db.prepare(`
    INSERT INTO ChantItems (ChantId, ChantEnvironmentItemId, ChantURL)
    VALUES (?, ?, ?)
    ON CONFLICT(ChantId, ChantEnvironmentItemId) DO NOTHING
  `);

  for (const chant of entries) {
    let category = getCategory.get(chant.category.trim());
    if (!category) {
      addCategory.run(chant.category.trim());
      category = getCategory.get(chant.category.trim());
    }

    addChant.run(
      chant.chantname.trim(),
      category.CategoryId,
      chant.textualOrigin || '',
      chant.likelyRecordingSource || '',
      chant.copyrightStatus || ''
    );
    const storedChant = getChant.get(chant.chantname.trim());
    addItem.run(storedChant.ChantId, envId, chant.chanturl.trim());
  }
}

async function main() {
  const local = readLocalManifest();
  const production = readProductionManifest();
  validateManifest(local, localManifest);
  validateManifest(production, productionManifest);
  await database.initializeDatabase();
  db = database.db;

  db.transaction(() => {
    migrateSchema();
    importEntries(local, environmentId('Local'));
    importEntries(production, environmentId('Production'));
  })();

  console.log(`Imported ${local.length} local and ${production.length} production chant URLs.`);
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => database.close());
