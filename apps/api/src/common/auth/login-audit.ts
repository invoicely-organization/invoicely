import { Injectable, Logger } from '@nestjs/common';
import { Database } from '../db/index.js';
import type { AuthUser } from './auth-user.js';

// Sessions already written, so that the following requests of a session do not ask the database again. Only a cache:
// the database itself writes one login per session (app.audit_event), across restarts and instances.
const MAX_REMEMBERED = 10_000;

// The login into the audit (INV-76, ADR-003 §19): the login itself is in Supabase Auth, so the api writes it at the
// first request of a new session. One login is one row; later requests and token refreshes of the session add none.
@Injectable()
export class LoginAudit {
  private readonly logger = new Logger(LoginAudit.name);
  private readonly written = new Set<string>();

  constructor(private readonly db: Database) {}

  async record(user: AuthUser): Promise<void> {
    if (user.sessionId === null) {
      this.logger.warn('A token without session_id: its login is not written into the audit');
      return;
    }
    const key = `${user.id}:${user.sessionId}`;
    if (this.written.has(key)) return;
    await this.db.recordLogin(user.id, user.sessionId);
    if (this.written.size >= MAX_REMEMBERED) this.written.clear();
    this.written.add(key);
  }
}
