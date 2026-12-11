import type { SqliteDB } from '../db/database.ts';
import type {
  DoctorAvailabilityDTO,
  DoctorDTO,
  DoctorUnavailableDTO,
} from '../../shared/types.ts';

interface RawDoctorRow {
  id: number;
  name: string;
  specialty: string | null;
  slot_duration_minutes: number;
  is_active: number;
}

interface RawAvailRow {
  id: number;
  doctor_id: number;
  weekday: number;
  start_time: string;
  end_time: string;
  effective_from: string | null;
  effective_to: string | null;
}

interface RawUnavailableRow {
  id: number;
  doctor_id: number;
  start_at: string;
  end_at: string;
  reason: string;
}

function mapDoctor(row: RawDoctorRow): DoctorDTO {
  return {
    id: row.id,
    name: row.name,
    specialty: row.specialty,
    slotDurationMinutes: row.slot_duration_minutes,
    isActive: row.is_active === 1,
  };
}

function mapAvail(row: RawAvailRow): DoctorAvailabilityDTO {
  return {
    id: row.id,
    doctorId: row.doctor_id,
    weekday: row.weekday,
    startTime: row.start_time,
    endTime: row.end_time,
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
  };
}

function mapUnavailable(row: RawUnavailableRow): DoctorUnavailableDTO {
  return {
    id: row.id,
    doctorId: row.doctor_id,
    startAt: row.start_at,
    endAt: row.end_at,
    reason: row.reason,
  };
}

export class DoctorRepository {
  private db: SqliteDB;

  constructor(db: SqliteDB) {
    this.db = db;
  }

  listAll(activeOnly = false): DoctorDTO[] {
    const rows = this.db
      .prepare(
        activeOnly
          ? 'SELECT * FROM doctors WHERE is_active = 1 ORDER BY name ASC'
          : 'SELECT * FROM doctors ORDER BY name ASC',
      )
      .all() as unknown as RawDoctorRow[];
    return rows.map(mapDoctor);
  }

  countActive(): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS count FROM doctors WHERE is_active = 1')
      .get() as { count: number };
    return row.count;
  }

  findById(id: number): DoctorDTO | null {
    const row = this.db.prepare('SELECT * FROM doctors WHERE id = ?').get(id) as RawDoctorRow | undefined;
    return row ? mapDoctor(row) : null;
  }

  create(input: {
    name: string;
    specialty: string | null;
    slotDurationMinutes: number;
  }): DoctorDTO {
    const res = this.db
      .prepare(
        'INSERT INTO doctors (name, specialty, slot_duration_minutes, is_active) VALUES (?, ?, ?, 1)',
      )
      .run(input.name, input.specialty, input.slotDurationMinutes);
    return this.findById(Number(res.lastInsertRowid))!;
  }

  update(
    id: number,
    fields: {
      name?: string;
      specialty?: string | null;
      slotDurationMinutes?: number;
      isActive?: boolean;
    },
  ): DoctorDTO | null {
    const existing = this.findById(id);
    if (!existing) return null;

    this.db
      .prepare(
        `UPDATE doctors
         SET name = ?, specialty = ?, slot_duration_minutes = ?, is_active = ?
         WHERE id = ?`,
      )
      .run(
        fields.name ?? existing.name,
        fields.specialty !== undefined ? fields.specialty : existing.specialty,
        fields.slotDurationMinutes ?? existing.slotDurationMinutes,
        fields.isActive !== undefined ? (fields.isActive ? 1 : 0) : existing.isActive ? 1 : 0,
        id,
      );
    return this.findById(id);
  }

  getAvailability(doctorId: number): DoctorAvailabilityDTO[] {
    const rows = this.db
      .prepare('SELECT * FROM doctor_availability WHERE doctor_id = ? ORDER BY weekday ASC, start_time ASC')
      .all(doctorId) as unknown as RawAvailRow[];
    return rows.map(mapAvail);
  }

  addAvailability(input: {
    doctorId: number;
    weekday: number;
    startTime: string;
    endTime: string;
    effectiveFrom: string | null;
    effectiveTo: string | null;
  }): DoctorAvailabilityDTO {
    const res = this.db
      .prepare(
        `INSERT INTO doctor_availability (doctor_id, weekday, start_time, end_time, effective_from, effective_to)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.doctorId,
        input.weekday,
        input.startTime,
        input.endTime,
        input.effectiveFrom,
        input.effectiveTo,
      );
    const row = this.db
      .prepare('SELECT * FROM doctor_availability WHERE id = ?')
      .get(Number(res.lastInsertRowid)) as unknown as RawAvailRow;
    return mapAvail(row);
  }

  deleteAvailability(id: number, doctorId: number): boolean {
    const res = this.db
      .prepare('DELETE FROM doctor_availability WHERE id = ? AND doctor_id = ?')
      .run(id, doctorId);
    return res.changes > 0;
  }

  getUnavailablePeriods(doctorId: number): DoctorUnavailableDTO[] {
    const rows = this.db
      .prepare('SELECT * FROM doctor_unavailable_periods WHERE doctor_id = ? ORDER BY start_at ASC')
      .all(doctorId) as unknown as RawUnavailableRow[];
    return rows.map(mapUnavailable);
  }

  addUnavailablePeriod(input: {
    doctorId: number;
    startAt: string;
    endAt: string;
    reason: string;
  }): DoctorUnavailableDTO {
    const res = this.db
      .prepare(
        `INSERT INTO doctor_unavailable_periods (doctor_id, start_at, end_at, reason)
         VALUES (?, ?, ?, ?)`,
      )
      .run(input.doctorId, input.startAt, input.endAt, input.reason);
    const row = this.db
      .prepare('SELECT * FROM doctor_unavailable_periods WHERE id = ?')
      .get(Number(res.lastInsertRowid)) as unknown as RawUnavailableRow;
    return mapUnavailable(row);
  }

  deleteUnavailablePeriod(id: number, doctorId: number): boolean {
    const res = this.db
      .prepare('DELETE FROM doctor_unavailable_periods WHERE id = ? AND doctor_id = ?')
      .run(id, doctorId);
    return res.changes > 0;
  }
}
