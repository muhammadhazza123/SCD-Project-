import type {
  AppointmentDTO,
  AppointmentStatus,
  AuditLogDTO,
  DashboardDTO,
  DoctorAvailabilityDTO,
  DoctorDTO,
  DoctorUnavailableDTO,
  OperationalReportDTO,
  PatientDTO,
  PrescriptionDTO,
  ReminderDTO,
  ReminderStatus,
  TimeSlotDTO,
  UserDTO,
  UserRole,
} from '../../shared/types';

export class ApiClientError extends Error {
  status: number;
  code: string;
  fieldErrors?: Record<string, string>;

  constructor(
    message: string,
    status: number,
    code = 'REQUEST_FAILED',
    fieldErrors?: Record<string, string>,
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  const res = await fetch(path, {
    ...init,
    headers,
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiClientError(
      payload?.error || `Request failed with status ${res.status}`,
      res.status,
      payload?.code || 'REQUEST_FAILED',
      payload?.fieldErrors,
    );
  }
  return payload as T;
}

export const api = {
  getSetupStatus: () => request<{ needsSetup: boolean }>('/api/auth/setup-status'),

  bootstrapClinic: (body: {
    username: string;
    fullName: string;
    password: string;
    includeDemoStaff: boolean;
  }) =>
    request<{ token: string; user: UserDTO }>('/api/auth/bootstrap', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  getRegistrationDoctors: () =>
    request<{ doctors: Array<{ id: number; name: string; specialty: string | null }> }>(
      '/api/auth/doctors',
    ),

  registerCustomer: (body: {
    username: string;
    fullName: string;
    phone: string;
    email?: string;
    dateOfBirth?: string;
    password: string;
  }) =>
    request<{ ok: true; user: UserDTO }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  registerStaff: (body: {
    username: string;
    fullName: string;
    role: 'receptionist' | 'doctor';
    doctorId?: number | 'new' | null;
    createDoctorProfile?: boolean;
    specialty?: string;
    inviteCode?: string;
    password: string;
  }) =>
    request<{ ok: true; user: UserDTO; requiresApproval: boolean }>('/api/auth/register-staff', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  login: (username: string, password: string, portal?: 'staff' | 'customer') =>
    request<{ token: string; user: UserDTO }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password, portal }),
    }),

  me: () => request<{ user: UserDTO }>('/api/auth/me'),

  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  getDashboard: () => request<DashboardDTO>('/api/dashboard'),

  listPatients: (q = '', includeInactive = false) =>
    request<{ patients: PatientDTO[] }>(
      `/api/patients?q=${encodeURIComponent(q)}&includeInactive=${includeInactive ? 'true' : 'false'}`,
    ),

  getPatientDetail: (id: number) =>
    request<{ patient: PatientDTO; appointments: AppointmentDTO[] }>(`/api/patients/${id}`),

  createPatient: (body: {
    fullName: string;
    phone: string;
    email?: string;
    dateOfBirth?: string;
    notes?: string;
  }) =>
    request<{ patient: PatientDTO }>('/api/patients', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updatePatient: (
    id: number,
    body: {
      fullName?: string;
      phone?: string;
      email?: string;
      dateOfBirth?: string;
      notes?: string;
    },
  ) =>
    request<{ patient: PatientDTO }>(`/api/patients/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  archivePatient: (id: number, isActive: boolean) =>
    request<{ patient: PatientDTO }>(`/api/patients/${id}/archive`, {
      method: 'POST',
      body: JSON.stringify({ isActive }),
    }),

  listDoctors: (activeOnly = false) =>
    request<{ doctors: DoctorDTO[] }>(`/api/doctors?activeOnly=${activeOnly ? 'true' : 'false'}`),

  createDoctor: (body: { name: string; specialty?: string; slotDurationMinutes?: number }) =>
    request<{ doctor: DoctorDTO }>('/api/doctors', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateDoctor: (
    id: number,
    body: {
      name?: string;
      specialty?: string;
      slotDurationMinutes?: number;
      isActive?: boolean;
    },
  ) =>
    request<{ doctor: DoctorDTO }>(`/api/doctors/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  getDoctorSchedule: (doctorId: number) =>
    request<{
      doctor: DoctorDTO;
      availability: DoctorAvailabilityDTO[];
      unavailablePeriods: DoctorUnavailableDTO[];
    }>(`/api/doctors/${doctorId}/schedule`),

  addAvailability: (
    doctorId: number,
    body: { weekday: number; startTime: string; endTime: string },
  ) =>
    request<{ availability: DoctorAvailabilityDTO }>(`/api/doctors/${doctorId}/availability`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  deleteAvailability: (doctorId: number, availId: number) =>
    request<{ ok: boolean }>(`/api/doctors/${doctorId}/availability/${availId}`, {
      method: 'DELETE',
    }),

  addUnavailablePeriod: (
    doctorId: number,
    body: { startAt: string; endAt: string; reason: string },
  ) =>
    request<{ period: DoctorUnavailableDTO }>(`/api/doctors/${doctorId}/unavailable`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  deleteUnavailablePeriod: (doctorId: number, periodId: number) =>
    request<{ ok: boolean }>(`/api/doctors/${doctorId}/unavailable/${periodId}`, {
      method: 'DELETE',
    }),

  getDoctorSlots: (
    doctorId: number,
    date: string,
    duration?: number,
    excludeAppointmentId?: number,
  ) => {
    const params = new URLSearchParams({ date });
    if (duration) params.set('duration', String(duration));
    if (excludeAppointmentId) params.set('excludeAppointmentId', String(excludeAppointmentId));
    return request<{ slots: TimeSlotDTO[] }>(`/api/doctors/${doctorId}/slots?${params.toString()}`);
  },

  listAppointments: (filters: {
    date?: string;
    doctorId?: string;
    status?: string;
  }) => {
    const params = new URLSearchParams();
    if (filters.date) params.set('date', filters.date);
    if (filters.doctorId && filters.doctorId !== 'All') params.set('doctorId', filters.doctorId);
    if (filters.status && filters.status !== 'All') params.set('status', filters.status);
    return request<{ appointments: AppointmentDTO[] }>(`/api/appointments?${params.toString()}`);
  },

  bookAppointment: (body: {
    patientId: number;
    doctorId: number;
    startAt: string;
    durationMinutes?: number;
    reason: string;
  }) =>
    request<{ appointment: AppointmentDTO }>('/api/appointments', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  rescheduleAppointment: (
    id: number,
    body: { startAt: string; durationMinutes?: number; reason?: string },
  ) =>
    request<{ appointment: AppointmentDTO }>(`/api/appointments/${id}/reschedule`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  cancelAppointment: (id: number, reason: string) =>
    request<{ appointment: AppointmentDTO }>(`/api/appointments/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  updateAppointmentStatus: (id: number, status: AppointmentStatus) =>
    request<{ appointment: AppointmentDTO }>(`/api/appointments/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  listPrescriptions: (appointmentId: number) =>
    request<{ prescriptions: PrescriptionDTO[] }>(
      `/api/appointments/${appointmentId}/prescriptions`,
    ),

  createPrescription: (
    appointmentId: number,
    body: {
      medication: string;
      dosage: string;
      frequency?: string;
      duration?: string;
      notes?: string;
    },
  ) =>
    request<{ prescription: PrescriptionDTO }>(
      `/api/appointments/${appointmentId}/prescriptions`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    ),

  listReminders: (status = 'All') =>
    request<{ reminders: ReminderDTO[] }>(`/api/reminders?status=${encodeURIComponent(status)}`),

  updateReminderStatus: (id: number, status: ReminderStatus) =>
    request<{ reminder: ReminderDTO }>(`/api/reminders/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  getOperationalReport: (filters: { dateFrom?: string; dateTo?: string; status?: string }) => {
    const params = new URLSearchParams();
    if (filters.dateFrom) params.set('dateFrom', filters.dateFrom);
    if (filters.dateTo) params.set('dateTo', filters.dateTo);
    if (filters.status && filters.status !== 'All') params.set('status', filters.status);
    return request<OperationalReportDTO>(`/api/reports/operational?${params.toString()}`);
  },

  listStaff: () => request<{ staff: UserDTO[] }>('/api/staff'),

  createStaff: (body: {
    username: string;
    fullName: string;
    password: string;
    role: UserRole;
    doctorId?: number | null;
  }) =>
    request<{ user: UserDTO }>('/api/staff', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateStaff: (
    id: number,
    body: {
      fullName?: string;
      role?: UserRole;
      doctorId?: number | null;
      isActive?: boolean;
      password?: string;
    },
  ) =>
    request<{ user: UserDTO }>(`/api/staff/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  listAuditLogs: (filters: { entityType?: string; action?: string }) => {
    const params = new URLSearchParams();
    if (filters.entityType && filters.entityType !== 'All') {
      params.set('entityType', filters.entityType);
    }
    if (filters.action) params.set('action', filters.action);
    return request<{ logs: AuditLogDTO[] }>(`/api/audit-logs?${params.toString()}`);
  },

  checkIntegrity: () => request<{ ok: boolean; result: string }>('/api/system/integrity'),

  createBackup: () =>
    request<{ ok: boolean; filename: string; createdAt: string }>('/api/system/backup', {
      method: 'POST',
    }),
};
