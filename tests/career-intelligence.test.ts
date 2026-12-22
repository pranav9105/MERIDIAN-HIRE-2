import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { db, initSchema } from '../server/db.ts';
import {
  assertSafeFeedUrl,
  computeJobDedupeHash,
  parseGreenhouseJobs,
  parseLeverJobs,
  parseAuthorizedJsonFeed,
  syncJobSourceById,
} from '../server/careerSync.ts';
import { tailorResumeAI, generateCareerRoadmapAI } from '../server/ai/careerAi.ts';
import type { StructuredResume } from '../server/ai/resumeParser.ts';

initSchema();

async function run() {
  console.log('[TEST:CAREER] Starting Career & Recruitment Intelligence test suite...');

  // 1. Verify all 8 new tables exist in SQLite
  const requiredTables = [
    'job_sources',
    'external_jobs',
    'job_sync_logs',
    'external_applications',
    'tailored_resumes',
    'career_roadmaps',
    'career_roadmap_items',
    'user_consents',
  ];
  const existingTables = new Set(
    (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{ name: string }>).map(
      (r) => r.name,
    ),
  );
  for (const t of requiredTables) {
    assert.ok(existingTables.has(t), `Missing required table: ${t}`);
  }
  console.log('  ✓ All 8 Career Intelligence tables verified in SQLite');

  // 2. SSRF URL guard rejects non-HTTPS, loopback, private, and metadata addresses
  const blockedUrls = [
    'http://example.com/jobs.json',
    'https://localhost/jobs.json',
    'https://127.0.0.1/jobs.json',
    'https://169.254.169.254/latest/meta-data/',
    'https://192.168.1.10/feed.json',
    'https://10.0.0.5/internal.json',
    'https://metadata.google.internal/computeMetadata/v1/',
  ];
  for (const bad of blockedUrls) {
    await assert.rejects(() => assertSafeFeedUrl(bad), `Expected SSRF block for ${bad}`);
  }
  console.log('  ✓ SSRF guard blocks non-HTTPS, loopback, private, and cloud metadata URLs');

  // 3. Deterministic cross-source duplicate detection hash
  const h1 = computeJobDedupeHash('Acme Corp.', 'Senior React Engineer', 'Bengaluru, India');
  const h2 = computeJobDedupeHash('acme corp', 'Senior   React Engineer!', 'bengaluru india');
  const h3 = computeJobDedupeHash('Acme Corp', 'Backend Go Engineer', 'Bengaluru, India');
  assert.equal(h1, h2, 'Normalized duplicates must produce identical dedupe hash');
  assert.notEqual(h1, h3, 'Distinct jobs must produce distinct hashes');
  console.log('  ✓ Cross-source job deduplication hashing verified');

  // 4. Official Greenhouse, Lever, and Authorized JSON feed parsers
  const ghJobs = parseGreenhouseJobs(
    {
      jobs: [
        {
          id: 101,
          title: 'Software Engineering Intern (Summer)',
          absolute_url: 'https://boards.greenhouse.io/acme/jobs/101',
          location: { name: 'Remote' },
          departments: [{ name: 'Platform' }],
          content: '<p>6 months internship using TypeScript, React, and PostgreSQL.</p>',
          updated_at: '2026-12-01T10:00:00Z',
        },
      ],
    },
    'Acme Labs',
  );
  assert.equal(ghJobs.length, 1);
  assert.equal(ghJobs[0].isInternship, true);
  assert.equal(ghJobs[0].durationMonths, 6);
  assert.ok(ghJobs[0].skills.includes('TypeScript') && ghJobs[0].skills.includes('React'));

  const lvJobs = parseLeverJobs(
    [
      {
        id: 'lev-1',
        text: 'Backend Engineer',
        hostedUrl: 'https://jobs.lever.co/acme/lev-1',
        categories: { location: 'Bengaluru', team: 'Core', commitment: 'Full-time' },
        descriptionPlain: 'Requires 3-5 years of experience with Python, FastAPI, Docker, and SQL.',
        salaryRange: { min: 90000, max: 120000, currency: 'USD' },
        createdAt: Date.parse('2026-12-05T00:00:00Z'),
      },
    ],
    'Acme Labs',
  );
  assert.equal(lvJobs.length, 1);
  assert.equal(lvJobs[0].salaryMin, 90000);
  assert.equal(lvJobs[0].minExperience, 3);
  assert.equal(lvJobs[0].maxExperience, 5);
  assert.ok(lvJobs[0].skills.includes('Python') && lvJobs[0].skills.includes('FastAPI'));

  const jsonJobs = parseAuthorizedJsonFeed(
    {
      jobs: [
        {
          id: 'ext-1',
          title: 'Frontend Intern',
          company: 'BetaTech',
          url: 'https://careers.betatech.example/intern-1',
          location: 'Pune',
          employment_type: 'Internship',
          stipend_min: 20000,
          duration_months: 3,
          skills: ['React', 'Tailwind CSS'],
          description: 'Build responsive dashboards for 3 months.',
        },
      ],
    },
    'DefaultCo',
  );
  assert.equal(jsonJobs.length, 1);
  assert.equal(jsonJobs[0].stipendMin, 20000);
  assert.equal(jsonJobs[0].durationMonths, 3);
  console.log('  ✓ Greenhouse, Lever, and Authorized JSON feed parsers verified');

  // 5. Partner OAuth pending source honestly refuses to scrape or fabricate listings
  const suffix = crypto.randomBytes(3).toString('hex');
  const srcId = Number(
    db
      .prepare(
        `INSERT INTO job_sources (name, source_key, connector_type, last_sync_status)
         VALUES (?, 'linkedin', 'partner_oauth_pending', 'requires_credentials')`,
      )
      .run(`LinkedIn Test ${suffix}`).lastInsertRowid,
  );
  try {
    const syncRes = await syncJobSourceById(srcId);
    assert.equal(syncRes.ok, false);
    assert.equal(syncRes.insertedCount, 0);
    assert.ok(syncRes.error && syncRes.error.includes('No data was scraped or fabricated'));
  } finally {
    db.prepare('DELETE FROM job_sync_logs WHERE source_id = ?').run(srcId);
    db.prepare('DELETE FROM job_sources WHERE id = ?').run(srcId);
  }
  console.log('  ✓ Partner sources without credentials refuse to scrape or fabricate listings');

  // 6. AI Resume Tailoring separates verified matching skills from missing skills (no fabrication)
  const fakeResume: StructuredResume = {
    name: 'Devika Rao',
    email: 'devika@test.example',
    phone: '',
    location: 'Pune',
    skills: ['React', 'TypeScript', 'SQL'],
    programmingLanguages: ['TypeScript', 'SQL'],
    frameworks: ['React'],
    databases: ['SQL'],
    aiMlSkills: [],
    cloudDevops: [],
    experienceYears: 1,
    experienceHighlights: ['Built internal dashboard with React and TypeScript'],
    internships: ['Frontend Intern at SmallWeb'],
    education: ['B.E. Computer Engineering'],
    college: 'Test University',
    projects: ['Resume Analyzer Web App using React and SQL'],
    certifications: [],
    achievements: [],
    summary: 'Frontend engineer focused on React and TypeScript.',
    unavailableFields: ['certifications'],
  };

  const tailored = await tailorResumeAI({
    candidateName: 'Devika Rao',
    resume: fakeResume,
    targetTitle: 'Full-Stack Engineer',
    targetCompany: 'OrbitCloud',
    jobDescription: 'Seeking engineer skilled in React, TypeScript, SQL, Kubernetes, and Rust.',
  });
  assert.ok(tailored.matchingKeywords.includes('React') && tailored.matchingKeywords.includes('TypeScript'));
  assert.ok(tailored.missingKeywordsToLearn.includes('Kubernetes') && tailored.missingKeywordsToLearn.includes('Rust'));
  assert.ok(tailored.coverLetter.includes('Devika Rao'));
  assert.ok(tailored.tailoredSummary.length > 30);
  console.log(`  ✓ Resume tailoring strictly separates verified skills from missing skills (${tailored.method})`);

  // 7. Career Gap Roadmap generation
  const roadmap = await generateCareerRoadmapAI({
    targetRole: 'Full-Stack Engineer',
    missingMandatory: ['Kubernetes', 'Docker'],
    missingPreferred: ['AWS'],
    candidateSkills: fakeResume.skills,
  });
  assert.equal(roadmap.items.length, 3);
  assert.ok(roadmap.items.every((i) => i.estimatedHours > 0 && i.projectIdea.length > 10));
  console.log(`  ✓ Career gap roadmap generated cleanly (${roadmap.method})`);

  console.log('[TEST:CAREER] All Career & Recruitment Intelligence tests passed!');
}

run().catch((err) => {
  console.error('[TEST:CAREER] Failed:', err);
  process.exit(1);
});
