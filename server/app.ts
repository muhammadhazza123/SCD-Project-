import fs from 'node:fs';
import path from 'node:path';
import express, { type Express, type Response } from 'express';
import { loadConfig, type AppConfig } from './config.ts';
import { checkDatabaseIntegrity, initializeDatabase, type SqliteDB } from './db/database.ts';
import { ForbiddenError } from './errors.ts';
import {
  createRequireAuth,
  errorHandler,
  requireRole,
  type AuthenticatedRequest,
} from './middleware/auth.ts';
import { AppointmentService } from './services/appointmentService.ts';
import { AuthService } from './services/authService.ts';
import { DoctorService } from './services/doctorService.ts';
import { PatientService } from './services/patientService.ts';
import { PrescriptionService } from './services/prescriptionService.ts';
import { ReminderService } from './services/reminderService.ts';
import { ReportService } from './services/reportService.ts';

export interface AppInstance {
  app: Express;
  db: SqliteDB;
  config: AppConfig;
}

export function createClinicCareApp(overrides: Partial<AppConfig> & { seedDemoData?: boolean } = {}): AppInstance {
  const config = loadConfig(overrides);
  const db = initializeDatabase(config.dbPath, {
    adminInitialPasscode: config.adminInitialPasscode,
    seedDemoData: overrides.seedDemoData,
  });

  const authService = new AuthService(
    db,
    config.sessionSecret,
    config.sessionTtlMs,
    config.staffInviteCode,
    config.adminInitialPasscode,
  );
  const patientService = new PatientService(db);
  const doctorService = new DoctorService(db);
  const appointmentService = new AppointmentService(db);
  const prescriptionService = new PrescriptionService(db);
  const reminderService = new ReminderService(db);
  const reportService = new ReportService(db);

  const requireAuth = createRequireAuth(authService);
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', (_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // --- Auth & Initial Setup ---
  app.get('/api/auth/setup-status', (_req, res) => {
    res.json(authService.getSetupStatus());
  });

  app.post('/api/auth/bootstrap', (req, res, next) => {
    try {
      const result = authService.bootstrapClinic(req.body ?? {});
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/auth/doctors', (_req, res) => {
    const doctors = doctorService.listDoctors(true).map((d) => ({
      id: d.id,
      name: d.name,
      specialty: d.specialty,
    }));
    res.json({ doctors });
  });

  app.post('/api/auth/register', (req, res, next) => {
    try {
      const result = authService.registerCustomer(req.body ?? {});
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/register-staff', (req, res, next) => {
    try {
      const result = authService.registerStaff(req.body ?? {});
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/login', (req, res, next) => {
    try {
      const ipKey = req.ip || 'local';
      const result = authService.login(
        req.body?.username,
        req.body?.password,
        ipKey,
        req.body?.portal,
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ user: req.user });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    authService.logout(req.sessionToken ?? '', req.user ?? null);
    res.json({ ok: true });
  });

  // --- Staff Management (Admin) ---
  app.get('/api/staff', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res, next) => {
    try {
      res.json({ staff: authService.listStaff(req.user!) });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/staff', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res, next) => {
    try {
      const created = authService.createStaff(req.user!, req.body ?? {});
      res.status(201).json({ user: created });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/staff/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res, next) => {
    try {
      const updated = authService.updateStaff(req.user!, req.params.id, req.body ?? {});
      res.json({ user: updated });
    } catch (err) {
      next(err);
    }
  });

  // --- Dashboard ---
  app.get('/api/dashboard', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      res.json(reportService.getDashboard(req.user!));
    } catch (err) {
      next(err);
    }
  });

  // --- Patients ---
  app.get('/api/patients', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const query = typeof req.query.q === 'string' ? req.query.q : '';
      const includeInactive = req.query.includeInactive === 'true';
      res.json({ patients: patientService.search(req.user!, query, includeInactive) });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/patients/:id', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      res.json(patientService.getDetail(req.user!, req.params.id));
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/patients', requireAuth, requireRole('admin', 'receptionist'), (req: AuthenticatedRequest, res, next) => {
    try {
      const patient = patientService.create(req.user!, req.body ?? {});
      res.status(201).json({ patient });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/patients/:id', requireAuth, requireRole('admin', 'receptionist'), (req: AuthenticatedRequest, res, next) => {
    try {
      const patient = patientService.update(req.user!, req.params.id, req.body ?? {});
      res.json({ patient });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/patients/:id/archive', requireAuth, requireRole('admin', 'receptionist'), (req: AuthenticatedRequest, res, next) => {
    try {
      const isActive = Boolean(req.body?.isActive);
      const patient = patientService.setArchived(req.user!, req.params.id, isActive);
      res.json({ patient });
    } catch (err) {
      next(err);
    }
  });

  // --- Doctors & Schedules ---
  app.get('/api/doctors', requireAuth, (req, res, next) => {
    try {
      const activeOnly = req.query.activeOnly === 'true';
      res.json({ doctors: doctorService.listDoctors(activeOnly) });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/doctors', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res, next) => {
    try {
      const doctor = doctorService.createDoctor(req.user!, req.body ?? {});
      res.status(201).json({ doctor });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/doctors/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res, next) => {
    try {
      const doctor = doctorService.updateDoctor(req.user!, req.params.id, req.body ?? {});
      res.json({ doctor });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/doctors/:id/schedule', requireAuth, (req, res, next) => {
    try {
      res.json(doctorService.getSchedule(req.params.id));
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/doctors/:id/availability', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res, next) => {
    try {
      const availability = doctorService.addAvailability(req.user!, req.params.id, req.body ?? {});
      res.status(201).json({ availability });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/doctors/:id/availability/:availId', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res, next) => {
    try {
      doctorService.deleteAvailability(req.user!, req.params.id, req.params.availId);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/doctors/:id/unavailable', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res, next) => {
    try {
      const period = doctorService.addUnavailablePeriod(req.user!, req.params.id, req.body ?? {});
      res.status(201).json({ period });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/doctors/:id/unavailable/:periodId', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res, next) => {
    try {
      doctorService.deleteUnavailablePeriod(req.user!, req.params.id, req.params.periodId);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/doctors/:id/slots', requireAuth, (req, res, next) => {
    try {
      const slots = doctorService.getAvailableSlots(
        req.params.id,
        req.query.date,
        req.query.duration,
        req.query.excludeAppointmentId,
      );
      res.json({ slots });
    } catch (err) {
      next(err);
    }
  });

  // --- Appointments ---
  app.get('/api/appointments', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const appointments = appointmentService.listAppointments(req.user!, {
        date: typeof req.query.date === 'string' ? req.query.date : undefined,
        dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
        dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
        doctorId: typeof req.query.doctorId === 'string' ? req.query.doctorId : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
      });
      res.json({ appointments });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/appointments/:id', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const appointment = appointmentService.getAppointment(req.user!, req.params.id);
      res.json({ appointment });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/appointments', requireAuth, requireRole('admin', 'receptionist', 'patient'), (req: AuthenticatedRequest, res, next) => {
    try {
      const appointment = appointmentService.book(req.user!, req.body ?? {});
      res.status(201).json({ appointment });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/appointments/:id/reschedule', requireAuth, requireRole('admin', 'receptionist', 'patient'), (req: AuthenticatedRequest, res, next) => {
    try {
      const appointment = appointmentService.reschedule(req.user!, req.params.id, req.body ?? {});
      res.json({ appointment });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/appointments/:id/cancel', requireAuth, requireRole('admin', 'receptionist', 'patient'), (req: AuthenticatedRequest, res, next) => {
    try {
      const appointment = appointmentService.cancel(req.user!, req.params.id, req.body?.reason);
      res.json({ appointment });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/appointments/:id/status', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const appointment = appointmentService.updateStatus(
        req.user!,
        req.params.id,
        req.body?.status,
      );
      res.json({ appointment });
    } catch (err) {
      next(err);
    }
  });

  // --- Prescriptions ---
  app.get('/api/appointments/:id/prescriptions', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const prescriptions = prescriptionService.listForAppointment(req.user!, req.params.id);
      res.json({ prescriptions });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/appointments/:id/prescriptions', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const prescription = prescriptionService.create(req.user!, req.params.id, req.body ?? {});
      res.status(201).json({ prescription });
    } catch (err) {
      next(err);
    }
  });

  // --- Reminders ---
  app.get('/api/reminders', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      res.json({ reminders: reminderService.list(req.user!, status) });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/reminders/:id', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const reminder = reminderService.updateStatus(req.user!, req.params.id, req.body?.status);
      res.json({ reminder });
    } catch (err) {
      next(err);
    }
  });

  // --- Operational Reports & Audit Log (Admin) ---
  app.get('/api/reports/operational', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const report = reportService.getOperationalReport(req.user!, {
        dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
        dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
      });
      res.json(report);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/audit-logs', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const logs = reportService.listAuditLogs(req.user!, {
        entityType: typeof req.query.entityType === 'string' ? req.query.entityType : undefined,
        action: typeof req.query.action === 'string' ? req.query.action : undefined,
      });
      res.json({ logs });
    } catch (err) {
      next(err);
    }
  });

  // --- Integrity Check & Backup (Admin) ---
  app.get('/api/system/integrity', requireAuth, requireRole('admin'), (_req, res, next) => {
    try {
      res.json(checkDatabaseIntegrity(db));
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/system/backup', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res, next) => {
    try {
      if (config.dbPath === ':memory:') {
        throw new ForbiddenError('Backup is only supported for file-backed databases.');
      }
      const backupDir = path.resolve(path.dirname(config.dbPath), 'backups');
      fs.mkdirSync(backupDir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const filename = `cliniccare-backup-${stamp}.db`;
      const resolvedBackup = path.resolve(backupDir, filename);
      if (!resolvedBackup.startsWith(backupDir + path.sep)) {
        throw new ForbiddenError('Invalid backup path.');
      }
      // Escape single quotes for SQLite VACUUM INTO literal path
      const safeSqlPath = resolvedBackup.replace(/'/g, "''");
      db.exec(`VACUUM INTO '${safeSqlPath}';`);
      res.status(201).json({ ok: true, filename, createdAt: new Date().toISOString() });
    } catch (err) {
      next(err);
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.', code: 'NOT_FOUND' });
  });

  app.use(errorHandler);

  return { app, db, config };
}
