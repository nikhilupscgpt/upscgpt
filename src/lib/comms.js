import { Resend } from 'resend';
import nodemailer from 'nodemailer';
import { recordUsage, recordMessageLog } from '@/lib/cost/recordUsage';
import { estimateCostPaise } from '@/lib/cost/price-table';

function isPlaceholder(val) {
  if (!val) return true;
  const s = String(val).trim().toLowerCase();
  return (
    s === '' ||
    s.includes('your-email') ||
    s.includes('your-app-password') ||
    s.includes('your_api_key') ||
    s.includes('example.com')
  );
}

function hasSesConfig() {
  return Boolean(
    process.env.AWS_SES_SMTP_USER &&
    process.env.AWS_SES_SMTP_PASS &&
    !isPlaceholder(process.env.AWS_SES_SMTP_USER) &&
    !isPlaceholder(process.env.AWS_SES_SMTP_PASS)
  );
}

/**
 * Returns currently active mail provider status.
 */
export function getEmailProviderInfo() {
  if (hasSesConfig()) {
    const region = (process.env.AWS_SES_REGION || 'ap-south-1').trim();
    return {
      provider: 'AMAZON_SES',
      configured: true,
      region,
      sender: process.env.AWS_SES_FROM || process.env.SMTP_FROM || 'UPSCGPT <notifications@upscgpt.in>',
    };
  }

  if (process.env.RESEND_API_KEY && !isPlaceholder(process.env.RESEND_API_KEY)) {
    return {
      provider: 'RESEND',
      configured: true,
      sender: process.env.RESEND_FROM || 'UPSCGPT <notifications@upscgpt.in>',
    };
  }

  if (process.env.SMTP_HOST && process.env.SMTP_USER && !isPlaceholder(process.env.SMTP_USER)) {
    const isAwsHost = String(process.env.SMTP_HOST).toLowerCase().includes('.amazonaws.com');
    return {
      provider: isAwsHost ? 'AMAZON_SES' : 'SMTP',
      configured: true,
      sender: process.env.SMTP_FROM || `UPSCGPT <${process.env.SMTP_USER}>`,
    };
  }

  if (process.env.GMAIL_USER && process.env.GMAIL_PASS && !isPlaceholder(process.env.GMAIL_USER)) {
    return {
      provider: 'GMAIL',
      configured: true,
      sender: `UPSCGPT <${process.env.GMAIL_USER}>`,
    };
  }

  return {
    provider: 'SIMULATION',
    configured: false,
    sender: 'UPSCGPT Simulation <dev@upscgpt.in>',
  };
}

/**
 * Creates Amazon SES SMTP transporter on demand (STARTTLS on port 587).
 */
function createSesTransporter() {
  if (!hasSesConfig()) return null;
  const region = (process.env.AWS_SES_REGION || 'ap-south-1').trim();
  const host = (process.env.AWS_SES_SMTP_HOST || `email-smtp.${region}.amazonaws.com`).trim();
  const port = Number(process.env.AWS_SES_SMTP_PORT) || 587;
  return {
    transporter: nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      requireTLS: port !== 465,
      auth: {
        user: process.env.AWS_SES_SMTP_USER.trim(),
        pass: process.env.AWS_SES_SMTP_PASS.trim(),
      },
    }),
    from: process.env.AWS_SES_FROM || process.env.SMTP_FROM || 'UPSCGPT <notifications@upscgpt.in>',
    configurationSet: process.env.AWS_SES_CONFIGURATION_SET?.trim() || null,
    provider: 'AMAZON_SES',
  };
}

/**
 * Creates SMTP transporter on demand using current environment variables.
 */
function createSmtpTransporter() {
  if (process.env.SMTP_HOST && process.env.SMTP_USER && !isPlaceholder(process.env.SMTP_USER)) {
    const isAwsHost = String(process.env.SMTP_HOST).toLowerCase().includes('.amazonaws.com');
    return {
      transporter: nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT) || 587,
        secure: process.env.SMTP_SECURE === 'true' || Number(process.env.SMTP_PORT) === 465,
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS,
        },
      }),
      from: process.env.SMTP_FROM || `UPSCGPT <${process.env.SMTP_USER}>`,
      provider: isAwsHost ? 'AMAZON_SES' : 'SMTP',
    };
  }

  if (process.env.GMAIL_USER && process.env.GMAIL_PASS && !isPlaceholder(process.env.GMAIL_USER)) {
    return {
      transporter: nodemailer.createTransport({
        service: 'gmail',
        auth: {
          user: process.env.GMAIL_USER,
          pass: process.env.GMAIL_PASS, // App Password
        },
      }),
      from: `UPSCGPT <${process.env.GMAIL_USER}>`,
      provider: 'GMAIL',
    };
  }

  return null;
}

/**
 * Universal Communication Service for UPSCGPT
 */
export async function sendEmail({ to, subject, html, text, purpose = 'transactional', template = 'default', userId = null, campaignId = null }) {
  const providerInfo = getEmailProviderInfo();
  const recipient = Array.isArray(to) ? to[0] : to;
  const renderedHtml =
    html ||
    (text
      ? `<p style="font-family: sans-serif; font-size: 15px; line-height: 1.6; color: #1e293b;">${text.replace(/\n/g, '<br/>')}</p>`
      : '');

  // 1. Try Amazon SES first if configured
  const sesConfig = createSesTransporter();
  if (sesConfig) {
    try {
      const headers = sesConfig.configurationSet
        ? { 'X-SES-CONFIGURATION-SET': sesConfig.configurationSet }
        : undefined;
      const info = await sesConfig.transporter.sendMail({
        from: sesConfig.from,
        to,
        subject: subject || 'UPSCGPT Notification',
        text: text || '',
        html: renderedHtml,
        ...(headers ? { headers } : {}),
      });
      const costPaise = estimateCostPaise({ provider: 'ses', unit: 'email', quantity: 1 });
      await Promise.all([
        recordUsage({ provider: 'ses', category: 'email', feature: purpose, unit: 'email', quantity: 1, costPaise, userId }),
        recordMessageLog({ channel: 'email', purpose, template, provider: 'AMAZON_SES', providerMsgId: info?.messageId || null, userId, to: String(recipient || ''), campaignId, status: 'sent', costPaise }),
      ]);
      return { success: true, provider: 'AMAZON_SES', messageId: info?.messageId };
    } catch (err) {
      console.error('[Comms] Amazon SES failed:', err.message);
      // Fall through to Resend / SMTP if configured
    }
  }

  // 2. Try Resend if configured
  if (process.env.RESEND_API_KEY && !isPlaceholder(process.env.RESEND_API_KEY)) {
    try {
      const resend = new Resend(process.env.RESEND_API_KEY);
      const { data, error } = await resend.emails.send({
        from: process.env.RESEND_FROM || 'UPSCGPT <notifications@upscgpt.in>',
        to: Array.isArray(to) ? to : [to],
        subject: subject || 'UPSCGPT Notification',
        html: renderedHtml,
        text: text || '',
      });
      if (error) throw error;
      const costPaise = estimateCostPaise({ provider: 'resend', unit: 'email', quantity: 1 });
      await Promise.all([
        recordUsage({ provider: 'resend', category: 'email', feature: purpose, unit: 'email', quantity: 1, costPaise, userId }),
        recordMessageLog({ channel: 'email', purpose, template, provider: 'RESEND', providerMsgId: data?.id || null, userId, to: String(recipient || ''), campaignId, status: 'sent', costPaise }),
      ]);
      return { success: true, provider: 'RESEND', messageId: data?.id };
    } catch (err) {
      console.error('[Comms] Resend failed:', err.message);
      // Fall through to SMTP if configured
    }
  }

  // 3. Try generic SMTP / Gmail if configured
  const smtpConfig = createSmtpTransporter();
  if (smtpConfig) {
    try {
      const info = await smtpConfig.transporter.sendMail({
        from: smtpConfig.from,
        to,
        subject: subject || 'UPSCGPT Notification',
        text: text || '',
        html: renderedHtml,
      });
      const isSes = smtpConfig.provider === 'AMAZON_SES';
      const costPaise = isSes ? estimateCostPaise({ provider: 'ses', unit: 'email', quantity: 1 }) : 0;
      await Promise.all([
        recordUsage({ provider: isSes ? 'ses' : 'smtp', category: 'email', feature: purpose, unit: 'email', quantity: 1, costPaise, userId }),
        recordMessageLog({ channel: 'email', purpose, template, provider: smtpConfig.provider, providerMsgId: info?.messageId || null, userId, to: String(recipient || ''), campaignId, status: 'sent', costPaise }),
      ]);
      return { success: true, provider: smtpConfig.provider, messageId: info?.messageId };
    } catch (err) {
      console.error(`[Comms] ${smtpConfig.provider} failed:`, err.message);
    }
  }

  // 4. Simulation mode (credentials not yet provided or invalid)
  console.log('────────────────────────────────────────────────────────────────────');
  console.log(`[Comms: EMAIL SIMULATION]`);
  console.log(`To:      ${to}`);
  console.log(`Subject: ${subject}`);
  console.log(`Body:    ${text || '(HTML message content)'}`);
  console.log('────────────────────────────────────────────────────────────────────');

  await Promise.all([
    recordUsage({ provider: 'simulation', category: 'email', feature: purpose, unit: 'email', quantity: 1, costPaise: 0, userId }),
    recordMessageLog({ channel: 'email', purpose, template, provider: 'SIMULATION', userId, to: String(recipient || ''), campaignId, status: 'queued', costPaise: 0 }),
  ]);

  return {
    success: true,
    simulated: true,
    provider: 'SIMULATION',
    note: 'Email simulated in server console. To send real emails, set AWS_SES_SMTP_USER/PASS, RESEND_API_KEY, or GMAIL_USER/PASS in .env.',
  };
}

/**
 * Branded Responsive OTP Email Template
 */
function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Shared editorial email shell matching upscgpt.in (#F1F5F9 slate canvas, #FFFFFF card, upscgpt✦ wordmark).
 */
export function renderEmailLayout({
  preheader = '',
  eyebrow = 'Update',
  badgeBg = '#EFF6FF',
  badgeBorder = '#DBEAFE',
  badgeColor = '#2563EB',
  strip = 'linear-gradient(90deg, #0F172A 0%, #3B82F6 55%, #4F46E5 100%)',
  title = '',
  bodyHtml = '',
  ctaLabel = '',
  ctaUrl = '',
  ctaBg = '#0F172A',
  unsubscribeUrl = '',
}) {
  return `
<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title || 'UPSCGPT')}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F1F5F9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0F172A; -webkit-font-smoothing: antialiased;">
  ${preheader ? `<div style="display: none; font-size: 1px; line-height: 1px; max-height: 0; max-width: 0; opacity: 0; overflow: hidden; mso-hide: all;">${escapeHtml(preheader)}</div>` : ''}
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #F1F5F9;">
    <tr>
      <td align="center" style="padding: 36px 16px 40px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width: 600px; width: 100%; margin: 0 auto;">
          <!-- Top Brand Bar -->
          <tr>
            <td style="padding: 0 4px 18px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td align="left" valign="middle">
                    <a href="https://www.upscgpt.in" target="_blank" style="display: inline-block; font-size: 23px; font-weight: 800; letter-spacing: -0.03em; line-height: 1; text-decoration: none;">
                      <span style="color: #0F172A;">upsc</span><span style="color: #4F46E5;">gpt</span><span style="color: #4F46E5; font-size: 19px; padding-left: 2px;">&#10022;</span>
                    </a>
                  </td>
                  <td align="right" valign="middle">
                    <span style="display: inline-block; background-color: ${badgeBg}; border: 1px solid ${badgeBorder}; color: ${badgeColor}; font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; padding: 5px 12px; border-radius: 999px;">
                      ${escapeHtml(eyebrow)}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Elevated Card -->
          <tr>
            <td style="background-color: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 28px rgba(15, 23, 42, 0.06);">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td style="height: 4px; background: ${strip}; font-size: 0; line-height: 0;">&nbsp;</td>
                </tr>
                <tr>
                  <td style="padding: 32px 36px 28px;">
                    ${title ? `<h1 style="margin: 0 0 12px; font-size: 22px; font-weight: 800; line-height: 1.28; letter-spacing: -0.02em; color: #0F172A;">${escapeHtml(title)}</h1>` : ''}
                    ${bodyHtml}
                    ${ctaLabel && ctaUrl ? `
                    <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin: 24px 0 4px;">
                      <tr>
                        <td align="center" style="background-color: ${ctaBg}; border-radius: 10px;">
                          <a href="${escapeHtml(ctaUrl)}" target="_blank" style="display: inline-block; padding: 13px 24px; font-size: 14px; font-weight: 700; color: #FFFFFF; text-decoration: none; border-radius: 10px;">
                            ${escapeHtml(ctaLabel)}
                          </a>
                        </td>
                      </tr>
                    </table>` : ''}
                  </td>
                </tr>
                <tr>
                  <td style="background-color: #F8FAFC; border-top: 1px solid #E2E8F0; padding: 18px 36px;">
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                      <tr>
                        <td align="left" style="font-size: 12px; color: #64748B;">
                          <strong style="color: #0F172A;">upscgpt.in</strong> &middot; Built for serious UPSC aspirants.
                        </td>
                        <td align="right" style="font-size: 12px;">
                          <a href="https://www.upscgpt.in" target="_blank" style="color: #2563EB; font-weight: 600; text-decoration: none;">Open UPSCGPT &rarr;</a>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Sub-card Footer -->
          <tr>
            <td align="center" style="padding: 18px 16px 0; font-size: 11.5px; line-height: 1.6; color: #94A3B8;">
              &copy; ${new Date().getFullYear()} UPSCGPT &middot; Need help? <a href="mailto:nikhil@upscgpt.in" style="color: #64748B; text-decoration: underline;">nikhil@upscgpt.in</a>
              ${unsubscribeUrl ? ` &middot; <a href="${escapeHtml(unsubscribeUrl)}" style="color: #64748B; text-decoration: underline;">1-Click Unsubscribe</a>` : ''}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `.trim();
}

/**
 * Branded Responsive OTP Email Template
 */
export function getOtpEmailHtml({ otp, email }) {
  const safeOtp = escapeHtml(otp);
  const safeEmail = escapeHtml(email);
  return renderEmailLayout({
    preheader: `Your UPSCGPT sign-in verification code is ${safeOtp}. It expires in 10 minutes.`,
    eyebrow: 'Sign-In Code',
    badgeBg: '#EFF6FF',
    badgeBorder: '#DBEAFE',
    badgeColor: '#2563EB',
    strip: 'linear-gradient(90deg, #0F172A 0%, #3B82F6 55%, #4F46E5 100%)',
    title: 'Your verification code',
    bodyHtml: `
      <p style="margin: 0 0 22px; font-size: 15px; line-height: 1.6; color: #475569;">
        Enter this 6-digit code to sign in to your <strong style="color: #0F172A;">UPSCGPT</strong> account and continue your Prelims prep.
      </p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin: 0 0 22px; background-color: #F8FAFC; border: 1.5px solid #DBEAFE; border-radius: 14px;">
        <tr>
          <td align="center" style="padding: 26px 16px 22px;">
            <div style="font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #64748B; margin-bottom: 10px;">
              One-Time Verification Code
            </div>
            <div style="font-size: 36px; font-weight: 800; letter-spacing: 12px; color: #0F172A; font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; padding-left: 12px;">
              ${safeOtp}
            </div>
            <div style="display: inline-block; margin-top: 16px; background-color: #FFF7ED; border: 1px solid #FED7AA; border-radius: 999px; padding: 5px 14px; font-size: 12px; font-weight: 600; color: #EA580C;">
              &#9201; Expires in 10 minutes &middot; Do not share
            </div>
          </td>
        </tr>
      </table>
      <p style="margin: 0; font-size: 13px; line-height: 1.6; color: #64748B;">
        If you didn&rsquo;t request a sign-in code for <span style="color: #2563EB; font-weight: 500;">${safeEmail}</span>, you can safely ignore this email.
      </p>
    `,
  });
}

/**
 * Branded Responsive Announcement / Update Email Template
 */
export function getAnnouncementEmailHtml({ subject, content, recipientName, unsubscribeUrl = '' }) {
  const paragraphs = String(content || '')
    .split('\n\n')
    .filter(Boolean)
    .map(
      (p) =>
        `<p style="margin: 0 0 14px; font-size: 15px; line-height: 1.65; color: #475569;">${escapeHtml(p).replace(/\n/g, '<br/>')}</p>`
    )
    .join('');

  return renderEmailLayout({
    preheader: subject || 'Update from UPSCGPT',
    eyebrow: 'Announcement',
    badgeBg: '#EEF2FF',
    badgeBorder: '#C7D2FE',
    badgeColor: '#4F46E5',
    strip: 'linear-gradient(90deg, #0F172A 0%, #4F46E5 55%, #3B82F6 100%)',
    title: subject || 'UPSCGPT Platform Update',
    bodyHtml: `
      ${recipientName ? `<p style="margin: 0 0 14px; font-size: 15px; font-weight: 600; color: #0F172A;">Hi ${escapeHtml(recipientName)},</p>` : ''}
      ${paragraphs}
      <p style="margin: 18px 0 0; font-size: 13.5px; line-height: 1.6; color: #64748B;">
        <strong style="color: #0F172A;">Nikhil Wandhe</strong> &middot; Founder &amp; Academic Lead, UPSCGPT
      </p>
    `,
    ctaLabel: 'Explore on UPSCGPT →',
    ctaUrl: 'https://www.upscgpt.in',
    ctaBg: '#0F172A',
    unsubscribeUrl,
  });
}

/**
 * Payment Confirmation Email Template
 */
export function getPaymentConfirmationEmailHtml({
  recipientName,
  planName,
  validUntilLabel,
  amountPaise = null,
  paymentId = '',
  eyebrow = 'Payment Receipt',
  title = 'Payment confirmed. Welcome to PRO!',
  summaryHeading = 'Pass &amp; Billing Summary',
}) {
  const amountText =
    typeof amountPaise === 'number' && amountPaise > 0
      ? `&#8377;${(amountPaise / 100).toFixed(2)}`
      : null;

  return renderEmailLayout({
    preheader: `Your ${planName} is active (${validUntilLabel}).`,
    eyebrow,
    badgeBg: '#ECFDF5',
    badgeBorder: '#A7F3D0',
    badgeColor: '#059669',
    strip: 'linear-gradient(90deg, #059669 0%, #3B82F6 60%, #4F46E5 100%)',
    title,
    bodyHtml: `
      <p style="margin: 0 0 14px; font-size: 15px; line-height: 1.6; color: #475569;">
        Hi ${escapeHtml(recipientName || 'Aspirant')},
      </p>
      <p style="margin: 0 0 20px; font-size: 15px; line-height: 1.6; color: #475569;">
        Your <strong style="color: #0F172A;">UPSCGPT PRO</strong> access is now active with full access to 16 years of PYQs, Prelims Mock Simulator, and the Interactive Atlas.
      </p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 12px;">
        <tr>
          <td style="padding: 12px 18px; border-bottom: 1px solid #E2E8F0; font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #64748B;">
            ${summaryHeading}
          </td>
        </tr>
        <tr>
          <td style="padding: 12px 18px;">
            <table width="100%" cellspacing="0" cellpadding="0" style="font-size: 13.5px;">
              <tr>
                <td style="padding: 5px 0; color: #64748B;">Plan</td>
                <td align="right" style="padding: 5px 0; font-weight: 600; color: #0F172A;">${escapeHtml(planName)}</td>
              </tr>
              ${amountText ? `
              <tr>
                <td style="padding: 5px 0; color: #64748B;">Amount Paid</td>
                <td align="right" style="padding: 5px 0; font-weight: 600; color: #0F172A;">${amountText}</td>
              </tr>` : ''}
              <tr>
                <td style="padding: 5px 0; color: #64748B;">PRO Valid Until</td>
                <td align="right" style="padding: 5px 0; font-weight: 700; color: #059669;">${escapeHtml(validUntilLabel)}</td>
              </tr>
              ${paymentId ? `
              <tr>
                <td style="padding: 5px 0; color: #64748B;">Razorpay Payment ID</td>
                <td align="right" style="padding: 5px 0; font-family: monospace; font-size: 12.5px; color: #475569;">${escapeHtml(paymentId)}</td>
              </tr>` : ''}
            </table>
          </td>
        </tr>
      </table>
    `,
    ctaLabel: 'Start Practicing →',
    ctaUrl: 'https://www.upscgpt.in/prelims/pyq',
    ctaBg: '#0F172A',
  });
}

/**
 * Send transactional PRO activation email when an admin grants a pass or upgrades a user to PRO.
 */
export async function sendProPassActivatedEmail({
  user,
  planName = 'UPSCGPT PRO Pass',
  validUntil = null,
}) {
  if (!user?.email) return { skipped: true, reason: 'no_email' };

  const validDate = validUntil ? new Date(validUntil) : null;
  const validUntilLabel =
    validDate && !Number.isNaN(validDate.getTime())
      ? validDate.toLocaleDateString('en-IN', {
          timeZone: 'Asia/Kolkata',
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        })
      : 'Active (Unlimited)';

  const html = getPaymentConfirmationEmailHtml({
    recipientName: user.name || user.username || 'Aspirant',
    planName,
    validUntilLabel,
    eyebrow: 'PRO Access Activated',
    title: 'Your UPSCGPT PRO Pass is active!',
    summaryHeading: 'Pass Details',
  });

  return sendEmail({
    to: user.email,
    subject: `Your ${planName} is now active on UPSCGPT`,
    html,
    text: `Hi ${user.name || 'Aspirant'},\n\nYour ${planName} is now active on UPSCGPT (Valid Until: ${validUntilLabel}).\n\nStart practicing: https://www.upscgpt.in/prelims/pyq`,
    purpose: 'transactional',
    template: 'admin_pro_pass_activated',
    userId: user.id,
  });
}

/**
 * Lifecycle, Streak & Digest Email Template
 */
export function getLifecycleEmailHtml({
  recipientName,
  eyebrow = 'Account',
  urgent = false,
  title,
  bodyHtml,
  ctaLabel,
  ctaUrl,
  unsubscribeUrl,
}) {
  return renderEmailLayout({
    preheader: title || 'UPSCGPT Update',
    eyebrow,
    badgeBg: urgent ? '#FFF7ED' : '#EEF2FF',
    badgeBorder: urgent ? '#FED7AA' : '#C7D2FE',
    badgeColor: urgent ? '#EA580C' : '#4F46E5',
    strip: urgent
      ? 'linear-gradient(90deg, #F97316 0%, #FB923C 55%, #4F46E5 100%)'
      : 'linear-gradient(90deg, #0F172A 0%, #4F46E5 55%, #3B82F6 100%)',
    title: title || '',
    bodyHtml: `
      <p style="margin: 0 0 14px; font-size: 15px; line-height: 1.6; color: #475569;">
        Hi ${escapeHtml(recipientName || 'Aspirant')},
      </p>
      ${bodyHtml}
    `,
    ctaLabel,
    ctaUrl,
    ctaBg: urgent ? '#F97316' : '#0F172A',
    unsubscribeUrl,
  });
}

/**
 * Msg91 SMS Integration (India)
 */
export async function sendSMS({ to, message, templateId, purpose = 'otp', userId = null, campaignId = null }) {
  const authKey = process.env.MSG91_AUTH_KEY;
  if (!authKey) {
    console.warn('[Comms] Msg91 Auth Key missing. SMS simulated to:', to);
    await Promise.all([
      recordUsage({ provider: 'simulation', category: 'sms', feature: purpose, unit: 'sms', quantity: 1, costPaise: 0, userId }),
      recordMessageLog({ channel: 'sms', purpose, template: templateId || 'default', provider: 'SIMULATION', userId, to: String(to || ''), campaignId, status: 'queued', costPaise: 0 }),
    ]);
    return { success: true, simulated: true };
  }

  try {
    const response = await fetch('https://api.msg91.com/api/v5/flow/', {
      method: 'POST',
      headers: {
        authkey: authKey,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        template_id: templateId || process.env.MSG91_OTP_TEMPLATE_ID,
        short_url: '1',
        recipients: [{ mobiles: to, message }],
      }),
    });

    const data = await response.json();
    const ok = data.type === 'success';
    const costPaise = ok ? estimateCostPaise({ provider: 'msg91', unit: 'sms', quantity: 1 }) : 0;
    await Promise.all([
      recordUsage({ provider: 'msg91', category: 'sms', feature: purpose, unit: 'sms', quantity: 1, costPaise, userId }),
      recordMessageLog({ channel: 'sms', purpose, template: templateId || 'default', provider: 'MSG91', providerMsgId: data?.request_id || null, userId, to: String(to || ''), campaignId, status: ok ? 'sent' : 'failed', costPaise }),
    ]);
    return { success: ok, data };
  } catch (err) {
    console.error('[Comms] SMS failed:', err.message);
    await recordMessageLog({ channel: 'sms', purpose, template: templateId || 'default', provider: 'MSG91', userId, to: String(to || ''), campaignId, status: 'failed', costPaise: 0 });
    return { success: false, error: err.message };
  }
}

/**
 * WhatsApp Integration via Msg91
 */
export async function sendWhatsApp({ to, templateName, params, purpose = 'transactional', userId = null, campaignId = null }) {
  const authKey = process.env.MSG91_AUTH_KEY;
  if (!authKey) {
    console.warn('[Comms] Msg91 Auth Key missing. WhatsApp simulated to:', to);
    await Promise.all([
      recordUsage({ provider: 'simulation', category: 'whatsapp', feature: purpose, unit: 'whatsapp', quantity: 1, costPaise: 0, userId }),
      recordMessageLog({ channel: 'whatsapp', purpose, template: templateName || 'default', provider: 'SIMULATION', userId, to: String(to || ''), campaignId, status: 'queued', costPaise: 0 }),
    ]);
    return { success: true, simulated: true };
  }

  try {
    const response = await fetch('https://api.msg91.com/api/v5/whatsapp/send/', {
      method: 'POST',
      headers: {
        authkey: authKey,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        integrated_number: process.env.WHATSAPP_NUMBER,
        content_type: 'template',
        payload: {
          to: to,
          type: 'template',
          template: {
            name: templateName,
            language: { code: 'en' },
            components: [{ type: 'body', parameters: params }],
          },
        },
      }),
    });

    const data = await response.json();
    const ok = data.status === 'success';
    const costPaise = ok ? estimateCostPaise({ provider: 'msg91', unit: 'whatsapp', quantity: 1 }) : 0;
    await Promise.all([
      recordUsage({ provider: 'msg91', category: 'whatsapp', feature: purpose, unit: 'whatsapp', quantity: 1, costPaise, userId }),
      recordMessageLog({ channel: 'whatsapp', purpose, template: templateName || 'default', provider: 'MSG91', providerMsgId: data?.request_id || null, userId, to: String(to || ''), campaignId, status: ok ? 'sent' : 'failed', costPaise }),
    ]);
    return { success: ok, data };
  } catch (err) {
    console.error('[Comms] WhatsApp failed:', err.message);
    await recordMessageLog({ channel: 'whatsapp', purpose, template: templateName || 'default', provider: 'MSG91', userId, to: String(to || ''), campaignId, status: 'failed', costPaise: 0 });
    return { success: false, error: err.message };
  }
}
