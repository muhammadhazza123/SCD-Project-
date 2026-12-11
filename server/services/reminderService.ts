import { runInTransaction, type SqliteDB } from '../db/database.ts';
import { ForbiddenError, NotFoundError, ValidationError } from '../errors.ts';
import { AuditRepository } from '../repositories/auditRepository.ts';
import { ReminderRepository } from '../repositories/reminderRepository.ts';
import type { ReminderDTO, ReminderStatus, UserDTO } from '../../shared/types.ts';
import { parsePositiveInt } from './validation.ts';

export class ReminderService {
  private db: SqliteDB;
  private reminders: ReminderRepository;
  private audit: AuditRepository;

  constructor(db: SqliteDB) {
    this.db = db;
    this.reminders = new ReminderRepository(db);
    this.audit = new AuditRepository(db);
  }

  list(actor: UserDTO, status?: string): ReminderDTO[] {
    const validStatus: ReminderStatus | 'All' =
      status === 'Pending' || status === 'Completed' || status === 'Dismissed' ? status : 'All';

    return this.reminders.list({
      status: validStatus,
      doctorId: actor.role === 'doctor' ? (actor.doctorId ?? -1) : undefined,
      patientId: actor.role === 'patient' ? (actor.patientId ?? -1) : undefined,
      limit: 150,
    });
  }

  updateStatus(actor: UserDTO, reminderIdRaw: unknown, statusRaw: unknown): ReminderDTO {
    const reminderId = parsePositiveInt(reminderIdRaw, 'reminderId');
    const existing = this.reminders.findById(reminderId);
    if (!existing) {
      throw new NotFoundError('Reminder not found.');
    }

    if (actor.role === 'doctor' && existing.doctorId !== actor.doctorId) {
      throw new ForbiddenError('Doctors may only update reminders for their own schedule.');
    }
    if (actor.role === 'patient' && existing.patientId !== actor.patientId) {
      throw new ForbiddenError('Customers may only update their own reminders.');
    }

    const status = String(statusRaw ?? '').trim() as ReminderStatus;
    if (status !== 'Completed' && status !== 'Dismissed') {
      throw new ValidationError('Reminder status must be Completed or Dismissed.');
    }

    return runInTransaction(this.db, () => {
      const updated = this.reminders.updateStatus(reminderId, status)!;
      this.audit.append({
        actorId: actor.id,
        action: 'REMINDER_UPDATED',
        entityType: 'reminder',
        entityId: reminderId,
        metadata: { status },
      });
      return updated;
    });
  }
}
