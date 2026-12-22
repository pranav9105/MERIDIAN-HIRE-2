import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { db, initSchema } from '../server/db.ts';
import { renderEmailTemplate, type EmailEventType } from '../server/emailTemplates.ts';
import {
  getEmailProviderConfig,
  queueCandidateEmail,
  dispatchEmailNotificationById,
  setEmailTransportForTests,
} from '../server/emailService.ts';

initSchema();

const suffix = crypto.randomBytes(4).toString('hex');
const createdIds = {
  users: [] as number[],
  recruiters: [] as number[],
  candidates: [] as number[],
  jobs: [] as number[],
  emailNotifications: [] as number[],
};

function cleanup() {
  setEmailTransportForTests(null);
  for (const id of createdIds.emailNotifications) {
    db.prepare('DELETE FROM email_notifications WHERE id = ?').run(id);
  }
  for (const id of createdIds.jobs) {
    db.prepare('DELETE FROM notifications WHERE user_id IN (SELECT user_id FROM candidates WHERE id IN (' + (createdIds.candidates.join(',') || '-1') + '))').run();
    db.prepare('DELETE FROM email_notifications WHERE job_id = ?').run(id);
    db.prepare('DELETE FROM jobs WHERE id = ?').run(id);
  }
  for (const id of createdIds.candidates) {
    db.prepare('DELETE FROM email_notifications WHERE candidate_id = ?').run(id);
    db.prepare('DELETE FROM candidates WHERE id = ?').run(id);
  }
  for (const id of createdIds.recruiters) {
    db.prepare('DELETE FROM recruiters WHERE id = ?').run(id);
  }
  for (const id of createdIds.users) {
    db.prepare('DELETE FROM notifications WHERE user_id = ?').run(id);
    db.prepare('DELETE FROM audit_logs WHERE user_id = ?').run(id);
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
  }
}

async function run() {
  console.log('[TEST:EMAIL] Starting automated email notification tests...');

  // 1. All 8 event templates render cleanly, escape HTML/XSS, and use exact shortlist subject
  const allEvents: EmailEventType[] = [
    'application_submitted',
    'candidate_shortlisted',
    'candidate_rejected',
    'interview_scheduled',
    'interview_rescheduled',
    'interview_cancelled',
    'status_changed',
    'final_selection',
  ];

  for (const ev of allEvents) {
    const rendered = renderEmailTemplate(ev, {
      candidateName: '<script>alert("xss")</script>Jordan',
      jobTitle: 'Senior Backend Engineer',
      companyName: 'Acme Corp',
      department: 'Engineering',
      location: 'Remote',
      recruiterName: 'Priya Nair',
      recruiterEmail: 'priya@acmecorp.test',
      statusLabel: 'Interview',
      appUrl: 'https://app.meridianhire.test',
      interviewType: 'Technical Panel',
      scheduledAt: '2026-12-20T15:00:00Z',
      durationMinutes: 60,
      locationOrLink: 'https://meet.example.com/abc',
      notes: 'Bring system design notes <img src=x onerror=alert(1)>',
    });
    assert.ok(rendered.subject.length > 5, `${ev}: subject must be non-empty`);
    assert.ok(rendered.html.includes('Meridian'), `${ev}: html must include Meridian Hire branding`);
    assert.ok(rendered.text.length > 20, `${ev}: plain text fallback must be non-empty`);
    assert.ok(!rendered.html.includes('<script>alert("xss")</script>'), `${ev}: HTML must escape script tags`);
    assert.ok(!rendered.html.includes('<img src=x onerror=alert(1)>'), `${ev}: HTML must escape injected img tags`);

    if (ev === 'candidate_shortlisted') {
      assert.equal(
        rendered.subject,
        'Congratulations! You are shortlisted at Acme Corp',
        'Shortlist subject must match exact required format',
      );
      assert.ok(rendered.html.includes('Senior Backend Engineer'), 'Shortlist email must include job title');
      assert.ok(rendered.html.includes('priya@acmecorp.test'), 'Shortlist email must include recruiter contact email');
      assert.ok(
        rendered.text.includes('You have been shortlisted for the position of Senior Backend Engineer at Acme Corp.'),
        'Shortlist email must state position and company',
      );
      assert.ok(
        rendered.text.includes('Your application has successfully passed the initial screening process.'),
        'Shortlist email must confirm passing initial screening',
      );
      assert.ok(
        rendered.html.includes('Meridian Hire Recruitment Team') &&
          rendered.text.includes('Best regards,\nMeridian Hire Recruitment Team'),
        'Shortlist email must use exact Meridian Hire Recruitment Team sign-off',
      );
      assert.ok(
        rendered.html.includes('Please log in to Meridian Hire to view your application status and next steps.') &&
          rendered.text.includes('Please log in to Meridian Hire to view your application status and next steps: '),
        'Shortlist email must include exact login next-steps copy',
      );
    }
  }
  console.log('  ✓ All 8 email templates render safely with XSS escaping & exact shortlist subject');

  // Seed test recruiter, job, and candidate with distinct verified email
  const recruiterEmail = `recruiter-${suffix}@company.test`;
  const candidateDbEmail = `candidate-verified-${suffix}@personal.test`;
  const candidateStaleEmail = `candidate-stale-${suffix}@old.test`;

  const recUserId = Number(
    db
      .prepare(
        `INSERT INTO users (full_name, email, password_hash, role, is_active, email_verified)
         VALUES (?, ?, 'test-hash', 'recruiter', 1, 1)`,
      )
      .run(`Recruiter ${suffix}`, recruiterEmail).lastInsertRowid,
  );
  createdIds.users.push(recUserId);

  const recruiterId = Number(
    db
      .prepare(
        `INSERT INTO recruiters (user_id, company_name, title)
         VALUES (?, ?, 'Head of Talent')`,
      )
      .run(recUserId, `Northstar Labs ${suffix}`).lastInsertRowid,
  );
  createdIds.recruiters.push(recruiterId);

  const jobId = Number(
    db
      .prepare(
        `INSERT INTO jobs (recruiter_id, title, department, location, employment_type, description, min_experience, status)
         VALUES (?, 'Principal AI Engineer', 'Platform', 'Hybrid', 'Full-time', 'Build ML ranking pipelines.', 4, 'open')`,
      )
      .run(recruiterId).lastInsertRowid,
  );
  createdIds.jobs.push(jobId);

  const candUserId = Number(
    db
      .prepare(
        `INSERT INTO users (full_name, email, password_hash, role, is_active, email_verified)
         VALUES (?, ?, 'test-hash', 'candidate', 1, 1)`,
      )
      .run(`Asha Patel ${suffix}`, candidateDbEmail).lastInsertRowid,
  );
  createdIds.users.push(candUserId);

  const candidateId = Number(
    db
      .prepare(
        `INSERT INTO candidates (user_id, full_name, email, years_experience)
         VALUES (?, ?, ?, 6)`,
      )
      .run(candUserId, `Asha Patel ${suffix}`, candidateStaleEmail).lastInsertRowid,
  );
  createdIds.candidates.push(candidateId);

  // 2. Unconfigured provider records status='failed' honestly (never fakes 'sent')
  const savedEnv = {
    SMTP_HOST: process.env['SMTP_HOST'],
    SMTP_USER: process.env['SMTP_USER'],
    SMTP_PASS: process.env['SMTP_PASS'],
    RESEND_API_KEY: process.env['RESEND_API_KEY'],
  };
  delete process.env['SMTP_HOST'];
  delete process.env['SMTP_USER'];
  delete process.env['SMTP_PASS'];
  delete process.env['RESEND_API_KEY'];
  setEmailTransportForTests(null);

  const idempKey = `test-shortlist-${jobId}-${candidateId}-${suffix}`;
  const unconfiguredRes = await queueCandidateEmail({
    eventType: 'candidate_shortlisted',
    jobId,
    candidateId,
    triggeredByUserId: recUserId,
    idempotencyKey: idempKey,
    inAppTitle: 'Shortlisted',
    inAppMessage: 'You have been shortlisted for Principal AI Engineer.',
    sendSync: true,
  });

  Object.assign(process.env, {
    ...(savedEnv.SMTP_HOST !== undefined ? { SMTP_HOST: savedEnv.SMTP_HOST } : {}),
    ...(savedEnv.SMTP_USER !== undefined ? { SMTP_USER: savedEnv.SMTP_USER } : {}),
    ...(savedEnv.SMTP_PASS !== undefined ? { SMTP_PASS: savedEnv.SMTP_PASS } : {}),
    ...(savedEnv.RESEND_API_KEY !== undefined ? { RESEND_API_KEY: savedEnv.RESEND_API_KEY } : {}),
  });

  assert.ok(unconfiguredRes.notificationId, 'Notification record must be persisted');
  createdIds.emailNotifications.push(unconfiguredRes.notificationId!);
  assert.equal(unconfiguredRes.status, 'failed', 'Unconfigured email provider must record failed, never sent');
  assert.equal(
    unconfiguredRes.recipientEmail,
    candidateDbEmail,
    'Must use candidate verified email from users table, not stale email or recruiter email',
  );
  assert.notEqual(unconfiguredRes.recipientEmail, recruiterEmail, 'Must never email the recruiter');

  const failedRow = db
    .prepare('SELECT status, provider, error_message, attempt_count, sent_at FROM email_notifications WHERE id = ?')
    .get(unconfiguredRes.notificationId!) as {
    status: string;
    provider: string;
    error_message: string | null;
    attempt_count: number;
    sent_at: string | null;
  };
  assert.equal(failedRow.status, 'failed');
  assert.equal(failedRow.provider, 'unconfigured');
  assert.equal(failedRow.sent_at, null);
  assert.equal(failedRow.attempt_count, 1);
  assert.ok(failedRow.error_message && failedRow.error_message.includes('not configured'));

  const inAppCount = (
    db.prepare('SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = ?').get(candUserId) as { cnt: number }
  ).cnt;
  assert.equal(inAppCount, 1, 'Candidate must receive in-app notification');
  console.log('  ✓ Unconfigured provider fails honestly, uses verified DB email, and creates in-app notification');

  // 3. Retry succeeds once transport is available and updates status, provider_message_id, attempt_count, sent_at
  const deliveredPayloads: Array<{ to: string; subject: string; html: string; text: string }> = [];
  setEmailTransportForTests(async (payload) => {
    deliveredPayloads.push(payload);
    return { provider: 'smtp', messageId: `<msg-${suffix}@test>` };
  });

  const retryRes = await dispatchEmailNotificationById(unconfiguredRes.notificationId!);
  assert.equal(retryRes.status, 'sent', 'Retry should succeed when transport succeeds');
  assert.equal(retryRes.providerMessageId, `<msg-${suffix}@test>`);
  assert.equal(deliveredPayloads.length, 1);
  assert.equal(deliveredPayloads[0].to, candidateDbEmail);
  assert.equal(
    deliveredPayloads[0].subject,
    `Congratulations! You are shortlisted at Northstar Labs ${suffix}`,
  );

  const sentRow = db
    .prepare('SELECT status, provider, provider_message_id, attempt_count, sent_at, error_message FROM email_notifications WHERE id = ?')
    .get(unconfiguredRes.notificationId!) as {
    status: string;
    provider: string;
    provider_message_id: string | null;
    attempt_count: number;
    sent_at: string | null;
    error_message: string | null;
  };
  assert.equal(sentRow.status, 'sent');
  assert.equal(sentRow.provider, 'smtp');
  assert.equal(sentRow.provider_message_id, `<msg-${suffix}@test>`);
  assert.equal(sentRow.attempt_count, 2);
  assert.ok(sentRow.sent_at, 'sent_at must be populated');
  assert.equal(sentRow.error_message, null);
  console.log('  ✓ Retry succeeds and records sent_at, provider_message_id, and incremented attempt_count');

  // 4. Idempotency prevents duplicate sends for the same event key
  const dupRes = await queueCandidateEmail({
    eventType: 'candidate_shortlisted',
    jobId,
    candidateId,
    triggeredByUserId: recUserId,
    idempotencyKey: idempKey,
    sendSync: true,
  });
  assert.equal(dupRes.skippedDuplicate, true, 'Repeated call with same idempotencyKey must be skipped');
  assert.equal(dupRes.notificationId, unconfiguredRes.notificationId);
  assert.equal(deliveredPayloads.length, 1, 'Transport must not be called twice for duplicate shortlist');

  const totalRows = (
    db.prepare('SELECT COUNT(*) AS cnt FROM email_notifications WHERE idempotency_key = ?').get(idempKey) as {
      cnt: number;
    }
  ).cnt;
  assert.equal(totalRows, 1, 'Database must contain exactly one row for the idempotency key');
  console.log('  ✓ Idempotency prevents duplicate shortlisting emails');

  // 5. Gmail SMTP STARTTLS & App Password normalization
  const envBackup = {
    GMAIL_USER: process.env['GMAIL_USER'],
    GMAIL_APP_PASSWORD: process.env['GMAIL_APP_PASSWORD'],
    SMTP_HOST: process.env['SMTP_HOST'],
    SMTP_PORT: process.env['SMTP_PORT'],
    SMTP_SECURE: process.env['SMTP_SECURE'],
    SMTP_USER: process.env['SMTP_USER'],
    SMTP_PASS: process.env['SMTP_PASS'],
    EMAIL_FROM: process.env['EMAIL_FROM'],
    EMAIL_PROVIDER: process.env['EMAIL_PROVIDER'],
    RESEND_API_KEY: process.env['RESEND_API_KEY'],
  };
  try {
    delete process.env['SMTP_HOST'];
    delete process.env['SMTP_USER'];
    delete process.env['SMTP_PASS'];
    delete process.env['RESEND_API_KEY'];
    delete process.env['EMAIL_PROVIDER'];
    delete process.env['EMAIL_FROM'];
    process.env['GMAIL_USER'] = 'talent.team@gmail.com';
    process.env['GMAIL_APP_PASSWORD'] = 'abcd efgh ijkl mnop';
    const gmailCfg = getEmailProviderConfig();
    assert.equal(gmailCfg.configured, true);
    assert.equal(gmailCfg.provider, 'gmail_smtp');
    assert.equal(gmailCfg.smtpHost, 'smtp.gmail.com');
    assert.equal(gmailCfg.smtpPort, 587);
    assert.equal(gmailCfg.smtpSecure, false, 'Port 587 must use STARTTLS (secure: false)');
    assert.equal(gmailCfg.requireTLS, true, 'Port 587 must enforce requireTLS: true');
    assert.equal(gmailCfg.smtpPass, 'abcdefghijklmnop', 'Must strip spaces from Google App Password');
    assert.equal(gmailCfg.from, 'Meridian Hire <talent.team@gmail.com>');

    // Even if SMTP_SECURE=true is misconfigured on smtp.gmail.com:587, STARTTLS is enforced
    delete process.env['GMAIL_USER'];
    delete process.env['GMAIL_APP_PASSWORD'];
    process.env['SMTP_HOST'] = 'smtp.gmail.com';
    process.env['SMTP_PORT'] = '587';
    process.env['SMTP_SECURE'] = 'true';
    process.env['SMTP_USER'] = 'sender@gmail.com';
    process.env['SMTP_PASS'] = 'wxyz 1234 abcd 5678';
    const genericGmail = getEmailProviderConfig();
    assert.equal(genericGmail.provider, 'gmail_smtp');
    assert.equal(genericGmail.smtpSecure, false);
    assert.equal(genericGmail.requireTLS, true);
    assert.equal(genericGmail.smtpPass, 'wxyz1234abcd5678');

    // Partial config: GMAIL_USER set without GMAIL_APP_PASSWORD flags exact missing field
    delete process.env['SMTP_HOST'];
    delete process.env['SMTP_PORT'];
    delete process.env['SMTP_SECURE'];
    delete process.env['SMTP_USER'];
    delete process.env['SMTP_PASS'];
    process.env['GMAIL_USER'] = 'hiremeridian7@gmail.com';
    process.env['GMAIL_APP_PASSWORD'] = '';
    const partialCfg = getEmailProviderConfig();
    assert.equal(partialCfg.configured, false);
    assert.equal(partialCfg.gmailUserConfigured, true);
    assert.equal(partialCfg.appPasswordConfigured, false);
    assert.ok(partialCfg.missingFields.includes('GMAIL_APP_PASSWORD'));
    assert.ok(partialCfg.configIssue?.includes('GMAIL_APP_PASSWORD'));
  } finally {
    for (const [k, v] of Object.entries(envBackup)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
  console.log('  ✓ Gmail SMTP enforces smtp.gmail.com:587 STARTTLS and normalizes Google App Passwords');

  // 6. Never mark 'sent' unless provider explicitly accepts recipient; record provider_response on success
  const gmailCandEmail = `real.candidate.${suffix}@gmail.com`;
  const gmailCandId = Number(
    db
      .prepare('INSERT INTO candidates (user_id, full_name, email, years_experience) VALUES (NULL, ?, ?, 5)')
      .run(`Rohan Kulkarni ${suffix}`, gmailCandEmail).lastInsertRowid,
  );
  createdIds.candidates.push(gmailCandId);

  setEmailTransportForTests(async () => ({
    provider: 'gmail_smtp',
    messageId: `<rej-${suffix}@gmail.com>`,
    response: '550 5.1.1 Mailbox unavailable',
    accepted: [],
    rejected: [gmailCandEmail],
  }));

  const rejectedKey = `test-reject-check-${jobId}-${gmailCandId}-${suffix}`;
  const rejectedRes = await queueCandidateEmail({
    eventType: 'candidate_shortlisted',
    jobId,
    candidateId: gmailCandId,
    triggeredByUserId: recUserId,
    idempotencyKey: rejectedKey,
    sendSync: true,
  });
  assert.ok(rejectedRes.notificationId);
  createdIds.emailNotifications.push(rejectedRes.notificationId!);
  assert.equal(rejectedRes.recipientEmail, gmailCandEmail, 'Must target candidate exact @gmail.com address from DB');
  assert.equal(rejectedRes.status, 'failed', 'Must NOT mark sent if provider rejects recipient');

  // Regression: empty accepted[] with empty rejected[] must STILL fail honestly (never marked 'sent')
  setEmailTransportForTests(async () => ({
    provider: 'gmail_smtp',
    messageId: `<empty-acc-${suffix}@gmail.com>`,
    response: '250 OK',
    accepted: [],
    rejected: [],
  }));
  const emptyAccRes = await dispatchEmailNotificationById(rejectedRes.notificationId!);
  assert.equal(emptyAccRes.status, 'failed', 'Must NOT mark sent when provider returns empty accepted[]');
  assert.ok(emptyAccRes.errorMessage?.includes('did not confirm acceptance'));

  // Retry with real-style SMTP acceptance response
  setEmailTransportForTests(async (payload) => {
    assert.equal(payload.to, gmailCandEmail);
    return {
      provider: 'gmail_smtp',
      messageId: `<acc-${suffix}@gmail.com>`,
      response: '250 2.0.0 OK 1734548000-gsmtp',
      accepted: [gmailCandEmail],
      rejected: [],
    };
  });
  const acceptedRes = await dispatchEmailNotificationById(rejectedRes.notificationId!);
  assert.equal(acceptedRes.status, 'sent');
  assert.equal(acceptedRes.provider, 'gmail_smtp');
  assert.equal(acceptedRes.providerResponse, '250 2.0.0 OK 1734548000-gsmtp');

  const stored = db
    .prepare('SELECT recipient_email, provider, provider_response, status FROM email_notifications WHERE id = ?')
    .get(rejectedRes.notificationId!) as {
    recipient_email: string;
    provider: string;
    provider_response: string;
    status: string;
  };
  assert.equal(stored.recipient_email, gmailCandEmail);
  assert.equal(stored.provider, 'gmail_smtp');
  assert.equal(stored.provider_response, '250 2.0.0 OK 1734548000-gsmtp');
  assert.equal(stored.status, 'sent');
  console.log('  ✓ Provider acceptance verified and exact SMTP response persisted for @gmail.com recipient');

  // 7. Recruiter safety guard: never fall back to a linked non-candidate user's email
  const mislinkedCandEmail = `real.only.cand.${suffix}@gmail.com`;
  const mislinkedCandId = Number(
    db
      .prepare('INSERT INTO candidates (user_id, full_name, email, years_experience) VALUES (?, ?, ?, 3)')
      .run(recUserId, `Mislinked Check ${suffix}`, mislinkedCandEmail).lastInsertRowid,
  );
  createdIds.candidates.push(mislinkedCandId);
  const guardKey = `test-guard-${jobId}-${mislinkedCandId}-${suffix}`;
  const guardRes = await queueCandidateEmail({
    eventType: 'candidate_shortlisted',
    jobId,
    candidateId: mislinkedCandId,
    triggeredByUserId: recUserId,
    idempotencyKey: guardKey,
    sendSync: true,
  });
  assert.ok(guardRes.notificationId);
  createdIds.emailNotifications.push(guardRes.notificationId!);
  assert.equal(guardRes.recipientEmail, mislinkedCandEmail, 'Must never use linked recruiter email');
  assert.notEqual(guardRes.recipientEmail, recruiterEmail);
  console.log('  ✓ Safety guard ensures recruiter email is never used as candidate recipient');

  // 8. End-to-end application-scoped recipient resolution for Google OAuth + email/password accounts
  const googleLoginEmail = `google.cand.${suffix}@gmail.com`;
  const googleUserId = Number(
    db
      .prepare(
        `INSERT INTO users (full_name, email, password_hash, role, is_active, email_verified, google_sub, google_email, auth_provider)
         VALUES (?, ?, 'test-hash', 'candidate', 1, 1, ?, ?, 'google')`,
      )
      .run(`Google Candidate ${suffix}`, googleLoginEmail, `gsub-${suffix}`, googleLoginEmail).lastInsertRowid,
  );
  createdIds.users.push(googleUserId);
  const googleCandId = Number(
    db
      .prepare('INSERT INTO candidates (user_id, full_name, email, years_experience) VALUES (?, ?, ?, 4)')
      .run(googleUserId, `Google Candidate ${suffix}`, `stale.profile.${suffix}@old.test`).lastInsertRowid,
  );
  createdIds.candidates.push(googleCandId);
  const resumeId = Number(
    db
      .prepare(
        `INSERT INTO resumes (candidate_id, uploaded_by_user_id, original_filename, stored_filename, mime_type, file_size_bytes, sha256_hash, parse_status)
         VALUES (?, ?, 'test-google.pdf', 'test-google.pdf', 'application/pdf', 1024, ?, 'parsed')`,
      )
      .run(googleCandId, googleUserId, `sha-${suffix}`).lastInsertRowid,
  );
  const appId = Number(
    db
      .prepare("INSERT INTO applications (job_id, candidate_id, resume_id, status) VALUES (?, ?, ?, 'shortlisted')")
      .run(jobId, googleCandId, resumeId).lastInsertRowid,
  );
  try {
    setEmailTransportForTests(async (payload) => ({
      provider: 'gmail_smtp',
      messageId: `<google-app-${suffix}@gmail.com>`,
      response: '250 2.0.0 OK',
      accepted: [payload.to],
      rejected: [],
    }));
    const gRes = await queueCandidateEmail({
      eventType: 'candidate_shortlisted',
      jobId,
      candidateId: googleCandId,
      applicationId: appId,
      triggeredByUserId: recUserId,
      idempotencyKey: `test-google-app-${jobId}-${googleCandId}-${suffix}`,
      sendSync: true,
    });
    assert.ok(gRes.notificationId);
    createdIds.emailNotifications.push(gRes.notificationId!);
    assert.equal(gRes.recipientEmail, googleLoginEmail, 'Must resolve candidate verified Google login email from application');
    assert.equal(gRes.status, 'sent');
  } finally {
    db.prepare('DELETE FROM applications WHERE id = ?').run(appId);
    db.prepare('DELETE FROM resumes WHERE id = ?').run(resumeId);
  }
  console.log('  ✓ Application-linked Google OAuth candidate resolves exact registered Gmail login email');

  console.log('[TEST:EMAIL] All email notification tests passed!');
}

try {
  await run();
} finally {
  cleanup();
}
