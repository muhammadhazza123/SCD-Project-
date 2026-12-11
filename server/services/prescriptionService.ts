import { runInTransaction, type SqliteDB } from '../db/database.ts';
import { ForbiddenError, NotFoundError, ValidationError } from '../errors.ts';
import { AppointmentRepository } from '../repositories/appointmentRepository.ts';
import { AuditRepository } from '../repositories/auditRepository.ts';
import { PrescriptionRepository } from '../repositories/prescriptionRepository.ts';
import type { PrescriptionDTO, UserDTO } from '../../shared/types.ts';
import { parsePositiveInt } from './validation.ts';

export class PrescriptionService {
  private db: SqliteDB;
  private prescriptions: PrescriptionRepository;
  private appointments: AppointmentRepository;
  private audit: AuditRepository;

  constructor(db: SqliteDB) {
    this.db = db;
    this.prescriptions = new PrescriptionRepository(db);
    this.appointments = new AppointmentRepository(db);
    this.audit = new AuditRepository(db);
  }

  listForAppointment(actor: UserDTO, appointmentIdRaw: unknown): PrescriptionDTO[] {
    const appointmentId = parsePositiveInt(appointmentIdRaw, 'appointmentId');
    const appt = this.appointments.findById(appointmentId);
    if (!appt) {
      throw new NotFoundError('Appointment not found.');
    }

    if (actor.role === 'receptionist') {
      throw new ForbiddenError('Receptionists are not permitted to view clinical prescription notes.');
    }
    if (actor.role === 'doctor' && appt.doctorId !== actor.doctorId) {
      throw new ForbiddenError('Doctors may only view prescriptions for their own appointments.');
    }
    if (actor.role === 'patient' && appt.patientId !== actor.patientId) {
      throw new ForbiddenError('Customers may only view prescriptions for their own appointments.');
    }

    return this.prescriptions.listByAppointment(appointmentId);
  }

  create(
    actor: UserDTO,
    appointmentIdRaw: unknown,
    input: {
      medication?: unknown;
      dosage?: unknown;
      frequency?: unknown;
      duration?: unknown;
      notes?: unknown;
    },
  ): PrescriptionDTO {
    if (actor.role !== 'doctor') {
      throw new ForbiddenError('Only an authorized doctor may record prescriptions.');
    }

    const appointmentId = parsePositiveInt(appointmentIdRaw, 'appointmentId');
    const appt = this.appointments.findById(appointmentId);
    if (!appt) {
      throw new NotFoundError('Appointment not found.');
    }

    if (appt.doctorId !== actor.doctorId) {
      throw new ForbiddenError('You may only add prescriptions to your own appointments.');
    }

    if (appt.status === 'Cancelled' || appt.status === 'No-show') {
      throw new ValidationError(
        `Cannot add a prescription to an appointment marked '${appt.status}'.`,
      );
    }

    const medication = String(input.medication ?? '').trim();
    const dosage = String(input.dosage ?? '').trim();
    const frequency = String(input.frequency ?? '').trim() || null;
    const duration = String(input.duration ?? '').trim() || null;
    const notes = String(input.notes ?? '').trim().slice(0, 500) || null;

    const fieldErrors: Record<string, string> = {};
    if (medication.length < 2 || medication.length > 120) {
      fieldErrors.medication = 'Medication name is required (2–120 characters).';
    }
    if (dosage.length < 1 || dosage.length > 80) {
      fieldErrors.dosage = 'Dosage instructions are required.';
    }
    if (Object.keys(fieldErrors).length > 0) {
      throw new ValidationError('Please complete the required prescription fields.', fieldErrors);
    }

    return runInTransaction(this.db, () => {
      const created = this.prescriptions.create({
        appointmentId,
        authorUserId: actor.id,
        medication,
        dosage,
        frequency,
        duration,
        notes,
      });

      // BR-10: Do not log sensitive clinical details in audit metadata
      this.audit.append({
        actorId: actor.id,
        action: 'PRESCRIPTION_RECORDED',
        entityType: 'prescription',
        entityId: created.id,
        metadata: { appointmentId },
      });

      return created;
    });
  }
}
