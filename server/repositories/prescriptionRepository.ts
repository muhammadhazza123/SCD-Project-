import type { SqliteDB } from '../db/database.ts';
import type { PrescriptionDTO } from '../../shared/types.ts';

interface RawPrescriptionRow {
  id: number;
  appointment_id: number;
  author_user_id: number;
  author_name: string;
  medication: string;
  dosage: string;
  frequency: string | null;
  duration: string | null;
  notes: string | null;
  created_at: string;
}

function mapPrescription(row: RawPrescriptionRow): PrescriptionDTO {
  return {
    id: row.id,
    appointmentId: row.appointment_id,
    authorUserId: row.author_user_id,
    authorName: row.author_name,
    medication: row.medication,
    dosage: row.dosage,
    frequency: row.frequency,
    duration: row.duration,
    notes: row.notes,
    createdAt: row.created_at,
  };
}

export class PrescriptionRepository {
  private db: SqliteDB;

  constructor(db: SqliteDB) {
    this.db = db;
  }

  listByAppointment(appointmentId: number): PrescriptionDTO[] {
    const rows = this.db
      .prepare(
        `SELECT pr.*, u.full_name AS author_name
         FROM prescriptions pr
         JOIN users u ON u.id = pr.author_user_id
         WHERE pr.appointment_id = ?
         ORDER BY pr.id DESC`,
      )
      .all(appointmentId) as unknown as RawPrescriptionRow[];
    return rows.map(mapPrescription);
  }

  create(input: {
    appointmentId: number;
    authorUserId: number;
    medication: string;
    dosage: string;
    frequency: string | null;
    duration: string | null;
    notes: string | null;
  }): PrescriptionDTO {
    const res = this.db
      .prepare(
        `INSERT INTO prescriptions (appointment_id, author_user_id, medication, dosage, frequency, duration, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.appointmentId,
        input.authorUserId,
        input.medication,
        input.dosage,
        input.frequency,
        input.duration,
        input.notes,
      );

    const row = this.db
      .prepare(
        `SELECT pr.*, u.full_name AS author_name
         FROM prescriptions pr
         JOIN users u ON u.id = pr.author_user_id
         WHERE pr.id = ?`,
      )
      .get(Number(res.lastInsertRowid)) as unknown as RawPrescriptionRow;
    return mapPrescription(row);
  }
}
