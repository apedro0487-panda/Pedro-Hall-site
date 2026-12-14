import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { hasPermission, type UserRole } from '../domain/rules';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  avatarUrl: string;
  bio: string;
  walletBalanceCents: number;
  roles: UserRole[];
  sellerId: number | null;
  advertiserId: number | null;
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
  tokenHash?: string;
}

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export function hashSessionToken(rawToken: string): string {
  return crypto.createHmac('sha256', SESSION_SECRET).update(rawToken).digest('hex');
}

export function createSession(db: DatabaseSync, userId: number): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(
    tokenHash,
    userId,
    expiresAt
  );
  return rawToken;
}

export function loadUserById(db: DatabaseSync, userId: number): AuthUser | null {
  const row = db
    .prepare('SELECT id, name, email, avatar_url, bio, wallet_balance_cents, is_active FROM users WHERE id = ?')
    .get(userId) as
    | {
        id: number;
        name: string;
        email: string;
        avatar_url: string;
        bio: string;
        wallet_balance_cents: number;
        is_active: number;
      }
    | undefined;

  if (!row || !row.is_active) return null;

  const roleRows = db
    .prepare(
      `SELECT r.slug FROM roles r
       JOIN user_roles ur ON ur.role_id = r.id
       WHERE ur.user_id = ?`
    )
    .all(userId) as { slug: UserRole }[];

  const seller = db.prepare('SELECT id FROM sellers WHERE user_id = ?').get(userId) as { id: number } | undefined;
  const advertiser = db
    .prepare('SELECT id FROM advertisers WHERE user_id = ?')
    .get(userId) as { id: number } | undefined;

  return {
    id: row.id,
    name: row.name,
    email: row.email,
    avatarUrl: row.avatar_url || '',
    bio: row.bio || '',
    walletBalanceCents: Number(row.wallet_balance_cents || 0),
    roles: roleRows.map((r) => r.slug),
    sellerId: seller?.id ?? null,
    advertiserId: advertiser?.id ?? null,
  };
}

export function authenticateToken(db: DatabaseSync, rawToken: string): { user: AuthUser; tokenHash: string } | null {
  if (!rawToken) return null;
  const tokenHash = hashSessionToken(rawToken);
  const sess = db
    .prepare('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?')
    .get(tokenHash) as { user_id: number; expires_at: string } | undefined;

  if (!sess) return null;
  if (new Date(sess.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  const user = loadUserById(db, sess.user_id);
  if (!user) return null;
  db.prepare("UPDATE users SET last_seen_at = datetime('now') WHERE id = ?").run(user.id);
  return { user, tokenHash };
}

export function createAuthMiddleware(db: DatabaseSync) {
  return (req: AuthedRequest, _res: Response, next: NextFunction): void => {
    const header = req.headers.authorization;
    if (header && header.startsWith('Bearer ')) {
      const token = header.slice(7).trim();
      const result = authenticateToken(db, token);
      if (result) {
        req.user = result.user;
        req.tokenHash = result.tokenHash;
      }
    }
    next();
  };
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({
      success: false,
      error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
    });
    return;
  }
  next();
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({
        success: false,
        error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
      });
      return;
    }
    const matched = req.user.roles.some((r) => r === 'admin' || allowedRoles.includes(r));
    if (!matched) {
      res.status(403).json({
        success: false,
        error: {
          code: 'FORBIDDEN',
          message: `Requires one of roles: ${allowedRoles.join(', ')}`,
        },
      });
      return;
    }
    next();
  };
}

export function requirePermission(permission: string) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({
        success: false,
        error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
      });
      return;
    }
    if (!hasPermission(req.user.roles, permission)) {
      res.status(403).json({
        success: false,
        error: { code: 'FORBIDDEN', message: `Missing permission: ${permission}` },
      });
      return;
    }
    next();
  };
}

export function createRateLimiter(maxRequests: number, windowMs: number, keyPrefix = 'global') {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const actor = req.user ? `u:${req.user.id}` : `ip:${req.ip || 'unknown'}`;
    const key = `${keyPrefix}:${actor}`;
    const now = Date.now();

    if (hits.size > 2000) {
      for (const [k, v] of hits.entries()) {
        if (v.resetAt <= now) hits.delete(k);
      }
    }

    const entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    entry.count += 1;
    if (entry.count > maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        success: false,
        error: { code: 'RATE_LIMITED', message: 'Too many requests, please try again shortly.' },
      });
      return;
    }
    next();
  };
}

export function recordAuditLog(
  db: DatabaseSync,
  actorUserId: number | null,
  action: string,
  entityType: string,
  entityId: string | number,
  details: Record<string, unknown> = {}
): void {
  db.prepare(
    'INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, details_json) VALUES (?, ?, ?, ?, ?)'
  ).run(actorUserId, action, entityType, String(entityId), JSON.stringify(details));
}

export function createNotification(
  db: DatabaseSync,
  userId: number,
  type: string,
  title: string,
  body: string,
  linkView = '',
  pushFn?: (userId: number, payload: unknown) => void
): number {
  const res = db
    .prepare('INSERT INTO notifications (user_id, type, title, body, link_view) VALUES (?, ?, ?, ?, ?)')
    .run(userId, type, title, body, linkView);
  const id = Number(res.lastInsertRowid);
  if (pushFn) {
    pushFn(userId, {
      event: 'notification:created',
      data: { id, userId, type, title, body, linkView, isRead: false, createdAt: new Date().toISOString() },
    });
  }
  return id;
}
