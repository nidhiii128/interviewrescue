import { DatabaseSync } from 'node:sqlite';

export function openDb(file) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, hash TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS interviews (
      id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT, resume TEXT, jd TEXT, interview_at TEXT, daily_start TEXT, hours REAL,
      mode TEXT, topics TEXT, skipped TEXT DEFAULT '[]', partial TEXT DEFAULT '[]', built INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS blocks (
      id INTEGER PRIMARY KEY, interview_id INTEGER NOT NULL REFERENCES interviews(id) ON DELETE CASCADE,
      start TEXT, "end" TEXT, kind TEXT, topic_id INTEGER, status TEXT);
    CREATE TABLE IF NOT EXISTS history (
      id INTEGER PRIMARY KEY, block_id INTEGER NOT NULL REFERENCES blocks(id) ON DELETE CASCADE,
      status TEXT, at TEXT);
    CREATE TABLE IF NOT EXISTS refresh_tokens (
      jti TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires INTEGER NOT NULL, used_at INTEGER);
    CREATE TABLE IF NOT EXISTS mocks (
      id INTEGER PRIMARY KEY, interview_id INTEGER NOT NULL REFERENCES interviews(id) ON DELETE CASCADE,
      questions TEXT, answers TEXT, feedback TEXT, score REAL, created INTEGER);
    CREATE TABLE IF NOT EXISTS mentors (
      id INTEGER PRIMARY KEY, name TEXT, expertise TEXT, price INTEGER, active INTEGER DEFAULT 1);
    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      mentor_id INTEGER NOT NULL REFERENCES mentors(id), preferred TEXT, note TEXT,
      status TEXT DEFAULT 'requested', reply TEXT DEFAULT '');
    CREATE TABLE IF NOT EXISTS slots (
      id INTEGER PRIMARY KEY, mentor_id INTEGER NOT NULL REFERENCES mentors(id) ON DELETE CASCADE,
      start TEXT NOT NULL, booking_id INTEGER REFERENCES bookings(id) ON DELETE SET NULL, UNIQUE (mentor_id, start));
    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE SET NULL, interview_id INTEGER,
      order_id TEXT UNIQUE, payment_id TEXT, amount INTEGER, status TEXT, created INTEGER);
    CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      topic TEXT, comment TEXT, created INTEGER);
    CREATE TABLE IF NOT EXISTS study (
      interview_id INTEGER NOT NULL REFERENCES interviews(id) ON DELETE CASCADE, topic_id INTEGER NOT NULL,
      name TEXT NOT NULL, shared INTEGER DEFAULT 0, guide TEXT NOT NULL, sections TEXT DEFAULT '[]', known TEXT DEFAULT '[]',
      PRIMARY KEY (interview_id, topic_id));
    CREATE TABLE IF NOT EXISTS speech (
      interview_id INTEGER NOT NULL REFERENCES interviews(id) ON DELETE CASCADE, key TEXT NOT NULL, audio BLOB NOT NULL,
      PRIMARY KEY (interview_id, key));
    DROP TABLE IF EXISTS sessions;
  `);
  // Columns added after the first version, so existing accounts keep working.
  const add = (table, column, type) => {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
    }
  };
  add('users', 'role', "TEXT DEFAULT 'student'");
  add('users', 'token_version', 'INTEGER DEFAULT 0');
  add('users', 'last_seen', 'INTEGER DEFAULT 0');
  add('users', 'free_interview', 'INTEGER');
  add('interviews', 'paid', 'INTEGER DEFAULT 0');
  add('mentors', 'about', "TEXT DEFAULT ''");
  add('bookings', 'price', 'INTEGER DEFAULT 0'); // rupees, fixed when the slot is requested
  add('bookings', 'paid', 'INTEGER DEFAULT 0');
  add('mentors', 'email', "TEXT DEFAULT ''"); // the interviewer's own FrostPrep account
  add('mentors', 'link', "TEXT DEFAULT ''");
  add('mentors', 'minutes', 'INTEGER DEFAULT 30');
  add('bookings', 'topics', "TEXT DEFAULT '[]'");
  add('bookings', 'interview_id', 'INTEGER');
  add('bookings', 'share', 'INTEGER DEFAULT 0');
  add('bookings', 'created', 'INTEGER DEFAULT 0');
  add('payments', 'booking_id', 'INTEGER');
  add('interviews', 'study_min', 'INTEGER DEFAULT 45');
  add('interviews', 'break_min', 'INTEGER DEFAULT 10');
  add('users', 'verified', 'INTEGER DEFAULT 0');
  add('users', 'code_hash', 'TEXT');
  add('users', 'code_expires', 'INTEGER');
  add('users', 'code_tries', 'INTEGER DEFAULT 0');
  add('users', 'google_id', 'TEXT');
  add('users', 'has_password', 'INTEGER DEFAULT 1');
  return db;
}
