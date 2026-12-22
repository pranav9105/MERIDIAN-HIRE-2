import express from 'express';
import { z } from 'zod';
import { db, logAudit } from './db.ts';
import { requireAuth, requireRole } from './security.ts';
import { normalizeSkill, extractSkillsFromText } from './ai/skillTaxonomy.ts';
import type { StructuredResume } from './ai/resumeParser.ts';
import {
  SOURCE_LABELS,
  assertSafeFeedUrl,
  computeJobDedupeHash,
  syncJobSourceById,
} from './careerSync.ts';
import { tailorResumeAI, generateCareerRoadmapAI } from './ai/careerAi.ts';

export const careerRouter = express.Router();

interface UnifiedJob {
  id: string;
  numericId: number;
  origin: 'direct' | 'external';
  sourceKey: string;
  sourceLabel: string;
  sourceUrl: string | null;
  companyName: string;
  title: string;
  department: string | null;
  location: string;
  employmentType: string;
  isInternship: boolean;
  isFresher: boolean;
  minExperience: number;
  maxExperience: number | null;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string;
  stipendMin: number | null;
  stipendMax: number | null;
  durationMonths: number | null;
  description: string;
  skills: string[];
  preferredSkills: string[];
  postedAt: string;
  syncedAt: string | null;
  dedupeHash: string;
}

function loadUnifiedJobs(): { jobs: UnifiedJob[]; duplicatesSkipped: number } {
  const directRows = db
    .prepare(
      `SELECT j.*, COALESCE(r.company_name, 'Meridian Technologies') AS company_name
       FROM jobs j
       LEFT JOIN recruiters r ON r.id = j.recruiter_id
       WHERE j.status = 'open'
       ORDER BY j.created_at DESC`,
    )
    .all() as Array<Record<string, any>>;

  const reqRows = db
    .prepare("SELECT job_id, category, requirement_text FROM job_requirements WHERE category IN ('mandatory', 'preferred')")
    .all() as Array<{ job_id: number; category: string; requirement_text: string }>;

  const reqMap = new Map<number, { mandatory: string[]; preferred: string[] }>();
  for (const r of reqRows) {
    const entry = reqMap.get(r.job_id) || { mandatory: [], preferred: [] };
    if (r.category === 'mandatory') entry.mandatory.push(r.requirement_text);
    else entry.preferred.push(r.requirement_text);
    reqMap.set(r.job_id, entry);
  }

  const seenHashes = new Set<string>();
  const unified: UnifiedJob[] = [];
  let duplicatesSkipped = 0;

  for (const d of directRows) {
    const hash = computeJobDedupeHash(d.company_name, d.title, d.location);
    if (seenHashes.has(hash)) {
      duplicatesSkipped += 1;
      continue;
    }
    seenHashes.add(hash);
    const reqs = reqMap.get(d.id) || { mandatory: [], preferred: [] };
    const inferredSkills =
      reqs.mandatory.length > 0
        ? reqs.mandatory
        : extractSkillsFromText(`${d.title} ${d.description || ''}`).map((s) => s.display);
    const isInternship = d.employment_type === 'Internship' || /\bintern(ship)?\b/i.test(String(d.title || ''));
    const isFresher = isInternship || Number(d.min_experience || 0) <= 1;
    unified.push({
      id: `direct-${d.id}`,
      numericId: Number(d.id),
      origin: 'direct',
      sourceKey: 'direct',
      sourceLabel: SOURCE_LABELS.direct,
      sourceUrl: null,
      companyName: d.company_name,
      title: d.title,
      department: d.department || null,
      location: d.location,
      employmentType: d.employment_type,
      isInternship,
      isFresher,
      minExperience: Number(d.min_experience || 0),
      maxExperience: d.max_experience !== null && d.max_experience !== undefined ? Number(d.max_experience) : null,
      salaryMin: d.salary_min ?? null,
      salaryMax: d.salary_max ?? null,
      salaryCurrency: d.salary_currency || 'USD',
      stipendMin: isInternship ? d.salary_min ?? null : null,
      stipendMax: isInternship ? d.salary_max ?? null : null,
      durationMonths: null,
      description: d.description || '',
      skills: inferredSkills,
      preferredSkills: reqs.preferred,
      postedAt: d.created_at,
      syncedAt: null,
      dedupeHash: hash,
    });
  }

  const extRows = db
    .prepare('SELECT * FROM external_jobs WHERE is_active = 1 ORDER BY COALESCE(posted_at, synced_at) DESC')
    .all() as Array<Record<string, any>>;

  for (const e of extRows) {
    if (seenHashes.has(e.dedupe_hash)) {
      duplicatesSkipped += 1;
      continue;
    }
    seenHashes.add(e.dedupe_hash);
    let skills: string[] = [];
    try {
      skills = JSON.parse(e.skills_json || '[]');
    } catch {
      skills = [];
    }
    unified.push({
      id: `ext-${e.id}`,
      numericId: Number(e.id),
      origin: 'external',
      sourceKey: e.source_key,
      sourceLabel: e.source_label,
      sourceUrl: e.source_url,
      companyName: e.company_name,
      title: e.title,
      department: e.department || null,
      location: e.location,
      employmentType: e.employment_type,
      isInternship: Boolean(e.is_internship),
      isFresher: Boolean(e.is_fresher),
      minExperience: Number(e.min_experience || 0),
      maxExperience: e.max_experience !== null && e.max_experience !== undefined ? Number(e.max_experience) : null,
      salaryMin: e.salary_min ?? null,
      salaryMax: e.salary_max ?? null,
      salaryCurrency: e.salary_currency || 'USD',
      stipendMin: e.stipend_min ?? null,
      stipendMax: e.stipend_max ?? null,
      durationMonths: e.duration_months ?? null,
      description: e.description || '',
      skills,
      preferredSkills: [],
      postedAt: e.posted_at || e.synced_at,
      syncedAt: e.synced_at,
      dedupeHash: e.dedupe_hash,
    });
  }

  return { jobs: unified, duplicatesSkipped };
}

function getLatestCandidateResume(userId: number, candidateId?: number | null): {
  resumeId: number;
  structured: StructuredResume;
  rawText: string;
} | null {
  const row = candidateId
    ? (db
        .prepare(
          `SELECT r.id AS resume_id, e.raw_text, e.structured_json
           FROM resumes r
           JOIN extracted_resume_data e ON e.resume_id = r.id
           WHERE r.candidate_id = ?
           ORDER BY r.created_at DESC LIMIT 1`,
        )
        .get(candidateId) as { resume_id: number; raw_text: string; structured_json: string } | undefined)
    : (db
        .prepare(
          `SELECT r.id AS resume_id, e.raw_text, e.structured_json
           FROM resumes r
           JOIN extracted_resume_data e ON e.resume_id = r.id
           WHERE r.uploaded_by_user_id = ?
           ORDER BY r.created_at DESC LIMIT 1`,
        )
        .get(userId) as { resume_id: number; raw_text: string; structured_json: string } | undefined);

  if (!row) return null;
  try {
    return {
      resumeId: row.resume_id,
      rawText: row.raw_text || '',
      structured: JSON.parse(row.structured_json) as StructuredResume,
    };
  } catch {
    return null;
  }
}

function computeCompatibility(resume: StructuredResume, job: UnifiedJob) {
  const candSet = new Set(resume.skills.map((s) => normalizeSkill(s).canonical));
  const targetSkills = job.skills.length > 0 ? job.skills : extractSkillsFromText(`${job.title} ${job.description}`).map((s) => s.display);

  const matchingSkills = targetSkills.filter((s) => candSet.has(normalizeSkill(s).canonical));
  const missingSkills = targetSkills.filter((s) => !candSet.has(normalizeSkill(s).canonical));
  const preferredMatched = job.preferredSkills.filter((s) => candSet.has(normalizeSkill(s).canonical));

  const skillScore = targetSkills.length > 0 ? (matchingSkills.length / targetSkills.length) * 100 : 50;
  const expYears = Number(resume.experienceYears || 0);
  let expScore = 100;
  if (expYears < job.minExperience) {
    const gap = job.minExperience - expYears;
    expScore = Math.max(20, 100 - gap * 22);
  }
  const projectBonus = resume.projects.length >= 2 ? 90 : resume.projects.length === 1 ? 70 : 45;
  const eduBonus = resume.education.length > 0 ? 85 : 60;
  const overall = Math.round(skillScore * 0.55 + expScore * 0.25 + projectBonus * 0.1 + eduBonus * 0.1);

  return {
    compatibilityScore: Math.max(0, Math.min(100, overall)),
    skillsScore: Math.round(skillScore),
    experienceScore: Math.round(expScore),
    matchingSkills,
    missingSkills,
    preferredMatched,
  };
}

function isSafeExternalUrl(url?: string | null): boolean {
  if (!url) return true;
  return /^https?:\/\//i.test(url.trim());
}

// ---------- 1. UNIFIED JOB DISCOVERY & AUTHORIZED SOURCES ----------
careerRouter.get('/jobs', requireAuth, (req, res) => {
  const { jobs: allJobs, duplicatesSkipped } = loadUnifiedJobs();
  const q = String(req.query.q || '').trim().toLowerCase();
  const source = String(req.query.source || 'all').trim().toLowerCase();
  const location = String(req.query.location || '').trim().toLowerCase();
  const skillFilter = String(req.query.skills || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const empType = String(req.query.employmentType || 'all').trim().toLowerCase();
  const minSalary = req.query.minSalary ? Number(req.query.minSalary) : null;
  const maxExp = req.query.maxExp !== undefined && req.query.maxExp !== '' ? Number(req.query.maxExp) : null;
  const isInternshipOnly = String(req.query.isInternship || '') === 'true';
  const fresherOnly = String(req.query.isFresher || '') === 'true';
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.max(1, Math.min(50, Number(req.query.limit || 20)));

  const filtered = allJobs.filter((j) => {
    if (source !== 'all' && j.sourceKey.toLowerCase() !== source) return false;
    if (isInternshipOnly && !j.isInternship) return false;
    if (fresherOnly && !j.isFresher) return false;
    if (empType !== 'all' && j.employmentType.toLowerCase() !== empType) return false;
    if (location && !j.location.toLowerCase().includes(location)) return false;
    if (minSalary !== null && Number.isFinite(minSalary) && (j.salaryMax ?? j.salaryMin ?? 0) < minSalary) {
      return false;
    }
    if (maxExp !== null && Number.isFinite(maxExp) && j.minExperience > maxExp) return false;
    if (skillFilter.length > 0) {
      const hay = `${j.title} ${j.description} ${j.skills.join(' ')}`.toLowerCase();
      if (!skillFilter.some((sk) => hay.includes(sk))) return false;
    }
    if (q) {
      const hay = `${j.title} ${j.companyName} ${j.location} ${j.description} ${j.skills.join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const sourceBreakdown: Record<string, number> = {};
  for (const j of allJobs) {
    sourceBreakdown[j.sourceKey] = (sourceBreakdown[j.sourceKey] || 0) + 1;
  }

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const paged = filtered.slice((page - 1) * limit, page * limit);

  res.json({
    jobs: paged,
    pagination: { page, limit, total, totalPages },
    duplicatesSkipped,
    sourceBreakdown,
  });
});

careerRouter.get('/sources', requireAuth, requireRole('admin', 'recruiter'), (_req, res) => {
  const sources = db
    .prepare('SELECT * FROM job_sources ORDER BY created_at DESC')
    .all();
  res.json({ sources });
});

careerRouter.post('/sources', requireAuth, requireRole('admin', 'recruiter'), async (req, res) => {
  const schema = z.object({
    name: z.string().min(2).max(160),
    sourceKey: z.enum(['linkedin', 'naukri', 'internshala', 'greenhouse', 'lever', 'company_career', 'custom_json']),
    connectorType: z.enum(['greenhouse_api', 'lever_api', 'json_feed', 'rss_feed', 'partner_oauth_pending']),
    feedUrl: z.string().max(1000).optional().nullable(),
    boardToken: z.string().max(200).optional().nullable(),
    syncIntervalMinutes: z.number().int().min(30).max(10080).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid job source configuration.' });
    return;
  }
  const d = parsed.data;
  if ((d.connectorType === 'json_feed' || d.connectorType === 'rss_feed') && d.feedUrl) {
    try {
      await assertSafeFeedUrl(d.feedUrl);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unsafe feed URL.' });
      return;
    }
  }
  if ((d.connectorType === 'greenhouse_api' || d.connectorType === 'lever_api') && !d.boardToken?.trim()) {
    res.status(400).json({ error: 'Board token / company slug is required for this ATS connector.' });
    return;
  }

  const ins = db
    .prepare(
      `INSERT INTO job_sources (
         name, source_key, connector_type, feed_url, board_token,
         sync_interval_minutes, last_sync_status, created_by_user_id
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      d.name.trim(),
      d.sourceKey,
      d.connectorType,
      d.feedUrl?.trim() || null,
      d.boardToken?.trim() || null,
      d.syncIntervalMinutes ?? 360,
      d.connectorType === 'partner_oauth_pending' ? 'requires_credentials' : 'never',
      req.user!.id,
    );
  const id = Number(ins.lastInsertRowid);
  logAudit(req.user!.id, 'JOB_SOURCE_CREATED', 'job_source', id, `Added authorized source "${d.name}" (${d.connectorType}).`);
  res.status(201).json({ ok: true, id });
});

careerRouter.post('/sources/:id/sync', requireAuth, requireRole('admin', 'recruiter'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid source ID.' });
    return;
  }
  try {
    const result = await syncJobSourceById(id);
    logAudit(
      req.user!.id,
      'JOB_SOURCE_SYNC',
      'job_source',
      id,
      result.ok
        ? `Synced ${result.fetchedCount} fetched, ${result.insertedCount} new, ${result.duplicateCount} duplicates skipped.`
        : `Sync failed: ${result.error}`,
    );
    res.status(result.ok ? 200 : 502).json(result);
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Unable to sync job source.' });
  }
});

careerRouter.delete('/sources/:id', requireAuth, requireRole('admin', 'recruiter'), (req, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM job_sources WHERE id = ?').run(id);
  res.json({ ok: true });
});

careerRouter.get('/sync-logs', requireAuth, requireRole('admin', 'recruiter'), (_req, res) => {
  const logs = db
    .prepare(
      `SELECT l.*, s.name AS source_name, s.source_key
       FROM job_sync_logs l
       JOIN job_sources s ON s.id = l.source_id
       ORDER BY l.synced_at DESC
       LIMIT 100`,
    )
    .all();
  res.json({ logs });
});

// ---------- 2. AI JOB RECOMMENDATIONS ----------
careerRouter.get('/recommendations', requireAuth, (req, res) => {
  const resumeInfo = getLatestCandidateResume(req.user!.id, req.user!.candidateId);
  if (!resumeInfo) {
    res.json({
      hasResume: false,
      recommendations: [],
      message: 'Upload a resume first to receive personalized, explainable job recommendations.',
    });
    return;
  }

  const minScore = Number(req.query.minScore || 0);
  const { jobs } = loadUnifiedJobs();
  const recommendations = jobs
    .map((job) => {
      const comp = computeCompatibility(resumeInfo.structured, job);
      return {
        ...job,
        ...comp,
      };
    })
    .filter((r) => r.compatibilityScore >= minScore)
    .sort((a, b) => b.compatibilityScore - a.compatibilityScore)
    .slice(0, 40);

  res.json({
    hasResume: true,
    resumeSkillsCount: resumeInfo.structured.skills.length,
    candidateExperienceYears: resumeInfo.structured.experienceYears,
    recommendations,
  });
});

// ---------- 3. UNIFIED APPLICATION TRACKER ----------
careerRouter.get('/applications', requireAuth, (req, res) => {
  const directApps =
    req.user!.candidateId
      ? (db
          .prepare(
            `SELECT a.id, a.job_id, a.status, a.applied_at, a.updated_at,
                    j.title AS job_title, j.location, j.employment_type, j.salary_min, j.salary_max, j.salary_currency,
                    COALESCE(r.company_name, 'Meridian Technologies') AS company_name,
                    (SELECT i.scheduled_at FROM interviews i WHERE i.application_id = a.id ORDER BY i.scheduled_at DESC LIMIT 1) AS interview_date
             FROM applications a
             JOIN jobs j ON j.id = a.job_id
             LEFT JOIN recruiters r ON r.id = j.recruiter_id
             WHERE a.candidate_id = ?
             ORDER BY a.applied_at DESC`,
          )
          .all(req.user!.candidateId) as Array<Record<string, any>>)
      : [];

  const extApps = db
    .prepare(
      `SELECT * FROM external_applications
       WHERE user_id = ?
       ORDER BY applied_date DESC, created_at DESC`,
    )
    .all(req.user!.id) as Array<Record<string, any>>;

  const stageMap: Record<string, string> = {
    pending: 'applied',
    reviewing: 'applied',
    shortlisted: 'assessment',
    interview: 'interview',
    offered: 'offer',
    on_hold: 'applied',
    rejected: 'rejected',
  };

  const unified = [
    ...directApps.map((d) => ({
      id: `direct-${d.id}`,
      numericId: Number(d.id),
      isDirect: true,
      sourceKey: 'direct',
      sourceLabel: SOURCE_LABELS.direct,
      companyName: d.company_name,
      jobTitle: d.job_title,
      jobUrl: null,
      location: d.location,
      employmentType: d.employment_type,
      compensation:
        d.salary_min && d.salary_max
          ? `${d.salary_currency || 'USD'} ${d.salary_min}–${d.salary_max}`
          : d.salary_min
            ? `${d.salary_currency || 'USD'} ${d.salary_min}`
            : null,
      appliedDate: String(d.applied_at).slice(0, 10),
      stage: stageMap[d.status] || 'applied',
      rawStatus: d.status,
      interviewDate: d.interview_date || null,
      nextStep: null,
      notes: null,
    })),
    ...extApps.map((e) => ({
      id: `ext-${e.id}`,
      numericId: Number(e.id),
      isDirect: false,
      sourceKey: e.source_key,
      sourceLabel: SOURCE_LABELS[e.source_key] || e.source_key,
      companyName: e.company_name,
      jobTitle: e.job_title,
      jobUrl: e.job_url || null,
      location: e.location || null,
      employmentType: e.employment_type,
      compensation: e.compensation || null,
      appliedDate: String(e.applied_date).slice(0, 10),
      stage: e.stage,
      rawStatus: e.stage,
      interviewDate: e.interview_date || null,
      nextStep: e.next_step || null,
      notes: e.notes || null,
    })),
  ].sort((a, b) => (b.appliedDate > a.appliedDate ? 1 : -1));

  res.json({ applications: unified });
});

careerRouter.post('/applications', requireAuth, (req, res) => {
  const schema = z.object({
    sourceKey: z.enum(['direct', 'linkedin', 'naukri', 'internshala', 'greenhouse', 'lever', 'company_career', 'other']),
    externalJobId: z.number().int().positive().optional().nullable(),
    companyName: z.string().min(1).max(200),
    jobTitle: z.string().min(1).max(200),
    jobUrl: z.string().max(1000).optional().nullable(),
    location: z.string().max(200).optional().nullable(),
    employmentType: z.string().max(64).optional(),
    compensation: z.string().max(120).optional().nullable(),
    appliedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    stage: z.enum(['saved', 'applied', 'assessment', 'interview', 'offer', 'rejected', 'withdrawn']).optional(),
    interviewDate: z.string().max(60).optional().nullable(),
    nextStep: z.string().max(255).optional().nullable(),
    notes: z.string().max(2000).optional().nullable(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid application entry details.' });
    return;
  }
  const d = parsed.data;
  if (!isSafeExternalUrl(d.jobUrl)) {
    res.status(400).json({ error: 'Job URL must start with http:// or https://.' });
    return;
  }
  const ins = db
    .prepare(
      `INSERT INTO external_applications (
         user_id, candidate_id, external_job_id, source_key, company_name, job_title, job_url,
         location, employment_type, compensation, applied_date, stage, interview_date, next_step, notes
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      req.user!.id,
      req.user!.candidateId ?? null,
      d.externalJobId ?? null,
      d.sourceKey,
      d.companyName.trim(),
      d.jobTitle.trim(),
      d.jobUrl?.trim() || null,
      d.location?.trim() || null,
      d.employmentType?.trim() || 'Full-time',
      d.compensation?.trim() || null,
      d.appliedDate,
      d.stage ?? 'applied',
      d.interviewDate?.trim() || null,
      d.nextStep?.trim() || null,
      d.notes?.trim() || null,
    );
  res.status(201).json({ ok: true, id: Number(ins.lastInsertRowid) });
});

careerRouter.put('/applications/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const existing = db
    .prepare('SELECT id FROM external_applications WHERE id = ? AND user_id = ?')
    .get(id, req.user!.id);
  if (!existing) {
    res.status(404).json({ error: 'Tracked application not found.' });
    return;
  }
  const schema = z.object({
    stage: z.enum(['saved', 'applied', 'assessment', 'interview', 'offer', 'rejected', 'withdrawn']).optional(),
    interviewDate: z.string().max(60).optional().nullable(),
    nextStep: z.string().max(255).optional().nullable(),
    notes: z.string().max(2000).optional().nullable(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid update payload.' });
    return;
  }
  const d = parsed.data;
  const cur = db.prepare('SELECT * FROM external_applications WHERE id = ?').get(id) as Record<string, any>;
  db.prepare(
    `UPDATE external_applications
     SET stage = ?, interview_date = ?, next_step = ?, notes = ?, updated_at = datetime('now')
     WHERE id = ?`,
  ).run(
    d.stage ?? cur.stage,
    d.interviewDate !== undefined ? d.interviewDate || null : cur.interview_date,
    d.nextStep !== undefined ? d.nextStep || null : cur.next_step,
    d.notes !== undefined ? d.notes || null : cur.notes,
    id,
  );
  res.json({ ok: true });
});

careerRouter.delete('/applications/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM external_applications WHERE id = ? AND user_id = ?').run(id, req.user!.id);
  res.json({ ok: true });
});

careerRouter.get('/applications/analytics', requireAuth, (req, res) => {
  const directApps = req.user!.candidateId
    ? (db
        .prepare(
          `SELECT a.status, a.applied_at, j.employment_type
           FROM applications a JOIN jobs j ON j.id = a.job_id
           WHERE a.candidate_id = ?`,
        )
        .all(req.user!.candidateId) as Array<{ status: string; applied_at: string; employment_type: string }>)
    : [];
  const extApps = db
    .prepare('SELECT source_key, stage, applied_date, employment_type FROM external_applications WHERE user_id = ?')
    .all(req.user!.id) as Array<{ source_key: string; stage: string; applied_date: string; employment_type: string }>;

  const stageCounts: Record<string, number> = {
    saved: 0,
    applied: 0,
    assessment: 0,
    interview: 0,
    offer: 0,
    rejected: 0,
    withdrawn: 0,
  };
  const sourceCounts: Record<string, number> = {};
  const monthCounts: Record<string, number> = {};
  let internshipCount = 0;
  let fullTimeCount = 0;

  const directStageMap: Record<string, string> = {
    pending: 'applied',
    reviewing: 'applied',
    shortlisted: 'assessment',
    interview: 'interview',
    offered: 'offer',
    on_hold: 'applied',
    rejected: 'rejected',
  };

  for (const d of directApps) {
    const st = directStageMap[d.status] || 'applied';
    stageCounts[st] = (stageCounts[st] || 0) + 1;
    sourceCounts.direct = (sourceCounts.direct || 0) + 1;
    const month = String(d.applied_at).slice(0, 7);
    monthCounts[month] = (monthCounts[month] || 0) + 1;
    if (d.employment_type === 'Internship') internshipCount += 1;
    else fullTimeCount += 1;
  }

  for (const e of extApps) {
    stageCounts[e.stage] = (stageCounts[e.stage] || 0) + 1;
    sourceCounts[e.source_key] = (sourceCounts[e.source_key] || 0) + 1;
    const month = String(e.applied_date).slice(0, 7);
    monthCounts[month] = (monthCounts[month] || 0) + 1;
    if (/intern/i.test(e.employment_type)) internshipCount += 1;
    else fullTimeCount += 1;
  }

  const total = directApps.length + extApps.length;
  const interviewsAndOffers = (stageCounts.interview || 0) + (stageCounts.offer || 0);
  const responseRate = total > 0 ? Math.round((interviewsAndOffers / total) * 100) : 0;

  res.json({
    total,
    responseRate,
    internshipCount,
    fullTimeCount,
    byStage: Object.entries(stageCounts).map(([stage, count]) => ({ stage, count })),
    bySource: Object.entries(sourceCounts).map(([source, count]) => ({
      source: SOURCE_LABELS[source] || source,
      count,
    })),
    byMonth: Object.entries(monthCounts)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, count]) => ({ month, count })),
  });
});

// ---------- 4. AI RESUME TAILORING (STRICT ANTI-FABRICATION) ----------
careerRouter.post('/tailor-resume', requireAuth, async (req, res) => {
  const schema = z.object({
    resumeId: z.number().int().positive().optional(),
    jobId: z.number().int().positive().optional().nullable(),
    externalJobId: z.number().int().positive().optional().nullable(),
    targetTitle: z.string().min(2).max(200).optional(),
    targetCompany: z.string().max(200).optional(),
    jobDescription: z.string().max(12000).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid resume tailoring request.' });
    return;
  }
  const d = parsed.data;

  // Locate candidate's real resume
  let resumeRow: { resume_id: number; structured_json: string } | undefined;
  if (d.resumeId) {
    resumeRow = db
      .prepare(
        `SELECT r.id AS resume_id, e.structured_json
         FROM resumes r
         JOIN extracted_resume_data e ON e.resume_id = r.id
         WHERE r.id = ? AND (r.uploaded_by_user_id = ? OR r.candidate_id = ?)`,
      )
      .get(d.resumeId, req.user!.id, req.user!.candidateId ?? -1) as
      | { resume_id: number; structured_json: string }
      | undefined;
  } else {
    const latest = getLatestCandidateResume(req.user!.id, req.user!.candidateId);
    if (latest) {
      resumeRow = { resume_id: latest.resumeId, structured_json: JSON.stringify(latest.structured) };
    }
  }
  if (!resumeRow) {
    res.status(400).json({ error: 'Please upload and parse a resume before tailoring.' });
    return;
  }

  let targetTitle = d.targetTitle || '';
  let targetCompany = d.targetCompany || '';
  let jobDescription = d.jobDescription || '';
  let requiredSkills: string[] = [];

  if (d.jobId) {
    const j = db
      .prepare(
        `SELECT j.title, j.description, COALESCE(r.company_name, 'Meridian Technologies') AS company_name
         FROM jobs j LEFT JOIN recruiters r ON r.id = j.recruiter_id WHERE j.id = ?`,
      )
      .get(d.jobId) as { title: string; description: string; company_name: string } | undefined;
    if (j) {
      targetTitle = j.title;
      targetCompany = j.company_name;
      jobDescription = j.description;
      requiredSkills = (
        db
          .prepare("SELECT requirement_text FROM job_requirements WHERE job_id = ? AND category = 'mandatory'")
          .all(d.jobId) as Array<{ requirement_text: string }>
      ).map((r) => r.requirement_text);
    }
  } else if (d.externalJobId) {
    const ej = db
      .prepare('SELECT title, company_name, description, skills_json FROM external_jobs WHERE id = ?')
      .get(d.externalJobId) as { title: string; company_name: string; description: string; skills_json: string } | undefined;
    if (ej) {
      targetTitle = ej.title;
      targetCompany = ej.company_name;
      jobDescription = ej.description;
      try {
        requiredSkills = JSON.parse(ej.skills_json || '[]');
      } catch {
        requiredSkills = [];
      }
    }
  }

  if (!targetTitle.trim() || !jobDescription.trim()) {
    res.status(400).json({ error: 'Select a job listing or provide both a target title and job description.' });
    return;
  }

  const structured = JSON.parse(resumeRow.structured_json) as StructuredResume;
  const output = await tailorResumeAI({
    candidateName: req.user!.fullName,
    resume: structured,
    targetTitle: targetTitle.trim(),
    targetCompany: targetCompany.trim(),
    jobDescription: jobDescription.trim(),
    requiredSkills,
  });

  const ins = db
    .prepare(
      `INSERT INTO tailored_resumes (
         user_id, resume_id, job_id, external_job_id, target_title, target_company,
         tailored_summary, bullet_improvements_json, matching_keywords_json, missing_keywords_json,
         cover_letter, method
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      req.user!.id,
      resumeRow.resume_id,
      d.jobId ?? null,
      d.externalJobId ?? null,
      targetTitle.trim(),
      targetCompany.trim() || null,
      output.tailoredSummary,
      JSON.stringify(output.bulletImprovements),
      JSON.stringify(output.matchingKeywords),
      JSON.stringify(output.missingKeywordsToLearn),
      output.coverLetter,
      output.method,
    );

  res.status(201).json({
    id: Number(ins.lastInsertRowid),
    targetTitle: targetTitle.trim(),
    targetCompany: targetCompany.trim() || null,
    ...output,
  });
});

careerRouter.get('/tailored-resumes', requireAuth, (req, res) => {
  const rows = db
    .prepare('SELECT * FROM tailored_resumes WHERE user_id = ? ORDER BY created_at DESC LIMIT 30')
    .all(req.user!.id) as Array<Record<string, any>>;
  res.json({
    items: rows.map((r) => ({
      id: r.id,
      resumeId: r.resume_id,
      targetTitle: r.target_title,
      targetCompany: r.target_company,
      tailoredSummary: r.tailored_summary,
      bulletImprovements: JSON.parse(r.bullet_improvements_json || '[]'),
      matchingKeywords: JSON.parse(r.matching_keywords_json || '[]'),
      missingKeywordsToLearn: JSON.parse(r.missing_keywords_json || '[]'),
      coverLetter: r.cover_letter,
      method: r.method,
      createdAt: r.created_at,
    })),
  });
});

// ---------- 5. CAREER GAP ANALYZER & LEARNING ROADMAP ----------
careerRouter.post('/gap-analyzer', requireAuth, async (req, res) => {
  const schema = z.object({
    targetRole: z.string().min(2).max(200),
    targetCompany: z.string().max(200).optional(),
    jobId: z.number().int().positive().optional().nullable(),
    externalJobId: z.number().int().positive().optional().nullable(),
    requiredSkills: z.array(z.string().min(1).max(80)).max(30).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid career gap analysis request.' });
    return;
  }
  const d = parsed.data;
  const resumeInfo = getLatestCandidateResume(req.user!.id, req.user!.candidateId);
  if (!resumeInfo) {
    res.status(400).json({ error: 'Upload a resume first so Meridian Hire can analyze your actual verified skills.' });
    return;
  }

  let mandatory: string[] = d.requiredSkills || [];
  let preferred: string[] = [];
  let targetRole = d.targetRole.trim();
  let targetCompany = d.targetCompany?.trim() || null;

  if (d.jobId) {
    const j = db
      .prepare(
        `SELECT j.title, j.description, COALESCE(r.company_name, 'Meridian Technologies') AS company_name
         FROM jobs j LEFT JOIN recruiters r ON r.id = j.recruiter_id WHERE j.id = ?`,
      )
      .get(d.jobId) as { title: string; description: string; company_name: string } | undefined;
    if (j) {
      targetRole = j.title;
      targetCompany = j.company_name;
      const reqs = db
        .prepare("SELECT category, requirement_text FROM job_requirements WHERE job_id = ? AND category IN ('mandatory','preferred')")
        .all(d.jobId) as Array<{ category: string; requirement_text: string }>;
      mandatory = reqs.filter((r) => r.category === 'mandatory').map((r) => r.requirement_text);
      preferred = reqs.filter((r) => r.category === 'preferred').map((r) => r.requirement_text);
      if (mandatory.length === 0) {
        mandatory = extractSkillsFromText(`${j.title} ${j.description}`).map((s) => s.display);
      }
    }
  } else if (d.externalJobId) {
    const ej = db
      .prepare('SELECT title, company_name, skills_json, description FROM external_jobs WHERE id = ?')
      .get(d.externalJobId) as { title: string; company_name: string; skills_json: string; description: string } | undefined;
    if (ej) {
      targetRole = ej.title;
      targetCompany = ej.company_name;
      try {
        mandatory = JSON.parse(ej.skills_json || '[]');
      } catch {
        mandatory = extractSkillsFromText(`${ej.title} ${ej.description}`).map((s) => s.display);
      }
    }
  }

  if (mandatory.length === 0) {
    res.status(400).json({ error: 'Provide at least one target skill or select a job opening with skill requirements.' });
    return;
  }

  const candSet = new Set(resumeInfo.structured.skills.map((s) => normalizeSkill(s).canonical));
  const matchedMandatory = mandatory.filter((s) => candSet.has(normalizeSkill(s).canonical));
  const missingMandatory = mandatory.filter((s) => !candSet.has(normalizeSkill(s).canonical));
  const missingPreferred = preferred.filter((s) => !candSet.has(normalizeSkill(s).canonical));
  const readinessPct = Math.round((matchedMandatory.length / mandatory.length) * 100);

  const generated = await generateCareerRoadmapAI({
    targetRole,
    missingMandatory,
    missingPreferred,
    candidateSkills: resumeInfo.structured.skills,
  });

  const ins = db
    .prepare(
      `INSERT INTO career_roadmaps (
         user_id, candidate_id, target_role, target_company, job_id, external_job_id,
         readiness_pct, matched_skills_json, missing_skills_json, method
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      req.user!.id,
      req.user!.candidateId ?? null,
      targetRole,
      targetCompany,
      d.jobId ?? null,
      d.externalJobId ?? null,
      readinessPct,
      JSON.stringify(matchedMandatory),
      JSON.stringify([...missingMandatory, ...missingPreferred]),
      generated.method,
    );
  const roadmapId = Number(ins.lastInsertRowid);

  const insertItem = db.prepare(
    `INSERT INTO career_roadmap_items (
       roadmap_id, skill_name, priority, estimated_hours, resource_title, resource_url, project_idea, status
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 'not_started')`,
  );
  for (const item of generated.items) {
    insertItem.run(
      roadmapId,
      item.skillName,
      item.priority,
      item.estimatedHours,
      item.resourceTitle,
      item.resourceUrl,
      item.projectIdea,
    );
  }

  const items = db
    .prepare('SELECT * FROM career_roadmap_items WHERE roadmap_id = ? ORDER BY id ASC')
    .all(roadmapId);

  res.status(201).json({
    roadmap: {
      id: roadmapId,
      targetRole,
      targetCompany,
      readinessPct,
      matchedSkills: matchedMandatory,
      missingSkills: [...missingMandatory, ...missingPreferred],
      method: generated.method,
      items,
    },
  });
});

careerRouter.get('/roadmaps', requireAuth, (req, res) => {
  const roadmaps = db
    .prepare('SELECT * FROM career_roadmaps WHERE user_id = ? ORDER BY updated_at DESC LIMIT 20')
    .all(req.user!.id) as Array<Record<string, any>>;

  const result = roadmaps.map((rm) => {
    const items = db
      .prepare('SELECT * FROM career_roadmap_items WHERE roadmap_id = ? ORDER BY id ASC')
      .all(rm.id) as Array<Record<string, any>>;
    const completed = items.filter((i) => i.status === 'completed').length;
    const progressPct = items.length > 0 ? Math.round((completed / items.length) * 100) : 100;
    return {
      id: rm.id,
      targetRole: rm.target_role,
      targetCompany: rm.target_company,
      readinessPct: rm.readiness_pct,
      progressPct,
      matchedSkills: JSON.parse(rm.matched_skills_json || '[]'),
      missingSkills: JSON.parse(rm.missing_skills_json || '[]'),
      method: rm.method,
      createdAt: rm.created_at,
      items,
    };
  });

  res.json({ roadmaps: result });
});

careerRouter.put('/roadmaps/items/:itemId', requireAuth, (req, res) => {
  const itemId = Number(req.params.itemId);
  const schema = z.object({
    status: z.enum(['not_started', 'in_progress', 'completed']),
    progressNotes: z.string().max(1000).optional().nullable(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid roadmap item update.' });
    return;
  }
  const owned = db
    .prepare(
      `SELECT i.id, i.roadmap_id
       FROM career_roadmap_items i
       JOIN career_roadmaps r ON r.id = i.roadmap_id
       WHERE i.id = ? AND r.user_id = ?`,
    )
    .get(itemId, req.user!.id) as { id: number; roadmap_id: number } | undefined;
  if (!owned) {
    res.status(404).json({ error: 'Roadmap item not found.' });
    return;
  }
  db.prepare(
    `UPDATE career_roadmap_items
     SET status = ?, progress_notes = ?, updated_at = datetime('now')
     WHERE id = ?`,
  ).run(parsed.data.status, parsed.data.progressNotes ?? null, itemId);
  db.prepare("UPDATE career_roadmaps SET updated_at = datetime('now') WHERE id = ?").run(owned.roadmap_id);

  res.json({ ok: true });
});

// ---------- 6. INTERNSHIP & FRESHER OPPORTUNITIES ----------
careerRouter.get('/internships', requireAuth, (req, res) => {
  const { jobs } = loadUnifiedJobs();
  const minStipend = req.query.minStipend ? Number(req.query.minStipend) : null;
  const maxDuration = req.query.maxDuration ? Number(req.query.maxDuration) : null;
  const q = String(req.query.q || '').trim().toLowerCase();
  const fresherIncluded = String(req.query.includeFresher || 'true') !== 'false';

  const opportunities = jobs.filter((j) => {
    const eligible = j.isInternship || (fresherIncluded && j.isFresher);
    if (!eligible) return false;
    if (minStipend !== null && Number.isFinite(minStipend)) {
      const comp = j.stipendMax ?? j.stipendMin ?? j.salaryMax ?? j.salaryMin ?? 0;
      if (comp < minStipend) return false;
    }
    if (maxDuration !== null && Number.isFinite(maxDuration) && j.durationMonths && j.durationMonths > maxDuration) {
      return false;
    }
    if (q) {
      const hay = `${j.title} ${j.companyName} ${j.location} ${j.skills.join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  res.json({ opportunities });
});

careerRouter.get('/internships/pathways', requireAuth, (req, res) => {
  const resumeInfo = getLatestCandidateResume(req.user!.id, req.user!.candidateId);
  const { jobs } = loadUnifiedJobs();
  const fullTimeEntryRoles = jobs.filter((j) => !j.isInternship && j.minExperience <= 2);

  if (!resumeInfo) {
    res.json({ hasResume: false, pathways: [] });
    return;
  }

  const pathways = fullTimeEntryRoles
    .map((role) => {
      const comp = computeCompatibility(resumeInfo.structured, role);
      return {
        id: role.id,
        title: role.title,
        companyName: role.companyName,
        location: role.location,
        sourceLabel: role.sourceLabel,
        sourceUrl: role.sourceUrl,
        readinessScore: comp.compatibilityScore,
        matchingSkills: comp.matchingSkills,
        skillsToAcquire: comp.missingSkills,
      };
    })
    .sort((a, b) => b.readinessScore - a.readinessScore)
    .slice(0, 12);

  res.json({
    hasResume: true,
    internshipCountOnResume: resumeInfo.structured.internships.length,
    pathways,
  });
});

// ---------- 7. JOB MARKET INTELLIGENCE (100% REAL DB DATA) ----------
careerRouter.get('/market-intelligence', requireAuth, (_req, res) => {
  const { jobs, duplicatesSkipped } = loadUnifiedJobs();

  const skillCounts = new Map<string, number>();
  const roleCounts = new Map<string, number>();
  const locationCounts = new Map<string, number>();
  const sourceCounts = new Map<string, number>();
  const monthCounts = new Map<string, number>();

  const salaries: number[] = [];
  const stipends: number[] = [];
  let internshipCount = 0;

  for (const j of jobs) {
    if (j.isInternship) internshipCount += 1;
    for (const s of j.skills) {
      const disp = normalizeSkill(s).display;
      skillCounts.set(disp, (skillCounts.get(disp) || 0) + 1);
    }
    const normTitle = j.title.trim();
    roleCounts.set(normTitle, (roleCounts.get(normTitle) || 0) + 1);
    const loc = j.location.trim() || 'Unspecified';
    locationCounts.set(loc, (locationCounts.get(loc) || 0) + 1);
    sourceCounts.set(j.sourceLabel, (sourceCounts.get(j.sourceLabel) || 0) + 1);
    const month = String(j.postedAt || '').slice(0, 7) || 'Unknown';
    monthCounts.set(month, (monthCounts.get(month) || 0) + 1);

    if (j.isInternship && (j.stipendMin || j.stipendMax)) {
      stipends.push(Math.round(((j.stipendMin || j.stipendMax!) + (j.stipendMax || j.stipendMin!)) / 2));
    } else if (j.salaryMin || j.salaryMax) {
      salaries.push(Math.round(((j.salaryMin || j.salaryMax!) + (j.salaryMax || j.salaryMin!)) / 2));
    }
  }

  const stats = (arr: number[]) =>
    arr.length === 0
      ? null
      : {
          sampleSize: arr.length,
          min: Math.min(...arr),
          max: Math.max(...arr),
          avg: Math.round(arr.reduce((sum, v) => sum + v, 0) / arr.length),
        };

  const toSorted = (map: Map<string, number>, limit = 12) =>
    Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([name, count]) => ({ name, count }));

  res.json({
    totalActiveJobs: jobs.length,
    internshipCount,
    duplicatesDetected: duplicatesSkipped,
    trendingSkills: toSorted(skillCounts, 12),
    topRoles: toSorted(roleCounts, 10),
    locations: toSorted(locationCounts, 10),
    sources: toSorted(sourceCounts, 10),
    hiringTrends: Array.from(monthCounts.entries())
      .filter(([m]) => /^\d{4}-\d{2}$/.test(m))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, openings]) => ({ month, openings })),
    salaryInsights: stats(salaries),
    stipendInsights: stats(stipends),
    disclaimer:
      'All metrics are computed dynamically from active direct recruiter listings and authorized partner feeds stored in this database. Zero fabricated or scraped data is included.',
  });
});

// ---------- CONSENT MANAGEMENT ----------
careerRouter.get('/consents', requireAuth, (req, res) => {
  const rows = db
    .prepare('SELECT consent_type, granted, granted_at, revoked_at FROM user_consents WHERE user_id = ?')
    .all(req.user!.id) as Array<{
    consent_type: string;
    granted: number;
    granted_at: string | null;
    revoked_at: string | null;
  }>;
  const map: Record<string, { granted: boolean; grantedAt: string | null; revokedAt: string | null }> = {
    external_job_matching: { granted: false, grantedAt: null, revokedAt: null },
    resume_ai_processing: { granted: false, grantedAt: null, revokedAt: null },
    profile_import_sharing: { granted: false, grantedAt: null, revokedAt: null },
  };
  for (const r of rows) {
    map[r.consent_type] = {
      granted: Boolean(r.granted),
      grantedAt: r.granted_at,
      revokedAt: r.revoked_at,
    };
  }
  res.json({ consents: map });
});

careerRouter.put('/consents', requireAuth, (req, res) => {
  const schema = z.object({
    consentType: z.enum(['external_job_matching', 'resume_ai_processing', 'profile_import_sharing']),
    granted: z.boolean(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid consent payload.' });
    return;
  }
  const { consentType, granted } = parsed.data;
  db.prepare(
    `INSERT INTO user_consents (user_id, consent_type, granted, granted_at, revoked_at, updated_at)
     VALUES (?, ?, ?, CASE WHEN ? = 1 THEN datetime('now') ELSE NULL END, CASE WHEN ? = 0 THEN datetime('now') ELSE NULL END, datetime('now'))
     ON CONFLICT(user_id, consent_type) DO UPDATE SET
       granted = excluded.granted,
       granted_at = CASE WHEN excluded.granted = 1 THEN datetime('now') ELSE user_consents.granted_at END,
       revoked_at = CASE WHEN excluded.granted = 0 THEN datetime('now') ELSE NULL END,
       updated_at = datetime('now')`,
  ).run(req.user!.id, consentType, granted ? 1 : 0, granted ? 1 : 0, granted ? 1 : 0);
  logAudit(req.user!.id, 'CONSENT_UPDATED', 'user_consent', req.user!.id, `${consentType}=${granted}`);
  res.json({ ok: true });
});
