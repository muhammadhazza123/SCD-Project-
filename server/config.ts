import crypto from 'node:crypto';
import path from 'node:path';

export interface AppConfig {
  port: number;
  dbPath: string;
  sessionSecret: string;
  adminInitialPasscode: string | null;
  sessionTtlMs: number;
  isProduction: boolean;
}

const fallbackSecret = crypto.randomBytes(32).toString('hex');

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const envDbPath = process.env.CLINICCARE_DB_PATH?.trim();
  const defaultDbPath = path.resolve(process.cwd(), 'data', 'cliniccare.db');
  const passcode = process.env.CLINICCARE_ADMIN_PASSCODE?.trim();

  return {
    port: Number(process.env.PORT) || 3000,
    dbPath: overrides.dbPath ?? (envDbPath || defaultDbPath),
    sessionSecret: overrides.sessionSecret ?? (process.env.SESSION_SECRET?.trim() || fallbackSecret),
    adminInitialPasscode:
      overrides.adminInitialPasscode !== undefined
        ? overrides.adminInitialPasscode
        : passcode || null,
    sessionTtlMs: overrides.sessionTtlMs ?? 1000 * 60 * 60 * 12,
    isProduction: process.env.NODE_ENV === 'production',
  };
}
