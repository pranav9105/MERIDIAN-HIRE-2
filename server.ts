import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response, type NextFunction } from 'express';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import { db, initSchema, uploadsDir, logAudit, notifyUser } from './server/db.ts';
import {
  hashPassword,
  verifyPassword,
  signSessionToken,
  extractBearerToken,
  revokeToken,
  revokeTokenById,
  setSessionRevocationChecker,
  requireAuth,
  requireRole,
  csvEscape,
  sanitizeFilename,
} from './server/security.ts';
import {
  OAUTH_STATE_COOKIE,
  consumeGoogleOAuthState,
  consumeOAuthHandoff,
  createGoogleAuthorizationFlow,
  createOAuthHandoff,
  exchangeGoogleCodeForIdToken,
  getAppUrl,
  getGoogleConfig,
  getGoogleRedirectUri,
  renderGoogleCallbackHtml,
  verifyGoogleIdToken,
  type VerifiedGoogleProfile,
} from './server/googleOAuth.ts';
import { parseResumeBuffer, type StructuredResume } from './server/ai/resumeParser.ts';
import { analyzeJobDescription } from './server/ai/jobAnalyzer.ts';
import { normalizeSkill } from './server/ai/skillTaxonomy.ts';
import { runMatchingEngine, normalizeWeights } from './server/ai/matchingEngine.ts';
import { seedDatabaseIfEmpty } from './server/seed.ts';
import { extendedRouter } from './server/extendedRoutes.ts';
import { emailRouter } from './server/emailRoutes.ts';
import { careerRouter } from './server/careerRoutes.ts';
import { startJobSyncScheduler } from './server/careerSync.ts';
import { queueCandidateEmail } from './server/emailService.ts';

const PORT = Number(process.env.PORT || 3000);
const MAX_UPLOAD_BYTES = (Number(process.env.MAX_UPLOAD_SIZE_MB) || 10) * 1024 * 1024;

initSchema();
setSessionRevocationChecker((jti) => {
  const row = db
    .prepare('SELECT revoked FROM user_sessions WHERE jti = ?')
    .get(jti) as { revoked: number } | undefined;
  return row ? row.revoked === 1 : false;
});

// Multer in-memory storage so we validate magic bytes before saving to disk
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 100 },
  fileFilter: (_req, file, cb) => {
    const ext = file.originalname.toLowerCase().split('.').pop() || '';
    if (!['pdf', 'docx', 'txt'].includes(ext)) {
      cb(new Error('Only PDF, DOCX, and TXT files are accepted.'));
      return;
    }
    cb(null, true);
  },
});

const app = express();
app.set('trust proxy', 1);

// Basic security headers (without X-Frame-Options so AI Studio preview iframe works)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());

// Lightweight structured request logging for /api endpoints (never logs bodies, tokens, or passwords)
app.use((req, res, next) => {
  if (!req.path.startsWith('/api')) {
    next();
    return;
  }
  const startedAt = Date.now();
  res.on('finish', () => {
    const durationMs = Date.now() - startedAt;
    const pathOnly = req.originalUrl.split('?')[0];
    console.log(`[API] ${req.method} ${pathOnly} ${res.statusCode} ${durationMs}ms`);
  });
  next();
});

// Rate limiting on auth and upload endpoints
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please try again later.' },
});

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 240,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api', apiLimiter);
app.use('/api', extendedRouter);
app.use('/api/emails', emailRouter);
app.use('/api/career', careerRouter);

// Helpers
function getPlatformSettings() {
  const row = db
    .prepare("SELECT setting_value FROM platform_settings WHERE setting_key = 'matching_config'")
    .get() as { setting_value: string } | undefined;
  if (!row) {
    return {
      defaultWeights: { skills: 40, experience: 25, projects: 20, education: 10, preferred: 5 },
      thresholdHigh: 75,
      thresholdModerate: 55,
      enableSemanticEmbeddings: true,
      maxUploadSizeMb: 10,
      allowedExtensions: ['pdf', 'docx', 'txt'],
      blindScreeningMode: false,
      requireHumanApproval: true,
    };
  }
  return JSON.parse(row.setting_value);
}

function getHydratedJob(jobId: number): Record<string, any> | null {
  const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(jobId) as Record<string, any> | undefined;
  if (!job) return null;
  const skills = db
    .prepare('SELECT skill_name, canonical_name, is_mandatory FROM job_skills WHERE job_id = ?')
    .all(jobId) as Array<{ skill_name: string; canonical_name: string; is_mandatory: number }>;
  const requirements = db
    .prepare('SELECT id, category, requirement_text, is_editable FROM job_requirements WHERE job_id = ?')
    .all(jobId) as Array<{ id: number; category: string; requirement_text: string; is_editable: number }>;
  const counts = db
    .prepare(
      `SELECT
         COUNT(*) AS application_count,
         SUM(CASE WHEN status = 'shortlisted' OR status = 'interview' OR status = 'offered' THEN 1 ELSE 0 END) AS shortlisted_count
       FROM applications WHERE job_id = ?`,
    )
    .get(jobId) as { application_count: number; shortlisted_count: number | null };
  const avgRow = db
    .prepare('SELECT AVG(overall_score) AS avg_score FROM matching_results WHERE job_id = ?')
    .get(jobId) as { avg_score: number | null };

  return {
    ...job,
    mandatory_skills: skills.filter((s) => s.is_mandatory === 1).map((s) => s.skill_name),
    preferred_skills: skills.filter((s) => s.is_mandatory === 0).map((s) => s.skill_name),
    requirements,
    application_count: counts.application_count || 0,
    shortlisted_count: counts.shortlisted_count || 0,
    avg_score: avgRow.avg_score ? Math.round(avgRow.avg_score * 10) / 10 : 0,
  };
}

function buildUserPayload(userRow: { id: number; email: string; full_name: string; role: 'admin' | 'recruiter' | 'candidate' }) {
  const recruiter = db.prepare('SELECT id, department, title, company_name FROM recruiters WHERE user_id = ?').get(userRow.id) as
    | { id: number; department: string; title: string; company_name: string }
    | undefined;
  const candidate = db.prepare('SELECT id FROM candidates WHERE user_id = ?').get(userRow.id) as
    | { id: number }
    | undefined;
  const meta = db
    .prepare(
      'SELECT google_sub, google_email, google_picture, email_verified, auth_provider, needs_role_selection, has_password FROM users WHERE id = ?',
    )
    .get(userRow.id) as
    | {
        google_sub: string | null;
        google_email: string | null;
        google_picture: string | null;
        email_verified: number;
        auth_provider: 'local' | 'google' | 'both';
        needs_role_selection: number;
        has_password: number;
      }
    | undefined;
  return {
    id: userRow.id,
    email: userRow.email,
    fullName: userRow.full_name,
    role: userRow.role,
    recruiterId: recruiter?.id ?? null,
    candidateId: candidate?.id ?? null,
    department: recruiter?.department ?? null,
    title: recruiter?.title ?? null,
    authProvider: meta?.auth_provider || 'local',
    googleLinked: Boolean(meta?.google_sub),
    googleEmail: meta?.google_email ?? null,
    googlePicture: meta?.google_picture ?? null,
    emailVerified: Boolean(meta?.email_verified),
    needsRoleSelection: Boolean(meta?.needs_role_selection),
    hasPassword: meta ? meta.has_password === 1 : true,
  };
}

async function runAndPersistMatching(jobId: number, useEmbeddings = true) {
  const job = getHydratedJob(jobId);
  if (!job) throw new Error('Job not found');

  const apps = db
    .prepare(
      `SELECT a.id AS application_id, a.candidate_id, a.resume_id, c.full_name, e.raw_text, e.structured_json
       FROM applications a
       JOIN candidates c ON c.id = a.candidate_id
       JOIN extracted_resume_data e ON e.resume_id = a.resume_id
       WHERE a.job_id = ?`,
    )
    .all(jobId) as Array<{
    application_id: number;
    candidate_id: number;
    resume_id: number;
    full_name: string;
    raw_text: string;
    structured_json: string;
  }>;

  if (apps.length === 0) return [];

  const settings = getPlatformSettings();
  const outputs = await runMatchingEngine(
    {
      id: job.id,
      title: job.title,
      description: job.description,
      minExperience: job.min_experience,
      maxExperience: job.max_experience,
      educationRequirement: job.education_requirement || '',
      mandatorySkills: job.mandatory_skills,
      preferredSkills: job.preferred_skills,
      weights: {
        skills: job.weight_skills,
        experience: job.weight_experience,
        projects: job.weight_projects,
        education: job.weight_education,
        preferred: job.weight_preferred,
      },
      thresholdHigh: job.threshold_high ?? settings.thresholdHigh,
      thresholdModerate: job.threshold_moderate ?? settings.thresholdModerate,
    },
    apps.map((a) => ({
      candidateId: a.candidate_id,
      resumeId: a.resume_id,
      fullName: a.full_name,
      rawText: a.raw_text,
      structured: JSON.parse(a.structured_json) as StructuredResume,
    })),
    useEmbeddings && settings.enableSemanticEmbeddings,
  );

  const upsert = db.prepare(`
    INSERT INTO matching_results (
      job_id, candidate_id, resume_id, overall_score, skills_score, experience_score,
      projects_score, education_score, preferred_score, tfidf_similarity, semantic_similarity,
      matching_method, category, explanation_json, calculated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(job_id, candidate_id) DO UPDATE SET
      resume_id = excluded.resume_id,
      overall_score = excluded.overall_score,
      skills_score = excluded.skills_score,
      experience_score = excluded.experience_score,
      projects_score = excluded.projects_score,
      education_score = excluded.education_score,
      preferred_score = excluded.preferred_score,
      tfidf_similarity = excluded.tfidf_similarity,
      semantic_similarity = excluded.semantic_similarity,
      matching_method = excluded.matching_method,
      category = excluded.category,
      explanation_json = excluded.explanation_json,
      calculated_at = datetime('now')
  `);

  for (const r of outputs) {
    upsert.run(
      jobId,
      r.candidateId,
      r.resumeId,
      r.overallScore,
      r.skillsScore,
      r.experienceScore,
      r.projectsScore,
      r.educationScore,
      r.preferredScore,
      r.tfidfSimilarity,
      r.semanticSimilarity,
      r.matchingMethod,
      r.category,
      JSON.stringify(r.explanation),
    );
  }
  return outputs;
}

// ---------- HEALTH ----------
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', geminiConfigured: Boolean(process.env.GEMINI_API_KEY) });
});

// ---------- AUTH ----------
const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8, 'Password must be at least 8 characters.'),
  fullName: z.string().min(2).max(120),
  role: z.enum(['candidate', 'recruiter']).default('candidate'),
  companyName: z.string().max(120).optional(),
});

app.post('/api/auth/register', authLimiter, (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration input.' });
    return;
  }
  const email = parsed.data.email.trim().toLowerCase();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  // Self-registration strictly permits candidate or recruiter only (admin is blocked by schema)
  const role = parsed.data.role;
  const fullName = parsed.data.fullName.trim();
  const companyName = parsed.data.companyName?.trim() || 'Independent Hiring Team';
  const passwordHash = hashPassword(parsed.data.password);
  const insertUser = db
    .prepare('INSERT INTO users (email, password_hash, full_name, role) VALUES (?, ?, ?, ?)')
    .run(email, passwordHash, fullName, role);
  const userId = Number(insertUser.lastInsertRowid);

  if (role === 'recruiter') {
    db.prepare(
      'INSERT INTO recruiters (user_id, department, title, company_name) VALUES (?, ?, ?, ?)',
    ).run(userId, 'Talent Acquisition', 'Recruiter', companyName);
  } else {
    db.prepare(
      'INSERT INTO candidates (user_id, full_name, email, headline) VALUES (?, ?, ?, ?)',
    ).run(userId, fullName, email, 'Candidate Profile');
  }

  const payload = buildUserPayload({
    id: userId,
    email,
    full_name: fullName,
    role,
  });
  const { token, exp, jti } = signSessionToken(payload);
  const ua = String(req.headers['user-agent'] || '').slice(0, 300);
  const ip = req.ip || '';
  db.prepare(
    'INSERT INTO user_sessions (jti, user_id, user_agent, ip_address, expires_at) VALUES (?, ?, ?, ?, ?)',
  ).run(jti, userId, ua, ip, exp);
  db.prepare(
    'INSERT INTO login_history (user_id, email, success, user_agent, ip_address) VALUES (?, ?, 1, ?, ?)',
  ).run(userId, email, ua, ip);
  logAudit(userId, 'USER_REGISTER', 'user', userId, `Registered ${role} account ${email}.`);
  res.status(201).json({ token, exp, user: payload });
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

app.post('/api/auth/login', authLimiter, (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid email and password.' });
    return;
  }
  const email = parsed.data.email.trim().toLowerCase();
  const userRow = db
    .prepare('SELECT id, email, password_hash, full_name, role, is_active FROM users WHERE email = ?')
    .get(email) as
    | { id: number; email: string; password_hash: string; full_name: string; role: 'admin' | 'recruiter' | 'candidate'; is_active: number }
    | undefined;

  if (!userRow || !verifyPassword(parsed.data.password, userRow.password_hash)) {
    db.prepare(
      'INSERT INTO login_history (user_id, email, success, user_agent, ip_address) VALUES (?, ?, 0, ?, ?)',
    ).run(userRow?.id ?? null, email, String(req.headers['user-agent'] || '').slice(0, 300), req.ip || '');
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }
  if (!userRow.is_active) {
    res.status(403).json({ error: 'This account has been deactivated. Contact an administrator.' });
    return;
  }

  db.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").run(userRow.id);
  const payload = buildUserPayload(userRow);
  const { token, exp, jti } = signSessionToken(payload);
  db.prepare(
    'INSERT INTO user_sessions (jti, user_id, user_agent, ip_address, expires_at) VALUES (?, ?, ?, ?, ?)',
  ).run(jti, userRow.id, String(req.headers['user-agent'] || '').slice(0, 300), req.ip || '', exp);
  db.prepare(
    'INSERT INTO login_history (user_id, email, success, user_agent, ip_address) VALUES (?, ?, 1, ?, ?)',
  ).run(userRow.id, email, String(req.headers['user-agent'] || '').slice(0, 300), req.ip || '');
  logAudit(userRow.id, 'USER_LOGIN', 'user', userRow.id, `Signed in as ${userRow.role}.`);
  res.json({ token, exp, user: payload });
});

app.post('/api/auth/forgot-password', authLimiter, (req, res) => {
  const schema = z.object({ email: z.string().email() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  const email = parsed.data.email.trim().toLowerCase();
  const user = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: number } | undefined;
  if (user) {
    const rawToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    db.prepare('INSERT INTO password_reset_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(
      tokenHash,
      user.id,
      expiresAt,
    );
    logAudit(user.id, 'PASSWORD_RESET_REQUEST', 'user', user.id, 'Queued password reset token.');
  }
  // Never reveal whether email exists
  res.json({
    message:
      'If an account matches that email, password reset instructions have been queued by the administrator.',
  });
});

app.post('/api/auth/logout', (req, res) => {
  const token = extractBearerToken(req);
  if (token) {
    const jti = revokeToken(token);
    if (jti) {
      db.prepare('UPDATE user_sessions SET revoked = 1 WHERE jti = ?').run(jti);
    }
  }
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  const userRow = db
    .prepare('SELECT id, email, full_name, role FROM users WHERE id = ?')
    .get(req.user!.id) as
    | { id: number; email: string; full_name: string; role: 'admin' | 'recruiter' | 'candidate' }
    | undefined;
  if (!userRow) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  res.json({ user: buildUserPayload(userRow) });
});

// ---------- GOOGLE OAUTH 2.0 / OPENID CONNECT ----------
function getOAuthStateCookieOptions(req: Request) {
  const secure =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    getAppUrl().startsWith('https://');
  return {
    httpOnly: true,
    secure,
    sameSite: (secure ? 'none' : 'lax') as 'none' | 'lax',
    path: '/auth/callback',
    maxAge: 10 * 60 * 1000,
  };
}

function recordGoogleSessionAndHistory(userId: number, email: string, req: Request) {
  const userRow = db
    .prepare('SELECT id, email, full_name, role FROM users WHERE id = ?')
    .get(userId) as { id: number; email: string; full_name: string; role: 'admin' | 'recruiter' | 'candidate' };
  const payload = buildUserPayload(userRow);
  const { token, exp, jti } = signSessionToken(payload);
  const ua = String(req.headers['user-agent'] || '').slice(0, 300);
  const ip = req.ip || '';
  db.prepare(
    'INSERT INTO user_sessions (jti, user_id, user_agent, ip_address, expires_at) VALUES (?, ?, ?, ?, ?)',
  ).run(jti, userId, ua, ip, exp);
  db.prepare(
    "INSERT INTO login_history (user_id, email, success, user_agent, ip_address, auth_method) VALUES (?, ?, 1, ?, ?, 'google')",
  ).run(userId, email, ua, ip);
  db.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").run(userId);
  return { token, exp, user: payload };
}

function processVerifiedGoogleAccount(
  profile: VerifiedGoogleProfile,
  mode: 'signin' | 'link',
  linkUserId: number | null,
  req: Request,
): { mode: 'signin' | 'link'; token?: string; exp?: number; user: ReturnType<typeof buildUserPayload> } {
  const verifiedEmail = profile.email.trim().toLowerCase();

  if (mode === 'link') {
    if (!linkUserId) {
      throw new Error('Account linking session is missing. Please try again from Settings.');
    }
    const targetUser = db
      .prepare('SELECT id, email, full_name, role, google_sub, has_password, is_active FROM users WHERE id = ?')
      .get(linkUserId) as
      | {
          id: number;
          email: string;
          full_name: string;
          role: 'admin' | 'recruiter' | 'candidate';
          google_sub: string | null;
          has_password: number;
          is_active: number;
        }
      | undefined;
    if (!targetUser || !targetUser.is_active) {
      throw new Error('Your account could not be found or has been deactivated.');
    }
    const owner = db
      .prepare('SELECT id FROM users WHERE google_sub = ?')
      .get(profile.sub) as { id: number } | undefined;
    if (owner && owner.id !== targetUser.id) {
      throw new Error('This Google account is already linked to another Meridian Hire user.');
    }
    if (targetUser.google_sub && targetUser.google_sub !== profile.sub) {
      throw new Error('A different Google account is already linked. Unlink it before connecting a new one.');
    }
    const nextProvider = targetUser.has_password === 1 ? 'both' : 'google';
    db.prepare(
      `UPDATE users
       SET google_sub = ?, google_email = ?, google_picture = ?, email_verified = 1,
           auth_provider = ?, google_linked_at = datetime('now'), updated_at = datetime('now')
       WHERE id = ?`,
    ).run(profile.sub, verifiedEmail, profile.picture, nextProvider, targetUser.id);
    logAudit(targetUser.id, 'GOOGLE_ACCOUNT_LINK', 'user', targetUser.id, `Linked Google account ${verifiedEmail}.`);
    return { mode: 'link', user: buildUserPayload(targetUser) };
  }

  // Sign-in / Register mode
  const bySub = db
    .prepare('SELECT id, email, full_name, role, is_active FROM users WHERE google_sub = ?')
    .get(profile.sub) as
    | { id: number; email: string; full_name: string; role: 'admin' | 'recruiter' | 'candidate'; is_active: number }
    | undefined;

  if (bySub) {
    if (!bySub.is_active) {
      throw new Error('This account has been deactivated. Contact an administrator.');
    }
    db.prepare(
      `UPDATE users SET google_email = ?, google_picture = ?, email_verified = 1, updated_at = datetime('now') WHERE id = ?`,
    ).run(verifiedEmail, profile.picture, bySub.id);
    if (bySub.role === 'candidate') {
      db.prepare(
        `UPDATE candidates SET email = ?, updated_at = datetime('now') WHERE user_id = ?`,
      ).run(bySub.email.trim().toLowerCase(), bySub.id);
    }
    const session = recordGoogleSessionAndHistory(bySub.id, bySub.email, req);
    logAudit(bySub.id, 'GOOGLE_LOGIN', 'user', bySub.id, `Signed in with Google (${bySub.role}).`);
    return { mode: 'signin', ...session };
  }

  // Check for existing email/password account with the same verified Google email
  const byEmail = db
    .prepare('SELECT id, email, full_name, role, google_sub, is_active, has_password FROM users WHERE email = ?')
    .get(verifiedEmail) as
    | {
        id: number;
        email: string;
        full_name: string;
        role: 'admin' | 'recruiter' | 'candidate';
        google_sub: string | null;
        is_active: number;
        has_password: number;
      }
    | undefined;

  if (byEmail) {
    if (!byEmail.is_active) {
      throw new Error('This account has been deactivated. Contact an administrator.');
    }
    if (byEmail.google_sub && byEmail.google_sub !== profile.sub) {
      throw new Error('This email is already linked to a different Google account.');
    }
    const nextProvider = byEmail.has_password === 1 ? 'both' : 'google';
    db.prepare(
      `UPDATE users
       SET google_sub = ?, google_email = ?, google_picture = ?, email_verified = 1,
           auth_provider = ?, google_linked_at = datetime('now'), updated_at = datetime('now')
       WHERE id = ?`,
    ).run(profile.sub, verifiedEmail, profile.picture, nextProvider, byEmail.id);
    if (byEmail.role === 'candidate') {
      db.prepare(
        `UPDATE candidates SET email = ?, updated_at = datetime('now') WHERE user_id = ?`,
      ).run(byEmail.email.trim().toLowerCase(), byEmail.id);
    }
    const session = recordGoogleSessionAndHistory(byEmail.id, byEmail.email, req);
    logAudit(
      byEmail.id,
      'GOOGLE_AUTO_LINK_LOGIN',
      'user',
      byEmail.id,
      `Securely linked verified Google account to existing user ${byEmail.email}.`,
    );
    return { mode: 'signin', ...session };
  }

  // Create new Google user — never allow admin creation; require explicit Recruiter/Candidate selection
  const unusablePasswordHash = hashPassword(crypto.randomBytes(32).toString('hex'));
  const ins = db
    .prepare(
      `INSERT INTO users (
         email, password_hash, full_name, role, google_sub, google_email, google_picture,
         email_verified, auth_provider, google_linked_at, needs_role_selection, has_password
       ) VALUES (?, ?, ?, 'candidate', ?, ?, ?, 1, 'google', datetime('now'), 1, 0)`,
    )
    .run(verifiedEmail, unusablePasswordHash, profile.name, profile.sub, verifiedEmail, profile.picture);
  const newUserId = Number(ins.lastInsertRowid);
  const session = recordGoogleSessionAndHistory(newUserId, verifiedEmail, req);
  logAudit(newUserId, 'GOOGLE_REGISTER', 'user', newUserId, `Created Google account for ${verifiedEmail} (awaiting role selection).`);
  return { mode: 'signin', ...session };
}

app.get('/api/auth/google/status', (_req, res) => {
  const { configured } = getGoogleConfig();
  res.json({
    configured,
    redirectUri: getGoogleRedirectUri(),
  });
});

app.get('/api/auth/google/url', authLimiter, (req, res) => {
  try {
    const { url, stateNonceCookie } = createGoogleAuthorizationFlow('signin', null);
    res.cookie(OAUTH_STATE_COOKIE, stateNonceCookie, getOAuthStateCookieOptions(req));
    res.json({ url });
  } catch (err) {
    res.status(503).json({ error: err instanceof Error ? err.message : 'Google Sign-In unavailable.' });
  }
});

app.post('/api/auth/google/link-url', authLimiter, requireAuth, (req, res) => {
  try {
    const { url, stateNonceCookie } = createGoogleAuthorizationFlow('link', req.user!.id);
    res.cookie(OAUTH_STATE_COOKIE, stateNonceCookie, getOAuthStateCookieOptions(req));
    res.json({ url });
  } catch (err) {
    res.status(503).json({ error: err instanceof Error ? err.message : 'Google account linking unavailable.' });
  }
});

async function handleGoogleOAuthCallback(req: Request, res: Response) {
  const cookieNonce = typeof req.cookies?.[OAUTH_STATE_COOKIE] === 'string' ? req.cookies[OAUTH_STATE_COOKIE] : undefined;
  res.clearCookie(OAUTH_STATE_COOKIE, {
    ...getOAuthStateCookieOptions(req),
    maxAge: 0,
  });

  const providerError = typeof req.query.error === 'string' ? req.query.error : '';
  if (providerError) {
    const friendly =
      providerError === 'access_denied'
        ? 'Google sign-in was cancelled. No account changes were made.'
        : `Google returned an error (${providerError}).`;
    res.status(400).send(renderGoogleCallbackHtml(false, { error: friendly }));
    return;
  }

  const incomingState = typeof req.query.state === 'string' ? req.query.state : undefined;
  const code = typeof req.query.code === 'string' ? req.query.code : undefined;

  const pending = consumeGoogleOAuthState(incomingState, cookieNonce);
  if (!pending) {
    res.status(400).send(
      renderGoogleCallbackHtml(false, {
        error: 'Security verification failed or expired. Please allow cookies and try Google sign-in again.',
      }),
    );
    return;
  }
  if (!code) {
    res.status(400).send(
      renderGoogleCallbackHtml(false, { mode: pending.mode, error: 'Missing authorization code from Google.' }),
    );
    return;
  }

  try {
    const idToken = await exchangeGoogleCodeForIdToken(code, pending.codeVerifier, pending.redirectUri);
    const verifiedProfile = await verifyGoogleIdToken(idToken, pending.oidcNonce);
    const outcome = processVerifiedGoogleAccount(verifiedProfile, pending.mode, pending.linkUserId, req);
    const handoffCode = createOAuthHandoff({
      mode: outcome.mode,
      token: outcome.token,
      exp: outcome.exp,
      user: outcome.user,
    });
    res.status(200).send(renderGoogleCallbackHtml(true, { mode: outcome.mode, handoffCode }));
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to verify Google account.';
    console.error('[Google OAuth callback error]', message);
    res.status(400).send(renderGoogleCallbackHtml(false, { mode: pending.mode, error: message }));
  }
}

// Register both /auth/callback and /auth/callback/ to handle proxy trailing-slash variance
app.get('/auth/callback', authLimiter, handleGoogleOAuthCallback);
app.get('/auth/callback/', authLimiter, handleGoogleOAuthCallback);

app.post('/api/auth/google/exchange', authLimiter, (req, res) => {
  const schema = z.object({ handoffCode: z.string().min(16) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid Google sign-in handoff code.' });
    return;
  }
  const entry = consumeOAuthHandoff(parsed.data.handoffCode);
  if (!entry) {
    res.status(401).json({ error: 'Sign-in confirmation expired or already used. Please try again.' });
    return;
  }
  res.json({
    mode: entry.mode,
    token: entry.token,
    exp: entry.exp,
    user: entry.user,
  });
});

// Direct OpenID Connect ID token verification endpoint (used by native clients & automated testing)
app.post('/api/auth/google/verify-token', authLimiter, async (req, res) => {
  const schema = z.object({ idToken: z.string().min(10) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'A valid Google ID token is required.' });
    return;
  }
  try {
    const profile = await verifyGoogleIdToken(parsed.data.idToken);
    const outcome = processVerifiedGoogleAccount(profile, 'signin', null, req);
    res.json({ token: outcome.token, exp: outcome.exp, user: outcome.user });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid or expired Google ID token.';
    res.status(401).json({ error: message });
  }
});

app.post('/api/auth/google/complete-role', authLimiter, requireAuth, (req, res) => {
  const schema = z.object({
    role: z.enum(['candidate', 'recruiter']),
    companyName: z.string().max(120).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please select either Recruiter or Candidate.' });
    return;
  }

  const userRow = db
    .prepare('SELECT id, email, full_name, role, needs_role_selection FROM users WHERE id = ?')
    .get(req.user!.id) as
    | { id: number; email: string; full_name: string; role: 'admin' | 'recruiter' | 'candidate'; needs_role_selection: number }
    | undefined;
  if (!userRow) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (!userRow.needs_role_selection) {
    res.status(409).json({ error: 'Account role has already been finalized.' });
    return;
  }

  const chosenRole = parsed.data.role;
  const companyName = parsed.data.companyName?.trim() || 'Independent Hiring Team';

  db.prepare(
    "UPDATE users SET role = ?, needs_role_selection = 0, updated_at = datetime('now') WHERE id = ?",
  ).run(chosenRole, userRow.id);

  if (chosenRole === 'recruiter') {
    const existingRec = db.prepare('SELECT id FROM recruiters WHERE user_id = ?').get(userRow.id);
    if (!existingRec) {
      db.prepare(
        'INSERT INTO recruiters (user_id, department, title, company_name) VALUES (?, ?, ?, ?)',
      ).run(userRow.id, 'Talent Acquisition', 'Recruiter', companyName);
    }
  } else {
    const existingCand = db.prepare('SELECT id FROM candidates WHERE user_id = ?').get(userRow.id);
    if (!existingCand) {
      db.prepare(
        'INSERT INTO candidates (user_id, full_name, email, headline) VALUES (?, ?, ?, ?)',
      ).run(userRow.id, userRow.full_name, userRow.email, 'Candidate Profile');
    }
  }

  // Rotate JWT so role + recruiterId/candidateId claims take effect immediately
  const previousToken = extractBearerToken(req);
  if (previousToken && req.user!.jti) {
    db.prepare('UPDATE user_sessions SET revoked = 1 WHERE jti = ?').run(req.user!.jti);
    revokeTokenById(req.user!.jti, Math.floor(Date.now() / 1000) + 60);
  }

  const payload = buildUserPayload({
    id: userRow.id,
    email: userRow.email,
    full_name: userRow.full_name,
    role: chosenRole,
  });
  const { token, exp, jti } = signSessionToken(payload);
  db.prepare(
    'INSERT INTO user_sessions (jti, user_id, user_agent, ip_address, expires_at) VALUES (?, ?, ?, ?, ?)',
  ).run(jti, userRow.id, String(req.headers['user-agent'] || '').slice(0, 300), req.ip || '', exp);

  logAudit(userRow.id, 'GOOGLE_ROLE_SELECTED', 'user', userRow.id, `Completed Google onboarding as ${chosenRole}.`);
  res.json({ token, exp, user: payload });
});

app.post('/api/auth/google/unlink', authLimiter, requireAuth, (req, res) => {
  const row = db
    .prepare('SELECT id, email, full_name, role, google_sub, has_password FROM users WHERE id = ?')
    .get(req.user!.id) as
    | { id: number; email: string; full_name: string; role: 'admin' | 'recruiter' | 'candidate'; google_sub: string | null; has_password: number }
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (!row.google_sub) {
    res.status(400).json({ error: 'No Google account is currently linked.' });
    return;
  }
  if (row.has_password !== 1) {
    res.status(400).json({
      error: 'Please set a password before unlinking Google so you do not get locked out of your account.',
    });
    return;
  }
  db.prepare(
    `UPDATE users
     SET google_sub = NULL, google_email = NULL, google_picture = NULL, google_linked_at = NULL,
         auth_provider = 'local', updated_at = datetime('now')
     WHERE id = ?`,
  ).run(row.id);
  logAudit(row.id, 'GOOGLE_ACCOUNT_UNLINK', 'user', row.id, 'Unlinked Google account.');
  res.json({ ok: true, user: buildUserPayload(row) });
});

// ---------- JOBS ----------
app.get('/api/jobs', requireAuth, (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';

  let rows = db.prepare('SELECT id FROM jobs ORDER BY created_at DESC').all() as Array<{ id: number }>;
  let jobs = rows.map((r) => getHydratedJob(r.id)).filter(Boolean) as Array<Record<string, any>>;

  if (req.user!.role === 'candidate') {
    jobs = jobs.filter((j) => j.status === 'open');
  }
  if (status && status !== 'all') {
    jobs = jobs.filter((j) => j.status === status);
  }
  if (search) {
    jobs = jobs.filter(
      (j) =>
        j.title.toLowerCase().includes(search) ||
        j.department.toLowerCase().includes(search) ||
        j.location.toLowerCase().includes(search) ||
        j.mandatory_skills.some((s: string) => s.toLowerCase().includes(search)),
    );
  }
  res.json({ jobs });
});

app.get('/api/jobs/:jobId', requireAuth, (req, res) => {
  const jobId = Number(req.params.jobId);
  if (!Number.isInteger(jobId)) {
    res.status(400).json({ error: 'Invalid job ID.' });
    return;
  }
  const job = getHydratedJob(jobId);
  if (!job) {
    res.status(404).json({ error: 'Job not found.' });
    return;
  }
  res.json({ job });
});

app.post('/api/jobs/analyze-jd', requireAuth, requireRole('admin', 'recruiter'), async (req, res) => {
  const schema = z.object({
    title: z.string().min(2).max(200),
    description: z.string().min(20).max(15000),
    requiredSkills: z.array(z.string()).optional(),
    preferredSkills: z.array(z.string()).optional(),
    useAi: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a job title and description (min 20 characters).' });
    return;
  }
  const result = await analyzeJobDescription(
    parsed.data.title,
    parsed.data.description,
    parsed.data.requiredSkills || [],
    parsed.data.preferredSkills || [],
    Boolean(parsed.data.useAi),
  );
  res.json({ analysis: result });
});

const createJobSchema = z.object({
  title: z.string().min(2).max(200),
  department: z.string().min(2).max(120).default('Engineering'),
  location: z.string().min(2).max(120),
  employmentType: z.enum(['Full-time', 'Part-time', 'Contract', 'Internship']).default('Full-time'),
  vacancies: z.number().int().min(1).max(100).default(1),
  minExperience: z.number().min(0).max(40).default(0),
  maxExperience: z.number().min(0).max(40).default(10),
  educationRequirement: z.string().max(300).optional(),
  description: z.string().min(20).max(20000),
  status: z.enum(['open', 'paused', 'closed', 'draft']).default('open'),
  mandatorySkills: z.array(z.string()).default([]),
  preferredSkills: z.array(z.string()).default([]),
  responsibilities: z.array(z.string()).optional(),
  technicalRequirements: z.array(z.string()).optional(),
  weights: z
    .object({
      skills: z.number().min(0).max(100),
      experience: z.number().min(0).max(100),
      projects: z.number().min(0).max(100),
      education: z.number().min(0).max(100),
      preferred: z.number().min(0).max(100),
    })
    .optional(),
  thresholdHigh: z.number().min(1).max(100).optional(),
  thresholdModerate: z.number().min(1).max(100).optional(),
});

app.post('/api/jobs', requireAuth, requireRole('admin', 'recruiter'), async (req, res) => {
  const parsed = createJobSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid job payload.' });
    return;
  }
  const d = parsed.data;
  const settings = getPlatformSettings();
  const weights = normalizeWeights(d.weights || settings.defaultWeights);

  // Auto-extract if recruiter didn't specify mandatory skills
  const auto =
    d.mandatorySkills.length === 0
      ? await analyzeJobDescription(d.title, d.description, [], d.preferredSkills, false)
      : null;

  const mandatorySkills = d.mandatorySkills.length > 0 ? d.mandatorySkills : auto?.mandatorySkills || [];
  const preferredSkills = d.preferredSkills.length > 0 ? d.preferredSkills : auto?.preferredSkills || [];

  const insert = db
    .prepare(
      `INSERT INTO jobs (
        recruiter_id, title, department, location, employment_type, vacancies,
        min_experience, max_experience, education_requirement, description, status,
        weight_skills, weight_experience, weight_projects, weight_education, weight_preferred,
        threshold_high, threshold_moderate
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      req.user!.recruiterId ?? null,
      d.title.trim(),
      d.department.trim(),
      d.location.trim(),
      d.employmentType,
      d.vacancies,
      d.minExperience,
      Math.max(d.minExperience, d.maxExperience),
      d.educationRequirement || auto?.educationRequirement || "Bachelor's degree in related field",
      d.description.trim(),
      d.status,
      Math.round(weights.skills),
      Math.round(weights.experience),
      Math.round(weights.projects),
      Math.round(weights.education),
      Math.round(weights.preferred),
      d.thresholdHigh ?? settings.thresholdHigh,
      d.thresholdModerate ?? settings.thresholdModerate,
    );

  const jobId = Number(insert.lastInsertRowid);
  for (const raw of mandatorySkills) {
    const norm = normalizeSkill(raw);
    db.prepare(
      'INSERT OR IGNORE INTO job_skills (job_id, skill_name, canonical_name, is_mandatory) VALUES (?, ?, ?, 1)',
    ).run(jobId, norm.display, norm.canonical);
    db.prepare('INSERT INTO job_requirements (job_id, category, requirement_text) VALUES (?, ?, ?)').run(
      jobId,
      'mandatory',
      norm.display,
    );
  }
  for (const raw of preferredSkills) {
    const norm = normalizeSkill(raw);
    db.prepare(
      'INSERT OR IGNORE INTO job_skills (job_id, skill_name, canonical_name, is_mandatory) VALUES (?, ?, ?, 0)',
    ).run(jobId, norm.display, norm.canonical);
    db.prepare('INSERT INTO job_requirements (job_id, category, requirement_text) VALUES (?, ?, ?)').run(
      jobId,
      'preferred',
      norm.display,
    );
  }
  for (const r of d.responsibilities || auto?.responsibilities || []) {
    db.prepare('INSERT INTO job_requirements (job_id, category, requirement_text) VALUES (?, ?, ?)').run(
      jobId,
      'responsibility',
      r,
    );
  }
  for (const t of d.technicalRequirements || auto?.technicalRequirements || []) {
    db.prepare('INSERT INTO job_requirements (job_id, category, requirement_text) VALUES (?, ?, ?)').run(
      jobId,
      'technical',
      t,
    );
  }

  logAudit(req.user!.id, 'JOB_CREATE', 'job', jobId, `Created job "${d.title}".`);
  res.status(201).json({ job: getHydratedJob(jobId) });
});

app.put('/api/jobs/:jobId', requireAuth, requireRole('admin', 'recruiter'), (req, res) => {
  const jobId = Number(req.params.jobId);
  const existing = getHydratedJob(jobId);
  if (!existing) {
    res.status(404).json({ error: 'Job not found.' });
    return;
  }
  const parsed = createJobSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update payload.' });
    return;
  }
  const d = parsed.data;
  const w = d.weights
    ? normalizeWeights(d.weights)
    : {
        skills: existing.weight_skills,
        experience: existing.weight_experience,
        projects: existing.weight_projects,
        education: existing.weight_education,
        preferred: existing.weight_preferred,
      };

  db.prepare(
    `UPDATE jobs SET
      title = ?, department = ?, location = ?, employment_type = ?, vacancies = ?,
      min_experience = ?, max_experience = ?, education_requirement = ?, description = ?, status = ?,
      weight_skills = ?, weight_experience = ?, weight_projects = ?, weight_education = ?, weight_preferred = ?,
      threshold_high = ?, threshold_moderate = ?, updated_at = datetime('now')
     WHERE id = ?`,
  ).run(
    d.title ?? existing.title,
    d.department ?? existing.department,
    d.location ?? existing.location,
    d.employmentType ?? existing.employment_type,
    d.vacancies ?? existing.vacancies,
    d.minExperience ?? existing.min_experience,
    d.maxExperience ?? existing.max_experience,
    d.educationRequirement ?? existing.education_requirement,
    d.description ?? existing.description,
    d.status ?? existing.status,
    Math.round(w.skills),
    Math.round(w.experience),
    Math.round(w.projects),
    Math.round(w.education),
    Math.round(w.preferred),
    d.thresholdHigh ?? existing.threshold_high,
    d.thresholdModerate ?? existing.threshold_moderate,
    jobId,
  );

  if (d.mandatorySkills || d.preferredSkills) {
    db.prepare('DELETE FROM job_skills WHERE job_id = ?').run(jobId);
    db.prepare("DELETE FROM job_requirements WHERE job_id = ? AND category IN ('mandatory', 'preferred')").run(jobId);
    for (const raw of d.mandatorySkills || existing.mandatory_skills) {
      const norm = normalizeSkill(raw);
      db.prepare(
        'INSERT OR IGNORE INTO job_skills (job_id, skill_name, canonical_name, is_mandatory) VALUES (?, ?, ?, 1)',
      ).run(jobId, norm.display, norm.canonical);
      db.prepare('INSERT INTO job_requirements (job_id, category, requirement_text) VALUES (?, ?, ?)').run(
        jobId,
        'mandatory',
        norm.display,
      );
    }
    for (const raw of d.preferredSkills || existing.preferred_skills) {
      const norm = normalizeSkill(raw);
      db.prepare(
        'INSERT OR IGNORE INTO job_skills (job_id, skill_name, canonical_name, is_mandatory) VALUES (?, ?, ?, 0)',
      ).run(jobId, norm.display, norm.canonical);
      db.prepare('INSERT INTO job_requirements (job_id, category, requirement_text) VALUES (?, ?, ?)').run(
        jobId,
        'preferred',
        norm.display,
      );
    }
  }

  logAudit(req.user!.id, 'JOB_UPDATE', 'job', jobId, `Updated job "${d.title ?? existing.title}".`);
  res.json({ job: getHydratedJob(jobId) });
});

app.delete('/api/jobs/:jobId', requireAuth, requireRole('admin', 'recruiter'), (req, res) => {
  const jobId = Number(req.params.jobId);
  const existing = db.prepare('SELECT id, title FROM jobs WHERE id = ?').get(jobId) as { id: number; title: string } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Job not found.' });
    return;
  }
  db.prepare('DELETE FROM jobs WHERE id = ?').run(jobId);
  logAudit(req.user!.id, 'JOB_DELETE', 'job', jobId, `Deleted job "${existing.title}".`);
  res.json({ ok: true });
});

// ---------- RESUMES ----------
async function handleSingleResumeFile(
  file: Express.Multer.File,
  user: Express.Request['user'],
  jobId?: number | null,
) {
  const parsed = await parseResumeBuffer(file.buffer, file.originalname, file.mimetype);

  // Duplicate detection via SHA-256 hash
  const duplicate = db
    .prepare(
      `SELECT r.id, r.original_filename, c.full_name, r.created_at
       FROM resumes r JOIN candidates c ON c.id = r.candidate_id
       WHERE r.sha256_hash = ? LIMIT 1`,
    )
    .get(parsed.sha256Hash) as { id: number; original_filename: string; full_name: string; created_at: string } | undefined;

  const safeOriginal = sanitizeFilename(file.originalname);
  const storedFilename = `${crypto.randomUUID()}_${safeOriginal}`;
  const resolvedPath = path.resolve(uploadsDir, storedFilename);
  if (!resolvedPath.startsWith(uploadsDir + path.sep)) {
    throw new Error('Unsafe upload path rejected.');
  }
  fs.writeFileSync(resolvedPath, file.buffer);

  // Associate candidate record
  let candidateId: number;
  if (user!.role === 'candidate' && user!.candidateId) {
    candidateId = user!.candidateId;
    db.prepare(
      `UPDATE candidates SET
         phone = COALESCE(NULLIF(?, 'Unavailable'), phone),
         location = COALESCE(NULLIF(?, 'Unavailable'), location),
         years_experience = CASE WHEN ? > 0 THEN ? ELSE years_experience END,
         education_summary = CASE WHEN ? != '' THEN ? ELSE education_summary END,
         college = COALESCE(NULLIF(?, 'Unavailable'), college),
         summary = CASE WHEN ? != '' THEN ? ELSE summary END,
         updated_at = datetime('now')
       WHERE id = ?`,
    ).run(
      parsed.structured.phone,
      parsed.structured.location,
      parsed.structured.experienceYears,
      parsed.structured.experienceYears,
      parsed.structured.education.join(', '),
      parsed.structured.education.join(', '),
      parsed.structured.college,
      parsed.structured.summary,
      parsed.structured.summary,
      candidateId,
    );
  } else {
    const emailClean =
      parsed.structured.email !== 'Unavailable'
        ? parsed.structured.email
        : `unverified-${crypto.randomBytes(4).toString('hex')}@candidate.local`;
    const nameClean =
      parsed.structured.name !== 'Unavailable'
        ? parsed.structured.name
        : safeOriginal.replace(/\.(pdf|docx|txt)$/i, '').replaceAll('_', ' ');
    const ins = db
      .prepare(
        `INSERT INTO candidates (
          full_name, email, phone, headline, location, years_experience,
          education_summary, college, summary
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        nameClean,
        emailClean,
        parsed.structured.phone,
        parsed.structured.skills.slice(0, 3).join(' · ') || 'Candidate Profile',
        parsed.structured.location,
        parsed.structured.experienceYears,
        parsed.structured.education.join(', ') || 'Unavailable',
        parsed.structured.college,
        parsed.structured.summary,
      );
    candidateId = Number(ins.lastInsertRowid);
  }

  const resumeIns = db
    .prepare(
      `INSERT INTO resumes (
        candidate_id, uploaded_by_user_id, original_filename, stored_filename,
        mime_type, file_size_bytes, sha256_hash, parse_status, parse_method, parse_notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      candidateId,
      user!.id,
      file.originalname,
      storedFilename,
      file.mimetype || 'application/octet-stream',
      file.size,
      parsed.sha256Hash,
      parsed.parseStatus,
      parsed.parseMethod,
      duplicate
        ? `${parsed.parseNotes} Duplicate content matches resume #${duplicate.id} (${duplicate.original_filename}).`
        : parsed.parseNotes,
    );
  const resumeId = Number(resumeIns.lastInsertRowid);

  db.prepare(
    'INSERT INTO extracted_resume_data (resume_id, raw_text, structured_json) VALUES (?, ?, ?)',
  ).run(resumeId, parsed.rawText, JSON.stringify(parsed.structured));

  // Sync candidate_skills table
  db.prepare('DELETE FROM candidate_skills WHERE candidate_id = ?').run(candidateId);
  for (const s of parsed.structured.skills) {
    const norm = normalizeSkill(s);
    db.prepare(
      'INSERT OR IGNORE INTO candidate_skills (candidate_id, skill_name, canonical_name, skill_category) VALUES (?, ?, ?, ?)',
    ).run(candidateId, norm.display, norm.canonical, norm.category);
  }

  // Optional auto-link to a job application
  if (jobId && Number.isInteger(jobId)) {
    const jobExists = db.prepare('SELECT id FROM jobs WHERE id = ?').get(jobId);
    if (jobExists) {
      db.prepare(
        `INSERT INTO applications (job_id, candidate_id, resume_id, status)
         VALUES (?, ?, ?, 'pending')
         ON CONFLICT(job_id, candidate_id) DO UPDATE SET resume_id = excluded.resume_id, updated_at = datetime('now')`,
      ).run(jobId, candidateId, resumeId);
    }
  }

  logAudit(
    user!.id,
    'RESUME_UPLOAD',
    'resume',
    resumeId,
    `Uploaded ${file.originalname} (${parsed.parseStatus}) for candidate #${candidateId}.`,
  );

  return {
    resumeId,
    candidateId,
    originalFilename: file.originalname,
    parseStatus: parsed.parseStatus,
    parseMethod: parsed.parseMethod,
    parseNotes: parsed.parseNotes,
    duplicateDetected: Boolean(duplicate),
    structured: parsed.structured,
  };
}

app.post('/api/resumes/upload', requireAuth, upload.single('file'), async (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'Please attach a PDF, DOCX, or TXT resume file.' });
    return;
  }
  const jobId = req.body?.jobId ? Number(req.body.jobId) : null;
  try {
    const result = await handleSingleResumeFile(req.file, req.user!, jobId);
    if (jobId && result.parseStatus !== 'failed') {
      await runAndPersistMatching(jobId, false);
    }
    res.status(201).json({ resume: result });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Resume upload failed.' });
  }
});

app.post(
  '/api/resumes/bulk-upload',
  requireAuth,
  requireRole('admin', 'recruiter'),
  upload.array('files', 100),
  async (req, res) => {
    const files = (req.files as Express.Multer.File[]) || [];
    if (files.length === 0) {
      res.status(400).json({ error: 'Attach at least one resume file.' });
      return;
    }
    const jobId = req.body?.jobId ? Number(req.body.jobId) : null;
    const results = [];
    for (const file of files) {
      try {
        results.push(await handleSingleResumeFile(file, req.user!, jobId));
      } catch (err) {
        results.push({
          originalFilename: file.originalname,
          parseStatus: 'failed',
          parseNotes: err instanceof Error ? err.message : 'Upload failed',
        });
      }
    }
    if (jobId) {
      await runAndPersistMatching(jobId, false);
    }
    res.status(201).json({ results, count: results.length });
  },
);

app.get('/api/resumes', requireAuth, (req, res) => {
  const isCandidate = req.user!.role === 'candidate';
  const rows = isCandidate
    ? db
        .prepare(
          `SELECT r.*, c.full_name, c.email, e.structured_json
           FROM resumes r
           JOIN candidates c ON c.id = r.candidate_id
           LEFT JOIN extracted_resume_data e ON e.resume_id = r.id
           WHERE r.candidate_id = ?
           ORDER BY r.created_at DESC`,
        )
        .all(req.user!.candidateId ?? -1)
    : db
        .prepare(
          `SELECT r.*, c.full_name, c.email, e.structured_json
           FROM resumes r
           JOIN candidates c ON c.id = r.candidate_id
           LEFT JOIN extracted_resume_data e ON e.resume_id = r.id
           ORDER BY r.created_at DESC`,
        )
        .all();

  const resumes = (rows as Array<Record<string, any>>).map((r) => ({
    ...r,
    structured: r.structured_json ? JSON.parse(r.structured_json) : null,
    structured_json: undefined,
  }));
  res.json({ resumes });
});

app.get('/api/resumes/:resumeId', requireAuth, (req, res) => {
  const resumeId = Number(req.params.resumeId);
  const row = db
    .prepare(
      `SELECT r.*, c.full_name, c.email, e.raw_text, e.structured_json
       FROM resumes r
       JOIN candidates c ON c.id = r.candidate_id
       LEFT JOIN extracted_resume_data e ON e.resume_id = r.id
       WHERE r.id = ?`,
    )
    .get(resumeId) as Record<string, any> | undefined;

  if (!row) {
    res.status(404).json({ error: 'Resume not found.' });
    return;
  }
  if (req.user!.role === 'candidate' && row.candidate_id !== req.user!.candidateId) {
    res.status(403).json({ error: 'You may only access your own resume.' });
    return;
  }
  res.json({
    resume: {
      ...row,
      structured: row.structured_json ? JSON.parse(row.structured_json) : null,
      structured_json: undefined,
    },
  });
});

// ---------- CANDIDATES & APPLICATIONS ----------
app.get('/api/candidates', requireAuth, requireRole('admin', 'recruiter'), (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const skillFilter = typeof req.query.skill === 'string' ? req.query.skill.trim().toLowerCase() : '';
  const minExp = req.query.minExp ? Number(req.query.minExp) : 0;

  const rows = db
    .prepare(
      `SELECT c.*,
              (SELECT MAX(m.overall_score) FROM matching_results m WHERE m.candidate_id = c.id) AS top_score,
              (SELECT COUNT(*) FROM applications a WHERE a.candidate_id = c.id) AS application_count,
              (SELECT r.id FROM resumes r WHERE r.candidate_id = c.id ORDER BY r.created_at DESC LIMIT 1) AS latest_resume_id
       FROM candidates c
       ORDER BY c.created_at DESC`,
    )
    .all() as Array<Record<string, any>>;

  let candidates: Array<Record<string, any>> = rows.map((c) => {
    const skills = (
      db
        .prepare('SELECT skill_name FROM candidate_skills WHERE candidate_id = ?')
        .all(c.id) as Array<{ skill_name: string }>
    ).map((s) => s.skill_name);
    return { ...c, skills };
  });

  if (search) {
    candidates = candidates.filter(
      (c) =>
        c.full_name.toLowerCase().includes(search) ||
        c.email.toLowerCase().includes(search) ||
        (c.headline || '').toLowerCase().includes(search) ||
        c.skills.some((s: string) => s.toLowerCase().includes(search)),
    );
  }
  if (skillFilter) {
    candidates = candidates.filter((c) => c.skills.some((s: string) => s.toLowerCase().includes(skillFilter)));
  }
  if (minExp > 0) {
    candidates = candidates.filter((c) => (c.years_experience || 0) >= minExp);
  }

  res.json({ candidates });
});

app.get('/api/candidates/:candidateId', requireAuth, (req, res) => {
  const candidateId = Number(req.params.candidateId);
  if (req.user!.role === 'candidate' && req.user!.candidateId !== candidateId) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  const cand = db.prepare('SELECT * FROM candidates WHERE id = ?').get(candidateId) as Record<string, any> | undefined;
  if (!cand) {
    res.status(404).json({ error: 'Candidate not found.' });
    return;
  }
  const skills = (
    db
      .prepare('SELECT skill_name, skill_category FROM candidate_skills WHERE candidate_id = ?')
      .all(candidateId) as Array<{ skill_name: string; skill_category: string }>
  );
  const resumeRow = db
    .prepare(
      `SELECT r.*, e.raw_text, e.structured_json
       FROM resumes r
       LEFT JOIN extracted_resume_data e ON e.resume_id = r.id
       WHERE r.candidate_id = ? ORDER BY r.created_at DESC LIMIT 1`,
    )
    .get(candidateId) as Record<string, any> | undefined;

  const applications = db
    .prepare(
      `SELECT a.*, j.title AS job_title, j.department, j.location,
              m.overall_score, m.category, m.matching_method, m.explanation_json,
              m.skills_score, m.experience_score, m.projects_score, m.education_score, m.preferred_score
       FROM applications a
       JOIN jobs j ON j.id = a.job_id
       LEFT JOIN matching_results m ON m.job_id = a.job_id AND m.candidate_id = a.candidate_id
       WHERE a.candidate_id = ?
       ORDER BY a.applied_at DESC`,
    )
    .all(candidateId) as Array<Record<string, any>>;

  const feedback = db
    .prepare(
      `SELECT f.*, u.full_name AS author_name, a.job_id
       FROM recruiter_feedback f
       JOIN applications a ON a.id = f.application_id
       LEFT JOIN users u ON u.id = f.author_user_id
       WHERE a.candidate_id = ?
       ORDER BY f.created_at DESC`,
    )
    .all(candidateId);

  res.json({
    candidate: {
      ...cand,
      skills,
      resume: resumeRow
        ? {
            ...resumeRow,
            structured: resumeRow.structured_json ? JSON.parse(resumeRow.structured_json) : null,
            structured_json: undefined,
          }
        : null,
      applications: applications.map((a) => ({
        ...a,
        explanation: a.explanation_json ? JSON.parse(a.explanation_json) : null,
        explanation_json: undefined,
      })),
      feedback,
    },
  });
});

app.put('/api/candidates/me', requireAuth, requireRole('candidate'), (req, res) => {
  const schema = z.object({
    fullName: z.string().min(2).max(120).optional(),
    phone: z.string().max(40).optional(),
    headline: z.string().max(200).optional(),
    location: z.string().max(120).optional(),
    yearsExperience: z.number().min(0).max(40).optional(),
    college: z.string().max(200).optional(),
    educationSummary: z.string().max(300).optional(),
    summary: z.string().max(2000).optional(),
    linkedinUrl: z.string().max(400).optional(),
    githubUrl: z.string().max(400).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid profile fields.' });
    return;
  }
  const d = parsed.data;
  const candId = req.user!.candidateId;
  if (!candId) {
    res.status(404).json({ error: 'Candidate profile not found.' });
    return;
  }
  const cur = db.prepare('SELECT * FROM candidates WHERE id = ?').get(candId) as Record<string, any>;
  db.prepare(
    `UPDATE candidates SET
      full_name = ?, phone = ?, headline = ?, location = ?, years_experience = ?,
      college = ?, education_summary = ?, summary = ?, linkedin_url = ?, github_url = ?,
      updated_at = datetime('now')
     WHERE id = ?`,
  ).run(
    d.fullName ?? cur.full_name,
    d.phone ?? cur.phone,
    d.headline ?? cur.headline,
    d.location ?? cur.location,
    d.yearsExperience ?? cur.years_experience,
    d.college ?? cur.college,
    d.educationSummary ?? cur.education_summary,
    d.summary ?? cur.summary,
    d.linkedinUrl ?? cur.linkedin_url,
    d.githubUrl ?? cur.github_url,
    candId,
  );
  res.json({ candidate: db.prepare('SELECT * FROM candidates WHERE id = ?').get(candId) });
});

app.post('/api/applications', requireAuth, requireRole('candidate'), async (req, res) => {
  const schema = z.object({ jobId: z.number().int().positive() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid jobId is required.' });
    return;
  }
  const candId = req.user!.candidateId;
  if (!candId) {
    res.status(400).json({ error: 'Candidate profile missing.' });
    return;
  }
  const resume = db
    .prepare('SELECT id FROM resumes WHERE candidate_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(candId) as { id: number } | undefined;
  if (!resume) {
    res.status(400).json({ error: 'Please upload a resume before applying for a job.' });
    return;
  }
  const job = db.prepare("SELECT id, title FROM jobs WHERE id = ? AND status = 'open'").get(parsed.data.jobId) as
    | { id: number; title: string }
    | undefined;
  if (!job) {
    res.status(404).json({ error: 'Open job not found.' });
    return;
  }

  const ins = db.prepare(
    `INSERT INTO applications (job_id, candidate_id, resume_id, status)
     VALUES (?, ?, ?, 'pending')
     ON CONFLICT(job_id, candidate_id) DO NOTHING`,
  ).run(job.id, candId, resume.id);

  await runAndPersistMatching(job.id, false);
  if (Number(ins.changes || 0) > 0) {
    queueCandidateEmail({
      eventType: 'application_submitted',
      jobId: job.id,
      candidateId: candId,
      applicationId: Number(ins.lastInsertRowid) || null,
      triggeredByUserId: req.user!.id,
      idempotencyKey: `app_submitted:${job.id}:${candId}`,
      inAppTitle: 'Application submitted',
      inAppMessage: `Your application for ${job.title} has been received.`,
    }).catch((err) => console.error('[EMAIL] application_submitted hook error:', err));
  } else {
    notifyUser(req.user!.id, 'Application submitted', `Your application for ${job.title} has been received.`);
  }
  res.status(201).json({ ok: true, jobTitle: job.title });
});

app.get('/api/applications/me', requireAuth, requireRole('candidate'), (req, res) => {
  const rows = db
    .prepare(
      `SELECT a.*, j.title AS job_title, j.department, j.location, j.employment_type,
              COALESCE(r.company_name, 'Meridian Hire') AS company_name,
              m.overall_score, m.category
       FROM applications a
       JOIN jobs j ON j.id = a.job_id
       LEFT JOIN recruiters r ON r.id = j.recruiter_id
       LEFT JOIN matching_results m ON m.job_id = a.job_id AND m.candidate_id = a.candidate_id
       WHERE a.candidate_id = ?
       ORDER BY a.applied_at DESC`,
    )
    .all(req.user!.candidateId ?? -1);
  res.json({ applications: rows });
});

app.put('/api/applications/:applicationId/status', requireAuth, requireRole('admin', 'recruiter'), async (req, res) => {
  const schema = z.object({
    status: z.enum(['pending', 'reviewing', 'shortlisted', 'interview', 'offered', 'on_hold', 'rejected']),
    note: z.string().max(1000).optional(),
    notifyCandidate: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid status value.' });
    return;
  }
  const appId = Number(req.params.applicationId);
  const existing = db
    .prepare(
      `SELECT a.*, c.user_id AS candidate_user_id, j.title AS job_title, COALESCE(r.company_name, 'Meridian Hire') AS company_name
       FROM applications a
       JOIN candidates c ON c.id = a.candidate_id
       JOIN jobs j ON j.id = a.job_id
       LEFT JOIN recruiters r ON r.id = j.recruiter_id
       WHERE a.id = ?`,
    )
    .get(appId) as
    | { id: number; job_id: number; candidate_id: number; candidate_user_id: number | null; job_title: string; company_name: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Application not found.' });
    return;
  }
  db.prepare("UPDATE applications SET status = ?, updated_at = datetime('now') WHERE id = ?").run(
    parsed.data.status,
    appId,
  );
  if (parsed.data.note) {
    db.prepare('INSERT INTO recruiter_feedback (application_id, author_user_id, comment) VALUES (?, ?, ?)').run(
      appId,
      req.user!.id,
      parsed.data.note,
    );
  }
  const nextStatus = parsed.data.status;
  const shouldEmail =
    nextStatus === 'shortlisted' ||
    nextStatus === 'offered' ||
    (nextStatus === 'rejected' && Boolean(parsed.data.notifyCandidate)) ||
    Boolean(parsed.data.notifyCandidate);

  let emailNotification: Awaited<ReturnType<typeof queueCandidateEmail>> | null = null;
  if (shouldEmail) {
    const eventType =
      nextStatus === 'shortlisted'
        ? 'candidate_shortlisted'
        : nextStatus === 'offered'
          ? 'final_selection'
          : nextStatus === 'rejected'
            ? 'candidate_rejected'
            : 'status_changed';
    const idempotencyKey =
      nextStatus === 'shortlisted'
        ? `shortlist:${existing.job_id}:${existing.candidate_id}:shortlisted`
        : nextStatus === 'rejected'
          ? `shortlist:${existing.job_id}:${existing.candidate_id}:rejected`
          : `app_status:${existing.job_id}:${existing.candidate_id}:${nextStatus}`;
    emailNotification = await queueCandidateEmail({
      eventType,
      jobId: existing.job_id,
      candidateId: existing.candidate_id,
      applicationId: existing.id,
      triggeredByUserId: req.user!.id,
      idempotencyKey,
      statusLabel: nextStatus.replace('_', ' '),
      inAppTitle:
        nextStatus === 'shortlisted'
          ? `Congratulations! Shortlisted for ${existing.job_title}`
          : nextStatus === 'offered'
            ? `Final selection update for ${existing.job_title}`
            : 'Application status updated',
      inAppMessage:
        nextStatus === 'shortlisted'
          ? `Your application for ${existing.job_title} at ${existing.company_name} has been shortlisted.`
          : `Your application for ${existing.job_title} at ${existing.company_name} is now marked as ${nextStatus.replace('_', ' ')}.`,
    });
  } else if (existing.candidate_user_id) {
    notifyUser(
      existing.candidate_user_id,
      'Application status updated',
      `Your application for ${existing.job_title} at ${existing.company_name} is now marked as ${nextStatus.replace('_', ' ')}.`,
    );
  }
  logAudit(req.user!.id, 'APPLICATION_STATUS', 'application', appId, `Set status to ${nextStatus}.`);
  res.json({ ok: true, emailNotification });
});

// ---------- MATCHING ----------
app.post('/api/matching/analyze/:jobId', requireAuth, requireRole('admin', 'recruiter'), async (req, res) => {
  const jobId = Number(req.params.jobId);
  const useEmbeddings = Boolean(req.body?.useEmbeddings ?? true);
  try {
    const results = await runAndPersistMatching(jobId, useEmbeddings);
    logAudit(req.user!.id, 'MATCHING_RUN', 'job', jobId, `Analyzed ${results.length} candidates for job #${jobId}.`);
    res.json({
      count: results.length,
      matchingMethod: results[0]?.matchingMethod || 'tfidf_plus_skill_graph',
      results,
    });
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Matching failed.' });
  }
});

app.get('/api/matching/results/:jobId', requireAuth, requireRole('admin', 'recruiter'), (req, res) => {
  const jobId = Number(req.params.jobId);
  const job = getHydratedJob(jobId);
  if (!job) {
    res.status(404).json({ error: 'Job not found.' });
    return;
  }
  const sort = typeof req.query.sort === 'string' ? req.query.sort : 'highest';
  const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';
  const skillFilter = typeof req.query.skill === 'string' ? req.query.skill.trim().toLowerCase() : '';
  const categoryFilter = typeof req.query.category === 'string' ? req.query.category : 'all';

  const rows = db
    .prepare(
      `SELECT m.*,
              c.full_name, c.email, c.location, c.years_experience, c.education_summary, c.college,
              a.id AS application_id, a.status AS application_status, a.applied_at,
              s.id AS shortlist_id, s.status AS shortlist_status, s.notes AS shortlist_notes
       FROM matching_results m
       JOIN candidates c ON c.id = m.candidate_id
       LEFT JOIN applications a ON a.job_id = m.job_id AND a.candidate_id = m.candidate_id
       LEFT JOIN shortlists s ON s.job_id = m.job_id AND s.candidate_id = m.candidate_id
       WHERE m.job_id = ?`,
    )
    .all(jobId) as Array<Record<string, any>>;

  let results: Array<Record<string, any>> = rows.map((r) => {
    const skills = (
      db
        .prepare('SELECT skill_name FROM candidate_skills WHERE candidate_id = ?')
        .all(r.candidate_id) as Array<{ skill_name: string }>
    ).map((sk) => sk.skill_name);
    return {
      ...r,
      skills,
      explanation: JSON.parse(r.explanation_json),
      explanation_json: undefined,
    };
  });

  if (statusFilter !== 'all') {
    results = results.filter((r) => r.application_status === statusFilter);
  }
  if (categoryFilter !== 'all') {
    results = results.filter((r) => r.category === categoryFilter);
  }
  if (skillFilter) {
    results = results.filter((r) => r.skills.some((s: string) => s.toLowerCase().includes(skillFilter)));
  }

  results.sort((a, b) => {
    switch (sort) {
      case 'lowest':
        return a.overall_score - b.overall_score;
      case 'experience':
        return (b.years_experience || 0) - (a.years_experience || 0);
      case 'date':
        return String(b.applied_at || '').localeCompare(String(a.applied_at || ''));
      default:
        return b.overall_score - a.overall_score;
    }
  });

  res.json({ job, results });
});

app.get('/api/matching/candidate/:candidateId', requireAuth, (req, res) => {
  const candidateId = Number(req.params.candidateId);
  if (req.user!.role === 'candidate' && req.user!.candidateId !== candidateId) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  const rows = db
    .prepare(
      `SELECT m.*, j.title AS job_title, j.department
       FROM matching_results m
       JOIN jobs j ON j.id = m.job_id
       WHERE m.candidate_id = ?
       ORDER BY m.overall_score DESC`,
    )
    .all(candidateId) as Array<Record<string, any>>;
  res.json({
    results: rows.map((r) => ({ ...r, explanation: JSON.parse(r.explanation_json), explanation_json: undefined })),
  });
});

// ---------- SHORTLISTING ----------
app.post('/api/shortlist', requireAuth, requireRole('admin', 'recruiter'), async (req, res) => {
  const schema = z.object({
    jobId: z.number().int().positive(),
    candidateId: z.number().int().positive(),
    status: z.enum(['shortlisted', 'on_hold', 'rejected', 'advanced']).default('shortlisted'),
    category: z.enum(['highly_relevant', 'moderately_relevant', 'needs_manual_review']).default('highly_relevant'),
    notes: z.string().max(2000).optional(),
    notifyCandidate: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid shortlist entry.' });
    return;
  }
  const d = parsed.data;
  const appRow = db
    .prepare('SELECT id FROM applications WHERE job_id = ? AND candidate_id = ?')
    .get(d.jobId, d.candidateId) as { id: number } | undefined;

  db.prepare(
    `INSERT INTO shortlists (job_id, candidate_id, application_id, added_by_user_id, category, status, notes, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(job_id, candidate_id) DO UPDATE SET
       category = excluded.category,
       status = excluded.status,
       notes = excluded.notes,
       updated_at = datetime('now')`,
  ).run(d.jobId, d.candidateId, appRow?.id ?? null, req.user!.id, d.category, d.status, d.notes || '');

  if (appRow) {
    const appStatus = d.status === 'rejected' ? 'rejected' : d.status === 'on_hold' ? 'on_hold' : d.status === 'advanced' ? 'interview' : 'shortlisted';
    db.prepare("UPDATE applications SET status = ?, updated_at = datetime('now') WHERE id = ?").run(appStatus, appRow.id);
  }

  let emailNotification: Awaited<ReturnType<typeof queueCandidateEmail>> | null = null;
  const jobMeta = db
    .prepare(
      `SELECT j.title, COALESCE(r.company_name, 'Meridian Hire') AS company_name
       FROM jobs j LEFT JOIN recruiters r ON r.id = j.recruiter_id WHERE j.id = ?`,
    )
    .get(d.jobId) as { title: string; company_name: string } | undefined;

  if (d.status === 'shortlisted') {
    emailNotification = await queueCandidateEmail({
      eventType: 'candidate_shortlisted',
      jobId: d.jobId,
      candidateId: d.candidateId,
      applicationId: appRow?.id ?? null,
      triggeredByUserId: req.user!.id,
      idempotencyKey: `shortlist:${d.jobId}:${d.candidateId}:shortlisted`,
      inAppTitle: `Congratulations! Shortlisted for ${jobMeta?.title || 'role'}`,
      inAppMessage: `Your application for ${jobMeta?.title || 'the position'} at ${jobMeta?.company_name || 'Meridian Hire'} has been shortlisted for the next stage.`,
    });
  } else if (d.status === 'rejected' && d.notifyCandidate) {
    emailNotification = await queueCandidateEmail({
      eventType: 'candidate_rejected',
      jobId: d.jobId,
      candidateId: d.candidateId,
      applicationId: appRow?.id ?? null,
      triggeredByUserId: req.user!.id,
      idempotencyKey: `shortlist:${d.jobId}:${d.candidateId}:rejected`,
      inAppTitle: `Application update for ${jobMeta?.title || 'role'}`,
      inAppMessage: `There is an update regarding your application for ${jobMeta?.title || 'the position'} at ${jobMeta?.company_name || 'Meridian Hire'}.`,
    });
  }

  logAudit(req.user!.id, 'SHORTLIST_UPSERT', 'shortlist', d.candidateId, `Set shortlist status ${d.status} for job #${d.jobId}.`);
  res.status(201).json({ ok: true, emailNotification });
});

app.get('/api/shortlist', requireAuth, requireRole('admin', 'recruiter'), (req, res) => {
  const jobId = req.query.jobId ? Number(req.query.jobId) : null;
  const rows = jobId
    ? db
        .prepare(
          `SELECT s.*, c.full_name, COALESCE(u.email, c.email) AS email,
                  u.email_verified AS email_verified, u.auth_provider AS auth_provider,
                  c.years_experience, c.location, c.education_summary,
                  j.title AS job_title, j.department, COALESCE(r.company_name, 'Meridian Hire') AS company_name,
                  m.overall_score, m.skills_score, m.explanation_json,
                  en.id AS email_notification_id, en.status AS email_status, en.recipient_email AS email_recipient,
                  en.provider AS email_provider, en.provider_response AS email_response,
                  en.sent_at AS email_sent_at, en.error_message AS email_error, en.updated_at AS email_updated_at
           FROM shortlists s
           JOIN candidates c ON c.id = s.candidate_id
           LEFT JOIN users u ON u.id = c.user_id AND u.role = 'candidate'
           JOIN jobs j ON j.id = s.job_id
           LEFT JOIN recruiters r ON r.id = j.recruiter_id
           LEFT JOIN matching_results m ON m.job_id = s.job_id AND m.candidate_id = s.candidate_id
           LEFT JOIN email_notifications en ON en.id = (
             SELECT e2.id FROM email_notifications e2
             WHERE e2.job_id = s.job_id AND e2.candidate_id = s.candidate_id
               AND e2.event_type IN ('candidate_shortlisted', 'candidate_rejected')
             ORDER BY e2.id DESC LIMIT 1
           )
           WHERE s.job_id = ?
           ORDER BY COALESCE(m.overall_score, 0) DESC`,
        )
        .all(jobId)
    : db
        .prepare(
          `SELECT s.*, c.full_name, COALESCE(u.email, c.email) AS email,
                  u.email_verified AS email_verified, u.auth_provider AS auth_provider,
                  c.years_experience, c.location, c.education_summary,
                  j.title AS job_title, j.department, COALESCE(r.company_name, 'Meridian Hire') AS company_name,
                  m.overall_score, m.skills_score, m.explanation_json,
                  en.id AS email_notification_id, en.status AS email_status, en.recipient_email AS email_recipient,
                  en.provider AS email_provider, en.provider_response AS email_response,
                  en.sent_at AS email_sent_at, en.error_message AS email_error, en.updated_at AS email_updated_at
           FROM shortlists s
           JOIN candidates c ON c.id = s.candidate_id
           LEFT JOIN users u ON u.id = c.user_id AND u.role = 'candidate'
           JOIN jobs j ON j.id = s.job_id
           LEFT JOIN recruiters r ON r.id = j.recruiter_id
           LEFT JOIN matching_results m ON m.job_id = s.job_id AND m.candidate_id = s.candidate_id
           LEFT JOIN email_notifications en ON en.id = (
             SELECT e2.id FROM email_notifications e2
             WHERE e2.job_id = s.job_id AND e2.candidate_id = s.candidate_id
               AND e2.event_type IN ('candidate_shortlisted', 'candidate_rejected')
             ORDER BY e2.id DESC LIMIT 1
           )
           ORDER BY s.updated_at DESC`,
        )
        .all();

  res.json({
    shortlists: (rows as Array<Record<string, any>>).map((r) => ({
      ...r,
      explanation: r.explanation_json ? JSON.parse(r.explanation_json) : null,
      explanation_json: undefined,
    })),
  });
});

app.put('/api/shortlist/:id', requireAuth, requireRole('admin', 'recruiter'), async (req, res) => {
  const id = Number(req.params.id);
  const schema = z.object({
    status: z.enum(['shortlisted', 'on_hold', 'rejected', 'advanced']).optional(),
    category: z.enum(['highly_relevant', 'moderately_relevant', 'needs_manual_review']).optional(),
    notes: z.string().max(2000).optional(),
    notifyCandidate: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid shortlist update.' });
    return;
  }
  const cur = db.prepare('SELECT * FROM shortlists WHERE id = ?').get(id) as Record<string, any> | undefined;
  if (!cur) {
    res.status(404).json({ error: 'Shortlist item not found.' });
    return;
  }
  const newStatus = parsed.data.status ?? cur.status;
  const resolvedAppId =
    cur.application_id ??
    (
      db
        .prepare('SELECT id FROM applications WHERE job_id = ? AND candidate_id = ?')
        .get(cur.job_id, cur.candidate_id) as { id: number } | undefined
    )?.id ??
    null;

  db.prepare(
    "UPDATE shortlists SET status = ?, category = ?, notes = ?, application_id = COALESCE(application_id, ?), updated_at = datetime('now') WHERE id = ?",
  ).run(newStatus, parsed.data.category ?? cur.category, parsed.data.notes ?? cur.notes, resolvedAppId, id);
  if (resolvedAppId) {
    const appStatus = newStatus === 'rejected' ? 'rejected' : newStatus === 'on_hold' ? 'on_hold' : newStatus === 'advanced' ? 'interview' : 'shortlisted';
    db.prepare("UPDATE applications SET status = ?, updated_at = datetime('now') WHERE id = ?").run(appStatus, resolvedAppId);
  }
  let emailNotification: Awaited<ReturnType<typeof queueCandidateEmail>> | null = null;
  if (newStatus === 'shortlisted' && cur.status !== 'shortlisted') {
    const jobMeta = db
      .prepare("SELECT j.title, COALESCE(r.company_name, 'Meridian Hire') AS company_name FROM jobs j LEFT JOIN recruiters r ON r.id = j.recruiter_id WHERE j.id = ?")
      .get(cur.job_id) as { title: string; company_name: string } | undefined;
    emailNotification = await queueCandidateEmail({
      eventType: 'candidate_shortlisted',
      jobId: cur.job_id,
      candidateId: cur.candidate_id,
      applicationId: resolvedAppId,
      triggeredByUserId: req.user!.id,
      idempotencyKey: `shortlist:${cur.job_id}:${cur.candidate_id}:shortlisted`,
      inAppTitle: `Congratulations! Shortlisted for ${jobMeta?.title || 'role'}`,
      inAppMessage: `Your application for ${jobMeta?.title || 'the position'} at ${jobMeta?.company_name || 'Meridian Hire'} has been shortlisted.`,
    });
  } else if (newStatus === 'rejected' && parsed.data.notifyCandidate) {
    emailNotification = await queueCandidateEmail({
      eventType: 'candidate_rejected',
      jobId: cur.job_id,
      candidateId: cur.candidate_id,
      applicationId: resolvedAppId,
      triggeredByUserId: req.user!.id,
      idempotencyKey: `shortlist:${cur.job_id}:${cur.candidate_id}:rejected`,
    });
  }
  res.json({ ok: true, emailNotification });
});

app.delete('/api/shortlist/:id', requireAuth, requireRole('admin', 'recruiter'), (req, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM shortlists WHERE id = ?').run(id);
  res.json({ ok: true });
});

// ---------- INTERVIEWS ----------
app.get('/api/interviews', requireAuth, (req, res) => {
  const isCandidate = req.user!.role === 'candidate';
  const rows = isCandidate
    ? db
        .prepare(
          `SELECT i.*, c.full_name, j.title AS job_title, u.full_name AS interviewer_name
           FROM interviews i
           JOIN candidates c ON c.id = i.candidate_id
           JOIN jobs j ON j.id = i.job_id
           LEFT JOIN users u ON u.id = i.interviewer_user_id
           WHERE i.candidate_id = ?
           ORDER BY i.scheduled_at ASC`,
        )
        .all(req.user!.candidateId ?? -1)
    : db
        .prepare(
          `SELECT i.*, c.full_name, j.title AS job_title, u.full_name AS interviewer_name
           FROM interviews i
           JOIN candidates c ON c.id = i.candidate_id
           JOIN jobs j ON j.id = i.job_id
           LEFT JOIN users u ON u.id = i.interviewer_user_id
           ORDER BY i.scheduled_at ASC`,
        )
        .all();
  res.json({ interviews: rows });
});

app.post('/api/interviews', requireAuth, requireRole('admin', 'recruiter'), (req, res) => {
  const schema = z.object({
    jobId: z.number().int().positive(),
    candidateId: z.number().int().positive(),
    scheduledAt: z.string().min(8),
    durationMinutes: z.number().int().min(15).max(240).default(45),
    interviewType: z.enum(['Screening', 'Technical', 'System Design', 'Hiring Manager', 'Final']).default('Technical'),
    locationOrLink: z.string().max(400).optional(),
    notes: z.string().max(1500).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide valid interview schedule details.' });
    return;
  }
  const d = parsed.data;
  const appRow = db
    .prepare('SELECT id FROM applications WHERE job_id = ? AND candidate_id = ?')
    .get(d.jobId, d.candidateId) as { id: number } | undefined;
  if (!appRow) {
    res.status(404).json({ error: 'Application not found for this candidate and job.' });
    return;
  }
  const ins = db
    .prepare(
      `INSERT INTO interviews (application_id, job_id, candidate_id, interviewer_user_id, scheduled_at, duration_minutes, interview_type, location_or_link, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?)`,
    )
    .run(
      appRow.id,
      d.jobId,
      d.candidateId,
      req.user!.id,
      d.scheduledAt,
      d.durationMinutes,
      d.interviewType,
      d.locationOrLink || 'Video Conference',
      d.notes || '',
    );
  const interviewId = Number(ins.lastInsertRowid);
  db.prepare("UPDATE applications SET status = 'interview', updated_at = datetime('now') WHERE id = ?").run(appRow.id);
  queueCandidateEmail({
    eventType: 'interview_scheduled',
    jobId: d.jobId,
    candidateId: d.candidateId,
    applicationId: appRow.id,
    interviewId,
    triggeredByUserId: req.user!.id,
    idempotencyKey: `interview_scheduled:${interviewId}`,
    interviewType: d.interviewType,
    scheduledAt: d.scheduledAt,
    durationMinutes: d.durationMinutes,
    locationOrLink: d.locationOrLink || 'Video Conference',
    notes: d.notes || '',
    inAppTitle: 'Interview scheduled',
    inAppMessage: `Your ${d.interviewType} interview is scheduled for ${new Date(d.scheduledAt).toUTCString()}.`,
  }).catch((err) => console.error('[EMAIL] interview_scheduled hook error:', err));
  logAudit(req.user!.id, 'INTERVIEW_CREATE', 'interview', interviewId, `Scheduled ${d.interviewType} interview.`);
  res.status(201).json({ id: interviewId });
});

app.put('/api/interviews/:id', requireAuth, requireRole('admin', 'recruiter'), async (req, res) => {
  const id = Number(req.params.id);
  const schema = z.object({
    status: z.enum(['scheduled', 'completed', 'cancelled', 'rescheduled']).optional(),
    notes: z.string().max(1500).optional(),
    scheduledAt: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid interview update.' });
    return;
  }
  const cur = db.prepare('SELECT * FROM interviews WHERE id = ?').get(id) as Record<string, any> | undefined;
  if (!cur) {
    res.status(404).json({ error: 'Interview not found.' });
    return;
  }
  const nextStatus = parsed.data.status ?? cur.status;
  const nextScheduledAt = parsed.data.scheduledAt ?? cur.scheduled_at;
  const nextNotes = parsed.data.notes ?? cur.notes;
  db.prepare('UPDATE interviews SET status = ?, notes = ?, scheduled_at = ? WHERE id = ?').run(
    nextStatus,
    nextNotes,
    nextScheduledAt,
    id,
  );
  if (nextStatus === 'cancelled' && cur.status !== 'cancelled') {
    await queueCandidateEmail({
      eventType: 'interview_cancelled',
      jobId: cur.job_id,
      candidateId: cur.candidate_id,
      applicationId: cur.application_id,
      interviewId: id,
      triggeredByUserId: req.user!.id,
      idempotencyKey: `interview_cancelled:${id}`,
      notes: nextNotes || '',
      inAppTitle: 'Interview cancelled',
      inAppMessage: 'One of your upcoming interviews has been cancelled.',
    });
  } else if (nextStatus === 'rescheduled' || (parsed.data.scheduledAt && parsed.data.scheduledAt !== cur.scheduled_at)) {
    await queueCandidateEmail({
      eventType: 'interview_rescheduled',
      jobId: cur.job_id,
      candidateId: cur.candidate_id,
      applicationId: cur.application_id,
      interviewId: id,
      triggeredByUserId: req.user!.id,
      idempotencyKey: `interview_rescheduled:${id}:${nextScheduledAt}`,
      scheduledAt: nextScheduledAt,
      notes: nextNotes || '',
      inAppTitle: 'Interview rescheduled',
      inAppMessage: `Your interview has been rescheduled to ${new Date(nextScheduledAt).toUTCString()}.`,
    });
  }
  res.json({ ok: true });
});

// ---------- ANALYTICS ----------
app.get('/api/analytics/overview', requireAuth, requireRole('admin', 'recruiter'), (_req, res) => {
  const totalJobs = (db.prepare('SELECT COUNT(*) AS c FROM jobs').get() as { c: number }).c;
  const openJobs = (db.prepare("SELECT COUNT(*) AS c FROM jobs WHERE status = 'open'").get() as { c: number }).c;
  const totalApplications = (db.prepare('SELECT COUNT(*) AS c FROM applications').get() as { c: number }).c;
  const resumesProcessed = (db.prepare('SELECT COUNT(*) AS c FROM resumes').get() as { c: number }).c;
  const shortlistedCandidates = (db.prepare("SELECT COUNT(*) AS c FROM shortlists WHERE status IN ('shortlisted','advanced')").get() as { c: number }).c;
  const pendingApplications = (db.prepare("SELECT COUNT(*) AS c FROM applications WHERE status = 'pending'").get() as { c: number }).c;
  const avgScoreRaw = (db.prepare('SELECT AVG(overall_score) AS a FROM matching_results').get() as { a: number | null }).a;
  const averageMatchingScore = avgScoreRaw ? Math.round(avgScoreRaw * 10) / 10 : 0;

  const applicationsOverTime = db
    .prepare(
      `SELECT strftime('%Y-%m-%d', applied_at) AS date, COUNT(*) AS count
       FROM applications
       GROUP BY strftime('%Y-%m-%d', applied_at)
       ORDER BY date ASC`,
    )
    .all();

  const skillDistribution = db
    .prepare(
      `SELECT skill_name AS skill, COUNT(*) AS count
       FROM candidate_skills
       GROUP BY canonical_name
       ORDER BY count DESC
       LIMIT 10`,
    )
    .all();

  const jobWiseApplications = db
    .prepare(
      `SELECT j.id, j.title, COUNT(a.id) AS applications,
              COALESCE(ROUND(AVG(m.overall_score), 1), 0) AS avg_score
       FROM jobs j
       LEFT JOIN applications a ON a.job_id = j.id
       LEFT JOIN matching_results m ON m.job_id = j.id
       GROUP BY j.id
       ORDER BY applications DESC`,
    )
    .all();

  const statusDistribution = db
    .prepare(
      `SELECT status, COUNT(*) AS count
       FROM applications
       GROUP BY status`,
    )
    .all();

  const scoreDistribution = db
    .prepare(
      `SELECT
         CASE
           WHEN overall_score >= 85 THEN '85-100'
           WHEN overall_score >= 70 THEN '70-84'
           WHEN overall_score >= 55 THEN '55-69'
           ELSE '0-54'
         END AS bucket,
         COUNT(*) AS count
       FROM matching_results
       GROUP BY bucket
       ORDER BY bucket DESC`,
    )
    .all();

  const funnel = [
    { stage: 'Applied', count: totalApplications },
    { stage: 'Screened', count: (db.prepare('SELECT COUNT(*) AS c FROM matching_results').get() as { c: number }).c },
    { stage: 'Shortlisted', count: shortlistedCandidates },
    { stage: 'Interview', count: (db.prepare("SELECT COUNT(*) AS c FROM applications WHERE status = 'interview'").get() as { c: number }).c },
    { stage: 'Offered', count: (db.prepare("SELECT COUNT(*) AS c FROM applications WHERE status = 'offered'").get() as { c: number }).c },
  ];

  res.json({
    stats: {
      totalJobs,
      openJobs,
      totalApplications,
      resumesProcessed,
      shortlistedCandidates,
      pendingApplications,
      averageMatchingScore,
    },
    charts: {
      applicationsOverTime,
      skillDistribution,
      jobWiseApplications,
      statusDistribution,
      scoreDistribution,
      funnel,
    },
  });
});

app.get('/api/analytics/jobs', requireAuth, requireRole('admin', 'recruiter'), (_req, res) => {
  const rows = db
    .prepare(
      `SELECT j.id, j.title, j.department, j.status, j.vacancies,
              COUNT(DISTINCT a.id) AS applications,
              COUNT(DISTINCT CASE WHEN s.status IN ('shortlisted','advanced') THEN s.id END) AS shortlisted,
              COALESCE(ROUND(AVG(m.overall_score), 1), 0) AS avg_score
       FROM jobs j
       LEFT JOIN applications a ON a.job_id = j.id
       LEFT JOIN shortlists s ON s.job_id = j.id
       LEFT JOIN matching_results m ON m.job_id = j.id
       GROUP BY j.id
       ORDER BY j.created_at DESC`,
    )
    .all();
  res.json({ jobs: rows });
});

app.get('/api/analytics/candidates', requireAuth, requireRole('admin', 'recruiter'), (_req, res) => {
  const topCandidates = db
    .prepare(
      `SELECT c.id, c.full_name, c.years_experience,
              ROUND(AVG(m.overall_score), 1) AS avg_score,
              MAX(m.overall_score) AS best_score
       FROM candidates c
       JOIN matching_results m ON m.candidate_id = c.id
       GROUP BY c.id
       ORDER BY best_score DESC
       LIMIT 10`,
    )
    .all();
  res.json({ candidates: topCandidates });
});

// ---------- EXPORTS ----------
app.get('/api/exports/shortlist.csv', requireAuth, requireRole('admin', 'recruiter'), (req, res) => {
  const jobId = req.query.jobId ? Number(req.query.jobId) : null;
  const rows = (jobId
    ? db
        .prepare(
          `SELECT j.title AS job_title, c.full_name, c.email, c.years_experience,
                  c.education_summary, s.status, s.category, COALESCE(m.overall_score, 0) AS overall_score, s.notes
           FROM shortlists s
           JOIN jobs j ON j.id = s.job_id
           JOIN candidates c ON c.id = s.candidate_id
           LEFT JOIN matching_results m ON m.job_id = s.job_id AND m.candidate_id = s.candidate_id
           WHERE s.job_id = ?
           ORDER BY overall_score DESC`,
        )
        .all(jobId)
    : db
        .prepare(
          `SELECT j.title AS job_title, c.full_name, c.email, c.years_experience,
                  c.education_summary, s.status, s.category, COALESCE(m.overall_score, 0) AS overall_score, s.notes
           FROM shortlists s
           JOIN jobs j ON j.id = s.job_id
           JOIN candidates c ON c.id = s.candidate_id
           LEFT JOIN matching_results m ON m.job_id = s.job_id AND m.candidate_id = s.candidate_id
           ORDER BY j.title ASC, overall_score DESC`,
        )
        .all()) as Array<Record<string, any>>;

  const headers = ['Job Title', 'Candidate', 'Email', 'Experience (yrs)', 'Education', 'Status', 'Category', 'Match Score', 'Notes'];
  const csvLines = [
    headers.map(csvEscape).join(','),
    ...rows.map((r) =>
      [
        r.job_title,
        r.full_name,
        r.email,
        r.years_experience,
        r.education_summary,
        r.status,
        r.category,
        r.overall_score,
        r.notes,
      ]
        .map(csvEscape)
        .join(','),
    ),
  ];

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="meridian_shortlist_report.csv"');
  res.send(csvLines.join('\r\n'));
});

// ---------- ADMIN: USERS, AUDIT LOGS, SETTINGS ----------
app.get('/api/users', requireAuth, requireRole('admin'), (_req, res) => {
  const users = db
    .prepare(
      `SELECT id, email, full_name, role, is_active, last_login_at, created_at
       FROM users ORDER BY created_at DESC`,
    )
    .all();
  res.json({ users });
});

app.post('/api/users', requireAuth, requireRole('admin'), (req, res) => {
  const schema = z.object({
    email: z.string().email(),
    fullName: z.string().min(2).max(120),
    password: z.string().min(8),
    role: z.enum(['admin', 'recruiter', 'candidate']),
    department: z.string().max(120).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid user details.' });
    return;
  }
  const email = parsed.data.email.trim().toLowerCase();
  if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) {
    res.status(409).json({ error: 'Email already registered.' });
    return;
  }
  const ins = db
    .prepare('INSERT INTO users (email, password_hash, full_name, role) VALUES (?, ?, ?, ?)')
    .run(email, hashPassword(parsed.data.password), parsed.data.fullName.trim(), parsed.data.role);
  const newUserId = Number(ins.lastInsertRowid);
  if (parsed.data.role === 'recruiter') {
    db.prepare('INSERT INTO recruiters (user_id, department, title) VALUES (?, ?, ?)').run(
      newUserId,
      parsed.data.department || 'Talent Acquisition',
      'Recruiter',
    );
  } else if (parsed.data.role === 'candidate') {
    db.prepare('INSERT INTO candidates (user_id, full_name, email) VALUES (?, ?, ?)').run(
      newUserId,
      parsed.data.fullName.trim(),
      email,
    );
  }
  logAudit(req.user!.id, 'USER_CREATE', 'user', newUserId, `Admin created ${parsed.data.role} account ${email}.`);
  res.status(201).json({ id: newUserId });
});

app.put('/api/users/:id', requireAuth, requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const schema = z.object({
    role: z.enum(['admin', 'recruiter', 'candidate']).optional(),
    isActive: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid user update.' });
    return;
  }
  const cur = db.prepare('SELECT id, role, is_active FROM users WHERE id = ?').get(id) as
    | { id: number; role: string; is_active: number }
    | undefined;
  if (!cur) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const newRole = parsed.data.role ?? cur.role;
  const newActive = parsed.data.isActive === undefined ? cur.is_active : parsed.data.isActive ? 1 : 0;
  db.prepare("UPDATE users SET role = ?, is_active = ?, updated_at = datetime('now') WHERE id = ?").run(
    newRole,
    newActive,
    id,
  );
  if (newRole === 'recruiter') {
    db.prepare('INSERT OR IGNORE INTO recruiters (user_id, department, title) VALUES (?, ?, ?)').run(
      id,
      'Talent Acquisition',
      'Recruiter',
    );
  }
  logAudit(req.user!.id, 'USER_UPDATE', 'user', id, `Updated role=${newRole}, active=${newActive}.`);
  res.json({ ok: true });
});

app.get('/api/audit-logs', requireAuth, requireRole('admin'), (_req, res) => {
  const logs = db
    .prepare(
      `SELECT l.*, u.full_name AS actor_name, u.email AS actor_email
       FROM audit_logs l
       LEFT JOIN users u ON u.id = l.user_id
       ORDER BY l.created_at DESC
       LIMIT 60`,
    )
    .all();
  res.json({ logs });
});

app.get('/api/notifications', requireAuth, (req, res) => {
  const rows = db
    .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 20')
    .all(req.user!.id);
  res.json({ notifications: rows });
});

app.put('/api/notifications/:id/read', requireAuth, (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(
    Number(req.params.id),
    req.user!.id,
  );
  res.json({ ok: true });
});

app.get('/api/settings', requireAuth, (_req, res) => {
  res.json({
    settings: getPlatformSettings(),
    capabilities: {
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      databaseEngine: 'SQLite (node:sqlite) · Companion MySQL schema in database/schema.sql',
    },
  });
});

app.put('/api/settings', requireAuth, requireRole('admin', 'recruiter'), (req, res) => {
  const schema = z.object({
    defaultWeights: z.object({
      skills: z.number().min(0).max(100),
      experience: z.number().min(0).max(100),
      projects: z.number().min(0).max(100),
      education: z.number().min(0).max(100),
      preferred: z.number().min(0).max(100),
    }),
    thresholdHigh: z.number().min(10).max(100),
    thresholdModerate: z.number().min(5).max(99),
    enableSemanticEmbeddings: z.boolean(),
    blindScreeningMode: z.boolean().optional(),
    requireHumanApproval: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid settings configuration.' });
    return;
  }
  const normalized = normalizeWeights(parsed.data.defaultWeights);
  const next = {
    ...getPlatformSettings(),
    ...parsed.data,
    defaultWeights: normalized,
  };
  db.prepare(
    `INSERT INTO platform_settings (setting_key, setting_value, updated_at)
     VALUES ('matching_config', ?, datetime('now'))
     ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_at = datetime('now')`,
  ).run(JSON.stringify(next));
  logAudit(req.user!.id, 'SETTINGS_UPDATE', 'settings', null, 'Updated global matching weights and thresholds.');
  res.json({ settings: next });
});

// Global error handler for multer / unexpected API errors
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof multer.MulterError) {
    res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? `File exceeds ${MAX_UPLOAD_BYTES / 1024 / 1024} MB limit.` : err.message });
    return;
  }
  console.error(err);
  res.status(500).json({ error: 'An unexpected server error occurred.' });
});

async function startServer() {
  if (process.env.SEED_SAMPLE_DATA !== 'false') {
    await seedDatabaseIfEmpty();
  }

  const isProd = process.env.NODE_ENV === 'production' || fs.existsSync(path.resolve(process.cwd(), 'dist/index.html')) && process.env.FORCE_VITE_DEV !== 'true';
  if (isProd && process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Meridian Hire server listening on http://localhost:${PORT}`);
    startJobSyncScheduler();
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
