export type UserRole = 'admin' | 'recruiter' | 'candidate';

export interface AuthUser {
  id: number;
  email: string;
  fullName: string;
  role: UserRole;
  recruiterId?: number | null;
  candidateId?: number | null;
  department?: string | null;
  title?: string | null;
  authProvider?: 'local' | 'google' | 'both';
  googleLinked?: boolean;
  googleEmail?: string | null;
  googlePicture?: string | null;
  emailVerified?: boolean;
  needsRoleSelection?: boolean;
  hasPassword?: boolean;
}

export interface ScoringWeights {
  skills: number;
  experience: number;
  projects: number;
  education: number;
  preferred: number;
}

export interface Job {
  id: number;
  title: string;
  department: string;
  location: string;
  employment_type: 'Full-time' | 'Part-time' | 'Contract' | 'Internship';
  vacancies: number;
  min_experience: number;
  max_experience: number;
  education_requirement: string;
  description: string;
  status: 'open' | 'paused' | 'closed' | 'draft';
  weight_skills: number;
  weight_experience: number;
  weight_projects: number;
  weight_education: number;
  weight_preferred: number;
  threshold_high: number;
  threshold_moderate: number;
  mandatory_skills: string[];
  preferred_skills: string[];
  requirements: Array<{ id: number; category: string; requirement_text: string }>;
  application_count: number;
  shortlisted_count: number;
  avg_score: number;
  created_at: string;
}

export interface MatchExplanation {
  matchingSkills: string[];
  missingMandatorySkills: string[];
  preferredSkillsMatched: string[];
  relevantProjects: string[];
  experienceAssessment: string;
  educationAssessment: string;
  reasonsSupportingScore: string[];
  areasForVerification: string[];
  weightBreakdown: ScoringWeights;
}

export interface MatchResultRow {
  id: number;
  job_id: number;
  candidate_id: number;
  resume_id: number;
  full_name: string;
  email: string;
  location: string;
  years_experience: number;
  education_summary: string;
  college: string;
  application_id: number | null;
  application_status: string | null;
  applied_at: string | null;
  shortlist_id: number | null;
  shortlist_status: string | null;
  shortlist_notes: string | null;
  overall_score: number;
  skills_score: number;
  experience_score: number;
  projects_score: number;
  education_score: number;
  preferred_score: number;
  tfidf_similarity: number;
  semantic_similarity: number;
  matching_method: string;
  category: 'highly_relevant' | 'moderately_relevant' | 'needs_manual_review';
  skills: string[];
  explanation: MatchExplanation;
  calculated_at: string;
}

export interface StructuredResume {
  name: string;
  email: string;
  phone: string;
  location: string;
  skills: string[];
  programmingLanguages: string[];
  frameworks: string[];
  databases: string[];
  aiMlSkills: string[];
  cloudDevops: string[];
  experienceYears: number;
  experienceHighlights: string[];
  internships: string[];
  education: string[];
  college: string;
  projects: string[];
  certifications: string[];
  achievements: string[];
  summary: string;
  unavailableFields: string[];
}

export type PageRoute =
  | 'login'
  | 'register'
  | 'forgot-password'
  | 'dashboard'
  | 'admin-dashboard'
  | 'candidate-dashboard'
  | 'jobs'
  | 'create-job'
  | 'jd-analysis'
  | 'resume-upload'
  | 'resume-history'
  | 'candidates'
  | 'candidate-profile'
  | 'matching-results'
  | 'candidate-comparison'
  | 'shortlisted'
  | 'interviews'
  | 'analytics'
  | 'users'
  | 'settings'
  | 'job-discovery'
  | 'ai-recommendations'
  | 'application-tracker'
  | 'resume-tailoring'
  | 'career-gap'
  | 'internships'
  | 'market-intelligence';
