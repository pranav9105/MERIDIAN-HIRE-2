export type EmailEventType =
  | 'application_submitted'
  | 'candidate_shortlisted'
  | 'candidate_rejected'
  | 'interview_scheduled'
  | 'interview_rescheduled'
  | 'interview_cancelled'
  | 'status_changed'
  | 'final_selection';

export interface EmailTemplateContext {
  candidateName: string;
  jobTitle: string;
  companyName: string;
  department?: string | null;
  location?: string | null;
  recruiterName?: string | null;
  recruiterEmail?: string | null;
  statusLabel?: string;
  appUrl: string;
  interviewType?: string;
  scheduledAt?: string;
  durationMinutes?: number;
  locationOrLink?: string;
  notes?: string;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function safeHref(url: string): string {
  if (/^https?:\/\//i.test(url)) return escapeHtml(url);
  return 'https://meridianhire.io';
}

function wrapEmailLayout(options: {
  eyebrow: string;
  heading: string;
  bodyHtml: string;
  ctaLabel: string;
  ctaUrl: string;
  recruiterName?: string | null;
  recruiterEmail?: string | null;
  companyName: string;
}): string {
  const contactBlock =
    options.recruiterName || options.recruiterEmail
      ? `<div style="margin-top:20px;padding:14px 16px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;">
           <p style="margin:0 0 4px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#64748B;">Recruitment Contact</p>
           <p style="margin:0;font-size:13px;color:#0F172A;">${escapeHtml(options.recruiterName || `${options.companyName} Talent Team`)}${
             options.recruiterEmail
               ? ` · <a href="mailto:${escapeHtml(options.recruiterEmail)}" style="color:#2563EB;text-decoration:none;">${escapeHtml(options.recruiterEmail)}</a>`
               : ''
           }</p>
         </div>`
      : '';

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(options.heading)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#F1F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0F172A;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F1F5F9;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#FFFFFF;border:1px solid #E2E8F0;border-radius:12px;overflow:hidden;">
            <!-- Header Brand Bar -->
            <tr>
              <td style="background-color:#101828;padding:24px 32px;">
                <table role="presentation" cellspacing="0" cellpadding="0">
                  <tr>
                    <td style="width:36px;height:36px;background:linear-gradient(135deg,#1E3A8A,#2563EB);border-radius:8px;text-align:center;vertical-align:middle;">
                      <span style="display:inline-block;color:#FFFFFF;font-weight:800;font-size:18px;line-height:36px;letter-spacing:-0.04em;">M</span>
                    </td>
                    <td style="padding-left:12px;">
                      <div style="font-size:15px;font-weight:700;letter-spacing:0.06em;color:#FFFFFF;">MERIDIAN HIRE</div>
                      <div style="font-size:11px;color:#94A3B8;margin-top:1px;">Intelligent Hiring. Better Decisions.</div>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <!-- Accent Strip -->
            <tr>
              <td style="height:3px;background:linear-gradient(90deg,#2563EB,#14B8A6);"></td>
            </tr>
            <!-- Main Content -->
            <tr>
              <td style="padding:32px;">
                <p style="margin:0 0 8px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#2563EB;">${escapeHtml(options.eyebrow)}</p>
                <h1 style="margin:0 0 18px;font-size:22px;font-weight:700;line-height:1.3;color:#0F172A;">${escapeHtml(options.heading)}</h1>
                <div style="font-size:14.5px;line-height:1.65;color:#334155;">
                  ${options.bodyHtml}
                </div>
                ${contactBlock}
                <div style="margin-top:26px;">
                  <a href="${safeHref(options.ctaUrl)}" style="display:inline-block;padding:12px 22px;background-color:#101828;color:#FFFFFF;text-decoration:none;font-size:13.5px;font-weight:600;border-radius:8px;">
                    ${escapeHtml(options.ctaLabel)}
                  </a>
                </div>
              </td>
            </tr>
            <!-- Footer -->
            <tr>
              <td style="background-color:#F8FAFC;border-top:1px solid #E2E8F0;padding:18px 32px;">
                <p style="margin:0;font-size:12px;color:#64748B;line-height:1.5;">
                  Sent automatically by <strong>Meridian Hire</strong> on behalf of ${escapeHtml(options.companyName)}.
                  Please do not reply directly to this automated message unless a recruitment contact is listed above.
                </p>
                <p style="margin:6px 0 0;font-size:11px;color:#94A3B8;">
                  © ${new Date().getFullYear()} Meridian Hire. All rights reserved.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function renderEmailTemplate(
  eventType: EmailEventType,
  ctx: EmailTemplateContext,
): RenderedEmail {
  const company = ctx.companyName?.trim() || 'Meridian Hire';
  const candidate = ctx.candidateName?.trim() || 'Candidate';
  const job = ctx.jobTitle?.trim() || 'the open position';
  const appUrl = ctx.appUrl || 'https://meridianhire.io';

  const contactText =
    ctx.recruiterName || ctx.recruiterEmail
      ? `\n\nRecruitment contact: ${ctx.recruiterName || `${company} Talent Team`}${ctx.recruiterEmail ? ` (${ctx.recruiterEmail})` : ''}`
      : '';

  switch (eventType) {
    case 'candidate_shortlisted': {
      const subject = `Congratulations! You are shortlisted at ${company}`;
      const bodyHtml = `
        <p style="margin:0 0 14px;">Dear ${escapeHtml(candidate)},</p>
        <p style="margin:0 0 14px;font-weight:600;color:#0F172A;">Congratulations!</p>
        <p style="margin:0 0 14px;">You have been shortlisted for the position of <strong>${escapeHtml(job)}</strong> at <strong>${escapeHtml(company)}</strong>.</p>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:18px 0;background:#F0FDF4;border:1px solid #BBF7D0;border-radius:8px;">
          <tr>
            <td style="padding:14px 16px;">
              <p style="margin:0;font-size:12px;color:#166534;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;">Application Status</p>
              <p style="margin:4px 0 0;font-size:15px;color:#14532D;font-weight:700;">Shortlisted — ${escapeHtml(job)}</p>
              ${ctx.location ? `<p style="margin:2px 0 0;font-size:12.5px;color:#166534;">${escapeHtml(company)} · ${escapeHtml(ctx.location)}</p>` : ''}
            </td>
          </tr>
        </table>
        <p style="margin:0 0 12px;">Your application has successfully passed the initial screening process.</p>
        <p style="margin:0 0 14px;">Please log in to Meridian Hire to view your application status and next steps.</p>
        <p style="margin:18px 0 0;">Best regards,<br /><strong>Meridian Hire Recruitment Team</strong></p>`;
      const text = `Dear ${candidate},\n\nCongratulations!\n\nYou have been shortlisted for the position of ${job} at ${company}.\n\nYour application has successfully passed the initial screening process.\n\nPlease log in to Meridian Hire to view your application status and next steps: ${appUrl}${contactText}\n\nBest regards,\nMeridian Hire Recruitment Team`;
      return {
        subject,
        html: wrapEmailLayout({
          eyebrow: 'Application Update · Shortlisted',
          heading: `You are shortlisted at ${company}`,
          bodyHtml,
          ctaLabel: 'View Application Status',
          ctaUrl: appUrl,
          recruiterName: ctx.recruiterName,
          recruiterEmail: ctx.recruiterEmail,
          companyName: company,
        }),
        text,
      };
    }

    case 'application_submitted': {
      const subject = `Application Received – ${job} at ${company}`;
      const bodyHtml = `
        <p style="margin:0 0 14px;">Dear ${escapeHtml(candidate)},</p>
        <p style="margin:0 0 14px;">Thank you for applying for the position of <strong>${escapeHtml(job)}</strong> at <strong>${escapeHtml(company)}</strong>. Your application has been received and logged in our recruitment workspace.</p>
        <p style="margin:0 0 14px;">Our hiring team will review your profile carefully and notify you as soon as there is an update on your application status.</p>
        <p style="margin:18px 0 0;">Best regards,<br /><strong>Recruitment Team</strong><br />Meridian Hire</p>`;
      const text = `Dear ${candidate},\n\nThank you for applying for ${job} at ${company}. Your application has been received. Log in to Meridian Hire (${appUrl}) to track your status.${contactText}\n\nBest regards,\nRecruitment Team\nMeridian Hire`;
      return {
        subject,
        html: wrapEmailLayout({
          eyebrow: 'Application Confirmation',
          heading: 'Your application has been submitted',
          bodyHtml,
          ctaLabel: 'Track Application',
          ctaUrl: appUrl,
          recruiterName: ctx.recruiterName,
          recruiterEmail: ctx.recruiterEmail,
          companyName: company,
        }),
        text,
      };
    }

    case 'interview_scheduled': {
      const when = ctx.scheduledAt ? new Date(ctx.scheduledAt).toUTCString() : 'To be confirmed';
      const subject = `Interview Scheduled – ${job} at ${company}`;
      const bodyHtml = `
        <p style="margin:0 0 14px;">Dear ${escapeHtml(candidate)},</p>
        <p style="margin:0 0 14px;">Your <strong>${escapeHtml(ctx.interviewType || 'Technical')}</strong> interview for <strong>${escapeHtml(job)}</strong> at <strong>${escapeHtml(company)}</strong> has been scheduled.</p>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:16px 0;background:#EFF6FF;border:1px solid #BFDBFE;border-radius:8px;">
          <tr>
            <td style="padding:14px 16px;font-size:13.5px;color:#1E3A8A;line-height:1.6;">
              <strong>Date &amp; Time:</strong> ${escapeHtml(when)}<br />
              <strong>Duration:</strong> ${escapeHtml(ctx.durationMinutes || 45)} minutes<br />
              <strong>Location / Link:</strong> ${escapeHtml(ctx.locationOrLink || 'Video Conference')}
            </td>
          </tr>
        </table>
        ${ctx.notes ? `<p style="margin:0 0 14px;"><strong>Notes:</strong> ${escapeHtml(ctx.notes)}</p>` : ''}
        <p style="margin:18px 0 0;">Best wishes,<br /><strong>Recruitment Team</strong><br />Meridian Hire</p>`;
      const text = `Dear ${candidate},\n\nYour ${ctx.interviewType || 'Technical'} interview for ${job} at ${company} is scheduled.\nDate & Time: ${when}\nDuration: ${ctx.durationMinutes || 45} minutes\nLocation / Link: ${ctx.locationOrLink || 'Video Conference'}\n${ctx.notes ? `Notes: ${ctx.notes}\n` : ''}\nView details at ${appUrl}.${contactText}\n\nBest wishes,\nRecruitment Team\nMeridian Hire`;
      return {
        subject,
        html: wrapEmailLayout({
          eyebrow: 'Interview Invitation',
          heading: `Interview scheduled for ${job}`,
          bodyHtml,
          ctaLabel: 'Open Candidate Dashboard',
          ctaUrl: appUrl,
          recruiterName: ctx.recruiterName,
          recruiterEmail: ctx.recruiterEmail,
          companyName: company,
        }),
        text,
      };
    }

    case 'interview_rescheduled': {
      const when = ctx.scheduledAt ? new Date(ctx.scheduledAt).toUTCString() : 'Updated time pending';
      const subject = `Interview Rescheduled – ${job} at ${company}`;
      const bodyHtml = `
        <p style="margin:0 0 14px;">Dear ${escapeHtml(candidate)},</p>
        <p style="margin:0 0 14px;">Your interview for <strong>${escapeHtml(job)}</strong> at <strong>${escapeHtml(company)}</strong> has been rescheduled.</p>
        <p style="margin:0 0 14px;"><strong>New Date &amp; Time:</strong> ${escapeHtml(when)}</p>
        ${ctx.notes ? `<p style="margin:0 0 14px;"><strong>Notes:</strong> ${escapeHtml(ctx.notes)}</p>` : ''}
        <p style="margin:18px 0 0;">Please log in to Meridian Hire to review your updated schedule.</p>`;
      const text = `Dear ${candidate},\n\nYour interview for ${job} at ${company} has been rescheduled to ${when}.${ctx.notes ? `\nNotes: ${ctx.notes}` : ''}\nLog in at ${appUrl} for details.${contactText}`;
      return {
        subject,
        html: wrapEmailLayout({
          eyebrow: 'Schedule Update',
          heading: `Interview rescheduled for ${job}`,
          bodyHtml,
          ctaLabel: 'View Updated Schedule',
          ctaUrl: appUrl,
          recruiterName: ctx.recruiterName,
          recruiterEmail: ctx.recruiterEmail,
          companyName: company,
        }),
        text,
      };
    }

    case 'interview_cancelled': {
      const subject = `Interview Cancelled – ${job} at ${company}`;
      const bodyHtml = `
        <p style="margin:0 0 14px;">Dear ${escapeHtml(candidate)},</p>
        <p style="margin:0 0 14px;">Your upcoming interview for <strong>${escapeHtml(job)}</strong> at <strong>${escapeHtml(company)}</strong> has been cancelled.</p>
        ${ctx.notes ? `<p style="margin:0 0 14px;"><strong>Message from the hiring team:</strong> ${escapeHtml(ctx.notes)}</p>` : ''}
        <p style="margin:0 0 14px;">Log in to your Meridian Hire dashboard for any updated instructions.</p>`;
      const text = `Dear ${candidate},\n\nYour interview for ${job} at ${company} has been cancelled.${ctx.notes ? `\nNotes: ${ctx.notes}` : ''}\nCheck ${appUrl} for updates.${contactText}`;
      return {
        subject,
        html: wrapEmailLayout({
          eyebrow: 'Schedule Update',
          heading: `Interview cancelled for ${job}`,
          bodyHtml,
          ctaLabel: 'View Application',
          ctaUrl: appUrl,
          recruiterName: ctx.recruiterName,
          recruiterEmail: ctx.recruiterEmail,
          companyName: company,
        }),
        text,
      };
    }

    case 'final_selection': {
      const subject = `Congratulations! Final Selection Update – ${company}`;
      const bodyHtml = `
        <p style="margin:0 0 14px;">Dear ${escapeHtml(candidate)},</p>
        <p style="margin:0 0 14px;font-weight:600;color:#0F172A;">Congratulations!</p>
        <p style="margin:0 0 14px;">We are delighted to share that you have been selected to move forward to the <strong>offer stage</strong> for <strong>${escapeHtml(job)}</strong> at <strong>${escapeHtml(company)}</strong>.</p>
        <p style="margin:0 0 14px;">Our recruitment team will follow up with formal details shortly. Please log in to Meridian Hire to review your latest status.</p>
        <p style="margin:18px 0 0;">Warm congratulations,<br /><strong>Recruitment Team</strong><br />${escapeHtml(company)} · Meridian Hire</p>`;
      const text = `Dear ${candidate},\n\nCongratulations! You have been selected for the offer stage for ${job} at ${company}. Log in at ${appUrl} to review your status.${contactText}\n\nBest wishes,\nRecruitment Team\nMeridian Hire`;
      return {
        subject,
        html: wrapEmailLayout({
          eyebrow: 'Final Selection',
          heading: `You've been selected for ${job}`,
          bodyHtml,
          ctaLabel: 'View Offer Update',
          ctaUrl: appUrl,
          recruiterName: ctx.recruiterName,
          recruiterEmail: ctx.recruiterEmail,
          companyName: company,
        }),
        text,
      };
    }

    case 'candidate_rejected': {
      const subject = `Application Update – ${job} at ${company}`;
      const bodyHtml = `
        <p style="margin:0 0 14px;">Dear ${escapeHtml(candidate)},</p>
        <p style="margin:0 0 14px;">Thank you for taking the time to apply for <strong>${escapeHtml(job)}</strong> at <strong>${escapeHtml(company)}</strong>.</p>
        <p style="margin:0 0 14px;">After careful review, we have decided not to move forward with your application for this particular role at this time. We sincerely appreciate your interest and encourage you to explore future opportunities on Meridian Hire.</p>
        <p style="margin:18px 0 0;">Best wishes,<br /><strong>Recruitment Team</strong><br />Meridian Hire</p>`;
      const text = `Dear ${candidate},\n\nThank you for applying for ${job} at ${company}. After careful review, we will not be moving forward with your application for this role at this time. We encourage you to check future openings at ${appUrl}.${contactText}`;
      return {
        subject,
        html: wrapEmailLayout({
          eyebrow: 'Application Update',
          heading: `Update regarding your application for ${job}`,
          bodyHtml,
          ctaLabel: 'Browse Open Positions',
          ctaUrl: appUrl,
          recruiterName: ctx.recruiterName,
          recruiterEmail: ctx.recruiterEmail,
          companyName: company,
        }),
        text,
      };
    }

    default: {
      const status = ctx.statusLabel || 'Updated';
      const subject = `Application Status Update: ${status} – ${company}`;
      const bodyHtml = `
        <p style="margin:0 0 14px;">Dear ${escapeHtml(candidate)},</p>
        <p style="margin:0 0 14px;">Your application status for <strong>${escapeHtml(job)}</strong> at <strong>${escapeHtml(company)}</strong> has been updated to <strong>${escapeHtml(status)}</strong>.</p>
        <p style="margin:0 0 14px;">Please log in to your Meridian Hire account for full details.</p>`;
      const text = `Dear ${candidate},\n\nYour application status for ${job} at ${company} is now ${status}. Log in at ${appUrl} to view details.${contactText}`;
      return {
        subject,
        html: wrapEmailLayout({
          eyebrow: 'Application Status',
          heading: `Status updated: ${status}`,
          bodyHtml,
          ctaLabel: 'View Status',
          ctaUrl: appUrl,
          recruiterName: ctx.recruiterName,
          recruiterEmail: ctx.recruiterEmail,
          companyName: company,
        }),
        text,
      };
    }
  }
}
