import type { UserRole } from '../../shared/types';

export const WEEKDAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

export function todayLocalDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatTimeRange(startAt: string, endAt: string): string {
  const s = startAt.slice(11, 16);
  const e = endAt.slice(11, 16);
  return `${s} – ${e}`;
}

export function formatDateTimeReadable(iso: string): string {
  if (!iso) return '—';
  const datePart = iso.slice(0, 10);
  const timePart = iso.length >= 16 ? iso.slice(11, 16) : '';
  return timePart ? `${datePart} ${timePart}` : datePart;
}

export function roleDisplayLabel(role: UserRole): string {
  switch (role) {
    case 'admin':
      return 'Administrator';
    case 'receptionist':
      return 'Receptionist';
    case 'doctor':
      return 'Doctor';
    case 'patient':
      return 'Customer';
  }
}
