import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response, NextFunction } from 'express';

export type UserRole = 'admin' | 'recruiter' | 'candidate';

export interface AuthUser {
  id: number;
  email: string;
  fullName: string;
  role: UserRole;
  recruiterId?: number | null;
  candidateId?: number | null;
  jti?: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

function loadOrCreateSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  // Persist an instance-scoped secret alongside the DB so sessions survive restarts
  const secretPath = path.resolve(process.cwd(), 'data', '.session_secret');
  try {
    if (fs.existsSync(secretPath)) {
      const existing = fs.readFileSync(secretPath, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    fs.mkdirSync(path.dirname(secretPath), { recursive: true });
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretPath, generated, { mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const SESSION_SECRET = loadOrCreateSessionSecret();

const TOKEN_TTL_SECONDS = 60 * 60 * 12; // 12 hours

// In-memory revocation cache + persistent DB checker callback
const revokedTokenIds = new Map<string, number>();
let persistentRevocationChecker: ((jti: string) => boolean) | null = null;

export function setSessionRevocationChecker(checker: (jti: string) => boolean): void {
  persistentRevocationChecker = checker;
}

function cleanupRevokedTokens() {
  const now = Math.floor(Date.now() / 1000);
  for (const [jti, exp] of revokedTokenIds.entries()) {
    if (exp < now) revokedTokenIds.delete(jti);
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hashHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

function base64UrlDecode(input: string): string {
  const normalized = input.replaceAll('-', '+').replaceAll('_', '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLen), 'base64').toString('utf8');
}

export function signSessionToken(user: AuthUser): { token: string; exp: number; jti: string } {
  const now = Math.floor(Date.now() / 1000);
  const exp = now + TOKEN_TTL_SECONDS;
  const jti = crypto.randomBytes(16).toString('hex');
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      recruiterId: user.recruiterId ?? null,
      candidateId: user.candidateId ?? null,
      iat: now,
      exp,
      jti,
    }),
  );
  const data = `${header}.${payload}`;
  const signature = base64UrlEncode(
    crypto.createHmac('sha256', SESSION_SECRET).update(data).digest(),
  );
  return { token: `${data}.${signature}`, exp, jti };
}

export function verifySessionToken(token: string): (AuthUser & { jti: string; exp: number }) | null {
  try {
    cleanupRevokedTokens();
    const segments = token.split('.');
    if (segments.length !== 3) return null;
    const [header, payload, signature] = segments;
    const data = `${header}.${payload}`;
    const expectedSig = base64UrlEncode(
      crypto.createHmac('sha256', SESSION_SECRET).update(data).digest(),
    );
    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const decoded = JSON.parse(base64UrlDecode(payload)) as {
      sub: number;
      email: string;
      fullName: string;
      role: UserRole;
      recruiterId?: number | null;
      candidateId?: number | null;
      exp: number;
      jti: string;
    };
    const now = Math.floor(Date.now() / 1000);
    if (!decoded.exp || decoded.exp < now) return null;
    if (revokedTokenIds.has(decoded.jti)) return null;
    if (persistentRevocationChecker && persistentRevocationChecker(decoded.jti)) {
      revokedTokenIds.set(decoded.jti, decoded.exp);
      return null;
    }
    return {
      id: decoded.sub,
      email: decoded.email,
      fullName: decoded.fullName,
      role: decoded.role,
      recruiterId: decoded.recruiterId ?? null,
      candidateId: decoded.candidateId ?? null,
      jti: decoded.jti,
      exp: decoded.exp,
    };
  } catch {
    return null;
  }
}

export function revokeToken(token: string): string | null {
  const verified = verifySessionToken(token);
  if (verified) {
    revokedTokenIds.set(verified.jti, verified.exp);
    return verified.jti;
  }
  return null;
}

export function revokeTokenById(jti: string, exp: number): void {
  revokedTokenIds.set(jti, exp);
}

export function extractBearerToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  return auth.slice(7).trim() || null;
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const verified = verifySessionToken(token);
  if (!verified) {
    res.status(401).json({ error: 'Invalid or expired session token.' });
    return;
  }
  req.user = {
    id: verified.id,
    email: verified.email,
    fullName: verified.fullName,
    role: verified.role,
    recruiterId: verified.recruiterId,
    candidateId: verified.candidateId,
    jti: verified.jti,
  };
  next();
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: 'Insufficient permissions for this action.' });
      return;
    }
    next();
  };
}

// Neutralize spreadsheet formula injection when exporting CSV
export function csvEscape(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replaceAll('"', '""')}"`;
}

export function sanitizeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
}
