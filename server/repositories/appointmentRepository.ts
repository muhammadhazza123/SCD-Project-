import type { SqliteDB } from '../db/database.ts';
import type { AppointmentDTO, AppointmentStatus } from '../../shared/types.ts';

interface RawAppointmentRow {
  id: number;
  patient_id: number;
  patient_name: string;
  patient_phone: string;
  doctor_id: number;
  doctor_name: string;
  doctor_specialty: string | null;
  start_at: string;
  end_at: string;
  reason: string;
  status: AppointmentStatus;
  cancellation_reason: string | null;
  created_by: number | null;
  created_at: string;
  prescription_count: number;
}

function mapAppointment(row: RawAppointmentRow): AppointmentDTO {
  return {
    id: row.id,
    patientId: row.patient_id,
    patientName: row.patient_name,
    patientPhone: row.patient_phone,
    doctorId: row.doctor_id,
    doctorName: row.doctor_name,
    doctorSpecialty: row.doctor_specialty,
    startAt: row.start_at,
    endAt: row.end_at,
    reason: row.reason,
    status: row.status,
    cancellationReason: row.cancellation_reason,
    createdBy: row.created_by,
    createdAt: row.created_at,
    prescriptionCount: row.prescription_count,
  };
}

const BASE_SELECT = `
  SELECT
    a.id,
    a.patient_id,
    p.full_name AS patient_name,
    p.phone AS patient_phone,
    a.doctor_id,
    d.name AS doctor_name,
    d.specialty AS doctor_specialty,
    a.start_at,
    a.end_at,
    a.reason,
    a.status,
    a.cancellation_reason,
    a.created_by,
    a.created_at,
    (SELECT COUNT(*) FROM prescriptions pr WHERE pr.appointment_id = a.id) AS prescription_count
  FROM appointments a
  JOIN patients p ON p.id = a.patient_id
  JOIN doctors d ON d.id = a.doctor_id
`;

export class AppointmentRepository {
  private db: SqliteDB;

  constructor(db: SqliteDB) {
    this.db = db;
  }

  findById(id: number): AppointmentDTO | null {
    const row = this.db
      .prepare(`${BASE_SELECT} WHERE a.id = ?`)
      .get(id) as RawAppointmentRow | undefined;
    return row ? mapAppointment(row) : null;
  }

  listFiltered(filters: {
    date?: string;
    dateFrom?: string;
    dateTo?: string;
    doctorId?: number;
    patientId?: number;
    status?: string;
    limit?: number;
  }): AppointmentDTO[] {
    const clauses: string[] = ['1=1'];
    const params: Array<string | number> = [];

    if (filters.date) {
      clauses.push('substr(a.start_at, 1, 10) = ?');
      params.push(filters.date);
    }
    if (filters.dateFrom) {
      clauses.push('substr(a.start_at, 1, 10) >= ?');
      params.push(filters.dateFrom);
    }
    if (filters.dateTo) {
      clauses.push('substr(a.start_at, 1, 10) <= ?');
      params.push(filters.dateTo);
    }
    if (filters.doctorId) {
      clauses.push('a.doctor_id = ?');
      params.push(filters.doctorId);
    }
    if (filters.patientId) {
      clauses.push('a.patient_id = ?');
      params.push(filters.patientId);
    }
    if (filters.status && filters.status !== 'All') {
      clauses.push('a.status = ?');
      params.push(filters.status);
    }

    const limit = Math.min(Math.max(filters.limit ?? 200, 1), 500);
    params.push(limit);

    const rows = this.db
      .prepare(`${BASE_SELECT} WHERE ${clauses.join(' AND ')} ORDER BY a.start_at ASC LIMIT ?`)
      .all(...params) as unknown as RawAppointmentRow[];
    return rows.map(mapAppointment);
  }

  findActiveOverlaps(
    doctorId: number,
    startAt: string,
    endAt: string,
    excludeAppointmentId?: number,
  ): AppointmentDTO[] {
    const excludeClause = excludeAppointmentId ? 'AND a.id != ?' : '';
    const params: Array<string | number> = [doctorId, endAt, startAt];
    if (excludeAppointmentId) params.push(excludeAppointmentId);

    const rows = this.db
      .prepare(
        `${BASE_SELECT}
         WHERE a.doctor_id = ?
           AND a.status NOT IN ('Cancelled', 'No-show')
           AND a.start_at < ?
           AND a.end_at > ?
           ${excludeClause}`,
      )
      .all(...params) as unknown as RawAppointmentRow[];
    return rows.map(mapAppointment);
  }

  create(input: {
    patientId: number;
    doctorId: number;
    startAt: string;
    endAt: string;
    reason: string;
    createdBy: number | null;
  }): AppointmentDTO {
    const res = this.db
      .prepare(
        `INSERT INTO appointments (patient_id, doctor_id, start_at, end_at, reason, status, created_by)
         VALUES (?, ?, ?, ?, ?, 'Scheduled', ?)`,
      )
      .run(
        input.patientId,
        input.doctorId,
        input.startAt,
        input.endAt,
        input.reason,
        input.createdBy,
      );
    return this.findById(Number(res.lastInsertRowid))!;
  }

  updateSchedule(id: number, startAt: string, endAt: string, reason?: string): AppointmentDTO | null {
    const existing = this.findById(id);
    if (!existing) return null;

    this.db
      .prepare(
        `UPDATE appointments
         SET start_at = ?, end_at = ?, reason = ?, status = CASE WHEN status = 'Confirmed' THEN 'Scheduled' ELSE status END
         WHERE id = ?`,
      )
      .run(startAt, endAt, reason ?? existing.reason, id);
    return this.findById(id);
  }

  updateStatus(
    id: number,
    status: AppointmentStatus,
    cancellationReason: string | null = null,
  ): AppointmentDTO | null {
    this.db
      .prepare(
        `UPDATE appointments
         SET status = ?, cancellation_reason = COALESCE(?, cancellation_reason)
         WHERE id = ?`,
      )
      .run(status, cancellationReason, id);
    return this.findById(id);
  }

  countMetrics(todayStr: string, nowIso: string, doctorId?: number, patientId?: number): {
    todayAppointments: number;
    upcomingAppointments: number;
  } {
    const extraClauses: string[] = [];
    const extraParams: Array<string | number> = [];
    if (doctorId) {
      extraClauses.push('AND doctor_id = ?');
      extraParams.push(doctorId);
    }
    if (patientId) {
      extraClauses.push('AND patient_id = ?');
      extraParams.push(patientId);
    }
    const extraSql = extraClauses.join(' ');

    const todayRow = this.db
      .prepare(
        `SELECT COUNT(*) AS count FROM appointments
         WHERE substr(start_at, 1, 10) = ?
           AND status NOT IN ('Cancelled')
           ${extraSql}`,
      )
      .get(todayStr, ...extraParams) as { count: number };

    const upcomingRow = this.db
      .prepare(
        `SELECT COUNT(*) AS count FROM appointments
         WHERE start_at >= ?
           AND status IN ('Scheduled', 'Confirmed')
           ${extraSql}`,
      )
      .get(nowIso, ...extraParams) as { count: number };

    return {
      todayAppointments: todayRow.count,
      upcomingAppointments: upcomingRow.count,
    };
  }
}
