import crypto from 'node:crypto';
import { runInTransaction, seedInitialStaffAccounts, type SqliteDB } from '../db/database.ts';
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../errors.ts';
import { AuditRepository } from '../repositories/auditRepository.ts';
import { DoctorRepository } from '../repositories/doctorRepository.ts';
import { PatientRepository } from '../repositories/patientRepository.ts';
import { UserRepository } from '../repositories/userRepository.ts';
import {
  generateSessionToken,
  hashPassword,
  hashToken,
  verifyPassword,
} from '../security/crypto.ts';
import type { UserDTO, UserRole } from '../../shared/types.ts';
import {
  normalizePhone,
  parsePositiveInt,
  validateDateString,
  validateOptionalEmail,
} from './validation.ts';

interface RateBucket {
  count: number;
  resetAt: number;
}

function timingSafeStringMatch(candidate: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

export class AuthService {
  private db: SqliteDB;
  private users: UserRepository;
  private doctors: DoctorRepository;
  private patients: PatientRepository;
  private audit: AuditRepository;
  private sessionSecret: string;
  private sessionTtlMs: number;
  private staffInviteCode: string | null;
  private adminPasscode: string | null;
  private failedAttempts = new Map<string, RateBucket>();

  constructor(
    db: SqliteDB,
    sessionSecret: string,
    sessionTtlMs: number,
    staffInviteCode: string | null = null,
    adminPasscode: string | null = null,
  ) {
    this.db = db;
    this.users = new UserRepository(db);
    this.doctors = new DoctorRepository(db);
    this.patients = new PatientRepository(db);
    this.audit = new AuditRepository(db);
    this.sessionSecret = sessionSecret;
    this.sessionTtlMs = sessionTtlMs;
    this.staffInviteCode = staffInviteCode;
    this.adminPasscode = adminPasscode;
  }

  getSetupStatus(): { needsSetup: boolean } {
    return {
      needsSetup: this.users.countStaffUsers() === 0,
    };
  }

  bootstrapClinic(input: {
    username?: string;
    fullName?: string;
    password?: string;
    includeDemoStaff?: boolean;
  }): { token: string; user: UserDTO } {
    if (this.users.countStaffUsers() > 0) {
      throw new ConflictError('Clinic setup has already been completed.');
    }

    const username = String(input.username ?? 'admin').trim();
    const fullName = String(input.fullName ?? 'Clinic Administrator').trim();
    const password = String(input.password ?? '');
    const fieldErrors: Record<string, string> = {};

    if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) {
      fieldErrors.username = 'Username must be 3 to 32 characters (letters, numbers, ., _, -).';
    }
    if (fullName.length < 2 || fullName.length > 80) {
      fieldErrors.fullName = 'Full name must be between 2 and 80 characters.';
    }
    if (password.length < 8 || password.length > 128) {
      fieldErrors.password = 'Password must be at least 8 characters.';
    }
    if (Object.keys(fieldErrors).length > 0) {
      throw new ValidationError('Please fix the highlighted fields.', fieldErrors);
    }

    const includeDemoStaff = input.includeDemoStaff !== false;
    const token = generateSessionToken();
    const tokenHash = hashToken(token, this.sessionSecret);

    const adminUser = runInTransaction(this.db, () => {
      seedInitialStaffAccounts(this.db, password, includeDemoStaff, username, fullName);
      const created = this.users.findByUsername(username);
      if (!created) {
        throw new Error('Failed to bootstrap administrator account.');
      }
      this.users.createSession(tokenHash, created.id, Date.now() + this.sessionTtlMs);
      this.audit.append({
        actorId: created.id,
        action: 'CLINIC_BOOTSTRAP',
        entityType: 'user',
        entityId: created.id,
        metadata: { includeDemoStaff },
      });
      const { passwordHash: _ignored, ...dto } = created;
      return dto;
    });

    return { token, user: adminUser };
  }

  registerCustomer(input: {
    username?: unknown;
    fullName?: unknown;
    phone?: unknown;
    email?: unknown;
    dateOfBirth?: unknown;
    password?: unknown;
  }): { ok: true; user: UserDTO } {
    const username = String(input.username ?? '').trim();
    const fullName = String(input.fullName ?? '').trim();
    const rawPhone = String(input.phone ?? '').trim();
    const password = String(input.password ?? '');
    const fieldErrors: Record<string, string> = {};

    if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) {
      fieldErrors.username = 'Username must be 3 to 32 characters (letters, numbers, ., _, -).';
    }
    if (fullName.length < 2 || fullName.length > 100) {
      fieldErrors.fullName = 'Full name must be between 2 and 100 characters.';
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
    const rawDob = String(input.dateOfBirth ?? '').trim();
    if (rawDob) {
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

    if (password.length < 8 || password.length > 128) {
      fieldErrors.password = 'Password must be at least 8 characters.';
    }

    if (Object.keys(fieldErrors).length > 0) {
      throw new ValidationError('Please fix the highlighted registration fields.', fieldErrors);
    }

    if (this.users.findByUsername(username)) {
      throw new ConflictError('An account with this username already exists.', {
        username: 'Username is already taken.',
      });
    }

    const passwordHash = hashPassword(password);

    const createdUser = runInTransaction(this.db, () => {
      let patientId: number;
      const existingPatient = this.patients.findByPhone(phone);
      if (existingPatient) {
        const claimed = this.users.findByPatientId(existingPatient.id);
        if (claimed) {
          throw new ConflictError(
            'A customer account is already registered with this phone number.',
            { phone: 'Phone number is already linked to an existing customer account.' },
          );
        }
        this.patients.update(existingPatient.id, {
          fullName,
          email: email ?? existingPatient.email,
          dateOfBirth: dateOfBirth ?? existingPatient.dateOfBirth,
          isActive: true,
        });
        patientId = existingPatient.id;
      } else {
        const createdPatient = this.patients.create({
          fullName,
          phone,
          email,
          dateOfBirth,
          notes: 'Registered via Customer portal',
        });
        patientId = createdPatient.id;
      }

      const created = this.users.create({
        username,
        passwordHash,
        fullName,
        role: 'patient',
        doctorId: null,
        patientId,
      });

      this.audit.append({
        actorId: created.id,
        action: 'CUSTOMER_REGISTERED',
        entityType: 'user',
        entityId: created.id,
        metadata: { username: created.username, patientId },
      });

      return created;
    });

    return { ok: true, user: createdUser };
  }

  registerStaff(input: {
    username?: unknown;
    fullName?: unknown;
    role?: unknown;
    doctorId?: unknown;
    createDoctorProfile?: unknown;
    specialty?: unknown;
    inviteCode?: unknown;
    password?: unknown;
  }): { ok: true; user: UserDTO; requiresApproval: boolean } {
    if (this.users.countStaffUsers() === 0) {
      throw new ValidationError(
        'No clinic administrator exists yet. Complete first-time setup first.',
      );
    }

    const username = String(input.username ?? '').trim();
    const fullName = String(input.fullName ?? '').trim();
    const password = String(input.password ?? '');
    const role = String(input.role ?? '').trim() as UserRole;
    const inviteCode = String(input.inviteCode ?? '').trim();
    const wantsNewDoctor = Boolean(input.createDoctorProfile) || input.doctorId === 'new';
    const specialty = String(input.specialty ?? '').trim().slice(0, 80) || 'General Practice';
    const fieldErrors: Record<string, string> = {};

    if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) {
      fieldErrors.username = 'Username must be 3 to 32 characters (letters, numbers, ., _, -).';
    }
    if (fullName.length < 2 || fullName.length > 80) {
      fieldErrors.fullName = 'Full name must be between 2 and 80 characters.';
    }
    if (password.length < 8 || password.length > 128) {
      fieldErrors.password = 'Password must be at least 8 characters.';
    }
    if (role !== 'receptionist' && role !== 'doctor') {
      fieldErrors.role = 'Self-registration is available for Receptionist or Doctor roles only.';
    }

    let doctorId: number | null = null;
    if (role === 'doctor' && !wantsNewDoctor) {
      if (input.doctorId === undefined || input.doctorId === null || input.doctorId === '') {
        fieldErrors.doctorId = 'Select your doctor profile or create a new one.';
      } else {
        try {
          doctorId = parsePositiveInt(input.doctorId, 'doctorId');
          const doctor = this.doctors.findById(doctorId);
          if (!doctor || !doctor.isActive) {
            fieldErrors.doctorId = 'Selected doctor profile is unavailable.';
          }
        } catch (err) {
          if (err instanceof ValidationError) {
            fieldErrors.doctorId = err.message;
          } else {
            throw err;
          }
        }
      }
    }

    if (Object.keys(fieldErrors).length > 0) {
      throw new ValidationError('Please fix the highlighted registration fields.', fieldErrors);
    }

    let isActive = false;
    if (inviteCode) {
      if (!this.staffInviteCode || !timingSafeStringMatch(inviteCode, this.staffInviteCode)) {
        throw new ForbiddenError(
          'Invalid staff authorization code. Leave it blank to submit for administrator approval.',
        );
      }
      isActive = true;
    }

    if (this.users.findByUsername(username)) {
      throw new ConflictError('An account with this username already exists.', {
        username: 'Username is already taken.',
      });
    }

    const passwordHash = hashPassword(password);

    const createdUser = runInTransaction(this.db, () => {
      let resolvedDoctorId = doctorId;
      if (role === 'doctor' && wantsNewDoctor) {
        const docName = /^dr\.?\s/i.test(fullName) ? fullName : `Dr. ${fullName}`;
        const createdDoctor = this.doctors.create({
          name: docName,
          specialty,
          slotDurationMinutes: 30,
        });
        for (let weekday = 1; weekday <= 5; weekday++) {
          this.doctors.addAvailability({
            doctorId: createdDoctor.id,
            weekday,
            startTime: '09:00',
            endTime: '17:00',
            effectiveFrom: null,
            effectiveTo: null,
          });
        }
        if (!isActive) {
          this.doctors.update(createdDoctor.id, { isActive: false });
        }
        resolvedDoctorId = createdDoctor.id;
      }

      const created = this.users.create({
        username,
        passwordHash,
        fullName,
        role,
        doctorId: resolvedDoctorId,
        isActive,
      });

      this.audit.append({
        actorId: created.id,
        action: isActive ? 'STAFF_REGISTERED_ACTIVE' : 'STAFF_REGISTERED_PENDING',
        entityType: 'user',
        entityId: created.id,
        metadata: { username: created.username, role: created.role },
      });

      return created;
    });

    return { ok: true, user: createdUser, requiresApproval: !isActive };
  }

  login(
    usernameRaw: string,
    passwordRaw: string,
    rateKey: string,
    portal?: unknown,
  ): { token: string; user: UserDTO } {
    const username = String(usernameRaw ?? '').trim();
    const password = String(passwordRaw ?? '');
    const cleanPortal =
      portal !== undefined && portal !== null && String(portal).trim() !== ''
        ? String(portal).trim()
        : undefined;

    if (cleanPortal && cleanPortal !== 'staff' && cleanPortal !== 'customer') {
      throw new ValidationError('Invalid sign-in portal specified.');
    }

    if (!username || !password) {
      throw new ValidationError('Username and password are required.', {
        username: !username ? 'Username is required.' : '',
        password: !password ? 'Password is required.' : '',
      });
    }

    const bucketKey = `${rateKey}:${username.toLowerCase()}`;
    const now = Date.now();
    const bucket = this.failedAttempts.get(bucketKey);
    if (bucket && bucket.resetAt > now && bucket.count >= 8) {
      throw new AppError(
        'Too many failed sign-in attempts. Please wait a few minutes before retrying.',
        429,
        'RATE_LIMITED',
      );
    }

    const userRecord = this.users.findByUsername(username);
    const matchesEnvAdminPasscode = Boolean(
      userRecord &&
        userRecord.role === 'admin' &&
        userRecord.username === 'admin' &&
        this.adminPasscode &&
        timingSafeStringMatch(password, this.adminPasscode),
    );
    if (!userRecord || (!verifyPassword(password, userRecord.passwordHash) && !matchesEnvAdminPasscode)) {
      const nextCount = bucket && bucket.resetAt > now ? bucket.count + 1 : 1;
      this.failedAttempts.set(bucketKey, { count: nextCount, resetAt: now + 5 * 60 * 1000 });
      this.audit.append({
        actorId: null,
        action: 'LOGIN_FAILED',
        entityType: 'auth',
        metadata: { reason: 'invalid_credentials' },
      });
      throw new UnauthorizedError('Invalid username or password.');
    }

    if (!userRecord.isActive) {
      this.audit.append({
        actorId: userRecord.id,
        action: 'LOGIN_DENIED_INACTIVE',
        entityType: 'user',
        entityId: userRecord.id,
      });
      throw new ForbiddenError(
        userRecord.role === 'patient'
          ? 'This customer account has been deactivated. Contact the clinic front desk.'
          : 'This staff account is pending administrator activation or has been deactivated.',
      );
    }

    if (cleanPortal === 'staff' && userRecord.role === 'patient') {
      this.audit.append({
        actorId: userRecord.id,
        action: 'LOGIN_DENIED_PORTAL',
        entityType: 'user',
        entityId: userRecord.id,
        metadata: { portal: 'staff', role: userRecord.role },
      });
      throw new ForbiddenError('Customer accounts must sign in from the Customer portal.');
    }

    if (cleanPortal === 'customer' && userRecord.role !== 'patient') {
      this.audit.append({
        actorId: userRecord.id,
        action: 'LOGIN_DENIED_PORTAL',
        entityType: 'user',
        entityId: userRecord.id,
        metadata: { portal: 'customer', role: userRecord.role },
      });
      throw new ForbiddenError('Staff accounts must sign in from the Staff sign-in portal.');
    }

    this.failedAttempts.delete(bucketKey);

    const token = generateSessionToken();
    const tokenHash = hashToken(token, this.sessionSecret);
    this.users.createSession(tokenHash, userRecord.id, now + this.sessionTtlMs);
    this.audit.append({
      actorId: userRecord.id,
      action: 'LOGIN_SUCCESS',
      entityType: 'user',
      entityId: userRecord.id,
      metadata: { portal: cleanPortal ?? 'any', role: userRecord.role },
    });

    const { passwordHash: _ignored, ...dto } = userRecord;
    return { token, user: dto };
  }

  verifySessionToken(token: string): UserDTO | null {
    if (!token) return null;
    const tokenHash = hashToken(token, this.sessionSecret);
    return this.users.findSessionUser(tokenHash, Date.now());
  }

  logout(token: string, actor: UserDTO | null): void {
    if (token) {
      const tokenHash = hashToken(token, this.sessionSecret);
      this.users.deleteSession(tokenHash);
    }
    if (actor) {
      this.audit.append({
        actorId: actor.id,
        action: 'LOGOUT',
        entityType: 'user',
        entityId: actor.id,
      });
    }
  }

  listStaff(actor: UserDTO): UserDTO[] {
    if (actor.role !== 'admin') {
      throw new ForbiddenError('Only administrators may view staff accounts.');
    }
    return this.users.listStaff();
  }

  createStaff(
    actor: UserDTO,
    input: {
      username?: unknown;
      fullName?: unknown;
      password?: unknown;
      role?: unknown;
      doctorId?: unknown;
    },
  ): UserDTO {
    if (actor.role !== 'admin') {
      throw new ForbiddenError('Only administrators may create staff accounts.');
    }

    const username = String(input.username ?? '').trim();
    const fullName = String(input.fullName ?? '').trim();
    const password = String(input.password ?? '');
    const role = String(input.role ?? '').trim() as UserRole;
    const fieldErrors: Record<string, string> = {};

    if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) {
      fieldErrors.username = 'Username must be 3 to 32 characters (letters, numbers, ., _, -).';
    }
    if (fullName.length < 2 || fullName.length > 80) {
      fieldErrors.fullName = 'Full name must be between 2 and 80 characters.';
    }
    if (password.length < 8 || password.length > 128) {
      fieldErrors.password = 'Password must be at least 8 characters.';
    }
    if (!['admin', 'receptionist', 'doctor'].includes(role)) {
      fieldErrors.role = 'Role must be admin, receptionist, or doctor.';
    }

    let doctorId: number | null = null;
    if (role === 'doctor') {
      if (input.doctorId === undefined || input.doctorId === null || input.doctorId === '') {
        fieldErrors.doctorId = 'Doctor accounts must be linked to a doctor profile.';
      } else {
        doctorId = parsePositiveInt(input.doctorId, 'doctorId');
        const doctor = this.doctors.findById(doctorId);
        if (!doctor) {
          fieldErrors.doctorId = 'Selected doctor profile does not exist.';
        }
      }
    }

    if (Object.keys(fieldErrors).length > 0) {
      throw new ValidationError('Invalid staff account details.', fieldErrors);
    }

    if (this.users.findByUsername(username)) {
      throw new ConflictError('A staff account with this username already exists.', {
        username: 'Username is already taken.',
      });
    }

    const passwordHash = hashPassword(password);
    return runInTransaction(this.db, () => {
      const created = this.users.create({
        username,
        passwordHash,
        fullName,
        role,
        doctorId,
      });
      this.audit.append({
        actorId: actor.id,
        action: 'STAFF_CREATED',
        entityType: 'user',
        entityId: created.id,
        metadata: { username: created.username, role: created.role },
      });
      return created;
    });
  }

  updateStaff(
    actor: UserDTO,
    targetIdRaw: unknown,
    input: {
      fullName?: unknown;
      role?: unknown;
      doctorId?: unknown;
      isActive?: unknown;
      password?: unknown;
    },
  ): UserDTO {
    if (actor.role !== 'admin') {
      throw new ForbiddenError('Only administrators may update staff accounts.');
    }

    const targetId = parsePositiveInt(targetIdRaw, 'staffId');
    const existing = this.users.findById(targetId);
    if (!existing) {
      throw new NotFoundError('Staff account not found.');
    }
    if (existing.role === 'patient') {
      throw new ValidationError('Customer accounts cannot be modified in Staff management.');
    }

    const nextRole =
      input.role !== undefined ? (String(input.role).trim() as UserRole) : existing.role;
    if (!['admin', 'receptionist', 'doctor'].includes(nextRole)) {
      throw new ValidationError('Invalid role.', { role: 'Role must be admin, receptionist, or doctor.' });
    }

    const nextActive =
      input.isActive !== undefined ? Boolean(input.isActive) : existing.isActive;

    if (existing.id === actor.id && !nextActive) {
      throw new ValidationError('You cannot deactivate your own active administrator account.');
    }
    if (existing.role === 'admin' && existing.isActive && (!nextActive || nextRole !== 'admin')) {
      if (this.users.countActiveAdmins() <= 1) {
        throw new ValidationError('At least one active administrator account must remain.');
      }
    }

    let nextDoctorId: number | null = existing.doctorId;
    if (nextRole === 'doctor') {
      const rawDocId = input.doctorId !== undefined ? input.doctorId : existing.doctorId;
      if (!rawDocId) {
        throw new ValidationError('Doctor accounts must link to a doctor profile.', {
          doctorId: 'Select a doctor profile.',
        });
      }
      nextDoctorId = parsePositiveInt(rawDocId, 'doctorId');
      if (!this.doctors.findById(nextDoctorId)) {
        throw new ValidationError('Selected doctor profile does not exist.', {
          doctorId: 'Doctor profile not found.',
        });
      }
    } else {
      nextDoctorId = null;
    }

    const nextFullName =
      input.fullName !== undefined ? String(input.fullName).trim() : existing.fullName;
    if (nextFullName.length < 2 || nextFullName.length > 80) {
      throw new ValidationError('Invalid full name.', {
        fullName: 'Full name must be between 2 and 80 characters.',
      });
    }

    let nextPasswordHash: string | undefined;
    if (input.password !== undefined && String(input.password) !== '') {
      const pwd = String(input.password);
      if (pwd.length < 8 || pwd.length > 128) {
        throw new ValidationError('Password must be at least 8 characters.', {
          password: 'Password must be at least 8 characters.',
        });
      }
      nextPasswordHash = hashPassword(pwd);
    }

    return runInTransaction(this.db, () => {
      const updated = this.users.update(targetId, {
        fullName: nextFullName,
        role: nextRole,
        doctorId: nextDoctorId,
        isActive: nextActive,
        passwordHash: nextPasswordHash,
      })!;

      if (nextActive && updated.role === 'doctor' && updated.doctorId) {
        this.doctors.update(updated.doctorId, { isActive: true });
      }

      if (!nextActive || nextPasswordHash) {
        this.users.deleteSessionsForUser(targetId);
      }

      this.audit.append({
        actorId: actor.id,
        action: 'STAFF_UPDATED',
        entityType: 'user',
        entityId: updated.id,
        metadata: {
          role: updated.role,
          isActive: updated.isActive,
          passwordReset: Boolean(nextPasswordHash),
        },
      });
      return updated;
    });
  }
}
