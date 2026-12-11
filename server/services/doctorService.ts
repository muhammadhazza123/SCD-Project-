import { runInTransaction, type SqliteDB } from '../db/database.ts';
import { ForbiddenError, NotFoundError, ValidationError } from '../errors.ts';
import { AppointmentRepository } from '../repositories/appointmentRepository.ts';
import { AuditRepository } from '../repositories/auditRepository.ts';
import { DoctorRepository } from '../repositories/doctorRepository.ts';
import type {
  DoctorAvailabilityDTO,
  DoctorDTO,
  DoctorUnavailableDTO,
  TimeSlotDTO,
  UserDTO,
} from '../../shared/types.ts';
import {
  formatLocalDateTime,
  parseLocalDateTime,
  parsePositiveInt,
  validateDateString,
  validateTimeHHMM,
} from './validation.ts';

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function fromMinutes(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export class DoctorService {
  private db: SqliteDB;
  private doctors: DoctorRepository;
  private appointments: AppointmentRepository;
  private audit: AuditRepository;

  constructor(db: SqliteDB) {
    this.db = db;
    this.doctors = new DoctorRepository(db);
    this.appointments = new AppointmentRepository(db);
    this.audit = new AuditRepository(db);
  }

  listDoctors(activeOnly = false): DoctorDTO[] {
    return this.doctors.listAll(activeOnly);
  }

  createDoctor(
    actor: UserDTO,
    input: { name?: unknown; specialty?: unknown; slotDurationMinutes?: unknown },
  ): DoctorDTO {
    if (actor.role !== 'admin') {
      throw new ForbiddenError('Only administrators may create doctor profiles.');
    }

    const name = String(input.name ?? '').trim();
    const specialty = String(input.specialty ?? '').trim() || null;
    const slotDurationMinutes =
      input.slotDurationMinutes !== undefined && input.slotDurationMinutes !== ''
        ? parsePositiveInt(input.slotDurationMinutes, 'slotDurationMinutes')
        : 30;

    const fieldErrors: Record<string, string> = {};
    if (name.length < 2 || name.length > 100) {
      fieldErrors.name = 'Doctor name is required (2–100 characters).';
    }
    if (slotDurationMinutes < 10 || slotDurationMinutes > 120) {
      fieldErrors.slotDurationMinutes = 'Slot duration must be between 10 and 120 minutes.';
    }
    if (Object.keys(fieldErrors).length > 0) {
      throw new ValidationError('Invalid doctor details.', fieldErrors);
    }

    return runInTransaction(this.db, () => {
      const created = this.doctors.create({ name, specialty, slotDurationMinutes });
      this.audit.append({
        actorId: actor.id,
        action: 'DOCTOR_CREATED',
        entityType: 'doctor',
        entityId: created.id,
        metadata: { name: created.name, specialty: created.specialty },
      });
      return created;
    });
  }

  updateDoctor(
    actor: UserDTO,
    doctorIdRaw: unknown,
    input: {
      name?: unknown;
      specialty?: unknown;
      slotDurationMinutes?: unknown;
      isActive?: unknown;
    },
  ): DoctorDTO {
    if (actor.role !== 'admin') {
      throw new ForbiddenError('Only administrators may update doctor profiles.');
    }

    const doctorId = parsePositiveInt(doctorIdRaw, 'doctorId');
    const existing = this.doctors.findById(doctorId);
    if (!existing) {
      throw new NotFoundError('Doctor profile not found.');
    }

    const name = input.name !== undefined ? String(input.name).trim() : existing.name;
    const specialty =
      input.specialty !== undefined
        ? String(input.specialty ?? '').trim() || null
        : existing.specialty;
    const slotDurationMinutes =
      input.slotDurationMinutes !== undefined
        ? parsePositiveInt(input.slotDurationMinutes, 'slotDurationMinutes')
        : existing.slotDurationMinutes;
    const isActive = input.isActive !== undefined ? Boolean(input.isActive) : existing.isActive;

    if (name.length < 2 || name.length > 100) {
      throw new ValidationError('Doctor name must be 2–100 characters.', {
        name: 'Doctor name must be 2–100 characters.',
      });
    }
    if (slotDurationMinutes < 10 || slotDurationMinutes > 120) {
      throw new ValidationError('Slot duration must be between 10 and 120 minutes.', {
        slotDurationMinutes: 'Slot duration must be between 10 and 120 minutes.',
      });
    }

    return runInTransaction(this.db, () => {
      const updated = this.doctors.update(doctorId, {
        name,
        specialty,
        slotDurationMinutes,
        isActive,
      })!;
      this.audit.append({
        actorId: actor.id,
        action: 'DOCTOR_UPDATED',
        entityType: 'doctor',
        entityId: updated.id,
        metadata: { isActive: updated.isActive },
      });
      return updated;
    });
  }

  getSchedule(doctorIdRaw: unknown): {
    doctor: DoctorDTO;
    availability: DoctorAvailabilityDTO[];
    unavailablePeriods: DoctorUnavailableDTO[];
  } {
    const doctorId = parsePositiveInt(doctorIdRaw, 'doctorId');
    const doctor = this.doctors.findById(doctorId);
    if (!doctor) {
      throw new NotFoundError('Doctor profile not found.');
    }
    return {
      doctor,
      availability: this.doctors.getAvailability(doctorId),
      unavailablePeriods: this.doctors.getUnavailablePeriods(doctorId),
    };
  }

  addAvailability(
    actor: UserDTO,
    doctorIdRaw: unknown,
    input: {
      weekday?: unknown;
      startTime?: unknown;
      endTime?: unknown;
      effectiveFrom?: unknown;
      effectiveTo?: unknown;
    },
  ): DoctorAvailabilityDTO {
    if (actor.role !== 'admin') {
      throw new ForbiddenError('Only administrators may configure doctor working hours.');
    }

    const doctorId = parsePositiveInt(doctorIdRaw, 'doctorId');
    if (!this.doctors.findById(doctorId)) {
      throw new NotFoundError('Doctor profile not found.');
    }

    const weekday = Number(input.weekday);
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) {
      throw new ValidationError('Weekday must be between 0 (Sunday) and 6 (Saturday).', {
        weekday: 'Select a valid day of the week.',
      });
    }

    const startTime = validateTimeHHMM(input.startTime, 'startTime');
    const endTime = validateTimeHHMM(input.endTime, 'endTime');
    if (toMinutes(startTime) >= toMinutes(endTime)) {
      throw new ValidationError('Start time must be earlier than end time.', {
        endTime: 'End time must be after start time.',
      });
    }

    const effectiveFrom =
      input.effectiveFrom && String(input.effectiveFrom).trim()
        ? validateDateString(input.effectiveFrom, 'effectiveFrom')
        : null;
    const effectiveTo =
      input.effectiveTo && String(input.effectiveTo).trim()
        ? validateDateString(input.effectiveTo, 'effectiveTo')
        : null;
    if (effectiveFrom && effectiveTo && effectiveFrom > effectiveTo) {
      throw new ValidationError('Effective start date must be on or before end date.');
    }

    return runInTransaction(this.db, () => {
      const created = this.doctors.addAvailability({
        doctorId,
        weekday,
        startTime,
        endTime,
        effectiveFrom,
        effectiveTo,
      });
      this.audit.append({
        actorId: actor.id,
        action: 'DOCTOR_AVAILABILITY_ADDED',
        entityType: 'doctor',
        entityId: doctorId,
        metadata: { weekday, startTime, endTime },
      });
      return created;
    });
  }

  deleteAvailability(actor: UserDTO, doctorIdRaw: unknown, availIdRaw: unknown): void {
    if (actor.role !== 'admin') {
      throw new ForbiddenError('Only administrators may modify doctor working hours.');
    }
    const doctorId = parsePositiveInt(doctorIdRaw, 'doctorId');
    const availId = parsePositiveInt(availIdRaw, 'availabilityId');

    runInTransaction(this.db, () => {
      const deleted = this.doctors.deleteAvailability(availId, doctorId);
      if (!deleted) {
        throw new NotFoundError('Availability window not found.');
      }
      this.audit.append({
        actorId: actor.id,
        action: 'DOCTOR_AVAILABILITY_REMOVED',
        entityType: 'doctor',
        entityId: doctorId,
        metadata: { availabilityId: availId },
      });
    });
  }

  addUnavailablePeriod(
    actor: UserDTO,
    doctorIdRaw: unknown,
    input: { startAt?: unknown; endAt?: unknown; reason?: unknown },
  ): DoctorUnavailableDTO {
    if (actor.role !== 'admin') {
      throw new ForbiddenError('Only administrators may add unavailable periods.');
    }
    const doctorId = parsePositiveInt(doctorIdRaw, 'doctorId');
    if (!this.doctors.findById(doctorId)) {
      throw new NotFoundError('Doctor profile not found.');
    }

    const startParsed = parseLocalDateTime(input.startAt, 'startAt');
    const endParsed = parseLocalDateTime(input.endAt, 'endAt');
    const reason = String(input.reason ?? '').trim();

    if (startParsed.dateObj >= endParsed.dateObj) {
      throw new ValidationError('Unavailable end time must be after start time.', {
        endAt: 'End time must be after start time.',
      });
    }
    if (reason.length < 2 || reason.length > 200) {
      throw new ValidationError('Reason is required (2–200 characters).', {
        reason: 'Provide a reason for the unavailable period.',
      });
    }

    return runInTransaction(this.db, () => {
      const created = this.doctors.addUnavailablePeriod({
        doctorId,
        startAt: startParsed.isoLocal,
        endAt: endParsed.isoLocal,
        reason,
      });
      this.audit.append({
        actorId: actor.id,
        action: 'DOCTOR_UNAVAILABLE_ADDED',
        entityType: 'doctor',
        entityId: doctorId,
        metadata: { startAt: created.startAt, endAt: created.endAt },
      });
      return created;
    });
  }

  deleteUnavailablePeriod(actor: UserDTO, doctorIdRaw: unknown, periodIdRaw: unknown): void {
    if (actor.role !== 'admin') {
      throw new ForbiddenError('Only administrators may remove unavailable periods.');
    }
    const doctorId = parsePositiveInt(doctorIdRaw, 'doctorId');
    const periodId = parsePositiveInt(periodIdRaw, 'periodId');

    runInTransaction(this.db, () => {
      const deleted = this.doctors.deleteUnavailablePeriod(periodId, doctorId);
      if (!deleted) {
        throw new NotFoundError('Unavailable period not found.');
      }
      this.audit.append({
        actorId: actor.id,
        action: 'DOCTOR_UNAVAILABLE_REMOVED',
        entityType: 'doctor',
        entityId: doctorId,
        metadata: { periodId },
      });
    });
  }

  isWithinDoctorSchedule(
    doctorId: number,
    startAt: string,
    endAt: string,
  ): { ok: boolean; reason?: string } {
    const startParsed = parseLocalDateTime(startAt, 'startAt');
    const endParsed = parseLocalDateTime(endAt, 'endAt');

    if (startParsed.dateStr !== endParsed.dateStr) {
      return { ok: false, reason: 'Appointments must start and end on the same day.' };
    }

    const weekday = startParsed.dateObj.getDay();
    const startMin = toMinutes(startParsed.timeHHMM);
    const endMin = toMinutes(endParsed.timeHHMM);

    const windows = this.doctors
      .getAvailability(doctorId)
      .filter((w) => {
        if (w.weekday !== weekday) return false;
        if (w.effectiveFrom && startParsed.dateStr < w.effectiveFrom) return false;
        if (w.effectiveTo && startParsed.dateStr > w.effectiveTo) return false;
        return true;
      });

    const fitsWindow = windows.some(
      (w) => startMin >= toMinutes(w.startTime) && endMin <= toMinutes(w.endTime),
    );

    if (!fitsWindow) {
      return { ok: false, reason: "Requested time falls outside the doctor's working hours." };
    }

    const unavailable = this.doctors.getUnavailablePeriods(doctorId);
    const blocked = unavailable.find(
      (u) => u.startAt < endParsed.isoLocal && u.endAt > startParsed.isoLocal,
    );
    if (blocked) {
      return {
        ok: false,
        reason: `Doctor is unavailable during this period (${blocked.reason}).`,
      };
    }

    return { ok: true };
  }

  getAvailableSlots(
    doctorIdRaw: unknown,
    dateRaw: unknown,
    durationRaw?: unknown,
    excludeAppointmentIdRaw?: unknown,
  ): TimeSlotDTO[] {
    const doctorId = parsePositiveInt(doctorIdRaw, 'doctorId');
    const doctor = this.doctors.findById(doctorId);
    if (!doctor) {
      throw new NotFoundError('Doctor profile not found.');
    }
    if (!doctor.isActive) {
      return [];
    }

    const dateStr = validateDateString(dateRaw, 'date');
    const duration =
      durationRaw !== undefined && durationRaw !== ''
        ? parsePositiveInt(durationRaw, 'duration')
        : doctor.slotDurationMinutes;

    const excludeId =
      excludeAppointmentIdRaw !== undefined && excludeAppointmentIdRaw !== ''
        ? parsePositiveInt(excludeAppointmentIdRaw, 'excludeAppointmentId')
        : undefined;

    const [y, m, d] = dateStr.split('-').map(Number);
    const dayDate = new Date(y, m - 1, d);
    const weekday = dayDate.getDay();

    const windows = this.doctors
      .getAvailability(doctorId)
      .filter((w) => {
        if (w.weekday !== weekday) return false;
        if (w.effectiveFrom && dateStr < w.effectiveFrom) return false;
        if (w.effectiveTo && dateStr > w.effectiveTo) return false;
        return true;
      });

    if (windows.length === 0) {
      return [];
    }

    const unavailable = this.doctors.getUnavailablePeriods(doctorId);
    const dayAppointments = this.appointments
      .listFiltered({ doctorId, date: dateStr, limit: 200 })
      .filter(
        (a) =>
          a.status !== 'Cancelled' &&
          a.status !== 'No-show' &&
          a.id !== excludeId,
      );

    const now = new Date();
    const slots: TimeSlotDTO[] = [];

    for (const win of windows) {
      const winStart = toMinutes(win.startTime);
      const winEnd = toMinutes(win.endTime);

      for (let cursor = winStart; cursor + duration <= winEnd; cursor += duration) {
        const slotStartTime = fromMinutes(cursor);
        const slotEndTime = fromMinutes(cursor + duration);
        const startAt = `${dateStr}T${slotStartTime}:00`;
        const endAt = `${dateStr}T${slotEndTime}:00`;

        const slotStartObj = new Date(y, m - 1, d, Math.floor(cursor / 60), cursor % 60, 0);
        let available = true;
        let conflictReason: string | undefined;

        if (slotStartObj <= now) {
          available = false;
          conflictReason = 'Past time slot';
        } else {
          const leave = unavailable.find((u) => u.startAt < endAt && u.endAt > startAt);
          if (leave) {
            available = false;
            conflictReason = leave.reason;
          } else {
            const overlap = dayAppointments.find((a) => a.startAt < endAt && a.endAt > startAt);
            if (overlap) {
              available = false;
              conflictReason = 'Booked';
            }
          }
        }

        slots.push({
          startAt: formatLocalDateTime(slotStartObj),
          endAt,
          label: `${slotStartTime} – ${slotEndTime}`,
          available,
          conflictReason,
        });
      }
    }

    return slots;
  }
}
