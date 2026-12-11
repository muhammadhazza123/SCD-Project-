import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from '../security/crypto.ts';

export type SqliteDB = DatabaseSync;

export function runInTransaction<T>(db: SqliteDB, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore secondary rollback errors
    }
    throw err;
  }
}

export function initializeDatabase(
  dbPath: string,
  options: { adminInitialPasscode?: string | null; seedDemoData?: boolean } = {},
): SqliteDB {
  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS doctors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      specialty TEXT,
      slot_duration_minutes INTEGER NOT NULL DEFAULT 30,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS patients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT,
      date_of_birth TEXT,
      notes TEXT,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'receptionist', 'doctor', 'patient')),
      doctor_id INTEGER REFERENCES doctors(id),
      patient_id INTEGER REFERENCES patients(id),
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS doctor_availability (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      doctor_id INTEGER NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
      weekday INTEGER NOT NULL CHECK(weekday BETWEEN 0 AND 6),
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      effective_from TEXT,
      effective_to TEXT
    );

    CREATE TABLE IF NOT EXISTS doctor_unavailable_periods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      doctor_id INTEGER NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
      start_at TEXT NOT NULL,
      end_at TEXT NOT NULL,
      reason TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL REFERENCES patients(id),
      doctor_id INTEGER NOT NULL REFERENCES doctors(id),
      start_at TEXT NOT NULL,
      end_at TEXT NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Scheduled' CHECK(status IN ('Scheduled', 'Confirmed', 'Completed', 'Cancelled', 'No-show')),
      cancellation_reason TEXT,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S', 'now'))
    );

    CREATE INDEX IF NOT EXISTS idx_appointment_doctor_time
      ON appointments(doctor_id, start_at, end_at, status);

    CREATE TABLE IF NOT EXISTS prescriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      appointment_id INTEGER NOT NULL REFERENCES appointments(id),
      author_user_id INTEGER NOT NULL REFERENCES users(id),
      medication TEXT NOT NULL,
      dosage TEXT NOT NULL,
      frequency TEXT,
      duration TEXT,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S', 'now'))
    );

    CREATE TABLE IF NOT EXISTS reminders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      appointment_id INTEGER NOT NULL REFERENCES appointments(id),
      due_at TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'in_app',
      status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending', 'Completed', 'Dismissed')),
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S', 'now'))
    );

    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id INTEGER REFERENCES users(id),
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id INTEGER,
      created_at TEXT NOT NULL,
      metadata TEXT
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  migrateUsersTableForPatientRole(db);

  const seedDemoData = options.seedDemoData !== false;
  if (seedDemoData) {
    seedSyntheticClinicDirectory(db);
  }

  // If CLINICCARE_ADMIN_PASSCODE is supplied via environment, seed initial staff accounts if none exist.
  if (options.adminInitialPasscode) {
    const userCount = db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number };
    if (userCount.count === 0) {
      seedInitialStaffAccounts(db, options.adminInitialPasscode, true);
    }
  }

  return db;
}

function migrateUsersTableForPatientRole(db: SqliteDB): void {
  const row = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'")
    .get() as { sql: string } | undefined;
  if (!row) return;
  const sql = row.sql || '';
  if (sql.includes("'patient'") && sql.includes('patient_id')) {
    return;
  }

  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    runInTransaction(db, () => {
      db.exec(`
        CREATE TABLE users_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL,
          full_name TEXT NOT NULL,
          role TEXT NOT NULL CHECK(role IN ('admin', 'receptionist', 'doctor', 'patient')),
          doctor_id INTEGER REFERENCES doctors(id),
          patient_id INTEGER REFERENCES patients(id),
          is_active INTEGER NOT NULL DEFAULT 1
        );
        INSERT INTO users_new (id, username, password_hash, full_name, role, doctor_id, patient_id, is_active)
        SELECT id, username, password_hash, full_name, role, doctor_id, NULL, is_active FROM users;
        DROP TABLE users;
        ALTER TABLE users_new RENAME TO users;
      `);
    });
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

function formatDateLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(base: Date, days: number): Date {
  const copy = new Date(base);
  copy.setDate(copy.getDate() + days);
  return copy;
}

export function seedInitialStaffAccounts(
  db: SqliteDB,
  passcode: string,
  includeDemoStaff: boolean,
  adminUsername = 'admin',
  adminFullName = 'Clinic Administrator',
): void {
  const hash = hashPassword(passcode);
  const insertUser = db.prepare(`
    INSERT INTO users (username, password_hash, full_name, role, doctor_id, is_active)
    VALUES (?, ?, ?, ?, ?, 1)
  `);

  insertUser.run(adminUsername, hash, adminFullName, 'admin', null);

  if (includeDemoStaff) {
    const firstDoctor = db
      .prepare('SELECT id, name FROM doctors ORDER BY id ASC LIMIT 1')
      .get() as { id: number; name: string } | undefined;
    const secondDoctor = db
      .prepare('SELECT id, name FROM doctors ORDER BY id ASC LIMIT 1 OFFSET 1')
      .get() as { id: number; name: string } | undefined;

    insertUser.run('receptionist', hash, 'Ayesha Tariq (Front Desk)', 'receptionist', null);
    if (firstDoctor) {
      insertUser.run('dr.sara', hash, firstDoctor.name, 'doctor', firstDoctor.id);
    }
    if (secondDoctor) {
      insertUser.run('dr.kamran', hash, secondDoctor.name, 'doctor', secondDoctor.id);
    }
  }
}

export function seedSyntheticClinicDirectory(db: SqliteDB): void {
  const doctorCount = db.prepare('SELECT COUNT(*) AS count FROM doctors').get() as { count: number };
  if (doctorCount.count > 0) {
    return;
  }

  runInTransaction(db, () => {
    const insertDoc = db.prepare(
      'INSERT INTO doctors (name, specialty, slot_duration_minutes, is_active) VALUES (?, ?, ?, ?)',
    );
    const d1 = Number(insertDoc.run('Dr. Sara Mahmood', 'General Practice', 30, 1).lastInsertRowid);
    const d2 = Number(insertDoc.run('Dr. Kamran Siddiqui', 'Internal Medicine', 30, 1).lastInsertRowid);
    const d3 = Number(insertDoc.run('Dr. Nadia Farooq', 'Pediatrics', 30, 1).lastInsertRowid);

    // Weekly recurring hours (Mon-Sat: weekdays 1..6, plus Sunday 0 for Dr. Sara morning demo flexibility)
    const insertAvail = db.prepare(
      'INSERT INTO doctor_availability (doctor_id, weekday, start_time, end_time) VALUES (?, ?, ?, ?)',
    );
    for (let weekday = 0; weekday <= 6; weekday++) {
      if (weekday >= 1 && weekday <= 5) {
        insertAvail.run(d1, weekday, '09:00', '17:00');
        insertAvail.run(d2, weekday, '10:00', '18:00');
        insertAvail.run(d3, weekday, '09:00', '15:00');
      } else if (weekday === 6) {
        insertAvail.run(d1, weekday, '09:00', '13:00');
        insertAvail.run(d3, weekday, '10:00', '14:00');
      }
    }

    const today = new Date();
    const todayStr = formatDateLocal(today);
    const tomorrowStr = formatDateLocal(addDays(today, 1));
    const dayAfterStr = formatDateLocal(addDays(today, 2));
    const yesterdayStr = formatDateLocal(addDays(today, -1));
    const nextWeekStr = formatDateLocal(addDays(today, 5));

    // Sample unavailable period (leave block next week)
    db.prepare(
      'INSERT INTO doctor_unavailable_periods (doctor_id, start_at, end_at, reason) VALUES (?, ?, ?, ?)',
    ).run(d2, `${nextWeekStr}T12:00:00`, `${nextWeekStr}T15:00:00`, 'Departmental review meeting');

    // Synthetic patient records only
    const insertPatient = db.prepare(
      'INSERT INTO patients (full_name, phone, email, date_of_birth, notes, is_active) VALUES (?, ?, ?, ?, ?, 1)',
    );
    const p1 = Number(
      insertPatient.run(
        'Zainab Malik',
        '+92-300-0100101',
        'zainab.malik@synthetic.example',
        '1991-04-12',
        'Synthetic demo patient — prefers morning slots.',
      ).lastInsertRowid,
    );
    const p2 = Number(
      insertPatient.run(
        'Bilal Ahmed',
        '+92-300-0100102',
        'bilal.ahmed@synthetic.example',
        '1985-09-23',
        'Synthetic demo patient — routine follow-up.',
      ).lastInsertRowid,
    );
    const p3 = Number(
      insertPatient.run(
        'Hira Qureshi',
        '+92-300-0100103',
        'hira.qureshi@synthetic.example',
        '1996-11-05',
        'Synthetic demo patient — annual checkup.',
      ).lastInsertRowid,
    );
    const p4 = Number(
      insertPatient.run(
        'Omar Raza',
        '+92-300-0100104',
        'omar.raza@synthetic.example',
        '2018-02-19',
        'Synthetic pediatric patient — guardian contact on file.',
      ).lastInsertRowid,
    );
    const p5 = Number(
      insertPatient.run(
        'Sanaullah Khan',
        '+92-300-0100105',
        'sanaullah.k@synthetic.example',
        '1974-07-30',
        'Synthetic demo patient — blood pressure monitoring.',
      ).lastInsertRowid,
    );

    const insertAppt = db.prepare(`
      INSERT INTO appointments (patient_id, doctor_id, start_at, end_at, reason, status, cancellation_reason, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
    `);

    const a1 = Number(
      insertAppt.run(
        p1,
        d1,
        `${yesterdayStr}T10:00:00`,
        `${yesterdayStr}T10:30:00`,
        'Routine wellness consultation',
        'Completed',
        null,
      ).lastInsertRowid,
    );
    const a2 = Number(
      insertAppt.run(
        p2,
        d2,
        `${yesterdayStr}T11:30:00`,
        `${yesterdayStr}T12:00:00`,
        'Follow-up blood pressure check',
        'No-show',
        null,
      ).lastInsertRowid,
    );
    const a3 = Number(
      insertAppt.run(
        p3,
        d1,
        `${todayStr}T10:00:00`,
        `${todayStr}T10:30:00`,
        'General checkup & lab review',
        'Confirmed',
        null,
      ).lastInsertRowid,
    );
    const a4 = Number(
      insertAppt.run(
        p4,
        d3,
        `${todayStr}T11:00:00`,
        `${todayStr}T11:30:00`,
        'Pediatric immunization review',
        'Scheduled',
        null,
      ).lastInsertRowid,
    );
    const a5 = Number(
      insertAppt.run(
        p5,
        d2,
        `${todayStr}T14:00:00`,
        `${todayStr}T14:30:00`,
        'Follow-up consultation',
        'Scheduled',
        null,
      ).lastInsertRowid,
    );
    const a6 = Number(
      insertAppt.run(
        p1,
        d1,
        `${tomorrowStr}T09:30:00`,
        `${tomorrowStr}T10:00:00`,
        'Follow-up review',
        'Scheduled',
        null,
      ).lastInsertRowid,
    );
    insertAppt.run(
      p2,
      d1,
      `${dayAfterStr}T10:30:00`,
      `${dayAfterStr}T11:00:00`,
      'General consultation',
      'Cancelled',
      'Patient requested afternoon reschedule',
    );

    const insertReminder = db.prepare(`
      INSERT INTO reminders (appointment_id, due_at, channel, status)
      VALUES (?, ?, 'in_app', ?)
    `);
    insertReminder.run(a1, `${yesterdayStr}T08:00:00`, 'Completed');
    insertReminder.run(a2, `${yesterdayStr}T09:30:00`, 'Dismissed');
    insertReminder.run(a3, `${todayStr}T08:00:00`, 'Pending');
    insertReminder.run(a4, `${todayStr}T09:00:00`, 'Pending');
    insertReminder.run(a5, `${todayStr}T12:00:00`, 'Pending');
    insertReminder.run(a6, `${tomorrowStr}T08:00:00`, 'Pending');

    db.prepare(`
      INSERT INTO audit_log (actor_id, action, entity_type, entity_id, created_at, metadata)
      VALUES (NULL, 'SEED_DIRECTORY', 'system', NULL, ?, ?)
    `).run(new Date().toISOString(), JSON.stringify({ note: 'Synthetic demonstration dataset initialized' }));
  });
}

export function checkDatabaseIntegrity(db: SqliteDB): { ok: boolean; result: string } {
  const row = db.prepare('PRAGMA integrity_check;').get() as { integrity_check: string };
  return {
    ok: row?.integrity_check === 'ok',
    result: row?.integrity_check ?? 'unknown',
  };
}
