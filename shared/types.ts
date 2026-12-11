export type UserRole = 'admin' | 'receptionist' | 'doctor' | 'patient';

export type AppointmentStatus =
  | 'Scheduled'
  | 'Confirmed'
  | 'Completed'
  | 'Cancelled'
  | 'No-show';

export type ReminderStatus = 'Pending' | 'Completed' | 'Dismissed';

export interface UserDTO {
  id: number;
  username: string;
  fullName: string;
  role: UserRole;
  doctorId: number | null;
  patientId: number | null;
  isActive: boolean;
}

export interface PatientDTO {
  id: number;
  fullName: string;
  phone: string;
  email: string | null;
  dateOfBirth: string | null;
  notes: string | null;
  isActive: boolean;
  appointmentCount?: number;
}

export interface DoctorDTO {
  id: number;
  name: string;
  specialty: string | null;
  slotDurationMinutes: number;
  isActive: boolean;
}

export interface DoctorAvailabilityDTO {
  id: number;
  doctorId: number;
  weekday: number;
  startTime: string;
  endTime: string;
  effectiveFrom: string | null;
  effectiveTo: string | null;
}

export interface DoctorUnavailableDTO {
  id: number;
  doctorId: number;
  startAt: string;
  endAt: string;
  reason: string;
}

export interface TimeSlotDTO {
  startAt: string;
  endAt: string;
  label: string;
  available: boolean;
  conflictReason?: string;
}

export interface AppointmentDTO {
  id: number;
  patientId: number;
  patientName: string;
  patientPhone: string;
  doctorId: number;
  doctorName: string;
  doctorSpecialty: string | null;
  startAt: string;
  endAt: string;
  reason: string;
  status: AppointmentStatus;
  cancellationReason: string | null;
  createdBy: number | null;
  createdAt: string;
  prescriptionCount: number;
}

export interface PrescriptionDTO {
  id: number;
  appointmentId: number;
  authorUserId: number;
  authorName: string;
  medication: string;
  dosage: string;
  frequency: string | null;
  duration: string | null;
  notes: string | null;
  createdAt: string;
}

export interface ReminderDTO {
  id: number;
  appointmentId: number;
  patientId: number;
  patientName: string;
  doctorName: string;
  doctorId: number;
  appointmentStartAt: string;
  appointmentStatus: AppointmentStatus;
  dueAt: string;
  channel: string;
  status: ReminderStatus;
  createdAt: string;
}

export interface AuditLogDTO {
  id: number;
  actorId: number | null;
  actorUsername: string | null;
  actorRole: string | null;
  action: string;
  entityType: string;
  entityId: number | null;
  createdAt: string;
  metadata: string | null;
}

export interface DashboardDTO {
  metrics: {
    todayAppointments: number;
    upcomingAppointments: number;
    activePatients: number;
    activeDoctors: number;
    pendingReminders: number;
  };
  todaySchedule: AppointmentDTO[];
  pendingReminders: ReminderDTO[];
}

export interface OperationalReportDTO {
  filters: {
    dateFrom: string;
    dateTo: string;
    status: string;
  };
  totals: {
    total: number;
    scheduled: number;
    confirmed: number;
    completed: number;
    cancelled: number;
    noShow: number;
  };
  byDoctor: Array<{
    doctorId: number;
    doctorName: string;
    specialty: string | null;
    total: number;
    completed: number;
    cancelled: number;
    noShow: number;
    active: number;
  }>;
  dailyWorkload: Array<{
    date: string;
    total: number;
    completed: number;
    cancelled: number;
    noShow: number;
  }>;
}
