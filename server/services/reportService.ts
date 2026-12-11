import type { SqliteDB } from '../db/database.ts';
import { ForbiddenError } from '../errors.ts';
import { AppointmentRepository } from '../repositories/appointmentRepository.ts';
import { AuditRepository } from '../repositories/auditRepository.ts';
import { DoctorRepository } from '../repositories/doctorRepository.ts';
import { PatientRepository } from '../repositories/patientRepository.ts';
import { ReminderRepository } from '../repositories/reminderRepository.ts';
import type {
  AuditLogDTO,
  DashboardDTO,
  OperationalReportDTO,
  UserDTO,
} from '../../shared/types.ts';
import { formatLocalDate, formatLocalDateTime, validateDateString } from './validation.ts';

export class ReportService {
  private db: SqliteDB;
  private appointments: AppointmentRepository;
  private patients: PatientRepository;
  private doctors: DoctorRepository;
  private reminders: ReminderRepository;
  private audit: AuditRepository;

  constructor(db: SqliteDB) {
    this.db = db;
    this.appointments = new AppointmentRepository(db);
    this.patients = new PatientRepository(db);
    this.doctors = new DoctorRepository(db);
    this.reminders = new ReminderRepository(db);
    this.audit = new AuditRepository(db);
  }

  getDashboard(actor: UserDTO): DashboardDTO {
    const now = new Date();
    const todayStr = formatLocalDate(now);
    const nowIso = formatLocalDateTime(now);
    const doctorId = actor.role === 'doctor' ? (actor.doctorId ?? -1) : undefined;
    const patientId = actor.role === 'patient' ? (actor.patientId ?? -1) : undefined;

    const apptCounts = this.appointments.countMetrics(todayStr, nowIso, doctorId, patientId);
    const todaySchedule = this.appointments.listFiltered({
      date: todayStr,
      doctorId,
      patientId,
      limit: 50,
    });
    const pendingReminders = this.reminders.list({
      status: 'Pending',
      doctorId,
      patientId,
      limit: 12,
    });

    return {
      metrics: {
        todayAppointments: apptCounts.todayAppointments,
        upcomingAppointments: apptCounts.upcomingAppointments,
        activePatients:
          actor.role === 'patient' ? (actor.patientId ? 1 : 0) : this.patients.countActive(),
        activeDoctors: this.doctors.countActive(),
        pendingReminders: this.reminders.countPending(doctorId, patientId),
      },
      todaySchedule,
      pendingReminders,
    };
  }

  getOperationalReport(
    actor: UserDTO,
    filters: { dateFrom?: string; dateTo?: string; status?: string },
  ): OperationalReportDTO {
    if (actor.role !== 'admin') {
      throw new ForbiddenError('Only administrators may access clinic operational reports.');
    }

    const today = new Date();
    const defaultFrom = new Date(today);
    defaultFrom.setDate(defaultFrom.getDate() - 14);
    const defaultTo = new Date(today);
    defaultTo.setDate(defaultTo.getDate() + 14);

    const dateFrom = filters.dateFrom
      ? validateDateString(filters.dateFrom, 'dateFrom')
      : formatLocalDate(defaultFrom);
    const dateTo = filters.dateTo
      ? validateDateString(filters.dateTo, 'dateTo')
      : formatLocalDate(defaultTo);
    const status = filters.status && filters.status !== 'All' ? filters.status : 'All';

    const rows = this.appointments.listFiltered({
      dateFrom,
      dateTo,
      status: status === 'All' ? undefined : status,
      limit: 500,
    });

    const totals = {
      total: rows.length,
      scheduled: 0,
      confirmed: 0,
      completed: 0,
      cancelled: 0,
      noShow: 0,
    };

    const byDoctorMap = new Map<
      number,
      {
        doctorId: number;
        doctorName: string;
        specialty: string | null;
        total: number;
        completed: number;
        cancelled: number;
        noShow: number;
        active: number;
      }
    >();

    for (const doc of this.doctors.listAll(false)) {
      byDoctorMap.set(doc.id, {
        doctorId: doc.id,
        doctorName: doc.name,
        specialty: doc.specialty,
        total: 0,
        completed: 0,
        cancelled: 0,
        noShow: 0,
        active: 0,
      });
    }

    const dailyMap = new Map<
      string,
      { date: string; total: number; completed: number; cancelled: number; noShow: number }
    >();

    for (const row of rows) {
      if (row.status === 'Scheduled') totals.scheduled++;
      else if (row.status === 'Confirmed') totals.confirmed++;
      else if (row.status === 'Completed') totals.completed++;
      else if (row.status === 'Cancelled') totals.cancelled++;
      else if (row.status === 'No-show') totals.noShow++;

      const docStat = byDoctorMap.get(row.doctorId);
      if (docStat) {
        docStat.total++;
        if (row.status === 'Completed') docStat.completed++;
        else if (row.status === 'Cancelled') docStat.cancelled++;
        else if (row.status === 'No-show') docStat.noShow++;
        else docStat.active++;
      }

      const dayKey = row.startAt.slice(0, 10);
      const dayStat = dailyMap.get(dayKey) ?? {
        date: dayKey,
        total: 0,
        completed: 0,
        cancelled: 0,
        noShow: 0,
      };
      dayStat.total++;
      if (row.status === 'Completed') dayStat.completed++;
      else if (row.status === 'Cancelled') dayStat.cancelled++;
      else if (row.status === 'No-show') dayStat.noShow++;
      dailyMap.set(dayKey, dayStat);
    }

    return {
      filters: { dateFrom, dateTo, status },
      totals,
      byDoctor: Array.from(byDoctorMap.values()).sort((a, b) => b.total - a.total),
      dailyWorkload: Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
    };
  }

  listAuditLogs(
    actor: UserDTO,
    filters: { entityType?: string; action?: string },
  ): AuditLogDTO[] {
    if (actor.role !== 'admin') {
      throw new ForbiddenError('Only administrators may review the audit log.');
    }
    return this.audit.list({
      entityType: filters.entityType,
      action: filters.action,
      limit: 200,
    });
  }
}
