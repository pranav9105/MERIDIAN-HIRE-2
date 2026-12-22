import nodemailer from 'nodemailer';
import type SMTPTransport from 'nodemailer/lib/smtp-transport/index.js';
import { db, logAudit, notifyUser } from './db.ts';
import { renderEmailTemplate, type EmailEventType } from './emailTemplates.ts';

export type EmailProviderName = 'gmail_smtp' | 'smtp' | 'resend';

export interface EmailSendResult {
  provider: EmailProviderName;
  messageId: string;
  response?: string;
  accepted?: string[];
  rejected?: string[];
}

export type EmailTransportOverride = (payload: {
  to: string;
  subject: string;
  html: string;
  text: string;
  idempotencyKey?: string;
}) => Promise<EmailSendResult>;

let transportOverrideForTests: EmailTransportOverride | null = null;

/**
 * Allows automated tests to verify queuing, idempotency, acceptance checks, DB tracking,
 * and retry logic without fabricating production delivery. Always null in production.
 */
export function setEmailTransportForTests(override: EmailTransportOverride | null): void {
  transportOverrideForTests = override;
}

export interface EmailProviderConfig {
  configured: boolean;
  provider: EmailProviderName | null;
  from: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  requireTLS: boolean;
  smtpUser: string;
  smtpPass: string;
  resendApiKey: string;
  isGmailSmtp: boolean;
  gmailUserConfigured: boolean;
  appPasswordConfigured: boolean;
  missingFields: string[];
  configIssue: string | null;
}

function normalizeAppPassword(raw: string, isGmail: boolean): string {
  // Google displays App Passwords as "xxxx xxxx xxxx xxxx"; strip whitespace for Gmail SMTP auth
  return isGmail ? raw.replace(/\s+/g, '') : raw;
}

function isPlaceholderSender(addr: string): boolean {
  const lower = addr.toLowerCase();
  return !addr.trim() || lower.includes('example.com') || lower.includes('no-reply@meridianhire.io');
}

export function getEmailProviderConfig(): EmailProviderConfig {
  const rawFrom = (process.env['EMAIL_FROM'] || '').trim();
  const gmailUser = (process.env['GMAIL_USER'] || '').trim();
  const gmailAppPassword = process.env['GMAIL_APP_PASSWORD'] || '';
  const resendApiKey = (process.env['RESEND_API_KEY'] || '').trim();
  const rawSmtpHost = (process.env['SMTP_HOST'] || '').trim();
  const rawSmtpPort = Number(process.env['SMTP_PORT'] || 587);
  const rawSmtpUser = (process.env['SMTP_USER'] || '').trim();
  const rawSmtpPass = process.env['SMTP_PASS'] || '';
  const requested = (process.env['EMAIL_PROVIDER'] || '').trim().toLowerCase();

  const hasDedicatedGmail = Boolean(gmailUser && gmailAppPassword.replace(/\s+/g, ''));
  const hasGenericSmtp = Boolean(rawSmtpHost && rawSmtpUser && rawSmtpPass);
  const hasResend = Boolean(resendApiKey);

  let provider: EmailProviderName | null = null;
  let smtpHost = rawSmtpHost;
  let smtpPort = Number.isFinite(rawSmtpPort) && rawSmtpPort > 0 ? rawSmtpPort : 587;
  let smtpUser = rawSmtpUser;
  let smtpPass = rawSmtpPass;

  const isGmailHost = rawSmtpHost.toLowerCase() === 'smtp.gmail.com';
  const useDedicatedGmail =
    ((requested === 'gmail' || requested === 'gmail_smtp') && hasDedicatedGmail) ||
    (requested === 'smtp' && !hasGenericSmtp && hasDedicatedGmail) ||
    (!['resend', 'gmail', 'gmail_smtp', 'smtp'].includes(requested) && hasDedicatedGmail);
  const useGenericSmtp =
    !useDedicatedGmail &&
    ((requested === 'smtp' && hasGenericSmtp) ||
      ((requested === 'gmail' || requested === 'gmail_smtp') && !hasDedicatedGmail && hasGenericSmtp) ||
      (!['resend', 'gmail', 'gmail_smtp', 'smtp'].includes(requested) && !hasDedicatedGmail && hasGenericSmtp));

  if (requested === 'resend' && hasResend) {
    provider = 'resend';
  } else if (useDedicatedGmail) {
    provider = 'gmail_smtp';
    smtpHost = 'smtp.gmail.com';
    smtpPort = 587;
    smtpUser = gmailUser;
    smtpPass = normalizeAppPassword(gmailAppPassword, true);
  } else if (useGenericSmtp) {
    provider = isGmailHost ? 'gmail_smtp' : 'smtp';
    smtpHost = rawSmtpHost;
    smtpPort = Number.isFinite(rawSmtpPort) && rawSmtpPort > 0 ? rawSmtpPort : 587;
    smtpUser = rawSmtpUser;
    smtpPass = normalizeAppPassword(rawSmtpPass, isGmailHost);
  } else if (hasResend) {
    provider = 'resend';
  }

  const isGmailSmtp = provider === 'gmail_smtp' || smtpHost.toLowerCase() === 'smtp.gmail.com';

  // For Gmail SMTP on port 587, always use STARTTLS (secure: false + requireTLS: true)
  let smtpSecure = false;
  let requireTLS = false;
  if (isGmailSmtp && smtpPort === 587) {
    smtpSecure = false;
    requireTLS = true;
  } else if (smtpPort === 465) {
    smtpSecure = true;
    requireTLS = false;
  } else {
    smtpSecure = String(process.env['SMTP_SECURE'] || '').toLowerCase() === 'true';
    requireTLS = !smtpSecure && smtpPort === 587;
  }

  // Gmail SMTP requires the From address to match the authenticated sender account
  const from =
    isGmailSmtp && smtpUser && isPlaceholderSender(rawFrom)
      ? `Meridian Hire <${smtpUser}>`
      : rawFrom || (smtpUser ? `Meridian Hire <${smtpUser}>` : 'Meridian Hire <no-reply@meridianhire.io>');

  const gmailUserConfigured = Boolean(gmailUser);
  const appPasswordConfigured = Boolean(gmailAppPassword.replace(/\s+/g, ''));
  const missingFields: string[] = [];
  let configIssue: string | null = null;

  if (!provider) {
    if (gmailUserConfigured && !appPasswordConfigured) {
      missingFields.push('GMAIL_APP_PASSWORD');
      configIssue = `GMAIL_USER (${gmailUser}) is set, but GMAIL_APP_PASSWORD is missing. Add your 16-character Google App Password to .env (or Settings > Secrets) and restart the backend.`;
    } else if (!gmailUserConfigured && appPasswordConfigured) {
      missingFields.push('GMAIL_USER');
      configIssue =
        'GMAIL_APP_PASSWORD is set, but GMAIL_USER is missing. Set GMAIL_USER=hiremeridian7@gmail.com in .env (or Settings > Secrets) and restart the backend.';
    } else if (requested === 'resend') {
      missingFields.push('RESEND_API_KEY');
      configIssue =
        'EMAIL_PROVIDER is set to resend, but RESEND_API_KEY is missing. Set RESEND_API_KEY in .env (or Settings > Secrets) and restart the backend.';
    } else if (requested === 'smtp' && (rawSmtpHost || rawSmtpUser || rawSmtpPass)) {
      if (!rawSmtpHost) missingFields.push('SMTP_HOST');
      if (!rawSmtpUser) missingFields.push('SMTP_USER');
      if (!rawSmtpPass) missingFields.push('SMTP_PASS');
      configIssue = `SMTP configuration is incomplete. Missing: ${missingFields.join(', ')}.`;
    } else {
      missingFields.push('GMAIL_USER', 'GMAIL_APP_PASSWORD');
      configIssue =
        'Gmail SMTP is not configured. Set GMAIL_USER and GMAIL_APP_PASSWORD (16-character Google App Password for smtp.gmail.com:587 STARTTLS) in .env or Settings > Secrets, then restart the backend.';
    }
  }

  return {
    configured: Boolean(provider),
    provider,
    from,
    smtpHost,
    smtpPort,
    smtpSecure,
    requireTLS,
    smtpUser,
    smtpPass,
    resendApiKey,
    isGmailSmtp,
    gmailUserConfigured,
    appPasswordConfigured,
    missingFields,
    configIssue,
  };
}

function buildSmtpTransportOptions(cfg: EmailProviderConfig): SMTPTransport.Options {
  return {
    host: cfg.smtpHost,
    port: cfg.smtpPort,
    secure: cfg.smtpSecure,
    requireTLS: cfg.requireTLS,
    auth: {
      user: cfg.smtpUser,
      pass: cfg.smtpPass,
    },
    tls: {
      minVersion: 'TLSv1.2',
      servername: cfg.smtpHost,
    },
    connectionTimeout: 12_000,
    greetingTimeout: 12_000,
    socketTimeout: 20_000,
  };
}

function getAppBaseUrl(): string {
  return (process.env['APP_URL'] || `http://localhost:${process.env['PORT'] || 3000}`).replace(/\/+$/, '');
}

/**
 * Formats actionable SMTP error messages without exposing credentials.
 */
function formatSmtpError(err: unknown, cfg: EmailProviderConfig): string {
  const raw = err instanceof Error ? err.message : 'Email delivery failed.';
  const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  if (cfg.isGmailSmtp && (/534|Application-specific password required|WebLoginRequired/i.test(raw))) {
    return 'Gmail SMTP requires 2-Step Verification and a 16-character Google App Password in GMAIL_APP_PASSWORD (regular Gmail passwords are rejected).';
  }
  if (
    cfg.isGmailSmtp &&
    (code === 'EAUTH' || /535|Invalid login|Username and Password not accepted|BadCredentials/i.test(raw))
  ) {
    return 'Gmail SMTP authentication failed (535). Verify GMAIL_USER matches the exact Gmail account and GMAIL_APP_PASSWORD is a valid 16-character Google App Password (with 2-Step Verification enabled).';
  }
  if (code === 'ETIMEDOUT' || /ETIMEDOUT|timeout/i.test(raw)) {
    return `Connection to ${cfg.smtpHost}:${cfg.smtpPort} timed out. Check outbound network access to port ${cfg.smtpPort} (STARTTLS) and try again.`;
  }
  if (code === 'ECONNECTION' || code === 'ESOCKET' || /ECONNREFUSED|ENETUNREACH/i.test(raw)) {
    return `Could not connect to SMTP server ${cfg.smtpHost}:${cfg.smtpPort}. Verify the host, port, and outbound firewall rules.`;
  }
  if (code === 'ENOTFOUND' || /ENOTFOUND|getaddrinfo/i.test(raw)) {
    return `Could not resolve SMTP host "${cfg.smtpHost}". Check your SMTP_HOST setting and network DNS.`;
  }
  return raw.slice(0, 500);
}

/**
 * Performs a real SMTP STARTTLS handshake and authentication check without sending any email.
 */
export async function verifyEmailTransport(): Promise<{
  ok: boolean;
  provider: EmailProviderName | null;
  host: string | null;
  port: number | null;
  starttls: boolean;
  from: string;
  message: string;
}> {
  const cfg = getEmailProviderConfig();
  if (!cfg.configured || !cfg.provider) {
    return {
      ok: false,
      provider: null,
      host: null,
      port: null,
      starttls: false,
      from: cfg.from,
      message:
        cfg.configIssue ||
        'Email provider is not configured. Add GMAIL_USER and GMAIL_APP_PASSWORD (for smtp.gmail.com:587 STARTTLS) in .env or Settings > Secrets.',
    };
  }

  if (cfg.provider === 'resend') {
    return {
      ok: true,
      provider: 'resend',
      host: 'api.resend.com',
      port: 443,
      starttls: true,
      from: cfg.from,
      message: 'Resend API key is configured. Live delivery will be verified on the next send attempt.',
    };
  }

  const transporter = nodemailer.createTransport(buildSmtpTransportOptions(cfg));
  try {
    await transporter.verify();
    return {
      ok: true,
      provider: cfg.provider,
      host: cfg.smtpHost,
      port: cfg.smtpPort,
      starttls: cfg.requireTLS || !cfg.smtpSecure,
      from: cfg.from,
      message: `Connected and authenticated with ${cfg.smtpHost}:${cfg.smtpPort}${cfg.requireTLS ? ' (STARTTLS)' : ''}.`,
    };
  } catch (err) {
    return {
      ok: false,
      provider: cfg.provider,
      host: cfg.smtpHost,
      port: cfg.smtpPort,
      starttls: cfg.requireTLS || !cfg.smtpSecure,
      from: cfg.from,
      message: formatSmtpError(err, cfg),
    };
  } finally {
    transporter.close();
  }
}

async function sendViaConfiguredProvider(payload: {
  to: string;
  subject: string;
  html: string;
  text: string;
  idempotencyKey?: string;
}): Promise<EmailSendResult> {
  if (transportOverrideForTests) {
    return transportOverrideForTests(payload);
  }

  const cfg = getEmailProviderConfig();
  if (!cfg.configured || !cfg.provider) {
    throw new Error(
      cfg.configIssue ||
        'Gmail SMTP is not configured. Set GMAIL_USER and GMAIL_APP_PASSWORD (16-char Google App Password for smtp.gmail.com:587 STARTTLS) in .env or Settings > Secrets.',
    );
  }

  if (cfg.provider === 'resend') {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.resendApiKey}`,
          'Content-Type': 'application/json',
          ...(payload.idempotencyKey ? { 'Idempotency-Key': payload.idempotencyKey } : {}),
        },
        body: JSON.stringify({
          from: cfg.from,
          to: [payload.to],
          subject: payload.subject,
          html: payload.html,
          text: payload.text,
        }),
        signal: controller.signal,
      });
      const body = (await res.json().catch(() => null)) as
        | { id?: string; message?: string; error?: { message?: string } }
        | null;
      if (!res.ok || !body?.id) {
        const msg = body?.message || body?.error?.message || `Resend API error (HTTP ${res.status}).`;
        throw new Error(msg);
      }
      return {
        provider: 'resend',
        messageId: body.id,
        response: `Resend accepted (id=${body.id})`,
        accepted: [payload.to],
        rejected: [],
      };
    } finally {
      clearTimeout(timer);
    }
  }

  // Gmail SMTP (smtp.gmail.com:587 STARTTLS) or generic SMTP via nodemailer
  const transporter = nodemailer.createTransport(buildSmtpTransportOptions(cfg));
  try {
    const info = await transporter.sendMail({
      from: cfg.from,
      to: payload.to,
      subject: payload.subject,
      html: payload.html,
      text: payload.text,
      headers: payload.idempotencyKey
        ? { 'X-Entity-Ref-ID': payload.idempotencyKey }
        : undefined,
    });

    const accepted = (info.accepted || []).map((a) => String(a).toLowerCase());
    const rejected = (info.rejected || []).map((r) => String(r).toLowerCase());

    return {
      provider: cfg.provider,
      messageId: info.messageId || `${cfg.provider}-${Date.now()}`,
      response: typeof info.response === 'string' ? info.response.slice(0, 500) : undefined,
      // Always pass arrays verbatim so an empty info.accepted = [] fails verification honestly
      accepted,
      rejected,
    };
  } catch (err) {
    throw new Error(formatSmtpError(err, cfg));
  } finally {
    transporter.close();
  }
}

function assertProviderAcceptedRecipient(recipientEmail: string, sent: EmailSendResult): void {
  const target = recipientEmail.trim().toLowerCase();
  const rejected = (sent.rejected || []).map((r) => r.trim().toLowerCase());
  if (rejected.some((r) => r.includes(target))) {
    throw new Error(`Email provider rejected recipient ${recipientEmail}. ${sent.response || ''}`.trim());
  }
  if (Array.isArray(sent.accepted)) {
    const accepted = sent.accepted.map((a) => a.trim().toLowerCase());
    if (!accepted.some((a) => a.includes(target))) {
      throw new Error(
        `Email provider did not confirm acceptance for ${recipientEmail}. ${sent.response || ''}`.trim(),
      );
    }
  }
}

export async function dispatchEmailNotificationById(notificationId: number): Promise<{
  id: number;
  status: 'sent' | 'failed';
  provider: string | null;
  providerMessageId: string | null;
  providerResponse: string | null;
  errorMessage: string | null;
}> {
  const row = db
    .prepare(
      `SELECT id, recipient_email, subject, body_html, body_text, attempt_count,
              event_type, candidate_id, triggered_by_user_id, idempotency_key
       FROM email_notifications WHERE id = ?`,
    )
    .get(notificationId) as
    | {
        id: number;
        recipient_email: string;
        subject: string;
        body_html: string;
        body_text: string;
        attempt_count: number;
        event_type: string;
        candidate_id: number | null;
        triggered_by_user_id: number | null;
        idempotency_key: string;
      }
    | undefined;

  if (!row) {
    throw new Error('Email notification record not found.');
  }

  const nextAttempts = row.attempt_count + 1;

  try {
    const sent = await sendViaConfiguredProvider({
      to: row.recipient_email,
      subject: row.subject,
      html: row.body_html,
      text: row.body_text,
      idempotencyKey: row.idempotency_key,
    });

    // Strictly confirm provider accepted the exact candidate recipient address before marking 'sent'
    assertProviderAcceptedRecipient(row.recipient_email, sent);

    const providerResponse = sent.response
      ? sent.response.slice(0, 500)
      : `Accepted by ${sent.provider} (${sent.messageId})`;

    db.prepare(
      `UPDATE email_notifications
       SET status = 'sent', provider = ?, provider_message_id = ?, provider_response = ?,
           error_message = NULL, attempt_count = ?, sent_at = datetime('now'), updated_at = datetime('now')
       WHERE id = ?`,
    ).run(sent.provider, sent.messageId, providerResponse, nextAttempts, notificationId);

    console.log(
      `[EMAIL] Sent ${row.event_type} #${notificationId} to ${row.recipient_email} via ${sent.provider} (${providerResponse})`,
    );

    return {
      id: notificationId,
      status: 'sent',
      provider: sent.provider,
      providerMessageId: sent.messageId,
      providerResponse,
      errorMessage: null,
    };
  } catch (err) {
    const errMsg = (err instanceof Error ? err.message : 'Email delivery failed.').slice(0, 500);
    const providerLabel = getEmailProviderConfig().provider || 'unconfigured';
    db.prepare(
      `UPDATE email_notifications
       SET status = 'failed', provider = ?, provider_response = NULL, error_message = ?,
           attempt_count = ?, updated_at = datetime('now')
       WHERE id = ?`,
    ).run(providerLabel, errMsg, nextAttempts, notificationId);

    console.warn(`[EMAIL] Failed ${row.event_type} #${notificationId} (${providerLabel}): ${errMsg}`);

    return {
      id: notificationId,
      status: 'failed',
      provider: providerLabel,
      providerMessageId: null,
      providerResponse: null,
      errorMessage: errMsg,
    };
  }
}

export interface TriggerCandidateEmailInput {
  eventType: EmailEventType;
  jobId: number;
  candidateId: number;
  applicationId?: number | null;
  interviewId?: number | null;
  triggeredByUserId: number | null;
  idempotencyKey: string;
  statusLabel?: string;
  interviewType?: string;
  scheduledAt?: string;
  durationMinutes?: number;
  locationOrLink?: string;
  notes?: string;
  inAppTitle?: string;
  inAppMessage?: string;
  sendSync?: boolean;
}

/**
 * Looks up the candidate's real registered email strictly from the candidate database record
 * (never recruiter email, never hardcoded, never using candidate's OAuth login token),
 * creates an in-app notification if linked to a user account, enforces idempotency so duplicate
 * emails are never sent, persists the pending row, and dispatches asynchronously via Gmail SMTP /
 * configured provider (or synchronously when requested).
 */
export async function queueCandidateEmail(input: TriggerCandidateEmailInput): Promise<{
  notificationId: number | null;
  skippedDuplicate: boolean;
  recipientEmail?: string;
  status?: 'pending' | 'sent' | 'failed';
}> {
  const existing = db
    .prepare('SELECT id, status, recipient_email FROM email_notifications WHERE idempotency_key = ?')
    .get(input.idempotencyKey) as
    | { id: number; status: 'pending' | 'sent' | 'failed'; recipient_email: string }
    | undefined;

  if (existing && (existing.status === 'sent' || existing.status === 'pending')) {
    return {
      notificationId: existing.id,
      skippedDuplicate: true,
      recipientEmail: existing.recipient_email,
      status: existing.status,
    };
  }

  // Resolve candidate strictly from the actual application when applicationId is provided
  // (ensuring the email always goes to the applicant's registered Google or email/password login email).
  type ResolvedCandidate = {
    id: number;
    user_id: number | null;
    full_name: string;
    candidate_email: string;
    user_email: string | null;
    google_email: string | null;
    email_verified: number | null;
    auth_provider: string | null;
    user_role: string | null;
    job_id?: number;
  };

  let cand: ResolvedCandidate | undefined;
  let resolvedViaApplication = false;

  if (input.applicationId) {
    const fromApp = db
      .prepare(
        `SELECT a.job_id, c.id, c.user_id, c.full_name, c.email AS candidate_email,
                u.email AS user_email, u.google_email, u.email_verified, u.auth_provider, u.role AS user_role
         FROM applications a
         JOIN candidates c ON c.id = a.candidate_id
         LEFT JOIN users u ON u.id = c.user_id
         WHERE a.id = ?`,
      )
      .get(input.applicationId) as ResolvedCandidate | undefined;
    if (fromApp && fromApp.job_id === input.jobId && fromApp.id === input.candidateId) {
      cand = fromApp;
      resolvedViaApplication = true;
    }
  }

  if (!cand) {
    cand = db
      .prepare(
        `SELECT c.id, c.user_id, c.full_name, c.email AS candidate_email,
                u.email AS user_email, u.google_email, u.email_verified, u.auth_provider, u.role AS user_role
         FROM candidates c
         LEFT JOIN users u ON u.id = c.user_id
         WHERE c.id = ?`,
      )
      .get(input.candidateId) as ResolvedCandidate | undefined;
  }

  if (!cand) {
    return { notificationId: null, skippedDuplicate: false };
  }

  // Never use a linked non-candidate account email (safety guard against recruiter mis-linking).
  // For both Google OAuth and email/password candidate accounts, prefer users.email (registered login email).
  const safeUserEmail = cand.user_role === 'candidate' ? cand.user_email?.trim() || null : null;
  const safeGoogleEmail =
    cand.user_role === 'candidate' && cand.email_verified === 1
      ? cand.google_email?.trim() || null
      : null;

  const recipientEmail = (safeUserEmail || safeGoogleEmail || cand.candidate_email)
    .trim()
    .toLowerCase();

  const recipientSource = safeUserEmail
    ? cand.auth_provider === 'google' || (cand.email_verified === 1 && safeGoogleEmail)
      ? 'verified_google_user'
      : 'registered_user_email'
    : safeGoogleEmail
      ? 'verified_google_email'
      : 'candidate_profile_email';

  if (!recipientEmail || !recipientEmail.includes('@')) {
    return { notificationId: null, skippedDuplicate: false };
  }

  // Look up real job + company + recruiter contact details (contact shown in footer only; NEVER used as To:)
  const job = db
    .prepare(
      `SELECT j.id, j.title, j.department, j.location,
              r.company_name, u.full_name AS recruiter_name, u.email AS recruiter_email
       FROM jobs j
       LEFT JOIN recruiters r ON r.id = j.recruiter_id
       LEFT JOIN users u ON u.id = r.user_id
       WHERE j.id = ?`,
    )
    .get(input.jobId) as
    | {
        id: number;
        title: string;
        department: string | null;
        location: string | null;
        company_name: string | null;
        recruiter_name: string | null;
        recruiter_email: string | null;
      }
    | undefined;

  const companyName = job?.company_name?.trim() || 'Meridian Hire';
  const jobTitle = job?.title?.trim() || 'Open Position';

  // Always create in-app notification for candidate portal
  if (cand.user_id && input.inAppTitle && input.inAppMessage) {
    notifyUser(cand.user_id, input.inAppTitle, input.inAppMessage);
  }

  const rendered = renderEmailTemplate(input.eventType, {
    candidateName: cand.full_name,
    jobTitle,
    companyName,
    department: job?.department,
    location: job?.location,
    recruiterName: job?.recruiter_name,
    recruiterEmail: job?.recruiter_email,
    statusLabel: input.statusLabel,
    appUrl: getAppBaseUrl(),
    interviewType: input.interviewType,
    scheduledAt: input.scheduledAt,
    durationMinutes: input.durationMinutes,
    locationOrLink: input.locationOrLink,
    notes: input.notes,
  });

  let notificationId: number;
  if (existing && existing.status === 'failed') {
    db.prepare(
      `UPDATE email_notifications
       SET status = 'pending', recipient_email = ?, subject = ?, body_html = ?, body_text = ?,
           error_message = NULL, provider_response = NULL, updated_at = datetime('now')
       WHERE id = ?`,
    ).run(recipientEmail, rendered.subject, rendered.html, rendered.text, existing.id);
    notificationId = existing.id;
  } else {
    const ins = db
      .prepare(
        `INSERT INTO email_notifications (
           event_type, job_id, candidate_id, application_id, interview_id,
           recipient_email, recipient_name, subject, body_html, body_text,
           status, idempotency_key, triggered_by_user_id
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      )
      .run(
        input.eventType,
        input.jobId,
        input.candidateId,
        input.applicationId ?? null,
        input.interviewId ?? null,
        recipientEmail,
        cand.full_name,
        rendered.subject,
        rendered.html,
        rendered.text,
        input.idempotencyKey,
        input.triggeredByUserId,
      );
    notificationId = Number(ins.lastInsertRowid);
  }

  logAudit(
    input.triggeredByUserId,
    'EMAIL_QUEUED',
    'email_notification',
    notificationId,
    `Queued ${input.eventType} email to ${recipientEmail} (${recipientSource}${resolvedViaApplication ? ', via application' : ''}) for "${jobTitle}".`,
  );

  if (input.sendSync) {
    const result = await dispatchEmailNotificationById(notificationId);
    return {
      notificationId,
      skippedDuplicate: false,
      recipientEmail,
      status: result.status,
    };
  }

  // Non-blocking asynchronous dispatch so recruiter UI never freezes
  setImmediate(() => {
    dispatchEmailNotificationById(notificationId).catch((err) => {
      console.error(`[EMAIL] Unexpected async dispatch error #${notificationId}:`, err);
    });
  });

  return {
    notificationId,
    skippedDuplicate: false,
    recipientEmail,
    status: 'pending',
  };
}
