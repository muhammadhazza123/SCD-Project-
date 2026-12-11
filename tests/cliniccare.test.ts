import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createClinicCareApp, type AppInstance } from '../server/app.ts';

function nextWeekdayDate(targetWeekday: number): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  while (d.getDay() !== targetWeekday) {
    d.setDate(d.getDate() + 1);
  }
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

async function apiReq(
  baseUrl: string,
  method: string,
  path: string,
  token?: string,
  body?: unknown,
): Promise<{ status: number; data: Record<string, any> }> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, any>;
  return { status: res.status, data };
}

describe('ClinicCare Acceptance & Integration Test Matrix (TC-01..TC-18)', () => {
  let instance: AppInstance;
  let server: http.Server;
  let baseUrl = '';

  let adminToken = '';
  let receptionistToken = '';
  let doctorSaraToken = '';
  let doctorKamranToken = '';
  let createdPatientId = 0;
  let createdApptId = 0;

  const testMonday = nextWeekdayDate(1);
  const setupSecret = 'ClinicTest#2026!';

  before(async () => {
    instance = createClinicCareApp({
      dbPath: ':memory:',
      adminInitialPasscode: null,
      seedDemoData: true,
    });

    await new Promise<void>((resolve) => {
      server = instance.app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });

    // Bootstrap first-run admin + demo staff
    const boot = await apiReq(baseUrl, 'POST', '/api/auth/bootstrap', undefined, {
      username: 'admin',
      fullName: 'Clinic Admin',
      password: setupSecret,
      includeDemoStaff: true,
    });
    assert.equal(boot.status, 201);
    adminToken = boot.data.token;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    instance.db.close();
  });

  it('TC-01: Valid login returns session token and dashboard is visible', async () => {
    const login = await apiReq(baseUrl, 'POST', '/api/auth/login', undefined, {
      username: 'receptionist',
      password: setupSecret,
    });
    assert.equal(login.status, 200);
    assert.ok(login.data.token);
    assert.equal(login.data.user.role, 'receptionist');
    receptionistToken = login.data.token;

    const dash = await apiReq(baseUrl, 'GET', '/api/dashboard', receptionistToken);
    assert.equal(dash.status, 200);
    assert.equal(typeof dash.data.metrics.activePatients, 'number');
  });

  it('TC-02: Invalid login returns generic error and no session', async () => {
    const login = await apiReq(baseUrl, 'POST', '/api/auth/login', undefined, {
      username: 'receptionist',
      password: 'WrongPassword123',
    });
    assert.equal(login.status, 401);
    assert.equal(login.data.error, 'Invalid username or password.');
    assert.equal(login.data.token, undefined);
  });

  it('TC-03: Inactive account is denied access', async () => {
    const createRes = await apiReq(baseUrl, 'POST', '/api/staff', adminToken, {
      username: 'temp.staff',
      fullName: 'Temp Staff',
      password: setupSecret,
      role: 'receptionist',
    });
    assert.equal(createRes.status, 201);
    const staffId = createRes.data.user.id;

    const deactivate = await apiReq(baseUrl, 'PATCH', `/api/staff/${staffId}`, adminToken, {
      isActive: false,
    });
    assert.equal(deactivate.status, 200);

    const login = await apiReq(baseUrl, 'POST', '/api/auth/login', undefined, {
      username: 'temp.staff',
      password: setupSecret,
    });
    assert.equal(login.status, 403);
  });

  it('TC-04: Missing patient name returns field validation error', async () => {
    const res = await apiReq(baseUrl, 'POST', '/api/patients', receptionistToken, {
      fullName: '',
      phone: '+92-300-5551122',
    });
    assert.equal(res.status, 400);
    assert.ok(res.data.fieldErrors?.fullName);
  });

  it('TC-05: Valid patient registration appears in directory', async () => {
    const res = await apiReq(baseUrl, 'POST', '/api/patients', receptionistToken, {
      fullName: 'Tariq Mahmood Synthetic',
      phone: '+92-300-9990011',
      email: 'tariq@synthetic.example',
      dateOfBirth: '1988-05-14',
    });
    assert.equal(res.status, 201);
    createdPatientId = res.data.patient.id;

    const search = await apiReq(baseUrl, 'GET', '/api/patients?q=Tariq', receptionistToken);
    assert.equal(search.status, 200);
    assert.ok(search.data.patients.some((p: any) => p.id === createdPatientId));
  });

  it('TC-06: Malformed patient ID returns safe validation error', async () => {
    const res = await apiReq(baseUrl, 'GET', '/api/patients/not-a-number', receptionistToken);
    assert.equal(res.status, 400);
    assert.equal(res.data.code, 'VALIDATION_ERROR');
  });

  it('TC-07 & TC-17: Valid future appointment stored and generates in-app reminder', async () => {
    const startAt = `${testMonday}T10:00:00`;
    const res = await apiReq(baseUrl, 'POST', '/api/appointments', receptionistToken, {
      patientId: createdPatientId,
      doctorId: 1,
      startAt,
      durationMinutes: 30,
      reason: 'Initial synthetic checkup',
    });
    assert.equal(res.status, 201);
    createdApptId = res.data.appointment.id;
    assert.equal(res.data.appointment.status, 'Scheduled');

    const remRes = await apiReq(baseUrl, 'GET', '/api/reminders?status=Pending', receptionistToken);
    assert.equal(remRes.status, 200);
    assert.ok(remRes.data.reminders.some((r: any) => r.appointmentId === createdApptId));
  });

  it('TC-08: Past appointment booking is rejected', async () => {
    const res = await apiReq(baseUrl, 'POST', '/api/appointments', receptionistToken, {
      patientId: createdPatientId,
      doctorId: 1,
      startAt: '2020-01-15T10:00:00',
      durationMinutes: 30,
      reason: 'Past test',
    });
    assert.equal(res.status, 400);
  });

  it('TC-09: Overlapping doctor slot is rejected with conflict', async () => {
    const res = await apiReq(baseUrl, 'POST', '/api/appointments', receptionistToken, {
      patientId: createdPatientId,
      doctorId: 1,
      startAt: `${testMonday}T10:15:00`,
      durationMinutes: 30,
      reason: 'Overlap test',
    });
    assert.equal(res.status, 409);
    assert.equal(res.data.code, 'CONFLICT');
  });

  it('TC-10: Appointment outside doctor working hours is rejected', async () => {
    const res = await apiReq(baseUrl, 'POST', '/api/appointments', receptionistToken, {
      patientId: createdPatientId,
      doctorId: 1,
      startAt: `${testMonday}T22:00:00`,
      durationMinutes: 30,
      reason: 'After hours test',
    });
    assert.equal(res.status, 400);
  });

  it('TC-11 & TC-12: Cancel appointment records audit event and releases slot for reuse', async () => {
    const cancelRes = await apiReq(
      baseUrl,
      'POST',
      `/api/appointments/${createdApptId}/cancel`,
      receptionistToken,
      { reason: 'Patient requested postponement' },
    );
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.data.appointment.status, 'Cancelled');

    const auditRes = await apiReq(
      baseUrl,
      'GET',
      '/api/audit-logs?action=APPOINTMENT_CANCELLED',
      adminToken,
    );
    assert.equal(auditRes.status, 200);
    assert.ok(auditRes.data.logs.some((l: any) => l.entityId === createdApptId));

    // Reuse the cancelled slot
    const rebookRes = await apiReq(baseUrl, 'POST', '/api/appointments', receptionistToken, {
      patientId: createdPatientId,
      doctorId: 1,
      startAt: `${testMonday}T10:00:00`,
      durationMinutes: 30,
      reason: 'Rebooked released slot',
    });
    assert.equal(rebookRes.status, 201);
    createdApptId = rebookRes.data.appointment.id;
  });

  it('TC-13 & TC-14: Unauthorized prescription denied; assigned doctor prescription saved', async () => {
    // Receptionist denied
    const recRx = await apiReq(
      baseUrl,
      'POST',
      `/api/appointments/${createdApptId}/prescriptions`,
      receptionistToken,
      { medication: 'DemoTab 100mg', dosage: '1 daily' },
    );
    assert.equal(recRx.status, 403);

    // Other doctor denied
    const kamranLogin = await apiReq(baseUrl, 'POST', '/api/auth/login', undefined, {
      username: 'dr.kamran',
      password: setupSecret,
    });
    doctorKamranToken = kamranLogin.data.token;
    const otherDocRx = await apiReq(
      baseUrl,
      'POST',
      `/api/appointments/${createdApptId}/prescriptions`,
      doctorKamranToken,
      { medication: 'DemoTab 100mg', dosage: '1 daily' },
    );
    assert.equal(otherDocRx.status, 403);

    // Assigned doctor allowed
    const saraLogin = await apiReq(baseUrl, 'POST', '/api/auth/login', undefined, {
      username: 'dr.sara',
      password: setupSecret,
    });
    doctorSaraToken = saraLogin.data.token;
    const validRx = await apiReq(
      baseUrl,
      'POST',
      `/api/appointments/${createdApptId}/prescriptions`,
      doctorSaraToken,
      {
        medication: 'Demo-Relief 500mg',
        dosage: '1 tablet',
        frequency: 'Twice daily',
        duration: '5 days',
        notes: 'Fictional coursework entry',
      },
    );
    assert.equal(validRx.status, 201);
    assert.equal(validRx.data.prescription.appointmentId, createdApptId);
  });

  it('TC-15 & TC-16: Admin can access operational reports; forbidden role is denied', async () => {
    const adminRep = await apiReq(baseUrl, 'GET', '/api/reports/operational', adminToken);
    assert.equal(adminRep.status, 200);
    assert.ok(typeof adminRep.data.totals.total === 'number');

    const docRep = await apiReq(baseUrl, 'GET', '/api/reports/operational', doctorSaraToken);
    assert.equal(docRep.status, 403);
  });

  it('TC-18: Database failure triggers safe error without stack trace exposure', async () => {
    const isolated = createClinicCareApp({
      dbPath: ':memory:',
      adminInitialPasscode: setupSecret,
      seedDemoData: true,
    });
    let isolatedServer: http.Server;
    let isolatedUrl = '';
    await new Promise<void>((resolve) => {
      isolatedServer = isolated.app.listen(0, '127.0.0.1', () => {
        const addr = isolatedServer.address();
        if (addr && typeof addr === 'object') {
          isolatedUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });

    const login = await apiReq(isolatedUrl, 'POST', '/api/auth/login', undefined, {
      username: 'admin',
      password: setupSecret,
    });
    const token = login.data.token;

    // Simulate database unavailability
    isolated.db.close();
    const res = await apiReq(isolatedUrl, 'GET', '/api/patients', token);
    assert.equal(res.status, 500);
    assert.equal(res.data.code, 'INTERNAL_ERROR');
    assert.ok(res.data.correlationId);
    assert.equal(res.data.stack, undefined);

    await new Promise<void>((resolve) => isolatedServer.close(() => resolve()));
  });

  it('TC-19: Customer registration stores account in database without auto-login and enforces portal separation', async () => {
    const reg = await apiReq(baseUrl, 'POST', '/api/auth/register', undefined, {
      username: 'ali.customer',
      fullName: 'Ali Hassan Customer',
      phone: '+92-300-7778899',
      email: 'ali.customer@synthetic.example',
      dateOfBirth: '1994-03-10',
      password: setupSecret,
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.data.ok, true);
    assert.equal(reg.data.token, undefined);
    assert.equal(reg.data.user.role, 'patient');
    assert.ok(reg.data.user.patientId > 0);

    // Duplicate username rejected
    const dupUser = await apiReq(baseUrl, 'POST', '/api/auth/register', undefined, {
      username: 'ali.customer',
      fullName: 'Another User',
      phone: '+92-300-7778800',
      password: setupSecret,
    });
    assert.equal(dupUser.status, 409);

    // Customer cannot sign in via staff portal
    const custViaStaff = await apiReq(baseUrl, 'POST', '/api/auth/login', undefined, {
      username: 'ali.customer',
      password: setupSecret,
      portal: 'staff',
    });
    assert.equal(custViaStaff.status, 403);

    // Staff cannot sign in via customer portal
    const staffViaCust = await apiReq(baseUrl, 'POST', '/api/auth/login', undefined, {
      username: 'receptionist',
      password: setupSecret,
      portal: 'customer',
    });
    assert.equal(staffViaCust.status, 403);

    // Customer signs in via customer portal after registering
    const custLogin = await apiReq(baseUrl, 'POST', '/api/auth/login', undefined, {
      username: 'ali.customer',
      password: setupSecret,
      portal: 'customer',
    });
    assert.equal(custLogin.status, 200);
    assert.ok(custLogin.data.token);
    assert.equal(custLogin.data.user.role, 'patient');
  });

  it('TC-20: Customer account is strictly isolated to own profile, bookings, prescriptions, and reminders', async () => {
    const custLogin = await apiReq(baseUrl, 'POST', '/api/auth/login', undefined, {
      username: 'ali.customer',
      password: setupSecret,
      portal: 'customer',
    });
    assert.equal(custLogin.status, 200);
    const custToken = custLogin.data.token;
    const ownPatientId = custLogin.data.user.patientId;

    // Sees only own profile in /api/patients
    const myPatients = await apiReq(baseUrl, 'GET', '/api/patients', custToken);
    assert.equal(myPatients.status, 200);
    assert.equal(myPatients.data.patients.length, 1);
    assert.equal(myPatients.data.patients[0].id, ownPatientId);

    // Denied access to other patient detail
    const otherPatient = await apiReq(baseUrl, 'GET', `/api/patients/${createdPatientId}`, custToken);
    assert.equal(otherPatient.status, 403);

    // Denied access to admin/staff routes
    const staffList = await apiReq(baseUrl, 'GET', '/api/staff', custToken);
    assert.equal(staffList.status, 403);
    const auditRes = await apiReq(baseUrl, 'GET', '/api/audit-logs', custToken);
    assert.equal(auditRes.status, 403);

    // Customer books own appointment (spoofed patientId in payload is ignored)
    const bookRes = await apiReq(baseUrl, 'POST', '/api/appointments', custToken, {
      patientId: createdPatientId,
      doctorId: 1,
      startAt: `${testMonday}T11:30:00`,
      durationMinutes: 30,
      reason: 'Customer self-booking',
    });
    assert.equal(bookRes.status, 201);
    assert.equal(bookRes.data.appointment.patientId, ownPatientId);
    const ownApptId = bookRes.data.appointment.id;

    // Customer appointments list only contains own appointments
    const custAppts = await apiReq(baseUrl, 'GET', '/api/appointments', custToken);
    assert.equal(custAppts.status, 200);
    assert.ok(custAppts.data.appointments.every((a: any) => a.patientId === ownPatientId));

    // Customer denied cancelling or reading prescriptions for someone else's appointment
    const cancelOther = await apiReq(
      baseUrl,
      'POST',
      `/api/appointments/${createdApptId}/cancel`,
      custToken,
      { reason: 'Unauthorized attempt' },
    );
    assert.equal(cancelOther.status, 403);

    const otherRx = await apiReq(
      baseUrl,
      'GET',
      `/api/appointments/${createdApptId}/prescriptions`,
      custToken,
    );
    assert.equal(otherRx.status, 403);

    // Customer can read prescriptions (empty) and cancel own appointment
    const ownRx = await apiReq(
      baseUrl,
      'GET',
      `/api/appointments/${ownApptId}/prescriptions`,
      custToken,
    );
    assert.equal(ownRx.status, 200);

    const cancelOwn = await apiReq(
      baseUrl,
      'POST',
      `/api/appointments/${ownApptId}/cancel`,
      custToken,
      { reason: 'Customer plans changed' },
    );
    assert.equal(cancelOwn.status, 200);
    assert.equal(cancelOwn.data.appointment.status, 'Cancelled');
  });

  it('TC-21: Staff registration creates pending account requiring admin activation before login', async () => {
    const docList = await apiReq(baseUrl, 'GET', '/api/auth/doctors');
    assert.equal(docList.status, 200);
    assert.ok(Array.isArray(docList.data.doctors) && docList.data.doctors.length > 0);

    // Self-registration cannot grant admin role
    const adminAttempt = await apiReq(baseUrl, 'POST', '/api/auth/register-staff', undefined, {
      username: 'rogue.admin',
      fullName: 'Rogue Admin',
      role: 'admin',
      password: setupSecret,
    });
    assert.equal(adminAttempt.status, 400);

    // Register receptionist account (starts inactive / pending activation)
    const regStaff = await apiReq(baseUrl, 'POST', '/api/auth/register-staff', undefined, {
      username: 'new.desk',
      fullName: 'New Receptionist',
      role: 'receptionist',
      password: setupSecret,
    });
    assert.equal(regStaff.status, 201);
    assert.equal(regStaff.data.ok, true);
    assert.equal(regStaff.data.requiresApproval, true);
    assert.equal(regStaff.data.token, undefined);
    assert.equal(regStaff.data.user.isActive, false);
    const pendingStaffId = regStaff.data.user.id;

    // Cannot sign in before admin activates account
    const preLogin = await apiReq(baseUrl, 'POST', '/api/auth/login', undefined, {
      username: 'new.desk',
      password: setupSecret,
      portal: 'staff',
    });
    assert.equal(preLogin.status, 403);

    // Admin activates account
    const activateRes = await apiReq(baseUrl, 'PATCH', `/api/staff/${pendingStaffId}`, adminToken, {
      isActive: true,
    });
    assert.equal(activateRes.status, 200);
    assert.equal(activateRes.data.user.isActive, true);

    // Activated staff can sign in via staff portal, blocked on customer portal
    const custAttempt = await apiReq(baseUrl, 'POST', '/api/auth/login', undefined, {
      username: 'new.desk',
      password: setupSecret,
      portal: 'customer',
    });
    assert.equal(custAttempt.status, 403);

    const staffLogin = await apiReq(baseUrl, 'POST', '/api/auth/login', undefined, {
      username: 'new.desk',
      password: setupSecret,
      portal: 'staff',
    });
    assert.equal(staffLogin.status, 200);
    assert.ok(staffLogin.data.token);
    assert.equal(staffLogin.data.user.role, 'receptionist');
  });

  it('TC-22: Staff registration with invite code creates active doctor profile and allows immediate login', async () => {
    const inviteSecret = 'ClinicInvite#2026';
    const invitedApp = createClinicCareApp({
      dbPath: ':memory:',
      adminInitialPasscode: setupSecret,
      staffInviteCode: inviteSecret,
      seedDemoData: true,
    });
    let invitedServer: http.Server;
    let invitedUrl = '';
    await new Promise<void>((resolve) => {
      invitedServer = invitedApp.app.listen(0, '127.0.0.1', () => {
        const addr = invitedServer.address();
        if (addr && typeof addr === 'object') {
          invitedUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });

    try {
      const badCode = await apiReq(invitedUrl, 'POST', '/api/auth/register-staff', undefined, {
        username: 'dr.wrongcode',
        fullName: 'Wrong Code Doctor',
        role: 'doctor',
        createDoctorProfile: true,
        specialty: 'Cardiology',
        inviteCode: 'WRONG-CODE',
        password: setupSecret,
      });
      assert.equal(badCode.status, 403);

      const goodReg = await apiReq(invitedUrl, 'POST', '/api/auth/register-staff', undefined, {
        username: 'dr.ayesha.new',
        fullName: 'Ayesha Malik',
        role: 'doctor',
        createDoctorProfile: true,
        specialty: 'Cardiology',
        inviteCode: inviteSecret,
        password: setupSecret,
      });
      assert.equal(goodReg.status, 201);
      assert.equal(goodReg.data.requiresApproval, false);
      assert.equal(goodReg.data.user.isActive, true);
      assert.ok(goodReg.data.user.doctorId > 0);

      const docLogin = await apiReq(invitedUrl, 'POST', '/api/auth/login', undefined, {
        username: 'dr.ayesha.new',
        password: setupSecret,
        portal: 'staff',
      });
      assert.equal(docLogin.status, 200);
      assert.equal(docLogin.data.user.role, 'doctor');

      const docSchedule = await apiReq(
        invitedUrl,
        'GET',
        `/api/doctors/${goodReg.data.user.doctorId}/schedule`,
        docLogin.data.token,
      );
      assert.equal(docSchedule.status, 200);
      assert.equal(docSchedule.data.doctor.name, 'Dr. Ayesha Malik');
      assert.equal(docSchedule.data.doctor.specialty, 'Cardiology');
      assert.ok(docSchedule.data.availability.length >= 5);

      const rotatedApp = createClinicCareApp({
        dbPath: ':memory:',
        adminInitialPasscode: setupSecret,
        seedDemoData: true,
      });
      // Simulate admin account originally created with an older password
      const { hashPassword } = await import('../server/security/crypto.ts');
      rotatedApp.db
        .prepare("UPDATE users SET password_hash = ? WHERE username = 'admin'")
        .run(hashPassword('OldPass123!'));
      const rotatedSvc = await new Promise<http.Server>((resolve) => {
        const s = rotatedApp.app.listen(0, '127.0.0.1', () => resolve(s));
      });
      try {
        const addr = rotatedSvc.address();
        const rotatedUrl = addr && typeof addr === 'object' ? `http://127.0.0.1:${addr.port}` : '';
        const envAdminLogin = await apiReq(rotatedUrl, 'POST', '/api/auth/login', undefined, {
          username: 'admin',
          password: setupSecret,
          portal: 'staff',
        });
        assert.equal(envAdminLogin.status, 200);
        assert.equal(envAdminLogin.data.user.role, 'admin');
      } finally {
        await new Promise<void>((resolve) => rotatedSvc.close(() => resolve()));
        rotatedApp.db.close();
      }
    } finally {
      await new Promise<void>((resolve) => invitedServer.close(() => resolve()));
      invitedApp.db.close();
    }
  });
});
