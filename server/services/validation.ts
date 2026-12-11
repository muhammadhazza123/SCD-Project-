import { ValidationError } from '../errors.ts';

export function parsePositiveInt(value: unknown, fieldName: string): number {
  if (typeof value === 'number') {
    if (Number.isInteger(value) && value > 0) return value;
    throw new ValidationError(`Invalid ${fieldName}.`, {
      [fieldName]: `${fieldName} must be a positive integer.`,
    });
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) {
      const parsed = Number(trimmed);
      if (Number.isSafeInteger(parsed) && parsed > 0) return parsed;
    }
  }
  throw new ValidationError(`Invalid ${fieldName}.`, {
    [fieldName]: `${fieldName} must be a positive integer.`,
  });
}

export function normalizePhone(raw: string): string {
  const trimmed = raw.trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) {
    throw new ValidationError('Invalid phone number format.', {
      phone: 'Enter a valid phone number with 7 to 15 digits.',
    });
  }
  if (hasPlus) {
    return `+${digits}`;
  }
  return digits;
}

export function validateOptionalEmail(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  const email = String(raw).trim();
  if (!email) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) {
    throw new ValidationError('Invalid email address.', {
      email: 'Enter a valid email address or leave blank.',
    });
  }
  return email.toLowerCase();
}

export function validateDateString(raw: unknown, fieldName: string): string {
  const str = String(raw ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    throw new ValidationError(`Invalid ${fieldName}.`, {
      [fieldName]: 'Expected date format YYYY-MM-DD.',
    });
  }
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) {
    throw new ValidationError(`Invalid ${fieldName}.`, {
      [fieldName]: 'Calendar date is invalid.',
    });
  }
  return str;
}

export function validateTimeHHMM(raw: unknown, fieldName: string): string {
  const str = String(raw ?? '').trim();
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(str)) {
    throw new ValidationError(`Invalid ${fieldName}.`, {
      [fieldName]: 'Expected 24-hour time format HH:MM.',
    });
  }
  return str;
}

export function parseLocalDateTime(raw: unknown, fieldName: string): {
  isoLocal: string;
  dateStr: string;
  timeHHMM: string;
  dateObj: Date;
} {
  const str = String(raw ?? '').trim();
  const match = str.match(/^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/);
  if (!match) {
    throw new ValidationError(`Invalid ${fieldName}.`, {
      [fieldName]: 'Expected date and time in YYYY-MM-DDTHH:MM format.',
    });
  }
  const [, dateStr, hh, mm, ss = '00'] = match;
  validateDateString(dateStr, fieldName);
  const [y, m, d] = dateStr.split('-').map(Number);
  const dateObj = new Date(y, m - 1, d, Number(hh), Number(mm), Number(ss), 0);
  return {
    isoLocal: `${dateStr}T${hh}:${mm}:${ss}`,
    dateStr,
    timeHHMM: `${hh}:${mm}`,
    dateObj,
  };
}

export function formatLocalDateTime(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}:${ss}`;
}

export function formatLocalDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
