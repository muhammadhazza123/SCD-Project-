import { runInTransaction, type SqliteDB } from '../db/database.ts';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../errors.ts';
import { AppointmentRepository } from '../repositories/appointmentRepository.ts';
import { AuditRepository } from '../repositories/auditRepository.ts';
import { DoctorRepository } from '../repositories/doctorRepository.ts';
import { PatientRepository } from '../repositories/patientRepository.ts';
import { ReminderRepository } from '../repositories/reminderRepository.ts';
import type { AppointmentDTO, AppointmentStatus, UserDTO } from '../../shared/types.ts';
import { DoctorService } from './doctorService.ts';
import { formatLocalDateTime, parseLocalDateTime, parsePositiveInt } from './validation.ts';

const ALLOWED_TRANSITIONS: Record<AppointmentStatus, AppointmentStatus[]> = {
  Scheduled: ['Confirmed', 'Completed', 'No-show', 'Cancelled'],
  Confirmed: ['Completed', 'No-show', 'Cancelled'],
  Completed: [],
  Cancelled: [],
  'No-show': [],
};

function computeReminderDueAt(startDate: Date): string {
  const due = new Date(startDate.getTime() - 2 * 60 * 60 * 1000);
  const now = new Date();
  return formatLocalDateTime(due > now ? due : now);
}

export class AppointmentService {
  private db: SqliteDB;
  private appointments: AppointmentRepository;
  private patients: PatientRepository;
  private doctors: DoctorRepository;
  private doctorService: DoctorService;
  private reminders: ReminderRepository;
  private audit: AuditRepository;

  constructor(db: SqliteDB) {
    this.db = db;
    this.appointments = new AppointmentRepository(db);
    this.patients = new PatientRepository(db);
    this.doctors = new DoctorRepository(db);
    this.doctorService = new DoctorService(db);
    this.reminders = new ReminderRepository(db);
    this.audit = new AuditRepository(db);
  }

  listAppointments(
    actor: UserDTO,
    filters: {
      date?: string;
      dateFrom?: string;
      dateTo?: string;
      doctorId?: unknown;
      status?: string;
    },
  ): AppointmentDTO[] {
    let doctorId: number | undefined;
    let patientId: number | undefined;
    if (actor.role === 'doctor') {
      if (!actor.doctorId) {
        throw new ForbiddenError('Doctor account is not linked to a doctor profile.');
      }
      doctorId = actor.doctorId;
    } else if (actor.role === 'patient') {
      if (!actor.patientId) {
        throw new ForbiddenError('Customer account is not linked to a patient profile.');
      }
      patientId = actor.patientId;
      if (filters.doctorId !== undefined && filters.doctorId !== '' && filters.doctorId !== 'All') {
        doctorId = parsePositiveInt(filters.doctorId, 'doctorId');
      }
    } else if (filters.doctorId !== undefined && filters.doctorId !== '' && filters.doctorId !== 'All') {
      doctorId = parsePositiveInt(filters.doctorId, 'doctorId');
    }

    return this.appointments.listFiltered({
      date: filters.date || undefined,
      dateFrom: filters.dateFrom || undefined,
      dateTo: filters.dateTo || undefined,
      doctorId,
      patientId,
      status: filters.status || undefined,
      limit: 250,
    });
  }

  getAppointment(actor: UserDTO, idRaw: unknown): AppointmentDTO {
    const id = parsePositiveInt(idRaw, 'appointmentId');
    const appt = this.appointments.findById(id);
    if (!appt) {
      throw new NotFoundError('Appointment not found.');
    }
    if (actor.role === 'doctor' && appt.doctorId !== actor.doctorId) {
      throw new ForbiddenError('Doctors may only access their own scheduled appointments.');
    }
    if (actor.role === 'patient' && appt.patientId !== actor.patientId) {
      throw new ForbiddenError('Customers may only access their own appointments.');
    }
    return appt;
  }

  book(
    actor: UserDTO,
    input: {
      patientId?: unknown;
      doctorId?: unknown;
      startAt?: unknown;
      durationMinutes?: unknown;
      reason?: unknown;
    },
  ): AppointmentDTO {
    if (!['admin', 'receptionist', 'patient'].includes(actor.role)) {
      throw new ForbiddenError('You are not permitted to book appointments.');
    }

    let patientId: number;
    if (actor.role === 'patient') {
      if (!actor.patientId) {
        throw new ForbiddenError('Customer account is not linked to a patient profile.');
      }
      patientId = actor.patientId;
    } else {
      patientId = parsePositiveInt(input.patientId, 'patientId');
    }

    const doctorId = parsePositiveInt(input.doctorId, 'doctorId');
    const startParsed = parseLocalDateTime(input.startAt, 'startAt');
    const reason = String(input.reason ?? '').trim();

    if (reason.length < 2 || reason.length > 250) {
      throw new ValidationError('Appointment reason is required (2–250 characters).', {
        reason: 'Provide a concise visit reason.',
      });
    }

    const patient = this.patients.findById(patientId);
    if (!patient || !patient.isActive) {
      throw new ValidationError('Selected patient does not exist or is archived.', {
        patientId: 'Select an active patient.',
      });
    }

    const doctor = this.doctors.findById(doctorId);
    if (!doctor || !doctor.isActive) {
      throw new ValidationError('Selected doctor does not exist or is inactive.', {
        doctorId: 'Select an active doctor.',
      });
    }

    const duration =
      input.durationMinutes !== undefined && input.durationMinutes !== ''
        ? parsePositiveInt(input.durationMinutes, 'durationMinutes')
        : doctor.slotDurationMinutes;
    if (duration < 10 || duration > 180) {
      throw new ValidationError('Appointment duration must be between 10 and 180 minutes.', {
        durationMinutes: 'Duration must be 10–180 minutes.',
      });
    }

    if (startParsed.dateObj <= new Date()) {
      throw new ValidationError('Appointments cannot be booked in the past.', {
        startAt: 'Select a future date and time.',
      });
    }

    const endDateObj = new Date(startParsed.dateObj.getTime() + duration * 60 * 1000);
    const endAt = formatLocalDateTime(endDateObj);

    const scheduleCheck = this.doctorService.isWithinDoctorSchedule(
      doctorId,
      startParsed.isoLocal,
      endAt,
    );
    if (!scheduleCheck.ok) {
      throw new ValidationError(scheduleCheck.reason ?? 'Outside doctor working hours.', {
        startAt: scheduleCheck.reason ?? 'Outside doctor working hours.',
      });
    }

    return runInTransaction(this.db, () => {
      const overlaps = this.appointments.findActiveOverlaps(doctorId, startParsed.isoLocal, endAt);
      if (overlaps.length > 0) {
        throw new ConflictError(
          `Selected time slot overlaps an existing appointment for ${doctor.name}.`,
          { startAt: 'This time slot is already occupied.' },
        );
      }

      const created = this.appointments.create({
        patientId,
        doctorId,
        startAt: startParsed.isoLocal,
        endAt,
        reason,
        createdBy: actor.id,
      });

      this.reminders.create(created.id, computeReminderDueAt(startParsed.dateObj), 'in_app');

      this.audit.append({
        actorId: actor.id,
        action: 'APPOINTMENT_BOOKED',
        entityType: 'appointment',
        entityId: created.id,
        metadata: {
          patientId,
          doctorId,
          startAt: created.startAt,
          endAt: created.endAt,
        },
      });

      return created;
    });
  }

  reschedule(
    actor: UserDTO,
    appointmentIdRaw: unknown,
    input: {
      startAt?: unknown;
      durationMinutes?: unknown;
      reason?: unknown;
    },
  ): AppointmentDTO {
    if (!['admin', 'receptionist', 'patient'].includes(actor.role)) {
      throw new ForbiddenError('You are not permitted to reschedule appointments.');
    }

    const id = parsePositiveInt(appointmentIdRaw, 'appointmentId');
    const existing = this.appointments.findById(id);
    if (!existing) {
      throw new NotFoundError('Appointment not found.');
    }
    if (actor.role === 'patient' && existing.patientId !== actor.patientId) {
      throw new ForbiddenError('Customers may only reschedule their own appointments.');
    }

    if (['Completed', 'Cancelled', 'No-show'].includes(existing.status)) {
      throw new ValidationError(
        `Cannot reschedule an appointment with status '${existing.status}'.`,
      );
    }

    const doctor = this.doctors.findById(existing.doctorId);
    if (!doctor || !doctor.isActive) {
      throw new ValidationError('Assigned doctor is inactive.');
    }

    const startParsed = parseLocalDateTime(input.startAt, 'startAt');
    if (startParsed.dateObj <= new Date()) {
      throw new ValidationError('Rescheduled slot must be in the future.', {
        startAt: 'Select a future date and time.',
      });
    }

    const existingDurationMin = Math.max(
      15,
      Math.round((new Date(existing.endAt).getTime() - new Date(existing.startAt).getTime()) / 60000),
    );
    const duration =
      input.durationMinutes !== undefined && input.durationMinutes !== ''
        ? parsePositiveInt(input.durationMinutes, 'durationMinutes')
        : existingDurationMin;

    const endDateObj = new Date(startParsed.dateObj.getTime() + duration * 60 * 1000);
    const endAt = formatLocalDateTime(endDateObj);

    const scheduleCheck = this.doctorService.isWithinDoctorSchedule(
      existing.doctorId,
      startParsed.isoLocal,
      endAt,
    );
    if (!scheduleCheck.ok) {
      throw new ValidationError(scheduleCheck.reason ?? 'Outside doctor working hours.', {
        startAt: scheduleCheck.reason ?? 'Outside doctor working hours.',
      });
    }

    const nextReason =
      input.reason !== undefined && String(input.reason).trim() !== ''
        ? String(input.reason).trim().slice(0, 250)
        : existing.reason;

    return runInTransaction(this.db, () => {
      const overlaps = this.appointments.findActiveOverlaps(
        existing.doctorId,
        startParsed.isoLocal,
        endAt,
        existing.id,
      );
      if (overlaps.length > 0) {
        throw new ConflictError(
          `Selected time slot overlaps another active appointment for ${doctor.name}.`,
          { startAt: 'This time slot is already occupied.' },
        );
      }

      const updated = this.appointments.updateSchedule(
        existing.id,
        startParsed.isoLocal,
        endAt,
        nextReason,
      )!;

      this.reminders.dismissPendingForAppointment(existing.id);
      this.reminders.create(existing.id, computeReminderDueAt(startParsed.dateObj), 'in_app');

      this.audit.append({
        actorId: actor.id,
        action: 'APPOINTMENT_RESCHEDULED',
        entityType: 'appointment',
        entityId: updated.id,
        metadata: {
          previousStartAt: existing.startAt,
          newStartAt: updated.startAt,
          newEndAt: updated.endAt,
        },
      });

      return updated;
    });
  }

  cancel(actor: UserDTO, appointmentIdRaw: unknown, reasonRaw: unknown): AppointmentDTO {
    if (!['admin', 'receptionist', 'patient'].includes(actor.role)) {
      throw new ForbiddenError('You are not permitted to cancel appointments.');
    }

    const id = parsePositiveInt(appointmentIdRaw, 'appointmentId');
    const existing = this.appointments.findById(id);
    if (!existing) {
      throw new NotFoundError('Appointment not found.');
    }
    if (actor.role === 'patient' && existing.patientId !== actor.patientId) {
      throw new ForbiddenError('Customers may only cancel their own appointments.');
    }

    if (existing.status === 'Completed') {
      throw new ValidationError('Completed appointments cannot be cancelled.');
    }
    if (existing.status === 'Cancelled') {
      throw new ValidationError('Appointment is already cancelled.');
    }
    if (existing.status === 'No-show') {
      throw new ValidationError('No-show appointments cannot be cancelled.');
    }

    const reason = String(reasonRaw ?? '').trim();
    if (reason.length < 3 || reason.length > 250) {
      throw new ValidationError('A cancellation reason is required (3–250 characters).', {
        reason: 'Provide a clear reason for cancellation.',
      });
    }

    return runInTransaction(this.db, () => {
      const updated = this.appointments.updateStatus(id, 'Cancelled', reason)!;
      this.reminders.dismissPendingForAppointment(id);
      this.audit.append({
        actorId: actor.id,
        action: 'APPOINTMENT_CANCELLED',
        entityType: 'appointment',
        entityId: id,
        metadata: { reason },
      });
      return updated;
    });
  }

  updateStatus(
    actor: UserDTO,
    appointmentIdRaw: unknown,
    nextStatusRaw: unknown,
  ): AppointmentDTO {
    const id = parsePositiveInt(appointmentIdRaw, 'appointmentId');
    const existing = this.appointments.findById(id);
    if (!existing) {
      throw new NotFoundError('Appointment not found.');
    }

    const nextStatus = String(nextStatusRaw ?? '').trim() as AppointmentStatus;
    if (nextStatus === 'Cancelled') {
      throw new ValidationError('Use the cancellation workflow with a reason to cancel.');
    }

    if (actor.role === 'doctor') {
      if (existing.doctorId !== actor.doctorId) {
        throw new ForbiddenError('Doctors may only update their own appointments.');
      }
      if (!['Completed', 'No-show'].includes(nextStatus)) {
        throw new ForbiddenError('Doctors may only mark appointments as Completed or No-show.');
      }
    } else if (!['admin', 'receptionist'].includes(actor.role)) {
      throw new ForbiddenError();
    }

    const allowed = ALLOWED_TRANSITIONS[existing.status] ?? [];
    if (!allowed.includes(nextStatus)) {
      throw new ValidationError(
        `Invalid status transition from '${existing.status}' to '${nextStatus}'.`,
      );
    }

    return runInTransaction(this.db, () => {
      const updated = this.appointments.updateStatus(id, nextStatus)!;
      if (nextStatus === 'Completed' || nextStatus === 'No-show') {
        this.reminders.dismissPendingForAppointment(id);
      }
      this.audit.append({
        actorId: actor.id,
        action: 'APPOINTMENT_STATUS_UPDATED',
        entityType: 'appointment',
        entityId: id,
        metadata: { from: existing.status, to: nextStatus },
      });
      return updated;
    });
  }
}
