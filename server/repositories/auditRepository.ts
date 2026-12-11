import type { SqliteDB } from '../db/database.ts';
import type { AuditLogDTO } from '../../shared/types.ts';

interface RawAuditRow {
  id: number;
  actor_id: number | null;
  actor_username: string | null;
  actor_role: string | null;
  action: string;
  entity_type: string;
  entity_id: number | null;
  created_at: string;
  metadata: string | null;
}

export class AuditRepository {
  private db: SqliteDB;

  constructor(db: SqliteDB) {
    this.db = db;
  }

  append(input: {
    actorId: number | null;
    action: string;
    entityType: string;
    entityId?: number | null;
    metadata?: Record<string, unknown> | null;
  }): void {
    const safeMetadata = input.metadata ? JSON.stringify(input.metadata) : null;
    this.db
      .prepare(
        `INSERT INTO audit_log (actor_id, action, entity_type, entity_id, created_at, metadata)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.actorId,
        input.action,
        input.entityType,
        input.entityId ?? null,
        new Date().toISOString(),
        safeMetadata,
      );
  }

  list(filters: { entityType?: string; action?: string; limit?: number } = {}): AuditLogDTO[] {
    const clauses: string[] = ['1=1'];
    const params: Array<string | number> = [];

    if (filters.entityType && filters.entityType !== 'All') {
      clauses.push('al.entity_type = ?');
      params.push(filters.entityType);
    }
    if (filters.action) {
      clauses.push('al.action LIKE ?');
      params.push(`%${filters.action.trim()}%`);
    }

    const limit = Math.min(Math.max(filters.limit ?? 150, 1), 500);
    params.push(limit);

    const rows = this.db
      .prepare(
        `SELECT
           al.id,
           al.actor_id,
           u.username AS actor_username,
           u.role AS actor_role,
           al.action,
           al.entity_type,
           al.entity_id,
           al.created_at,
           al.metadata
         FROM audit_log al
         LEFT JOIN users u ON u.id = al.actor_id
         WHERE ${clauses.join(' AND ')}
         ORDER BY al.id DESC
         LIMIT ?`,
      )
      .all(...params) as unknown as RawAuditRow[];

    return rows.map((r) => ({
      id: r.id,
      actorId: r.actor_id,
      actorUsername: r.actor_username,
      actorRole: r.actor_role,
      action: r.action,
      entityType: r.entity_type,
      entityId: r.entity_id,
      createdAt: r.created_at,
      metadata: r.metadata,
    }));
  }
}
