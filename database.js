const fs = require('fs');
const path = require('path');

const initSqlJs = require('sql.js');
const databasePath = process.env.CHANTS_DATABASE
  ? path.resolve(process.env.CHANTS_DATABASE)
  : path.join(__dirname, 'chants', 'chants.db');
let database;
let initializePromise;

class PersistentDatabase {
  constructor(engine, filePath) {
    this.engine = engine;
    this.filePath = filePath;
    this.inTransaction = false;
  }

  persist() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(temporaryPath, Buffer.from(this.engine.export()));
    fs.renameSync(temporaryPath, this.filePath);
  }

  prepare(sql) {
    return {
      all: (...parameters) => {
        const statement = this.engine.prepare(sql);
        try {
          statement.bind(parameters);
          const rows = [];
          while (statement.step()) rows.push(statement.getAsObject());
          return rows;
        } finally {
          statement.free();
        }
      },
      get: (...parameters) => {
        const statement = this.engine.prepare(sql);
        try {
          statement.bind(parameters);
          return statement.step() ? statement.getAsObject() : undefined;
        } finally {
          statement.free();
        }
      },
      run: (...parameters) => {
        this.engine.run(sql, parameters);
        const changes = this.engine.getRowsModified();
        const lastInsert = this.engine.exec('SELECT last_insert_rowid() AS id')[0];
        if (!this.inTransaction) this.persist();
        return {
          changes,
          lastInsertRowid: lastInsert?.values[0][0]
        };
      }
    };
  }

  exec(sql) {
    this.engine.exec(sql);
    if (!this.inTransaction) this.persist();
  }

  pragma(pragma) {
    this.engine.exec(`PRAGMA ${pragma}`);
  }

  transaction(work) {
    return (...args) => {
      if (this.inTransaction) throw new Error('Nested database transactions are not supported.');
      this.engine.exec('BEGIN');
      this.inTransaction = true;
      let result;
      try {
        result = work(...args);
        this.engine.exec('COMMIT');
      } catch (error) {
        try {
          this.engine.exec('ROLLBACK');
        } finally {
          this.inTransaction = false;
        }
        throw error;
      }
      this.inTransaction = false;
      this.persist();
      return result;
    };
  }

  close() {
    this.persist();
    this.engine.close();
  }
}

async function initializeDatabase() {
  if (!initializePromise) {
    initializePromise = (async () => {
      const SQL = await initSqlJs();
      const bytes = fs.existsSync(databasePath)
        ? new Uint8Array(fs.readFileSync(databasePath))
        : undefined;
      const engine = bytes ? new SQL.Database(bytes) : new SQL.Database();
      database = new PersistentDatabase(engine, databasePath);
      database.pragma('foreign_keys = ON');
    })();
  }
  return initializePromise;
}

function columns(tableName) {
  return database.prepare(`PRAGMA table_info("${tableName}")`)
    .all().map(column => column.name);
}

function assertMigrated() {
  const chantColumns = columns('Chantings');
  const itemColumns = columns('ChantItems');
  if (chantColumns.includes('ChantURL') || !itemColumns.includes('ChantId')) {
    throw new Error('Database schema is not migrated. Run "npm run db:migrate" first.');
  }
}

function listEnvironments() {
  return database.prepare(`
    SELECT EnvironmentId AS id, EnvironmentName AS name
    FROM Environments
    ORDER BY EnvironmentName COLLATE NOCASE
  `).all();
}

function listItems() {
  return database.prepare(`
    SELECT ci.ChantItemId AS id,
           ci.ChantId AS chantId,
           ci.ChantEnvironmentItemId AS environmentId,
           e.EnvironmentName AS environmentName,
           ci.ChantURL AS chantURL,
           c.ChantName AS chantName,
           c.CategoryId AS categoryId,
           cat.CategoryName AS category,
           c.TextualOrigin AS textualOrigin,
           c.LikelyRecordingSource AS likelyRecordingSource,
           c.CopyrightStatus AS copyrightStatus
    FROM ChantItems ci
    JOIN Environments e ON e.EnvironmentId = ci.ChantEnvironmentItemId
    JOIN Chantings c ON c.ChantId = ci.ChantId
    LEFT JOIN Categories cat ON cat.CategoryId = c.CategoryId
    ORDER BY cat.CategoryName COLLATE NOCASE, c.ChantName COLLATE NOCASE,
             e.EnvironmentName COLLATE NOCASE
  `).all();
}

function listPlaybackChants(environmentName) {
  const environment = database.prepare(`
    SELECT EnvironmentId FROM Environments
    WHERE EnvironmentName = ? COLLATE NOCASE
  `).get(environmentName);
  if (!environment) {
    throw new Error(`Unknown chant environment "${environmentName}".`);
  }

  return database.prepare(`
    SELECT c.ChantName AS chantname,
           ci.ChantURL AS chanturl,
           cat.CategoryName AS category,
           c.TextualOrigin AS textualOrigin,
           c.LikelyRecordingSource AS likelyRecordingSource,
           c.CopyrightStatus AS copyrightStatus
    FROM ChantItems ci
    JOIN Chantings c ON c.ChantId = ci.ChantId
    LEFT JOIN Categories cat ON cat.CategoryId = c.CategoryId
    WHERE ci.ChantEnvironmentItemId = ?
    ORDER BY cat.CategoryName COLLATE NOCASE, c.ChantName COLLATE NOCASE
  `).all(environment.EnvironmentId);
}

module.exports = {
  assertMigrated,
  initializeDatabase,
  listEnvironments,
  listItems,
  listPlaybackChants,
  get db() {
    if (!database) throw new Error('Database has not been initialized.');
    return database;
  },
  close() {
    if (database) database.close();
  }
};
