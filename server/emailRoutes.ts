import express from 'express';
import { db, logAudit } from './db.ts';
import { requireAuth, requireRole } from './security.ts';
import {
  dispatchEmailNotificationById,
  getEmailProviderConfig,
  verifyEmailTransport,
} from './emailService.ts';

export const emailRouter = express.Router();

emailRouter.get('/status', requireAuth, requireRole('admin', 'recruiter'), (_req, res) => {
  const cfg = getEmailProviderConfig();
  res.json({
    configured: cfg.configured,
    provider: cfg.provider,
    host: cfg.configured ? (cfg.provider === 'resend' ? 'api.resend.com' : cfg.smtpHost) : null,
    port: cfg.configured ? (cfg.provider === 'resend' ? 443 : cfg.smtpPort) : null,
    starttls: cfg.configured ? cfg.requireTLS || !cfg.smtpSecure : false,
    from: cfg.configured ? cfg.from : null,
    isGmailSmtp: cfg.isGmailSmtp,
    gmailUserConfigured: cfg.gmailUserConfigured,
    appPasswordConfigured: cfg.appPasswordConfigured,
    missingFields: cfg.missingFields,
    configIssue: cfg.configIssue,
  });
});

emailRouter.post('/verify', requireAuth, requireRole('admin', 'recruiter'), async (req, res) => {
  const result = await verifyEmailTransport();
  logAudit(
    req.user!.id,
    'EMAIL_VERIFY',
    'email_transport',
    null,
    `SMTP verify (${result.provider || 'unconfigured'}): ${result.ok ? 'OK' : result.message}`,
  );
  res.status(result.ok ? 200 : 502).json(result);
});

emailRouter.get('/notifications', requireAuth, (req, res) => {
  const isCandidate = req.user!.role === 'candidate';
  const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const jobId = req.query.jobId ? Number(req.query.jobId) : null;
  const candidateId = req.query.candidateId ? Number(req.query.candidateId) : null;

  const clauses: string[] = [];
  const params: Array<string | number> = [];

  if (isCandidate) {
    clauses.push('e.candidate_id = ?');
    params.push(req.user!.candidateId ?? -1);
  } else {
    if (jobId && Number.isInteger(jobId)) {
      clauses.push('e.job_id = ?');
      params.push(jobId);
    }
    if (candidateId && Number.isInteger(candidateId)) {
      clauses.push('e.candidate_id = ?');
      params.push(candidateId);
    }
  }

  if (['pending', 'sent', 'failed'].includes(statusFilter)) {
    clauses.push('e.status = ?');
    params.push(statusFilter);
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT e.id, e.event_type, e.job_id, e.candidate_id, e.application_id, e.interview_id,
              e.recipient_email, e.recipient_name, e.subject, e.status, e.provider,
              e.provider_message_id, e.provider_response, e.error_message, e.attempt_count,
              e.sent_at, e.created_at, e.updated_at,
              j.title AS job_title,
              COALESCE(r.company_name, 'Meridian Hire') AS company_name
       FROM email_notifications e
       LEFT JOIN jobs j ON j.id = e.job_id
       LEFT JOIN recruiters r ON r.id = j.recruiter_id
       ${where}
       ORDER BY e.created_at DESC
       LIMIT 200`,
    )
    .all(...params);

  const summaryRow = isCandidate
    ? (db
        .prepare(
          `SELECT
             SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS sent_count,
             SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_count,
             SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed_count
           FROM email_notifications
           WHERE candidate_id = ?`,
        )
        .get(req.user!.candidateId ?? -1) as {
        sent_count: number | null;
        pending_count: number | null;
        failed_count: number | null;
      })
    : (db
        .prepare(
          `SELECT
             SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS sent_count,
             SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_count,
             SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed_count
           FROM email_notifications`,
        )
        .get() as {
        sent_count: number | null;
        pending_count: number | null;
        failed_count: number | null;
      });

  res.json({
    notifications: rows,
    counts: {
      sent: summaryRow?.sent_count || 0,
      pending: summaryRow?.pending_count || 0,
      failed: summaryRow?.failed_count || 0,
    },
  });
});

emailRouter.post(
  '/notifications/:id/retry',
  requireAuth,
  requireRole('admin', 'recruiter'),
  async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid notification ID.' });
      return;
    }

    const existing = db
      .prepare('SELECT id, status, recipient_email FROM email_notifications WHERE id = ?')
      .get(id) as { id: number; status: string; recipient_email: string } | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Email notification record not found.' });
      return;
    }
    if (existing.status === 'sent') {
      res.status(409).json({ error: 'This email has already been accepted by the provider.' });
      return;
    }

    try {
      const result = await dispatchEmailNotificationById(id);
      logAudit(
        req.user!.id,
        'EMAIL_RETRY',
        'email_notification',
        id,
        `Retried email to ${existing.recipient_email}: ${result.status}${result.providerResponse ? ` (${result.providerResponse})` : ''}.`,
      );
      if (result.status === 'failed') {
        res.status(502).json({
          error: result.errorMessage || 'Email retry failed.',
          notification: result,
        });
        return;
      }
      res.json({ ok: true, notification: result });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to retry email.' });
    }
  },
);
