import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { z } from 'zod';
import { db, uploadsDir, logAudit, notifyUser } from './db.ts';
import {
  hashPassword,
  verifyPassword,
  requireAuth,
  requireRole,
  revokeTokenById,
  csvEscape,
} from './security.ts';
import type { StructuredResume } from './ai/resumeParser.ts';
import {
  generateJobDescriptionAI,
  generateInterviewQuestionsAI,
  generateResumeSuggestionsAI,
  computeSkillGap,
} from './ai/advancedAi.ts';
import { runMatchingEngine } from './ai/matchingEngine.ts';
import { queueCandidateEmail } from './emailService.ts';

export const extendedRouter = express.Router();

// ---------- ACCOUNT PROFILE, PASSWORD, SESSIONS & LOGIN HISTORY ----------
extendedRouter.put('/auth/profile', requireAuth, (req, res) => {
  const schema = z.object({ fullName: z.string().min(2).max(120) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Full name must be between 2 and 120 characters.' });
    return;
  }
  db.prepare("UPDATE users SET full_name = ?, updated_at = datetime('now') WHERE id = ?").run(
    parsed.data.fullName.trim(),
    req.user!.id,
  );
  if (req.user!.candidateId) {
    db.prepare("UPDATE candidates SET full_name = ?, updated_at = datetime('now') WHERE id = ?").run(
      parsed.data.fullName.trim(),
      req.user!.candidateId,
    );
  }
  logAudit(req.user!.id, 'PROFILE_UPDATE', 'user', req.user!.id, 'Updated account display name.');
  res.json({ ok: true, fullName: parsed.data.fullName.trim() });
});

extendedRouter.post('/auth/change-password', requireAuth, (req, res) => {
  const schema = z.object({
    currentPassword: z.string().optional(),
    newPassword: z.string().min(8, 'New password must be at least 8 characters.'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid password input.' });
    return;
  }
  const row = db
    .prepare('SELECT password_hash, has_password, google_sub FROM users WHERE id = ?')
    .get(req.user!.id) as
    | { password_hash: string; has_password: number; google_sub: string | null }
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (row.has_password === 1) {
    if (!parsed.data.currentPassword || !verifyPassword(parsed.data.currentPassword, row.password_hash)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }
  }
  const nextProvider = row.google_sub ? 'both' : 'local';
  db.prepare(
    "UPDATE users SET password_hash = ?, has_password = 1, auth_provider = ?, updated_at = datetime('now') WHERE id = ?",
  ).run(hashPassword(parsed.data.newPassword), nextProvider, req.user!.id);
  logAudit(
    req.user!.id,
    row.has_password === 1 ? 'PASSWORD_CHANGE' : 'PASSWORD_SET',
    'user',
    req.user!.id,
    row.has_password === 1 ? 'User changed password.' : 'User set an initial password for local login.',
  );
  res.json({ ok: true, hasPassword: true, authProvider: nextProvider });
});

extendedRouter.post('/auth/reset-password', (req, res) => {
  const schema = z.object({
    token: z.string().min(16),
    newPassword: z.string().min(8),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid reset token and password (8+ characters).' });
    return;
  }
  const tokenHash = crypto.createHash('sha256').update(parsed.data.token).digest('hex');
  const now = Math.floor(Date.now() / 1000);
  const record = db
    .prepare(
      'SELECT user_id, expires_at, used FROM password_reset_tokens WHERE token_hash = ?',
    )
    .get(tokenHash) as { user_id: number; expires_at: number; used: number } | undefined;
  if (!record || record.used === 1 || record.expires_at < now) {
    res.status(400).json({ error: 'Reset token is invalid or expired.' });
    return;
  }
  db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(
    hashPassword(parsed.data.newPassword),
    record.user_id,
  );
  db.prepare('UPDATE password_reset_tokens SET used = 1 WHERE token_hash = ?').run(tokenHash);
  logAudit(record.user_id, 'PASSWORD_RESET', 'user', record.user_id, 'Password reset via single-use token.');
  res.json({ ok: true, message: 'Password updated. You may now sign in.' });
});

extendedRouter.get('/auth/sessions', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT jti, user_agent, ip_address, created_at, expires_at, revoked
       FROM user_sessions
       WHERE user_id = ?
       ORDER BY created_at DESC LIMIT 20`,
    )
    .all(req.user!.id) as Array<Record<string, any>>;
  res.json({
    sessions: rows.map((s) => ({ ...s, isCurrent: s.jti === req.user!.jti })),
  });
});

extendedRouter.delete('/auth/sessions/:jti', requireAuth, (req, res) => {
  const jti = String(req.params.jti);
  const row = db
    .prepare('SELECT jti, expires_at FROM user_sessions WHERE jti = ? AND user_id = ?')
    .get(jti, req.user!.id) as { jti: string; expires_at: number } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Session not found.' });
    return;
  }
  db.prepare('UPDATE user_sessions SET revoked = 1 WHERE jti = ?').run(jti);
  revokeTokenById(row.jti, row.expires_at);
  logAudit(req.user!.id, 'SESSION_REVOKE', 'session', null, `Revoked session ${jti.slice(0, 8)}...`);
  res.json({ ok: true });
});

extendedRouter.get('/auth/login-history', requireAuth, (req, res) => {
  const isAdmin = req.user!.role === 'admin' && req.query.scope === 'all';
  const rows = isAdmin
    ? db
        .prepare(
          `SELECT h.*, u.full_name FROM login_history h
           LEFT JOIN users u ON u.id = h.user_id
           ORDER BY h.created_at DESC LIMIT 50`,
        )
        .all()
    : db
        .prepare(
          `SELECT h.*, u.full_name FROM login_history h
           LEFT JOIN users u ON u.id = h.user_id
           WHERE h.user_id = ?
           ORDER BY h.created_at DESC LIMIT 25`,
        )
        .all(req.user!.id);
  res.json({ history: rows });
});

// ---------- AI JOB DESCRIPTION GENERATOR ----------
extendedRouter.post('/jobs/generate-jd', requireAuth, requireRole('admin', 'recruiter'), async (req, res) => {
  const schema = z.object({
    title: z.string().min(2).max(200),
    department: z.string().min(2).max(120).default('Engineering'),
    location: z.string().min(2).max(120).default('Remote'),
    employmentType: z.string().default('Full-time'),
    minExperience: z.number().min(0).max(40).default(2),
    maxExperience: z.number().min(0).max(40).default(6),
    keySkills: z.array(z.string()).default([]),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide at least a job title to generate a description.' });
    return;
  }
  const generated = await generateJobDescriptionAI(parsed.data);
  logAudit(req.user!.id, 'JD_GENERATE', 'job', null, `Generated JD for "${parsed.data.title}" (${generated.method}).`);
  res.json({ generated });
});

// Update job compensation & deadline fields cleanly
extendedRouter.put('/jobs/:jobId/metadata', requireAuth, requireRole('admin', 'recruiter'), (req, res) => {
  const jobId = Number(req.params.jobId);
  const schema = z.object({
    salaryMin: z.number().int().min(0).nullable().optional(),
    salaryMax: z.number().int().min(0).nullable().optional(),
    salaryCurrency: z.string().max(8).optional(),
    applicationDeadline: z.string().max(32).nullable().optional(),
    status: z.enum(['open', 'paused', 'closed', 'draft']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid job metadata update.' });
    return;
  }
  const cur = db.prepare('SELECT * FROM jobs WHERE id = ?').get(jobId) as Record<string, any> | undefined;
  if (!cur) {
    res.status(404).json({ error: 'Job not found.' });
    return;
  }
  db.prepare(
    `UPDATE jobs SET
       salary_min = ?, salary_max = ?, salary_currency = ?, application_deadline = ?, status = ?, updated_at = datetime('now')
     WHERE id = ?`,
  ).run(
    parsed.data.salaryMin !== undefined ? parsed.data.salaryMin : cur.salary_min,
    parsed.data.salaryMax !== undefined ? parsed.data.salaryMax : cur.salary_max,
    parsed.data.salaryCurrency ?? cur.salary_currency ?? 'USD',
    parsed.data.applicationDeadline !== undefined ? parsed.data.applicationDeadline : cur.application_deadline,
    parsed.data.status ?? cur.status,
    jobId,
  );
  res.json({ ok: true });
});

// ---------- RESUME DOWNLOAD, DELETE & AI IMPROVEMENT SUGGESTIONS ----------
extendedRouter.get('/resumes/:resumeId/download', requireAuth, (req, res) => {
  const resumeId = Number(req.params.resumeId);
  const row = db
    .prepare('SELECT id, candidate_id, original_filename, stored_filename, mime_type FROM resumes WHERE id = ?')
    .get(resumeId) as
    | { id: number; candidate_id: number; original_filename: string; stored_filename: string; mime_type: string }
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Resume not found.' });
    return;
  }
  if (req.user!.role === 'candidate' && row.candidate_id !== req.user!.candidateId) {
    res.status(403).json({ error: 'You may only download your own resume.' });
    return;
  }
  const resolved = path.resolve(uploadsDir, path.basename(row.stored_filename));
  if (!resolved.startsWith(uploadsDir + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Stored resume file is no longer available.' });
    return;
  }
  const safeName = row.original_filename.replace(/[^a-zA-Z0-9._-]/g, '_');
  res.setHeader('Content-Type', row.mime_type || 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
  fs.createReadStream(resolved).pipe(res);
});

extendedRouter.delete('/resumes/:resumeId', requireAuth, (req, res) => {
  const resumeId = Number(req.params.resumeId);
  const row = db
    .prepare('SELECT id, candidate_id, original_filename, stored_filename FROM resumes WHERE id = ?')
    .get(resumeId) as
    | { id: number; candidate_id: number; original_filename: string; stored_filename: string }
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Resume not found.' });
    return;
  }
  if (req.user!.role === 'candidate' && row.candidate_id !== req.user!.candidateId) {
    res.status(403).json({ error: 'You may only delete your own resume.' });
    return;
  }
  const resolved = path.resolve(uploadsDir, path.basename(row.stored_filename));
  if (resolved.startsWith(uploadsDir + path.sep) && fs.existsSync(resolved)) {
    try {
      fs.unlinkSync(resolved);
    } catch {
      // proceed with DB removal
    }
  }
  db.prepare('DELETE FROM resumes WHERE id = ?').run(resumeId);
  logAudit(req.user!.id, 'RESUME_DELETE', 'resume', resumeId, `Deleted resume "${row.original_filename}".`);
  res.json({ ok: true });
});

extendedRouter.post('/resumes/:resumeId/suggestions', requireAuth, async (req, res) => {
  const resumeId = Number(req.params.resumeId);
  const jobId = req.body?.jobId ? Number(req.body.jobId) : null;
  const row = db
    .prepare(
      `SELECT r.id, r.candidate_id, e.structured_json
       FROM resumes r
       LEFT JOIN extracted_resume_data e ON e.resume_id = r.id
       WHERE r.id = ?`,
    )
    .get(resumeId) as { id: number; candidate_id: number; structured_json: string | null } | undefined;
  if (!row || !row.structured_json) {
    res.status(404).json({ error: 'Parsed resume data not found.' });
    return;
  }
  if (req.user!.role === 'candidate' && row.candidate_id !== req.user!.candidateId) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  const resume = JSON.parse(row.structured_json) as StructuredResume;
  let targetJobTitle: string | undefined;
  let missingMandatorySkills: string[] | undefined;
  if (jobId) {
    const job = db.prepare('SELECT title FROM jobs WHERE id = ?').get(jobId) as { title: string } | undefined;
    if (job) {
      targetJobTitle = job.title;
      const reqSkills = (
        db.prepare('SELECT skill_name FROM job_skills WHERE job_id = ? AND is_mandatory = 1').all(jobId) as Array<{
          skill_name: string;
        }>
      ).map((s) => s.skill_name);
      missingMandatorySkills = computeSkillGap(resume.skills, reqSkills, []).missingMandatory;
    }
  }
  const result = await generateResumeSuggestionsAI({ resume, targetJobTitle, missingMandatorySkills });
  res.json(result);
});

// ---------- DUPLICATE CANDIDATES, SKILL GAP & MULTI-JOB MATCHING ----------
extendedRouter.get('/candidates-duplicates', requireAuth, requireRole('admin', 'recruiter'), (_req, res) => {
  const duplicateEmails = db
    .prepare(
      `SELECT LOWER(email) AS key_value, 'email' AS match_type, COUNT(*) AS count,
              GROUP_CONCAT(id) AS candidate_ids, GROUP_CONCAT(full_name, ' | ') AS names
       FROM candidates
       GROUP BY LOWER(email)
       HAVING COUNT(*) > 1`,
    )
    .all();

  const duplicateHashes = db
    .prepare(
      `SELECT sha256_hash AS key_value, 'resume_checksum' AS match_type, COUNT(DISTINCT candidate_id) AS count,
              GROUP_CONCAT(DISTINCT candidate_id) AS candidate_ids,
              GROUP_CONCAT(DISTINCT original_filename) AS names
       FROM resumes
       GROUP BY sha256_hash
       HAVING COUNT(*) > 1`,
    )
    .all();

  res.json({ duplicates: [...duplicateEmails, ...duplicateHashes] });
});

extendedRouter.get('/candidates/:candidateId/skill-gap/:jobId', requireAuth, (req, res) => {
  const candidateId = Number(req.params.candidateId);
  const jobId = Number(req.params.jobId);
  if (req.user!.role === 'candidate' && req.user!.candidateId !== candidateId) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  const candSkills = (
    db.prepare('SELECT skill_name FROM candidate_skills WHERE candidate_id = ?').all(candidateId) as Array<{
      skill_name: string;
    }>
  ).map((s) => s.skill_name);
  const jobSkills = db
    .prepare('SELECT skill_name, is_mandatory FROM job_skills WHERE job_id = ?')
    .all(jobId) as Array<{ skill_name: string; is_mandatory: number }>;
  const job = db.prepare('SELECT id, title FROM jobs WHERE id = ?').get(jobId) as
    | { id: number; title: string }
    | undefined;
  if (!job) {
    res.status(404).json({ error: 'Job not found.' });
    return;
  }
  const gap = computeSkillGap(
    candSkills,
    jobSkills.filter((s) => s.is_mandatory === 1).map((s) => s.skill_name),
    jobSkills.filter((s) => s.is_mandatory === 0).map((s) => s.skill_name),
  );
  res.json({ jobTitle: job.title, ...gap });
});

extendedRouter.post('/matching/candidate/:candidateId/match-all', requireAuth, async (req, res) => {
  const candidateId = Number(req.params.candidateId);
  if (req.user!.role === 'candidate' && req.user!.candidateId !== candidateId) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  const candRow = db
    .prepare(
      `SELECT c.id, c.full_name, r.id AS resume_id, e.raw_text, e.structured_json
       FROM candidates c
       JOIN resumes r ON r.candidate_id = c.id
       JOIN extracted_resume_data e ON e.resume_id = r.id
       WHERE c.id = ?
       ORDER BY r.created_at DESC LIMIT 1`,
    )
    .get(candidateId) as
    | { id: number; full_name: string; resume_id: number; raw_text: string; structured_json: string }
    | undefined;
  if (!candRow) {
    res.status(404).json({ error: 'Candidate needs a parsed resume for multi-job matching.' });
    return;
  }
  const structured = JSON.parse(candRow.structured_json) as StructuredResume;
  const openJobs = db.prepare("SELECT * FROM jobs WHERE status = 'open'").all() as Array<Record<string, any>>;

  const jobMatches = [];
  for (const job of openJobs) {
    const jSkills = db
      .prepare('SELECT skill_name, is_mandatory FROM job_skills WHERE job_id = ?')
      .all(job.id) as Array<{ skill_name: string; is_mandatory: number }>;
    const [result] = await runMatchingEngine(
      {
        id: job.id,
        title: job.title,
        description: job.description,
        minExperience: job.min_experience,
        maxExperience: job.max_experience,
        educationRequirement: job.education_requirement || '',
        mandatorySkills: jSkills.filter((s) => s.is_mandatory === 1).map((s) => s.skill_name),
        preferredSkills: jSkills.filter((s) => s.is_mandatory === 0).map((s) => s.skill_name),
        weights: {
          skills: job.weight_skills,
          experience: job.weight_experience,
          projects: job.weight_projects,
          education: job.weight_education,
          preferred: job.weight_preferred,
        },
        thresholdHigh: job.threshold_high ?? 75,
        thresholdModerate: job.threshold_moderate ?? 55,
      },
      [
        {
          candidateId: candRow.id,
          resumeId: candRow.resume_id,
          fullName: candRow.full_name,
          rawText: candRow.raw_text,
          structured,
        },
      ],
      false,
    );
    if (result) {
      jobMatches.push({
        jobId: job.id,
        jobTitle: job.title,
        department: job.department,
        location: job.location,
        overallScore: result.overallScore,
        category: result.category,
        matchingSkills: result.explanation.matchingSkills,
        missingMandatorySkills: result.explanation.missingMandatorySkills,
      });
    }
  }
  jobMatches.sort((a, b) => b.overallScore - a.overallScore);
  res.json({ matches: jobMatches });
});

// ---------- BULK SHORTLISTING & CANDIDATE RECOMMENDATIONS ----------
extendedRouter.post('/shortlist/bulk', requireAuth, requireRole('admin', 'recruiter'), async (req, res) => {
  const schema = z.object({
    jobId: z.number().int().positive(),
    candidateIds: z.array(z.number().int().positive()).min(1).max(100),
    status: z.enum(['shortlisted', 'on_hold', 'rejected', 'advanced']).default('shortlisted'),
    notes: z.string().max(1000).optional(),
    notifyCandidate: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a job and at least one candidate ID.' });
    return;
  }
  const { jobId, candidateIds, status, notes, notifyCandidate } = parsed.data;
  const appStatus =
    status === 'rejected' ? 'rejected' : status === 'on_hold' ? 'on_hold' : status === 'advanced' ? 'interview' : 'shortlisted';
  const job = db
    .prepare("SELECT j.title, COALESCE(r.company_name, 'Meridian Hire') AS company_name FROM jobs j LEFT JOIN recruiters r ON r.id = j.recruiter_id WHERE j.id = ?")
    .get(jobId) as { title: string; company_name: string } | undefined;

  const emailSummary = { queued: 0, skippedDuplicate: 0, failed: 0 };

  for (const candId of candidateIds) {
    const appRow = db
      .prepare('SELECT id FROM applications WHERE job_id = ? AND candidate_id = ?')
      .get(jobId, candId) as { id: number } | undefined;
    const matchRow = db
      .prepare('SELECT category FROM matching_results WHERE job_id = ? AND candidate_id = ?')
      .get(jobId, candId) as { category: string } | undefined;

    db.prepare(
      `INSERT INTO shortlists (job_id, candidate_id, application_id, added_by_user_id, category, status, notes, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(job_id, candidate_id) DO UPDATE SET
         application_id = COALESCE(excluded.application_id, shortlists.application_id),
         status = excluded.status,
         notes = COALESCE(NULLIF(excluded.notes, ''), shortlists.notes),
         updated_at = datetime('now')`,
    ).run(
      jobId,
      candId,
      appRow?.id ?? null,
      req.user!.id,
      matchRow?.category || 'moderately_relevant',
      status,
      notes || `Bulk updated to ${status}.`,
    );
    if (appRow) {
      db.prepare("UPDATE applications SET status = ?, updated_at = datetime('now') WHERE id = ?").run(appStatus, appRow.id);
    }

    if (status === 'shortlisted') {
      const em = await queueCandidateEmail({
        eventType: 'candidate_shortlisted',
        jobId,
        candidateId: candId,
        applicationId: appRow?.id ?? null,
        triggeredByUserId: req.user!.id,
        idempotencyKey: `shortlist:${jobId}:${candId}:shortlisted`,
        inAppTitle: `Congratulations! Shortlisted for ${job?.title || 'role'}`,
        inAppMessage: `Your application for ${job?.title || 'the position'} at ${job?.company_name || 'Meridian Hire'} has been shortlisted.`,
      });
      if (em.skippedDuplicate) emailSummary.skippedDuplicate++;
      else if (em.status === 'failed') emailSummary.failed++;
      else if (em.notificationId) emailSummary.queued++;
    } else if (status === 'rejected' && notifyCandidate) {
      const em = await queueCandidateEmail({
        eventType: 'candidate_rejected',
        jobId,
        candidateId: candId,
        applicationId: appRow?.id ?? null,
        triggeredByUserId: req.user!.id,
        idempotencyKey: `shortlist:${jobId}:${candId}:rejected`,
      });
      if (em.skippedDuplicate) emailSummary.skippedDuplicate++;
      else if (em.status === 'failed') emailSummary.failed++;
      else if (em.notificationId) emailSummary.queued++;
    } else {
      const cand = db.prepare('SELECT user_id FROM candidates WHERE id = ?').get(candId) as { user_id: number | null } | undefined;
      if (cand?.user_id && job) {
        notifyUser(cand.user_id, 'Application update', `Your application for ${job.title} was updated to ${appStatus.replace('_', ' ')}.`);
      }
    }
  }
  logAudit(req.user!.id, 'SHORTLIST_BULK', 'shortlist', jobId, `Bulk updated ${candidateIds.length} candidates to ${status}.`);
  res.json({ ok: true, count: candidateIds.length, emailSummary });
});

extendedRouter.get('/matching/recommendations/:jobId', requireAuth, requireRole('admin', 'recruiter'), (req, res) => {
  const jobId = Number(req.params.jobId);
  const job = db.prepare('SELECT threshold_high FROM jobs WHERE id = ?').get(jobId) as
    | { threshold_high: number }
    | undefined;
  const minScore = req.query.minScore ? Number(req.query.minScore) : job?.threshold_high ?? 75;
  const rows = db
    .prepare(
      `SELECT m.candidate_id, c.full_name, c.years_experience, m.overall_score, m.category, m.explanation_json
       FROM matching_results m
       JOIN candidates c ON c.id = m.candidate_id
       LEFT JOIN shortlists s ON s.job_id = m.job_id AND s.candidate_id = m.candidate_id
       WHERE m.job_id = ? AND m.overall_score >= ? AND s.id IS NULL
       ORDER BY m.overall_score DESC`,
    )
    .all(jobId, minScore) as Array<Record<string, any>>;

  res.json({
    minScore,
    recommendations: rows.map((r) => ({
      ...r,
      explanation: JSON.parse(r.explanation_json),
      explanation_json: undefined,
    })),
  });
});

// ---------- INTERVIEW QUESTIONS GENERATOR & FEEDBACK ----------
extendedRouter.post('/interviews/generate-questions', requireAuth, requireRole('admin', 'recruiter'), async (req, res) => {
  const schema = z.object({
    jobId: z.number().int().positive(),
    candidateId: z.number().int().positive(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Select both a job and a candidate.' });
    return;
  }
  const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(parsed.data.jobId) as Record<string, any> | undefined;
  const cand = db
    .prepare(
      `SELECT c.full_name, e.structured_json
       FROM candidates c
       JOIN resumes r ON r.candidate_id = c.id
       JOIN extracted_resume_data e ON e.resume_id = r.id
       WHERE c.id = ? ORDER BY r.created_at DESC LIMIT 1`,
    )
    .get(parsed.data.candidateId) as { full_name: string; structured_json: string } | undefined;
  if (!job || !cand) {
    res.status(404).json({ error: 'Job or candidate parsed resume not found.' });
    return;
  }
  const mandatorySkills = (
    db.prepare('SELECT skill_name FROM job_skills WHERE job_id = ? AND is_mandatory = 1').all(job.id) as Array<{
      skill_name: string;
    }>
  ).map((s) => s.skill_name);
  const resume = JSON.parse(cand.structured_json) as StructuredResume;
  const missingSkills = computeSkillGap(resume.skills, mandatorySkills, []).missingMandatory;

  const result = await generateInterviewQuestionsAI({
    candidateName: cand.full_name,
    jobTitle: job.title,
    jobDescription: job.description,
    mandatorySkills,
    missingSkills,
    resume,
  });
  res.json(result);
});

extendedRouter.post('/interviews/:id/feedback', requireAuth, requireRole('admin', 'recruiter'), async (req, res) => {
  const id = Number(req.params.id);
  const schema = z.object({
    rating: z.number().int().min(1).max(5),
    comment: z.string().min(3).max(2000),
    finalStatus: z.enum(['interview', 'offered', 'rejected', 'on_hold']).optional(),
    notifyCandidate: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a rating (1–5) and feedback comment.' });
    return;
  }
  const interview = db
    .prepare('SELECT application_id, candidate_id, job_id FROM interviews WHERE id = ?')
    .get(id) as { application_id: number; candidate_id: number; job_id: number } | undefined;
  if (!interview) {
    res.status(404).json({ error: 'Interview not found.' });
    return;
  }
  db.prepare(
    'INSERT INTO recruiter_feedback (application_id, author_user_id, rating, comment) VALUES (?, ?, ?, ?)',
  ).run(interview.application_id, req.user!.id, parsed.data.rating, parsed.data.comment);
  if (parsed.data.finalStatus) {
    db.prepare("UPDATE applications SET status = ?, updated_at = datetime('now') WHERE id = ?").run(
      parsed.data.finalStatus,
      interview.application_id,
    );
    const job = db.prepare('SELECT title FROM jobs WHERE id = ?').get(interview.job_id) as { title: string } | undefined;
    if (parsed.data.finalStatus === 'offered') {
      await queueCandidateEmail({
        eventType: 'final_selection',
        jobId: interview.job_id,
        candidateId: interview.candidate_id,
        applicationId: interview.application_id,
        interviewId: id,
        triggeredByUserId: req.user!.id,
        idempotencyKey: `final_selection:${interview.job_id}:${interview.candidate_id}`,
        inAppTitle: 'Interview outcome update',
        inAppMessage: `Congratulations! Your application status for ${job?.title || 'the role'} is now offered.`,
      });
    } else if (parsed.data.finalStatus === 'rejected' && parsed.data.notifyCandidate) {
      await queueCandidateEmail({
        eventType: 'candidate_rejected',
        jobId: interview.job_id,
        candidateId: interview.candidate_id,
        applicationId: interview.application_id,
        interviewId: id,
        triggeredByUserId: req.user!.id,
        idempotencyKey: `interview_rejected:${interview.job_id}:${interview.candidate_id}`,
        inAppTitle: 'Interview outcome update',
        inAppMessage: `Your application status for ${job?.title || 'the role'} is now rejected.`,
      });
    } else {
      const cand = db.prepare('SELECT user_id FROM candidates WHERE id = ?').get(interview.candidate_id) as
        | { user_id: number | null }
        | undefined;
      if (cand?.user_id && job) {
        notifyUser(
          cand.user_id,
          'Interview outcome update',
          `Your application status for ${job.title} is now ${parsed.data.finalStatus.replace('_', ' ')}.`,
        );
      }
    }
  }
  res.status(201).json({ ok: true });
});

// ---------- EXTENDED ANALYTICS & CSV EXPORTS ----------
extendedRouter.get('/analytics/extended', requireAuth, requireRole('admin', 'recruiter'), (_req, res) => {
  const totalCandidates = (db.prepare('SELECT COUNT(*) AS c FROM candidates').get() as { c: number }).c;
  const totalResumes = (db.prepare('SELECT COUNT(*) AS c FROM resumes').get() as { c: number }).c;
  const parsedResumes = (
    db.prepare("SELECT COUNT(*) AS c FROM resumes WHERE parse_status IN ('parsed', 'partial')").get() as { c: number }
  ).c;
  const totalApplications = (db.prepare('SELECT COUNT(*) AS c FROM applications').get() as { c: number }).c;
  const shortlistedCount = (
    db.prepare("SELECT COUNT(*) AS c FROM shortlists WHERE status IN ('shortlisted', 'advanced')").get() as { c: number }
  ).c;
  const conversionRate =
    totalApplications > 0 ? Math.round((shortlistedCount / totalApplications) * 1000) / 10 : 0;

  const mostRequestedSkills = db
    .prepare(
      `SELECT skill_name AS skill, COUNT(*) AS count
       FROM job_skills
       GROUP BY canonical_name
       ORDER BY count DESC
       LIMIT 10`,
    )
    .all();

  const interviewStats = db
    .prepare(
      `SELECT status, COUNT(*) AS count
       FROM interviews
       GROUP BY status`,
    )
    .all();

  const recentActivity = db
    .prepare(
      `SELECT l.id, l.action, l.entity_type, l.details, l.created_at, u.full_name AS actor_name
       FROM audit_logs l
       LEFT JOIN users u ON u.id = l.user_id
       ORDER BY l.created_at DESC
       LIMIT 12`,
    )
    .all();

  res.json({
    totalCandidates,
    totalResumes,
    parsedResumes,
    conversionRate,
    mostRequestedSkills,
    interviewStats,
    recentActivity,
  });
});

extendedRouter.get('/exports/jobs.csv', requireAuth, requireRole('admin', 'recruiter'), (_req, res) => {
  const rows = db
    .prepare(
      `SELECT j.title, j.department, j.location, j.employment_type, j.status, j.vacancies,
              j.min_experience, j.max_experience,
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
    .all() as Array<Record<string, any>>;
  const headers = ['Job Title', 'Department', 'Location', 'Type', 'Status', 'Vacancies', 'Min Exp', 'Max Exp', 'Applicants', 'Shortlisted', 'Avg Score'];
  const csv = [
    headers.map(csvEscape).join(','),
    ...rows.map((r) =>
      [
        r.title, r.department, r.location, r.employment_type, r.status,
        r.vacancies, r.min_experience, r.max_experience, r.applications, r.shortlisted, r.avg_score,
      ].map(csvEscape).join(','),
    ),
  ].join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="meridian_jobs_report.csv"');
  res.send(csv);
});

// ---------- NOTIFICATIONS: MARK ALL READ ----------
extendedRouter.put('/notifications/read-all', requireAuth, (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.id);
  res.json({ ok: true });
});
