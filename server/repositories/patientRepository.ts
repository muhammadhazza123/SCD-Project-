import type { SqliteDB } from '../db/database.ts';
import type { PatientDTO } from '../../shared/types.ts';

interface RawPatientRow {
  id: number;
  full_name: string;
  phone: string;
  email: string | null;
  date_of_birth: string | null;
  notes: string | null;
  is_active: number;
  appointment_count?: number;
}

function mapPatient(row: RawPatientRow): PatientDTO {
  return {
    id: row.id,
    fullName: row.full_name,
    phone: row.phone,
    email: row.email,
    dateOfBirth: row.date_of_birth,
    notes: row.notes,
    isActive: row.is_active === 1,
    appointmentCount: row.appointment_count,
  };
}

export class PatientRepository {
  private db: SqliteDB;

  constructor(db: SqliteDB) {
    this.db = db;
  }

  search(query = '', includeInactive = false, limit = 100): PatientDTO[] {
    const cleanQuery = query.trim();
    const boundedLimit = Math.min(Math.max(limit, 1), 200);
    const activeClause = includeInactive ? '' : 'AND p.is_active = 1';

    if (!cleanQuery) {
      const rows = this.db
        .prepare(
          `SELECT p.*, COUNT(a.id) AS appointment_count
           FROM patients p
           LEFT JOIN appointments a ON a.patient_id = p.id
           WHERE 1=1 ${activeClause}
           GROUP BY p.id
           ORDER BY p.id DESC
           LIMIT ?`,
        )
        .all(boundedLimit) as unknown as RawPatientRow[];
      return rows.map(mapPatient);
    }

    const pattern = `%${cleanQuery}%`;
    const numericId = /^\d+$/.test(cleanQuery) ? Number(cleanQuery) : -1;
    const rows = this.db
      .prepare(
        `SELECT p.*, COUNT(a.id) AS appointment_count
         FROM patients p
         LEFT JOIN appointments a ON a.patient_id = p.id
         WHERE (p.full_name LIKE ? OR p.phone LIKE ? OR COALESCE(p.email, '') LIKE ? OR p.id = ?)
         ${activeClause}
         GROUP BY p.id
         ORDER BY p.full_name ASC
         LIMIT ?`,
      )
      .all(pattern, pattern, pattern, numericId, boundedLimit) as unknown as RawPatientRow[];
    return rows.map(mapPatient);
  }

  findById(id: number): PatientDTO | null {
    const row = this.db
      .prepare(
        `SELECT p.*, COUNT(a.id) AS appointment_count
         FROM patients p
         LEFT JOIN appointments a ON a.patient_id = p.id
         WHERE p.id = ?
         GROUP BY p.id`,
      )
      .get(id) as RawPatientRow | undefined;
    return row ? mapPatient(row) : null;
  }

  findByPhone(phone: string): PatientDTO | null {
    const row = this.db
      .prepare('SELECT * FROM patients WHERE phone = ?')
      .get(phone) as RawPatientRow | undefined;
    return row ? mapPatient(row) : null;
  }

  countActive(): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS count FROM patients WHERE is_active = 1')
      .get() as { count: number };
    return row.count;
  }

  create(input: {
    fullName: string;
    phone: string;
    email: string | null;
    dateOfBirth: string | null;
    notes: string | null;
  }): PatientDTO {
    const res = this.db
      .prepare(
        `INSERT INTO patients (full_name, phone, email, date_of_birth, notes, is_active)
         VALUES (?, ?, ?, ?, ?, 1)`,
      )
      .run(input.fullName, input.phone, input.email, input.dateOfBirth, input.notes);
    return this.findById(Number(res.lastInsertRowid))!;
  }

  update(
    id: number,
    fields: {
      fullName?: string;
      phone?: string;
      email?: string | null;
      dateOfBirth?: string | null;
      notes?: string | null;
      isActive?: boolean;
    },
  ): PatientDTO | null {
    const existing = this.findById(id);
    if (!existing) return null;

    this.db
      .prepare(
        `UPDATE patients
         SET full_name = ?, phone = ?, email = ?, date_of_birth = ?, notes = ?, is_active = ?
         WHERE id = ?`,
      )
      .run(
        fields.fullName ?? existing.fullName,
        fields.phone ?? existing.phone,
        fields.email !== undefined ? fields.email : existing.email,
        fields.dateOfBirth !== undefined ? fields.dateOfBirth : existing.dateOfBirth,
        fields.notes !== undefined ? fields.notes : existing.notes,
        fields.isActive !== undefined ? (fields.isActive ? 1 : 0) : existing.isActive ? 1 : 0,
        id,
      );

    return this.findById(id);
  }
}
