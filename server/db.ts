import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const dbPath = path.resolve(process.cwd(), process.env.DATABASE_PATH || 'data/meridian_hire.sqlite');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

export const uploadsDir = path.resolve(process.cwd(), 'uploads');
fs.mkdirSync(uploadsDir, { recursive: true });

export const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'recruiter', 'candidate')) DEFAULT 'candidate',
      is_active INTEGER NOT NULL DEFAULT 1,
      last_login_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);

    CREATE TABLE IF NOT EXISTS candidates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER UNIQUE,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT,
      headline TEXT,
      location TEXT,
      years_experience REAL NOT NULL DEFAULT 0,
      education_summary TEXT,
      college TEXT,
      linkedin_url TEXT,
      github_url TEXT,
      summary TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_candidates_email ON candidates(email);

    CREATE TABLE IF NOT EXISTS recruiters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      department TEXT,
      title TEXT,
      company_name TEXT NOT NULL DEFAULT 'Meridian Technologies',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recruiter_id INTEGER,
      title TEXT NOT NULL,
      department TEXT NOT NULL DEFAULT 'Engineering',
      location TEXT NOT NULL,
      employment_type TEXT NOT NULL CHECK(employment_type IN ('Full-time', 'Part-time', 'Contract', 'Internship')) DEFAULT 'Full-time',
      vacancies INTEGER NOT NULL DEFAULT 1,
      min_experience REAL NOT NULL DEFAULT 0,
      max_experience REAL NOT NULL DEFAULT 10,
      education_requirement TEXT,
      description TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('open', 'paused', 'closed', 'draft')) DEFAULT 'open',
      weight_skills INTEGER NOT NULL DEFAULT 40,
      weight_experience INTEGER NOT NULL DEFAULT 25,
      weight_projects INTEGER NOT NULL DEFAULT 20,
      weight_education INTEGER NOT NULL DEFAULT 10,
      weight_preferred INTEGER NOT NULL DEFAULT 5,
      threshold_high INTEGER NOT NULL DEFAULT 75,
      threshold_moderate INTEGER NOT NULL DEFAULT 55,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (recruiter_id) REFERENCES recruiters(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);

    CREATE TABLE IF NOT EXISTS job_requirements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id INTEGER NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('mandatory', 'preferred', 'responsibility', 'education', 'technical')),
      requirement_text TEXT NOT NULL,
      is_editable INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_job_req_job ON job_requirements(job_id);

    CREATE TABLE IF NOT EXISTS resumes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      candidate_id INTEGER NOT NULL,
      uploaded_by_user_id INTEGER,
      original_filename TEXT NOT NULL,
      stored_filename TEXT NOT NULL UNIQUE,
      mime_type TEXT NOT NULL,
      file_size_bytes INTEGER NOT NULL,
      sha256_hash TEXT NOT NULL,
      parse_status TEXT NOT NULL CHECK(parse_status IN ('parsed', 'partial', 'needs_ocr', 'failed')) DEFAULT 'parsed',
      parse_method TEXT NOT NULL DEFAULT 'text_extraction',
      parse_notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE,
      FOREIGN KEY (uploaded_by_user_id) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_resumes_hash ON resumes(sha256_hash);
    CREATE INDEX IF NOT EXISTS idx_resumes_candidate ON resumes(candidate_id);

    CREATE TABLE IF NOT EXISTS extracted_resume_data (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      resume_id INTEGER NOT NULL UNIQUE,
      raw_text TEXT NOT NULL,
      structured_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (resume_id) REFERENCES resumes(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS applications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id INTEGER NOT NULL,
      candidate_id INTEGER NOT NULL,
      resume_id INTEGER NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('pending', 'reviewing', 'shortlisted', 'interview', 'offered', 'on_hold', 'rejected')) DEFAULT 'pending',
      applied_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (job_id, candidate_id),
      FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE,
      FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE,
      FOREIGN KEY (resume_id) REFERENCES resumes(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_applications_status ON applications(status);

    CREATE TABLE IF NOT EXISTS matching_results (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id INTEGER NOT NULL,
      candidate_id INTEGER NOT NULL,
      resume_id INTEGER NOT NULL,
      overall_score REAL NOT NULL,
      skills_score REAL NOT NULL,
      experience_score REAL NOT NULL,
      projects_score REAL NOT NULL,
      education_score REAL NOT NULL,
      preferred_score REAL NOT NULL,
      tfidf_similarity REAL NOT NULL DEFAULT 0,
      semantic_similarity REAL NOT NULL DEFAULT 0,
      matching_method TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('highly_relevant', 'moderately_relevant', 'needs_manual_review')),
      explanation_json TEXT NOT NULL,
      calculated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (job_id, candidate_id),
      FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE,
      FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE,
      FOREIGN KEY (resume_id) REFERENCES resumes(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_match_job_score ON matching_results(job_id, overall_score DESC);

    CREATE TABLE IF NOT EXISTS candidate_skills (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      candidate_id INTEGER NOT NULL,
      skill_name TEXT NOT NULL,
      canonical_name TEXT NOT NULL,
      skill_category TEXT NOT NULL DEFAULT 'technical',
      UNIQUE (candidate_id, canonical_name),
      FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS job_skills (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id INTEGER NOT NULL,
      skill_name TEXT NOT NULL,
      canonical_name TEXT NOT NULL,
      is_mandatory INTEGER NOT NULL DEFAULT 1,
      UNIQUE (job_id, canonical_name),
      FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS shortlists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id INTEGER NOT NULL,
      candidate_id INTEGER NOT NULL,
      application_id INTEGER,
      added_by_user_id INTEGER,
      category TEXT NOT NULL CHECK(category IN ('highly_relevant', 'moderately_relevant', 'needs_manual_review')) DEFAULT 'highly_relevant',
      status TEXT NOT NULL CHECK(status IN ('shortlisted', 'on_hold', 'rejected', 'advanced')) DEFAULT 'shortlisted',
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (job_id, candidate_id),
      FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE,
      FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE,
      FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE SET NULL,
      FOREIGN KEY (added_by_user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS interviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      application_id INTEGER NOT NULL,
      job_id INTEGER NOT NULL,
      candidate_id INTEGER NOT NULL,
      interviewer_user_id INTEGER,
      scheduled_at TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 45,
      interview_type TEXT NOT NULL CHECK(interview_type IN ('Screening', 'Technical', 'System Design', 'Hiring Manager', 'Final')) DEFAULT 'Technical',
      location_or_link TEXT,
      status TEXT NOT NULL CHECK(status IN ('scheduled', 'completed', 'cancelled', 'rescheduled')) DEFAULT 'scheduled',
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE,
      FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE,
      FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE,
      FOREIGN KEY (interviewer_user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS recruiter_feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      application_id INTEGER NOT NULL,
      author_user_id INTEGER,
      rating INTEGER,
      comment TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE,
      FOREIGN KEY (author_user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id INTEGER,
      details TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);

    CREATE TABLE IF NOT EXISTS platform_settings (
      setting_key TEXT PRIMARY KEY,
      setting_value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS login_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      email TEXT NOT NULL,
      success INTEGER NOT NULL DEFAULT 1,
      user_agent TEXT,
      ip_address TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_login_history_user ON login_history(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS user_sessions (
      jti TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      user_agent TEXT,
      ip_address TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at INTEGER NOT NULL,
      revoked INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS email_notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_type TEXT NOT NULL CHECK(event_type IN (
        'application_submitted',
        'candidate_shortlisted',
        'candidate_rejected',
        'interview_scheduled',
        'interview_rescheduled',
        'interview_cancelled',
        'status_changed',
        'final_selection'
      )),
      job_id INTEGER,
      candidate_id INTEGER,
      application_id INTEGER,
      interview_id INTEGER,
      recipient_email TEXT NOT NULL,
      recipient_name TEXT NOT NULL,
      subject TEXT NOT NULL,
      body_html TEXT NOT NULL,
      body_text TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('pending', 'sent', 'failed')) DEFAULT 'pending',
      provider TEXT,
      provider_message_id TEXT,
      provider_response TEXT,
      error_message TEXT,
      attempt_count INTEGER NOT NULL DEFAULT 0,
      idempotency_key TEXT NOT NULL UNIQUE,
      triggered_by_user_id INTEGER,
      sent_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE SET NULL,
      FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE SET NULL,
      FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE SET NULL,
      FOREIGN KEY (interview_id) REFERENCES interviews(id) ON DELETE SET NULL,
      FOREIGN KEY (triggered_by_user_id) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_email_notif_status ON email_notifications(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_email_notif_candidate ON email_notifications(candidate_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_email_notif_job ON email_notifications(job_id, created_at DESC);

    -- Career & Recruitment Intelligence Modules
    CREATE TABLE IF NOT EXISTS job_sources (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      source_key TEXT NOT NULL CHECK(source_key IN ('linkedin', 'naukri', 'internshala', 'greenhouse', 'lever', 'company_career', 'custom_json')),
      connector_type TEXT NOT NULL CHECK(connector_type IN ('greenhouse_api', 'lever_api', 'json_feed', 'rss_feed', 'partner_oauth_pending')),
      feed_url TEXT,
      board_token TEXT,
      is_enabled INTEGER NOT NULL DEFAULT 1,
      sync_interval_minutes INTEGER NOT NULL DEFAULT 360,
      last_synced_at TEXT,
      last_sync_status TEXT CHECK(last_sync_status IN ('never', 'success', 'failed', 'requires_credentials')) DEFAULT 'never',
      last_error TEXT,
      imported_count INTEGER NOT NULL DEFAULT 0,
      duplicate_count INTEGER NOT NULL DEFAULT 0,
      created_by_user_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS external_jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_id INTEGER,
      source_key TEXT NOT NULL,
      source_label TEXT NOT NULL,
      external_id TEXT,
      source_url TEXT NOT NULL,
      company_name TEXT NOT NULL,
      title TEXT NOT NULL,
      department TEXT,
      location TEXT NOT NULL,
      employment_type TEXT NOT NULL DEFAULT 'Full-time',
      is_internship INTEGER NOT NULL DEFAULT 0,
      is_fresher INTEGER NOT NULL DEFAULT 0,
      min_experience REAL NOT NULL DEFAULT 0,
      max_experience REAL,
      salary_min INTEGER,
      salary_max INTEGER,
      salary_currency TEXT DEFAULT 'USD',
      stipend_min INTEGER,
      stipend_max INTEGER,
      duration_months INTEGER,
      description TEXT NOT NULL,
      skills_json TEXT NOT NULL DEFAULT '[]',
      dedupe_hash TEXT NOT NULL UNIQUE,
      is_active INTEGER NOT NULL DEFAULT 1,
      posted_at TEXT,
      synced_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (source_id) REFERENCES job_sources(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ext_jobs_source ON external_jobs(source_key, is_active);
    CREATE INDEX IF NOT EXISTS idx_ext_jobs_intern ON external_jobs(is_internship, is_active);
    CREATE INDEX IF NOT EXISTS idx_ext_jobs_location ON external_jobs(location);

    CREATE TABLE IF NOT EXISTS job_sync_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_id INTEGER NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('success', 'failed')),
      fetched_count INTEGER NOT NULL DEFAULT 0,
      inserted_count INTEGER NOT NULL DEFAULT 0,
      updated_count INTEGER NOT NULL DEFAULT 0,
      duplicate_count INTEGER NOT NULL DEFAULT 0,
      error_message TEXT,
      synced_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (source_id) REFERENCES job_sources(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS external_applications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      candidate_id INTEGER,
      external_job_id INTEGER,
      source_key TEXT NOT NULL CHECK(source_key IN ('direct', 'linkedin', 'naukri', 'internshala', 'greenhouse', 'lever', 'company_career', 'other')),
      company_name TEXT NOT NULL,
      job_title TEXT NOT NULL,
      job_url TEXT,
      location TEXT,
      employment_type TEXT NOT NULL DEFAULT 'Full-time',
      compensation TEXT,
      applied_date TEXT NOT NULL,
      stage TEXT NOT NULL CHECK(stage IN ('saved', 'applied', 'assessment', 'interview', 'offer', 'rejected', 'withdrawn')) DEFAULT 'applied',
      interview_date TEXT,
      next_step TEXT,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE SET NULL,
      FOREIGN KEY (external_job_id) REFERENCES external_jobs(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ext_apps_user ON external_applications(user_id, stage);

    CREATE TABLE IF NOT EXISTS tailored_resumes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      resume_id INTEGER NOT NULL,
      job_id INTEGER,
      external_job_id INTEGER,
      target_title TEXT NOT NULL,
      target_company TEXT,
      tailored_summary TEXT NOT NULL,
      bullet_improvements_json TEXT NOT NULL DEFAULT '[]',
      matching_keywords_json TEXT NOT NULL DEFAULT '[]',
      missing_keywords_json TEXT NOT NULL DEFAULT '[]',
      cover_letter TEXT NOT NULL,
      method TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (resume_id) REFERENCES resumes(id) ON DELETE CASCADE,
      FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE SET NULL,
      FOREIGN KEY (external_job_id) REFERENCES external_jobs(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS career_roadmaps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      candidate_id INTEGER,
      target_role TEXT NOT NULL,
      target_company TEXT,
      job_id INTEGER,
      external_job_id INTEGER,
      readiness_pct INTEGER NOT NULL DEFAULT 0,
      matched_skills_json TEXT NOT NULL DEFAULT '[]',
      missing_skills_json TEXT NOT NULL DEFAULT '[]',
      method TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE SET NULL,
      FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE SET NULL,
      FOREIGN KEY (external_job_id) REFERENCES external_jobs(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS career_roadmap_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      roadmap_id INTEGER NOT NULL,
      skill_name TEXT NOT NULL,
      priority TEXT NOT NULL CHECK(priority IN ('high', 'medium', 'low')) DEFAULT 'medium',
      estimated_hours INTEGER NOT NULL DEFAULT 10,
      resource_title TEXT NOT NULL,
      resource_url TEXT,
      project_idea TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('not_started', 'in_progress', 'completed')) DEFAULT 'not_started',
      progress_notes TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (roadmap_id) REFERENCES career_roadmaps(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS user_consents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      consent_type TEXT NOT NULL CHECK(consent_type IN ('external_job_matching', 'resume_ai_processing', 'profile_import_sharing')),
      granted INTEGER NOT NULL DEFAULT 0,
      granted_at TEXT,
      revoked_at TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (user_id, consent_type),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  // Safe idempotent column additions on existing jobs table
  const jobCols = db.prepare('PRAGMA table_info(jobs)').all() as Array<{ name: string }>;
  const colNames = new Set(jobCols.map((c) => c.name));
  if (!colNames.has('salary_min')) db.exec('ALTER TABLE jobs ADD COLUMN salary_min INTEGER;');
  if (!colNames.has('salary_max')) db.exec('ALTER TABLE jobs ADD COLUMN salary_max INTEGER;');
  if (!colNames.has('salary_currency')) db.exec("ALTER TABLE jobs ADD COLUMN salary_currency TEXT DEFAULT 'USD';");
  if (!colNames.has('application_deadline')) db.exec('ALTER TABLE jobs ADD COLUMN application_deadline TEXT;');

  // Safe idempotent Google OAuth 2.0 / OpenID Connect columns on users table
  const userCols = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
  const userColNames = new Set(userCols.map((c) => c.name));
  if (!userColNames.has('google_sub')) db.exec('ALTER TABLE users ADD COLUMN google_sub TEXT;');
  if (!userColNames.has('google_email')) db.exec('ALTER TABLE users ADD COLUMN google_email TEXT;');
  if (!userColNames.has('google_picture')) db.exec('ALTER TABLE users ADD COLUMN google_picture TEXT;');
  if (!userColNames.has('email_verified')) db.exec('ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0;');
  if (!userColNames.has('auth_provider')) db.exec("ALTER TABLE users ADD COLUMN auth_provider TEXT NOT NULL DEFAULT 'local';");
  if (!userColNames.has('google_linked_at')) db.exec('ALTER TABLE users ADD COLUMN google_linked_at TEXT;');
  if (!userColNames.has('needs_role_selection')) db.exec('ALTER TABLE users ADD COLUMN needs_role_selection INTEGER NOT NULL DEFAULT 0;');
  if (!userColNames.has('has_password')) db.exec('ALTER TABLE users ADD COLUMN has_password INTEGER NOT NULL DEFAULT 1;');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_sub ON users(google_sub) WHERE google_sub IS NOT NULL;');

  // Track login method (password vs google) in login_history
  const lhCols = db.prepare('PRAGMA table_info(login_history)').all() as Array<{ name: string }>;
  const lhColNames = new Set(lhCols.map((c) => c.name));
  if (!lhColNames.has('auth_method')) db.exec("ALTER TABLE login_history ADD COLUMN auth_method TEXT NOT NULL DEFAULT 'password';");

  // Store raw SMTP/API acceptance response on email_notifications
  const emailCols = db.prepare('PRAGMA table_info(email_notifications)').all() as Array<{ name: string }>;
  const emailColNames = new Set(emailCols.map((c) => c.name));
  if (!emailColNames.has('provider_response')) db.exec('ALTER TABLE email_notifications ADD COLUMN provider_response TEXT;');
}

export function logAudit(
  userId: number | null,
  action: string,
  entityType: string,
  entityId: number | null,
  details: string,
): void {
  db.prepare(
    'INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?)',
  ).run(userId, action, entityType, entityId, details);
}

export function notifyUser(userId: number, title: string, message: string): void {
  db.prepare('INSERT INTO notifications (user_id, title, message) VALUES (?, ?, ?)').run(
    userId,
    title,
    message,
  );
}
