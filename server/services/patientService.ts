import { runInTransaction, type SqliteDB } from '../db/database.ts';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../errors.ts';
import { AppointmentRepository } from '../repositories/appointmentRepository.ts';
import { AuditRepository } from '../repositories/auditRepository.ts';
import { PatientRepository } from '../repositories/patientRepository.ts';
import type { AppointmentDTO, PatientDTO, UserDTO } from '../../shared/types.ts';
import {
  normalizePhone,
  parsePositiveInt,
  validateDateString,
  validateOptionalEmail,
} from './validation.ts';

export class PatientService {
  private db: SqliteDB;
  private patients: PatientRepository;
  private appointments: AppointmentRepository;
  private audit: AuditRepository;

  constructor(db: SqliteDB) {
    this.db = db;
    this.patients = new PatientRepository(db);
    this.appointments = new AppointmentRepository(db);
    this.audit = new AuditRepository(db);
  }

  search(
    actor: UserDTO,
    query = '',
    includeInactive = false,
  ): PatientDTO[] {
    if (actor.role === 'patient') {
      if (!actor.patientId) return [];
      const self = this.patients.findById(actor.patientId);
      if (!self || !self.isActive) return [];
      const clean = query.trim().toLowerCase();
      if (!clean) return [self];
      const matches =
        self.fullName.toLowerCase().includes(clean) ||
        self.phone.toLowerCase().includes(clean) ||
        (self.email?.toLowerCase().includes(clean) ?? false) ||
        String(self.id) === clean;
      return matches ? [self] : [];
    }
    if (!['admin', 'receptionist', 'doctor'].includes(actor.role)) {
      throw new ForbiddenError();
    }
    const showInactive = actor.role === 'doctor' ? false : includeInactive;
    return this.patients.search(query, showInactive, 100);
  }

  getDetail(
    actor: UserDTO,
    patientIdRaw: unknown,
  ): { patient: PatientDTO; appointments: AppointmentDTO[] } {
    const patientId = parsePositiveInt(patientIdRaw, 'patientId');
    if (actor.role === 'patient' && actor.patientId !== patientId) {
      throw new ForbiddenError('Customers may only view their own patient profile.');
    }

    const patient = this.patients.findById(patientId);
    if (!patient) {
      throw new NotFoundError('Patient record not found.');
    }

    const appointments = this.appointments.listFiltered({
      patientId,
      doctorId: actor.role === 'doctor' ? (actor.doctorId ?? -1) : undefined,
      limit: 100,
    });

    if (actor.role === 'doctor' && appointments.length === 0) {
      throw new ForbiddenError('Doctors may only view patients scheduled with them.');
    }

    return { patient, appointments };
  }

  create(
    actor: UserDTO,
    input: {
      fullName?: unknown;
      phone?: unknown;
      email?: unknown;
      dateOfBirth?: unknown;
      notes?: unknown;
    },
  ): PatientDTO {
    if (!['admin', 'receptionist'].includes(actor.role)) {
      throw new ForbiddenError('Only administrators or receptionists may register patients.');
    }

    const fullName = String(input.fullName ?? '').trim();
    const rawPhone = String(input.phone ?? '').trim();
    const fieldErrors: Record<string, string> = {};

    if (fullName.length < 2 || fullName.length > 100) {
      fieldErrors.fullName = 'Full name is required (2–100 characters).';
    }

    let phone = '';
    if (!rawPhone) {
      fieldErrors.phone = 'Phone number is required.';
    } else {
      try {
        phone = normalizePhone(rawPhone);
      } catch (err) {
        if (err instanceof ValidationError) {
          fieldErrors.phone = err.fieldErrors?.phone ?? err.message;
        } else {
          throw err;
        }
      }
    }

    let email: string | null = null;
    try {
      email = validateOptionalEmail(input.email);
    } catch (err) {
      if (err instanceof ValidationError) {
        fieldErrors.email = err.fieldErrors?.email ?? err.message;
      } else {
        throw err;
      }
    }

    let dateOfBirth: string | null = null;
    if (input.dateOfBirth !== undefined && input.dateOfBirth !== null && String(input.dateOfBirth).trim() !== '') {
      try {
        dateOfBirth = validateDateString(input.dateOfBirth, 'dateOfBirth');
        if (new Date(dateOfBirth) > new Date()) {
          fieldErrors.dateOfBirth = 'Date of birth cannot be in the future.';
        }
      } catch (err) {
        if (err instanceof ValidationError) {
          fieldErrors.dateOfBirth = err.fieldErrors?.dateOfBirth ?? err.message;
        } else {
          throw err;
        }
      }
    }

    if (Object.keys(fieldErrors).length > 0) {
      throw new ValidationError('Please fix the patient registration fields.', fieldErrors);
    }

    const duplicate = this.patients.findByPhone(phone);
    if (duplicate) {
      throw new ConflictError(
        `A patient record (${duplicate.fullName}) already exists with this phone number.`,
        { phone: 'Phone number is already registered to another patient.' },
      );
    }

    const notes =
      input.notes !== undefined && input.notes !== null && String(input.notes).trim() !== ''
        ? String(input.notes).trim().slice(0, 500)
        : null;

    return runInTransaction(this.db, () => {
      const created = this.patients.create({
        fullName,
        phone,
        email,
        dateOfBirth,
        notes,
      });
      this.audit.append({
        actorId: actor.id,
        action: 'PATIENT_CREATED',
        entityType: 'patient',
        entityId: created.id,
        metadata: { fullName: created.fullName },
      });
      return created;
    });
  }

  update(
    actor: UserDTO,
    patientIdRaw: unknown,
    input: {
      fullName?: unknown;
      phone?: unknown;
      email?: unknown;
      dateOfBirth?: unknown;
      notes?: unknown;
    },
  ): PatientDTO {
    if (!['admin', 'receptionist'].includes(actor.role)) {
      throw new ForbiddenError('Only administrators or receptionists may update patient records.');
    }

    const patientId = parsePositiveInt(patientIdRaw, 'patientId');
    const existing = this.patients.findById(patientId);
    if (!existing) {
      throw new NotFoundError('Patient record not found.');
    }

    const fullName =
      input.fullName !== undefined ? String(input.fullName).trim() : existing.fullName;
    const fieldErrors: Record<string, string> = {};
    if (fullName.length < 2 || fullName.length > 100) {
      fieldErrors.fullName = 'Full name must be 2–100 characters.';
    }

    let phone = existing.phone;
    if (input.phone !== undefined) {
      try {
        phone = normalizePhone(String(input.phone));
      } catch (err) {
        if (err instanceof ValidationError) {
          fieldErrors.phone = err.fieldErrors?.phone ?? err.message;
        } else {
          throw err;
        }
      }
    }

    let email = existing.email;
    if (input.email !== undefined) {
      try {
        email = validateOptionalEmail(input.email);
      } catch (err) {
        if (err instanceof ValidationError) {
          fieldErrors.email = err.fieldErrors?.email ?? err.message;
        } else {
          throw err;
        }
      }
    }

    let dateOfBirth = existing.dateOfBirth;
    if (input.dateOfBirth !== undefined) {
      const rawDob = String(input.dateOfBirth ?? '').trim();
      if (!rawDob) {
        dateOfBirth = null;
      } else {
        try {
          dateOfBirth = validateDateString(rawDob, 'dateOfBirth');
          if (new Date(dateOfBirth) > new Date()) {
            fieldErrors.dateOfBirth = 'Date of birth cannot be in the future.';
          }
        } catch (err) {
          if (err instanceof ValidationError) {
            fieldErrors.dateOfBirth = err.fieldErrors?.dateOfBirth ?? err.message;
          } else {
            throw err;
          }
        }
      }
    }

    if (Object.keys(fieldErrors).length > 0) {
      throw new ValidationError('Please fix the patient record fields.', fieldErrors);
    }

    const duplicate = this.patients.findByPhone(phone);
    if (duplicate && duplicate.id !== patientId) {
      throw new ConflictError('Another patient record already uses this phone number.', {
        phone: 'Phone number belongs to another patient.',
      });
    }

    const notes =
      input.notes !== undefined
        ? String(input.notes ?? '').trim().slice(0, 500) || null
        : existing.notes;

    return runInTransaction(this.db, () => {
      const updated = this.patients.update(patientId, {
        fullName,
        phone,
        email,
        dateOfBirth,
        notes,
      })!;
      this.audit.append({
        actorId: actor.id,
        action: 'PATIENT_UPDATED',
        entityType: 'patient',
        entityId: updated.id,
      });
      return updated;
    });
  }

  setArchived(actor: UserDTO, patientIdRaw: unknown, isActive: boolean): PatientDTO {
    if (!['admin', 'receptionist'].includes(actor.role)) {
      throw new ForbiddenError('Only administrators or receptionists may archive patient records.');
    }

    const patientId = parsePositiveInt(patientIdRaw, 'patientId');
    const existing = this.patients.findById(patientId);
    if (!existing) {
      throw new NotFoundError('Patient record not found.');
    }

    return runInTransaction(this.db, () => {
      const updated = this.patients.update(patientId, { isActive })!;
      this.audit.append({
        actorId: actor.id,
        action: isActive ? 'PATIENT_RESTORED' : 'PATIENT_ARCHIVED',
        entityType: 'patient',
        entityId: updated.id,
      });
      return updated;
    });
  }
}
