import type { SqliteDB } from '../db/database.ts';
import type { AppointmentStatus, ReminderDTO, ReminderStatus } from '../../shared/types.ts';

interface RawReminderRow {
  id: number;
  appointment_id: number;
  patient_id: number;
  patient_name: string;
  doctor_name: string;
  doctor_id: number;
  appointment_start_at: string;
  appointment_status: AppointmentStatus;
  due_at: string;
  channel: string;
  status: ReminderStatus;
  created_at: string;
}

function mapReminder(row: RawReminderRow): ReminderDTO {
  return {
    id: row.id,
    appointmentId: row.appointment_id,
    patientId: row.patient_id,
    patientName: row.patient_name,
    doctorName: row.doctor_name,
    doctorId: row.doctor_id,
    appointmentStartAt: row.appointment_start_at,
    appointmentStatus: row.appointment_status,
    dueAt: row.due_at,
    channel: row.channel,
    status: row.status,
    createdAt: row.created_at,
  };
}

const BASE_REMINDER_SELECT = `
  SELECT
    r.id,
    r.appointment_id,
    a.patient_id,
    p.full_name AS patient_name,
    d.name AS doctor_name,
    a.doctor_id,
    a.start_at AS appointment_start_at,
    a.status AS appointment_status,
    r.due_at,
    r.channel,
    r.status,
    r.created_at
  FROM reminders r
  JOIN appointments a ON a.id = r.appointment_id
  JOIN patients p ON p.id = a.patient_id
  JOIN doctors d ON d.id = a.doctor_id
`;

export class ReminderRepository {
  private db: SqliteDB;

  constructor(db: SqliteDB) {
    this.db = db;
  }

  findById(id: number): ReminderDTO | null {
    const row = this.db
      .prepare(`${BASE_REMINDER_SELECT} WHERE r.id = ?`)
      .get(id) as RawReminderRow | undefined;
    return row ? mapReminder(row) : null;
  }

  list(
    filters: {
      status?: ReminderStatus | 'All';
      doctorId?: number;
      patientId?: number;
      limit?: number;
    } = {},
  ): ReminderDTO[] {
    const clauses: string[] = ['1=1'];
    const params: Array<string | number> = [];

    if (filters.status && filters.status !== 'All') {
      clauses.push('r.status = ?');
      params.push(filters.status);
    }
    if (filters.doctorId) {
      clauses.push('a.doctor_id = ?');
      params.push(filters.doctorId);
    }
    if (filters.patientId) {
      clauses.push('a.patient_id = ?');
      params.push(filters.patientId);
    }

    const limit = Math.min(Math.max(filters.limit ?? 100, 1), 300);
    params.push(limit);

    const rows = this.db
      .prepare(`${BASE_REMINDER_SELECT} WHERE ${clauses.join(' AND ')} ORDER BY r.due_at ASC LIMIT ?`)
      .all(...params) as unknown as RawReminderRow[];
    return rows.map(mapReminder);
  }

  countPending(doctorId?: number, patientId?: number): number {
    if (doctorId || patientId) {
      const clauses: string[] = ["r.status = 'Pending'"];
      const params: number[] = [];
      if (doctorId) {
        clauses.push('a.doctor_id = ?');
        params.push(doctorId);
      }
      if (patientId) {
        clauses.push('a.patient_id = ?');
        params.push(patientId);
      }
      const row = this.db
        .prepare(
          `SELECT COUNT(*) AS count FROM reminders r
           JOIN appointments a ON a.id = r.appointment_id
           WHERE ${clauses.join(' AND ')}`,
        )
        .get(...params) as { count: number };
      return row.count;
    }
    const row = this.db
      .prepare("SELECT COUNT(*) AS count FROM reminders WHERE status = 'Pending'")
      .get() as { count: number };
    return row.count;
  }

  create(appointmentId: number, dueAt: string, channel = 'in_app'): ReminderDTO {
    const res = this.db
      .prepare(
        `INSERT INTO reminders (appointment_id, due_at, channel, status)
         VALUES (?, ?, ?, 'Pending')`,
      )
      .run(appointmentId, dueAt, channel);
    return this.findById(Number(res.lastInsertRowid))!;
  }

  dismissPendingForAppointment(appointmentId: number): void {
    this.db
      .prepare(
        `UPDATE reminders SET status = 'Dismissed'
         WHERE appointment_id = ? AND status = 'Pending'`,
      )
      .run(appointmentId);
  }

  updateStatus(id: number, status: ReminderStatus): ReminderDTO | null {
    this.db.prepare('UPDATE reminders SET status = ? WHERE id = ?').run(status, id);
    return this.findById(id);
  }
}
