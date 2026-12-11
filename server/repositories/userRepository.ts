import type { SqliteDB } from '../db/database.ts';
import type { UserDTO, UserRole } from '../../shared/types.ts';

export interface UserRecord extends UserDTO {
  passwordHash: string;
}

interface RawUserRow {
  id: number;
  username: string;
  password_hash: string;
  full_name: string;
  role: UserRole;
  doctor_id: number | null;
  patient_id: number | null;
  is_active: number;
}

function mapUserRow(row: RawUserRow): UserRecord {
  return {
    id: row.id,
    username: row.username,
    passwordHash: row.password_hash,
    fullName: row.full_name,
    role: row.role,
    doctorId: row.doctor_id,
    patientId: row.patient_id ?? null,
    isActive: row.is_active === 1,
  };
}

export class UserRepository {
  private db: SqliteDB;

  constructor(db: SqliteDB) {
    this.db = db;
  }

  countUsers(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number };
    return row.count;
  }

  countStaffUsers(): number {
    const row = this.db
      .prepare("SELECT COUNT(*) AS count FROM users WHERE role IN ('admin', 'receptionist', 'doctor')")
      .get() as { count: number };
    return row.count;
  }

  countActiveAdmins(): number {
    const row = this.db
      .prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND is_active = 1")
      .get() as { count: number };
    return row.count;
  }

  findByUsername(username: string): UserRecord | null {
    const row = this.db
      .prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?)')
      .get(username) as RawUserRow | undefined;
    return row ? mapUserRow(row) : null;
  }

  findById(id: number): UserRecord | null {
    const row = this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as RawUserRow | undefined;
    return row ? mapUserRow(row) : null;
  }

  findByPatientId(patientId: number): UserRecord | null {
    const row = this.db
      .prepare('SELECT * FROM users WHERE patient_id = ?')
      .get(patientId) as RawUserRow | undefined;
    return row ? mapUserRow(row) : null;
  }

  listAll(): UserDTO[] {
    const rows = this.db
      .prepare(
        'SELECT id, username, password_hash, full_name, role, doctor_id, patient_id, is_active FROM users ORDER BY id ASC',
      )
      .all() as unknown as RawUserRow[];
    return rows.map((row) => {
      const { passwordHash: _ignored, ...dto } = mapUserRow(row);
      return dto;
    });
  }

  listStaff(): UserDTO[] {
    const rows = this.db
      .prepare(
        `SELECT id, username, password_hash, full_name, role, doctor_id, patient_id, is_active
         FROM users
         WHERE role IN ('admin', 'receptionist', 'doctor')
         ORDER BY id ASC`,
      )
      .all() as unknown as RawUserRow[];
    return rows.map((row) => {
      const { passwordHash: _ignored, ...dto } = mapUserRow(row);
      return dto;
    });
  }

  create(input: {
    username: string;
    passwordHash: string;
    fullName: string;
    role: UserRole;
    doctorId: number | null;
    patientId?: number | null;
    isActive?: boolean;
  }): UserDTO {
    const isActiveInt = input.isActive === false ? 0 : 1;
    const res = this.db
      .prepare(
        `INSERT INTO users (username, password_hash, full_name, role, doctor_id, patient_id, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.username,
        input.passwordHash,
        input.fullName,
        input.role,
        input.doctorId,
        input.patientId ?? null,
        isActiveInt,
      );
    const created = this.findById(Number(res.lastInsertRowid))!;
    const { passwordHash: _ignored, ...dto } = created;
    return dto;
  }

  update(
    id: number,
    fields: {
      fullName?: string;
      role?: UserRole;
      doctorId?: number | null;
      isActive?: boolean;
      passwordHash?: string;
    },
  ): UserDTO | null {
    const existing = this.findById(id);
    if (!existing) return null;

    this.db
      .prepare(
        `UPDATE users
         SET full_name = ?, role = ?, doctor_id = ?, is_active = ?, password_hash = ?
         WHERE id = ?`,
      )
      .run(
        fields.fullName ?? existing.fullName,
        fields.role ?? existing.role,
        fields.doctorId !== undefined ? fields.doctorId : existing.doctorId,
        fields.isActive !== undefined ? (fields.isActive ? 1 : 0) : existing.isActive ? 1 : 0,
        fields.passwordHash ?? existing.passwordHash,
        id,
      );

    const updated = this.findById(id)!;
    const { passwordHash: _ignored, ...dto } = updated;
    return dto;
  }

  createSession(tokenHash: string, userId: number, expiresAt: number): void {
    this.db
      .prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .run(tokenHash, userId, expiresAt, new Date().toISOString());
  }

  findSessionUser(tokenHash: string, nowMs: number): UserDTO | null {
    const row = this.db
      .prepare(
        `SELECT u.id, u.username, u.password_hash, u.full_name, u.role, u.doctor_id, u.patient_id, u.is_active, s.expires_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?`,
      )
      .get(tokenHash) as (RawUserRow & { expires_at: number }) | undefined;

    if (!row) return null;
    if (row.expires_at < nowMs || row.is_active !== 1) {
      this.deleteSession(tokenHash);
      return null;
    }

    const { passwordHash: _ignored, ...dto } = mapUserRow(row);
    return dto;
  }

  deleteSession(tokenHash: string): void {
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
  }

  deleteSessionsForUser(userId: number): void {
    this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }
}
