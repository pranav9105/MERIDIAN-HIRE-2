import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

let BASE_URL = '';
const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close();
        reject(new Error('Could not allocate free port'));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
  });
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForHealth(timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return;
    } catch {
      // Server not ready yet
    }
    await wait(250);
  }
  throw new Error(`Test server did not become healthy on ${BASE_URL} within ${timeoutMs}ms`);
}

async function jsonRequest(
  endpoint: string,
  options: RequestInit & { token?: string } = {},
) {
  const { token, headers, ...rest } = options;
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    ...rest,
    headers: {
      ...(rest.body && !(rest.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(headers || {}),
    },
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data, text };
}

function removeIfExists(filePath: string) {
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // Best-effort cleanup
  }
}

async function run() {
  const TEST_PORT = await getFreePort();
  BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
  const TEST_DB_REL = `data/test_e2e_${process.pid}_${TEST_PORT}.sqlite`;
  const TEST_DB_ABS = path.resolve(process.cwd(), TEST_DB_REL);

  const existingUploads = new Set(fs.existsSync(UPLOADS_DIR) ? fs.readdirSync(UPLOADS_DIR) : []);

  for (const suffix of ['', '-wal', '-shm']) {
    removeIfExists(`${TEST_DB_ABS}${suffix}`);
  }

  const tsxBin = path.resolve(process.cwd(), 'node_modules/.bin/tsx');
  const serverProc = spawn(tsxBin, ['server.ts'], {
    cwd: process.cwd(),
    detached: true,
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      DATABASE_PATH: TEST_DB_REL,
      SEED_SAMPLE_DATA: 'false',
      NODE_ENV: fs.existsSync(path.resolve(process.cwd(), 'dist/index.html')) ? 'production' : 'development',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let serverLogs = '';
  serverProc.stdout.on('data', (chunk) => {
    serverLogs += chunk.toString();
  });
  serverProc.stderr.on('data', (chunk) => {
    serverLogs += chunk.toString();
  });

  try {
    await waitForHealth();
    console.log('✓ Clean test server started (SEED_SAMPLE_DATA=false)');

    // 1. Health check & empty DB verification (zero fake/seeded rows)
    const health = await jsonRequest('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.status, 'ok');

    // 2. Reject admin self-registration strictly
    const adminAttempt = await jsonRequest('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Bad Actor',
        email: 'bad-admin@example.com',
        password: 'StrongPassword@123',
        role: 'admin',
      }),
    });
    assert.equal(adminAttempt.status, 400, 'Admin self-registration must be rejected');
    console.log('✓ Blocked admin self-registration (400)');

    // 3. Recruiter registration
    const recruiterEmail = 'recruiter.e2e@example.com';
    const recruiterPassword = 'RecruiterPassword@123';
    const recReg = await jsonRequest('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Priya Sharma',
        email: recruiterEmail,
        password: recruiterPassword,
        role: 'recruiter',
        companyName: 'Northstar Systems',
      }),
    });
    assert.equal(recReg.status, 201, `Expected 201 registering recruiter, got ${recReg.status}: ${recReg.text}`);
    assert.equal(recReg.data.user.role, 'recruiter');
    assert.ok(recReg.data.token);
    const oldToken = recReg.data.token as string;
    console.log('✓ Recruiter registered and received JWT');

    // 4. Logout revokes JWT persistently
    const logoutRes = await jsonRequest('/api/auth/logout', { method: 'POST', token: oldToken });
    assert.equal(logoutRes.status, 200);
    const revokedCheck = await jsonRequest('/api/auth/me', { token: oldToken });
    assert.equal(revokedCheck.status, 401, 'Logged-out JWT must be rejected');
    console.log('✓ Logout revokes JWT immediately');

    // 5. Recruiter logs back in and sees session + login history
    const recLogin = await jsonRequest('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: recruiterEmail, password: recruiterPassword }),
    });
    assert.equal(recLogin.status, 200);
    const recToken = recLogin.data.token as string;

    const sessions = await jsonRequest('/api/auth/sessions', { token: recToken });
    assert.equal(sessions.status, 200);
    assert.ok(sessions.data.sessions.length >= 2, 'Expected both registration and login sessions');

    const history = await jsonRequest('/api/auth/login-history', { token: recToken });
    assert.equal(history.status, 200);
    assert.ok(history.data.history.length >= 2, 'Expected login history entries');
    console.log('✓ Recruiter login, sessions, and login history persisted');

    // 6. Clean database starts with zero jobs & zero candidates
    const emptyAnalytics = await jsonRequest('/api/analytics/extended', { token: recToken });
    assert.equal(emptyAnalytics.status, 200);
    assert.equal(emptyAnalytics.data.totalCandidates, 0, 'Fresh DB must have 0 fake candidates');
    assert.equal(emptyAnalytics.data.parsedResumes, 0, 'Fresh DB must have 0 fake resumes');
    console.log('✓ Verified clean DB has zero hardcoded/sample records');

    // 7. Recruiter creates a real job posting
    const jobRes = await jsonRequest('/api/jobs', {
      method: 'POST',
      token: recToken,
      body: JSON.stringify({
        title: 'Senior Backend TypeScript Engineer',
        department: 'Platform Engineering',
        location: 'Remote',
        employmentType: 'Full-time',
        vacancies: 2,
        minExperience: 3,
        maxExperience: 8,
        educationRequirement: "Bachelor's degree in Computer Science",
        description:
          'Design and operate reliable Node.js and TypeScript backend services backed by PostgreSQL, Docker, and automated testing. Collaborate on REST APIs, Redis caching, and Kubernetes deployments.',
        mandatorySkills: ['TypeScript', 'Node.js', 'PostgreSQL', 'Docker', 'Kubernetes'],
        preferredSkills: ['Redis'],
      }),
    });
    assert.equal(jobRes.status, 201, `Expected 201 creating job, got ${jobRes.status}: ${jobRes.text}`);
    const jobId = jobRes.data.job.id as number;
    assert.ok(jobId > 0);
    console.log(`✓ Created real job posting (#${jobId})`);

    // 8. Candidate registers and uploads a real resume linked to the job
    const candReg = await jsonRequest('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Daniel Park',
        email: 'daniel.park.e2e@example.com',
        password: 'CandidatePassword@123',
        role: 'candidate',
      }),
    });
    assert.equal(candReg.status, 201);
    assert.equal(candReg.data.user.role, 'candidate');
    const candToken = candReg.data.token as string;
    const candidateId = candReg.data.user.candidateId as number;
    assert.ok(candidateId > 0);

    const resumeText = `Daniel Park
daniel.park.e2e@example.com
+1 555 210 9988
San Francisco, CA

SUMMARY
Senior backend engineer with 5 years of experience building scalable REST APIs in TypeScript and Node.js.

SKILLS
TypeScript, Node.js, PostgreSQL, Docker, Redis, Express, Git

EXPERIENCE
Senior Backend Engineer | CloudForge | 2021 - Present
- Architected distributed Node.js and TypeScript APIs serving 40M monthly requests.
- Tuned PostgreSQL indexing strategies reducing p95 latency by 55%.
- Containerized production microservices with Docker and deployed Redis queues.

PROJECTS
High-Throughput Webhook Engine
- Built fault-tolerant retry pipeline using TypeScript, Node.js, PostgreSQL, and Redis.

EDUCATION
B.S. in Computer Science, University of Washington, 2019
`;
    const form = new FormData();
    form.append('file', new Blob([resumeText], { type: 'text/plain' }), 'daniel_park_resume.txt');
    form.append('jobId', String(jobId));

    const uploadRes = await jsonRequest('/api/resumes/upload', {
      method: 'POST',
      token: candToken,
      body: form,
    });
    assert.equal(uploadRes.status, 201, `Resume upload failed: ${uploadRes.text}`);
    assert.equal(uploadRes.data.resume.parseStatus, 'parsed');
    assert.ok(uploadRes.data.resume.structured.skills.length >= 4, 'Expected extracted skills');
    console.log('✓ Candidate uploaded and parsed real resume');

    // 9. RBAC check: candidate cannot access recruiter-only endpoints
    const forbidAnalytics = await jsonRequest('/api/analytics/extended', { token: candToken });
    assert.equal(forbidAnalytics.status, 403);
    const forbidBulk = await jsonRequest('/api/shortlist/bulk', {
      method: 'POST',
      token: candToken,
      body: JSON.stringify({ jobId, candidateIds: [candidateId], status: 'shortlisted' }),
    });
    assert.equal(forbidBulk.status, 403);
    console.log('✓ RBAC guards blocked candidate from recruiter endpoints (403)');

    // 10. Recruiter runs real matching engine (deterministic TF-IDF + skill graph)
    const matchRes = await jsonRequest(`/api/matching/analyze/${jobId}`, {
      method: 'POST',
      token: recToken,
      body: JSON.stringify({ useEmbeddings: false }),
    });
    assert.equal(matchRes.status, 200);
    assert.equal(matchRes.data.count, 1);

    const resultsRes = await jsonRequest(`/api/matching/results/${jobId}`, { token: recToken });
    assert.equal(resultsRes.status, 200);
    const match = resultsRes.data.results[0];
    assert.ok(match.overall_score > 50, `Expected meaningful match score, got ${match.overall_score}`);
    assert.ok(
      match.explanation.matchingSkills.some((s: string) => s.toLowerCase().includes('typescript')),
      'Explanation should list TypeScript as matching skill',
    );
    assert.ok(
      match.explanation.preferredSkillsMatched.some((s: string) => s.toLowerCase().includes('redis')),
      'Explanation should list Redis as matched preferred skill',
    );
    assert.ok(
      match.explanation.missingMandatorySkills.some((s: string) => s.toLowerCase().includes('kubernetes')),
      'Explanation should identify missing Kubernetes mandatory skill',
    );
    console.log(`✓ Matching engine scored candidate ${match.overall_score}% with explainable skills`);

    // 11. Shortlist candidate
    const shortlistRes = await jsonRequest('/api/shortlist', {
      method: 'POST',
      token: recToken,
      body: JSON.stringify({
        jobId,
        candidateId,
        status: 'shortlisted',
        category: 'highly_relevant',
        notes: 'Strong backend TypeScript and PostgreSQL background.',
      }),
    });
    assert.equal(shortlistRes.status, 201);

    // 12. Schedule interview & record feedback -> offered
    const interviewAt = new Date(Date.now() + 48 * 3600 * 1000).toISOString();
    const intRes = await jsonRequest('/api/interviews', {
      method: 'POST',
      token: recToken,
      body: JSON.stringify({
        jobId,
        candidateId,
        scheduledAt: interviewAt,
        durationMinutes: 45,
        interviewType: 'Technical',
        locationOrLink: 'https://meet.example.com/backend-loop',
        notes: 'Focus on distributed retries and SQL indexing.',
      }),
    });
    assert.equal(intRes.status, 201);
    const interviewId = intRes.data.id as number;

    const fbRes = await jsonRequest(`/api/interviews/${interviewId}/feedback`, {
      method: 'POST',
      token: recToken,
      body: JSON.stringify({
        rating: 5,
        comment: 'Excellent architecture intuition and crisp SQL tuning walkthrough.',
        finalStatus: 'offered',
      }),
    });
    assert.equal(fbRes.status, 201);

    const candNotifs = await jsonRequest('/api/notifications', { token: candToken });
    assert.equal(candNotifs.status, 200);
    assert.ok(
      candNotifs.data.notifications.some((n: any) => String(n.message || '').toLowerCase().includes('offered')),
      'Candidate should receive interview outcome notification',
    );
    console.log('✓ Shortlisted, scheduled interview, recorded feedback & notified candidate');

    // 13. Real analytics & CSV exports reflect exact database records
    const liveAnalytics = await jsonRequest('/api/analytics/extended', { token: recToken });
    assert.equal(liveAnalytics.status, 200);
    assert.equal(liveAnalytics.data.totalCandidates, 1);
    assert.equal(liveAnalytics.data.parsedResumes, 1);

    const jobsCsv = await jsonRequest('/api/exports/jobs.csv', { token: recToken });
    assert.equal(jobsCsv.status, 200);
    assert.ok(jobsCsv.text.includes('Senior Backend TypeScript Engineer'));

    const shortlistCsv = await jsonRequest('/api/exports/shortlist.csv', { token: recToken });
    assert.equal(shortlistCsv.status, 200);
    assert.ok(shortlistCsv.text.includes('Daniel Park'));
    console.log('✓ Analytics and CSV exports verified against real SQLite records');

    console.log('\nALL E2E WORKFLOW ASSERTIONS PASSED');
  } catch (err) {
    console.error('\nE2E TEST FAILED:', err);
    if (serverLogs) {
      console.error('\n--- Test Server Logs ---\n' + serverLogs.slice(-3000));
    }
    process.exitCode = 1;
  } finally {
    if (serverProc.pid) {
      try {
        process.kill(-serverProc.pid, 'SIGTERM');
      } catch {
        serverProc.kill('SIGTERM');
      }
    }
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        if (serverProc.pid) {
          try {
            process.kill(-serverProc.pid, 'SIGKILL');
          } catch {
            // already exited
          }
        }
        resolve();
      }, 2000);
      serverProc.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });

    for (const suffix of ['', '-wal', '-shm']) {
      removeIfExists(`${TEST_DB_ABS}${suffix}`);
    }
    if (fs.existsSync(UPLOADS_DIR)) {
      for (const f of fs.readdirSync(UPLOADS_DIR)) {
        if (!existingUploads.has(f)) {
          removeIfExists(path.join(UPLOADS_DIR, f));
        }
      }
    }
  }
}

run();
