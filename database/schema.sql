-- Meridian Hire: Intelligent Resume Screening & Job Matching Platform
-- Companion MySQL 8.0+ Schema for MySQL Workbench
-- Mirrors the live 16-table relational SQL schema used by server/db.ts

CREATE DATABASE IF NOT EXISTS meridian_hire CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE meridian_hire;

-- 1. users
CREATE TABLE users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  full_name VARCHAR(255) NOT NULL,
  role ENUM('admin', 'recruiter', 'candidate') NOT NULL DEFAULT 'candidate',
  google_sub VARCHAR(255) NULL UNIQUE,
  google_email VARCHAR(255) NULL,
  google_picture VARCHAR(1024) NULL,
  email_verified TINYINT(1) NOT NULL DEFAULT 0,
  auth_provider ENUM('local', 'google', 'both') NOT NULL DEFAULT 'local',
  google_linked_at DATETIME NULL,
  needs_role_selection TINYINT(1) NOT NULL DEFAULT 0,
  has_password TINYINT(1) NOT NULL DEFAULT 1,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  last_login_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_users_role (role)
);

-- 2. candidates
CREATE TABLE candidates (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NULL UNIQUE,
  full_name VARCHAR(255) NOT NULL,
  email VARCHAR(255) NOT NULL,
  phone VARCHAR(64) NULL,
  headline VARCHAR(255) NULL,
  location VARCHAR(255) NULL,
  years_experience DECIMAL(4,1) NOT NULL DEFAULT 0.0,
  education_summary TEXT NULL,
  college VARCHAR(255) NULL,
  linkedin_url VARCHAR(500) NULL,
  github_url VARCHAR(500) NULL,
  summary TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_candidates_email (email)
);

-- 3. recruiters
CREATE TABLE recruiters (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL UNIQUE,
  department VARCHAR(255) NULL,
  title VARCHAR(255) NULL,
  company_name VARCHAR(255) NOT NULL DEFAULT 'Meridian Technologies',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 4. jobs
CREATE TABLE jobs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  recruiter_id INT NULL,
  title VARCHAR(255) NOT NULL,
  department VARCHAR(255) NOT NULL DEFAULT 'Engineering',
  location VARCHAR(255) NOT NULL,
  employment_type ENUM('Full-time', 'Part-time', 'Contract', 'Internship') NOT NULL DEFAULT 'Full-time',
  vacancies INT NOT NULL DEFAULT 1,
  min_experience DECIMAL(4,1) NOT NULL DEFAULT 0.0,
  max_experience DECIMAL(4,1) NOT NULL DEFAULT 10.0,
  education_requirement VARCHAR(255) NULL,
  description TEXT NOT NULL,
  status ENUM('open', 'paused', 'closed', 'draft') NOT NULL DEFAULT 'open',
  weight_skills INT NOT NULL DEFAULT 40,
  weight_experience INT NOT NULL DEFAULT 25,
  weight_projects INT NOT NULL DEFAULT 20,
  weight_education INT NOT NULL DEFAULT 10,
  weight_preferred INT NOT NULL DEFAULT 5,
  threshold_high INT NOT NULL DEFAULT 75,
  threshold_moderate INT NOT NULL DEFAULT 55,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (recruiter_id) REFERENCES recruiters(id) ON DELETE SET NULL,
  INDEX idx_jobs_status (status)
);

-- 5. job_requirements
CREATE TABLE job_requirements (
  id INT AUTO_INCREMENT PRIMARY KEY,
  job_id INT NOT NULL,
  category ENUM('mandatory', 'preferred', 'responsibility', 'education', 'technical') NOT NULL,
  requirement_text VARCHAR(500) NOT NULL,
  is_editable TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE,
  INDEX idx_job_req_job (job_id)
);

-- 6. resumes
CREATE TABLE resumes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  candidate_id INT NOT NULL,
  uploaded_by_user_id INT NULL,
  original_filename VARCHAR(255) NOT NULL,
  stored_filename VARCHAR(255) NOT NULL UNIQUE,
  mime_type VARCHAR(128) NOT NULL,
  file_size_bytes INT NOT NULL,
  sha256_hash CHAR(64) NOT NULL,
  parse_status ENUM('parsed', 'partial', 'needs_ocr', 'failed') NOT NULL DEFAULT 'parsed',
  parse_method VARCHAR(64) NOT NULL DEFAULT 'text_extraction',
  parse_notes TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE,
  FOREIGN KEY (uploaded_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_resumes_hash (sha256_hash),
  INDEX idx_resumes_candidate (candidate_id)
);

-- 7. extracted_resume_data
CREATE TABLE extracted_resume_data (
  id INT AUTO_INCREMENT PRIMARY KEY,
  resume_id INT NOT NULL UNIQUE,
  raw_text LONGTEXT NOT NULL,
  structured_json JSON NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (resume_id) REFERENCES resumes(id) ON DELETE CASCADE
);

-- 8. applications
CREATE TABLE applications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  job_id INT NOT NULL,
  candidate_id INT NOT NULL,
  resume_id INT NOT NULL,
  status ENUM('pending', 'reviewing', 'shortlisted', 'interview', 'offered', 'on_hold', 'rejected') NOT NULL DEFAULT 'pending',
  applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_job_candidate (job_id, candidate_id),
  FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE,
  FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE,
  FOREIGN KEY (resume_id) REFERENCES resumes(id) ON DELETE CASCADE,
  INDEX idx_applications_status (status)
);

-- 9. matching_results
CREATE TABLE matching_results (
  id INT AUTO_INCREMENT PRIMARY KEY,
  job_id INT NOT NULL,
  candidate_id INT NOT NULL,
  resume_id INT NOT NULL,
  overall_score DECIMAL(5,2) NOT NULL,
  skills_score DECIMAL(5,2) NOT NULL,
  experience_score DECIMAL(5,2) NOT NULL,
  projects_score DECIMAL(5,2) NOT NULL,
  education_score DECIMAL(5,2) NOT NULL,
  preferred_score DECIMAL(5,2) NOT NULL,
  tfidf_similarity DECIMAL(5,4) NOT NULL DEFAULT 0.0000,
  semantic_similarity DECIMAL(5,4) NOT NULL DEFAULT 0.0000,
  matching_method VARCHAR(64) NOT NULL,
  category ENUM('highly_relevant', 'moderately_relevant', 'needs_manual_review') NOT NULL,
  explanation_json JSON NOT NULL,
  calculated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_match_job_candidate (job_id, candidate_id),
  FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE,
  FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE,
  FOREIGN KEY (resume_id) REFERENCES resumes(id) ON DELETE CASCADE,
  INDEX idx_match_job_score (job_id, overall_score DESC)
);

-- 10. candidate_skills
CREATE TABLE candidate_skills (
  id INT AUTO_INCREMENT PRIMARY KEY,
  candidate_id INT NOT NULL,
  skill_name VARCHAR(128) NOT NULL,
  canonical_name VARCHAR(128) NOT NULL,
  skill_category VARCHAR(64) NOT NULL DEFAULT 'technical',
  UNIQUE KEY uq_cand_skill (candidate_id, canonical_name),
  FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE
);

-- 11. job_skills
CREATE TABLE job_skills (
  id INT AUTO_INCREMENT PRIMARY KEY,
  job_id INT NOT NULL,
  skill_name VARCHAR(128) NOT NULL,
  canonical_name VARCHAR(128) NOT NULL,
  is_mandatory TINYINT(1) NOT NULL DEFAULT 1,
  UNIQUE KEY uq_job_skill (job_id, canonical_name),
  FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
);

-- 12. shortlists
CREATE TABLE shortlists (
  id INT AUTO_INCREMENT PRIMARY KEY,
  job_id INT NOT NULL,
  candidate_id INT NOT NULL,
  application_id INT NULL,
  added_by_user_id INT NULL,
  category ENUM('highly_relevant', 'moderately_relevant', 'needs_manual_review') NOT NULL DEFAULT 'highly_relevant',
  status ENUM('shortlisted', 'on_hold', 'rejected', 'advanced') NOT NULL DEFAULT 'shortlisted',
  notes TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_shortlist_job_cand (job_id, candidate_id),
  FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE,
  FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE,
  FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE SET NULL,
  FOREIGN KEY (added_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);

-- 13. interviews
CREATE TABLE interviews (
  id INT AUTO_INCREMENT PRIMARY KEY,
  application_id INT NOT NULL,
  job_id INT NOT NULL,
  candidate_id INT NOT NULL,
  interviewer_user_id INT NULL,
  scheduled_at DATETIME NOT NULL,
  duration_minutes INT NOT NULL DEFAULT 45,
  interview_type ENUM('Screening', 'Technical', 'System Design', 'Hiring Manager', 'Final') NOT NULL DEFAULT 'Technical',
  location_or_link VARCHAR(500) NULL,
  status ENUM('scheduled', 'completed', 'cancelled', 'rescheduled') NOT NULL DEFAULT 'scheduled',
  notes TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE,
  FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE,
  FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE,
  FOREIGN KEY (interviewer_user_id) REFERENCES users(id) ON DELETE SET NULL
);

-- 14. recruiter_feedback
CREATE TABLE recruiter_feedback (
  id INT AUTO_INCREMENT PRIMARY KEY,
  application_id INT NOT NULL,
  author_user_id INT NULL,
  rating TINYINT NULL,
  comment TEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE,
  FOREIGN KEY (author_user_id) REFERENCES users(id) ON DELETE SET NULL
);

-- 15. notifications
CREATE TABLE notifications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  title VARCHAR(255) NOT NULL,
  message TEXT NOT NULL,
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 16. audit_logs
CREATE TABLE audit_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NULL,
  action VARCHAR(128) NOT NULL,
  entity_type VARCHAR(64) NOT NULL,
  entity_id INT NULL,
  details TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_audit_created (created_at DESC)
);

-- Platform settings
CREATE TABLE platform_settings (
  setting_key VARCHAR(128) PRIMARY KEY,
  setting_value JSON NOT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- 17. login_history
CREATE TABLE login_history (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NULL,
  email VARCHAR(255) NOT NULL,
  success TINYINT(1) NOT NULL DEFAULT 1,
  user_agent VARCHAR(500) NULL,
  ip_address VARCHAR(64) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_login_history_user (user_id, created_at DESC)
);

-- 18. user_sessions
CREATE TABLE user_sessions (
  jti VARCHAR(64) PRIMARY KEY,
  user_id INT NOT NULL,
  user_agent VARCHAR(500) NULL,
  ip_address VARCHAR(64) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at BIGINT NOT NULL,
  revoked TINYINT(1) NOT NULL DEFAULT 0,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 19. password_reset_tokens
CREATE TABLE password_reset_tokens (
  token_hash CHAR(64) PRIMARY KEY,
  user_id INT NOT NULL,
  expires_at BIGINT NOT NULL,
  used TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 20. email_notifications
CREATE TABLE email_notifications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  event_type ENUM(
    'application_submitted',
    'candidate_shortlisted',
    'candidate_rejected',
    'interview_scheduled',
    'interview_rescheduled',
    'interview_cancelled',
    'status_changed',
    'final_selection'
  ) NOT NULL,
  job_id INT NULL,
  candidate_id INT NULL,
  application_id INT NULL,
  interview_id INT NULL,
  recipient_email VARCHAR(255) NOT NULL,
  recipient_name VARCHAR(255) NOT NULL,
  subject VARCHAR(500) NOT NULL,
  body_html MEDIUMTEXT NOT NULL,
  body_text TEXT NOT NULL,
  status ENUM('pending', 'sent', 'failed') NOT NULL DEFAULT 'pending',
  provider VARCHAR(32) NULL,
  provider_message_id VARCHAR(255) NULL,
  provider_response VARCHAR(1000) NULL,
  error_message VARCHAR(1000) NULL,
  attempt_count INT NOT NULL DEFAULT 0,
  idempotency_key VARCHAR(255) NOT NULL UNIQUE,
  triggered_by_user_id INT NULL,
  sent_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE SET NULL,
  FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE SET NULL,
  FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE SET NULL,
  FOREIGN KEY (interview_id) REFERENCES interviews(id) ON DELETE SET NULL,
  FOREIGN KEY (triggered_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_email_notif_status (status, created_at DESC),
  INDEX idx_email_notif_candidate (candidate_id, created_at DESC),
  INDEX idx_email_notif_job (job_id, created_at DESC)
);

-- Optional job compensation & deadline columns:
ALTER TABLE jobs
  ADD COLUMN salary_min INT NULL,
  ADD COLUMN salary_max INT NULL,
  ADD COLUMN salary_currency VARCHAR(8) DEFAULT 'USD',
  ADD COLUMN application_deadline DATE NULL;

-- 21. job_sources (Authorized API / feed connectors; no scraping)
CREATE TABLE job_sources (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  source_key ENUM('linkedin', 'naukri', 'internshala', 'greenhouse', 'lever', 'company_career', 'custom_json') NOT NULL,
  connector_type ENUM('greenhouse_api', 'lever_api', 'json_feed', 'rss_feed', 'partner_oauth_pending') NOT NULL,
  feed_url VARCHAR(1000) NULL,
  board_token VARCHAR(255) NULL,
  is_enabled TINYINT(1) NOT NULL DEFAULT 1,
  sync_interval_minutes INT NOT NULL DEFAULT 360,
  last_synced_at DATETIME NULL,
  last_sync_status ENUM('never', 'success', 'failed', 'requires_credentials') NOT NULL DEFAULT 'never',
  last_error VARCHAR(1000) NULL,
  imported_count INT NOT NULL DEFAULT 0,
  duplicate_count INT NOT NULL DEFAULT 0,
  created_by_user_id INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);

-- 22. external_jobs
CREATE TABLE external_jobs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  source_id INT NULL,
  source_key VARCHAR(64) NOT NULL,
  source_label VARCHAR(120) NOT NULL,
  external_id VARCHAR(255) NULL,
  source_url VARCHAR(1000) NOT NULL,
  company_name VARCHAR(255) NOT NULL,
  title VARCHAR(255) NOT NULL,
  department VARCHAR(120) NULL,
  location VARCHAR(255) NOT NULL,
  employment_type VARCHAR(64) NOT NULL DEFAULT 'Full-time',
  is_internship TINYINT(1) NOT NULL DEFAULT 0,
  is_fresher TINYINT(1) NOT NULL DEFAULT 0,
  min_experience DECIMAL(4,1) NOT NULL DEFAULT 0,
  max_experience DECIMAL(4,1) NULL,
  salary_min INT NULL,
  salary_max INT NULL,
  salary_currency VARCHAR(8) DEFAULT 'USD',
  stipend_min INT NULL,
  stipend_max INT NULL,
  duration_months INT NULL,
  description MEDIUMTEXT NOT NULL,
  skills_json JSON NOT NULL,
  dedupe_hash CHAR(64) NOT NULL UNIQUE,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  posted_at DATETIME NULL,
  synced_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (source_id) REFERENCES job_sources(id) ON DELETE SET NULL,
  INDEX idx_ext_jobs_source (source_key, is_active),
  INDEX idx_ext_jobs_intern (is_internship, is_active)
);

-- 23. job_sync_logs
CREATE TABLE job_sync_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  source_id INT NOT NULL,
  status ENUM('success', 'failed') NOT NULL,
  fetched_count INT NOT NULL DEFAULT 0,
  inserted_count INT NOT NULL DEFAULT 0,
  updated_count INT NOT NULL DEFAULT 0,
  duplicate_count INT NOT NULL DEFAULT 0,
  error_message VARCHAR(1000) NULL,
  synced_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (source_id) REFERENCES job_sources(id) ON DELETE CASCADE
);

-- 24. external_applications (Unified Application Tracker)
CREATE TABLE external_applications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  candidate_id INT NULL,
  external_job_id INT NULL,
  source_key ENUM('direct', 'linkedin', 'naukri', 'internshala', 'greenhouse', 'lever', 'company_career', 'other') NOT NULL,
  company_name VARCHAR(255) NOT NULL,
  job_title VARCHAR(255) NOT NULL,
  job_url VARCHAR(1000) NULL,
  location VARCHAR(255) NULL,
  employment_type VARCHAR(64) NOT NULL DEFAULT 'Full-time',
  compensation VARCHAR(120) NULL,
  applied_date DATE NOT NULL,
  stage ENUM('saved', 'applied', 'assessment', 'interview', 'offer', 'rejected', 'withdrawn') NOT NULL DEFAULT 'applied',
  interview_date DATETIME NULL,
  next_step VARCHAR(255) NULL,
  notes TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE SET NULL,
  FOREIGN KEY (external_job_id) REFERENCES external_jobs(id) ON DELETE SET NULL,
  INDEX idx_ext_apps_user (user_id, stage)
);

-- 25. tailored_resumes
CREATE TABLE tailored_resumes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  resume_id INT NOT NULL,
  job_id INT NULL,
  external_job_id INT NULL,
  target_title VARCHAR(255) NOT NULL,
  target_company VARCHAR(255) NULL,
  tailored_summary TEXT NOT NULL,
  bullet_improvements_json JSON NOT NULL,
  matching_keywords_json JSON NOT NULL,
  missing_keywords_json JSON NOT NULL,
  cover_letter MEDIUMTEXT NOT NULL,
  method VARCHAR(64) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (resume_id) REFERENCES resumes(id) ON DELETE CASCADE,
  FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE SET NULL,
  FOREIGN KEY (external_job_id) REFERENCES external_jobs(id) ON DELETE SET NULL
);

-- 26. career_roadmaps & career_roadmap_items
CREATE TABLE career_roadmaps (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  candidate_id INT NULL,
  target_role VARCHAR(255) NOT NULL,
  target_company VARCHAR(255) NULL,
  job_id INT NULL,
  external_job_id INT NULL,
  readiness_pct INT NOT NULL DEFAULT 0,
  matched_skills_json JSON NOT NULL,
  missing_skills_json JSON NOT NULL,
  method VARCHAR(64) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE SET NULL,
  FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE SET NULL,
  FOREIGN KEY (external_job_id) REFERENCES external_jobs(id) ON DELETE SET NULL
);

CREATE TABLE career_roadmap_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  roadmap_id INT NOT NULL,
  skill_name VARCHAR(120) NOT NULL,
  priority ENUM('high', 'medium', 'low') NOT NULL DEFAULT 'medium',
  estimated_hours INT NOT NULL DEFAULT 10,
  resource_title VARCHAR(255) NOT NULL,
  resource_url VARCHAR(1000) NULL,
  project_idea TEXT NOT NULL,
  status ENUM('not_started', 'in_progress', 'completed') NOT NULL DEFAULT 'not_started',
  progress_notes TEXT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (roadmap_id) REFERENCES career_roadmaps(id) ON DELETE CASCADE
);

-- 27. user_consents
CREATE TABLE user_consents (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  consent_type ENUM('external_job_matching', 'resume_ai_processing', 'profile_import_sharing') NOT NULL,
  granted TINYINT(1) NOT NULL DEFAULT 0,
  granted_at DATETIME NULL,
  revoked_at DATETIME NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_user_consent (user_id, consent_type),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
