const sqlite3 = require("sqlite3").verbose();

const db = new sqlite3.Database("./chat.db", (err) => {
  if (err) {
    console.error("Ошибка подключения к БД:", err);
  } else {
    console.log("Подключено к SQLite");
  }
});

db.serialize(() => {
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      passwordHash TEXT NOT NULL,
      avatar TEXT DEFAULT '',
      secretQuestion TEXT NOT NULL,
      secretAnswerHash TEXT NOT NULL,
      failedAttempts INTEGER DEFAULT 0,
      lockUntil TEXT DEFAULT NULL,
      lockLevel INTEGER DEFAULT 0,
      sessionVersion INTEGER DEFAULT 0,
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS rooms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId INTEGER NOT NULL,
      text TEXT DEFAULT '',
      room TEXT NOT NULL,
      time TEXT NOT NULL,
      image TEXT DEFAULT '',
      FOREIGN KEY(userId) REFERENCES users(id)
    )
  `);

  db.run(`INSERT OR IGNORE INTO rooms (name) VALUES ('Флуд')`);
  db.run(`INSERT OR IGNORE INTO rooms (name) VALUES ('Важное')`);
  db.run(`INSERT OR IGNORE INTO rooms (name) VALUES ('Рабочий чат')`);
});

module.exports = db;