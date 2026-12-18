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
 * Shared editorial email shell matching upscgpt.in (#FAF8F5 paper, #1E3354 navy, #E3B23C gold).
 */
export function renderEmailLayout({
  preheader = '',
  eyebrow = 'UPSCGPT',
  title = '',
  bodyHtml = '',
  ctaLabel = '',
  ctaUrl = '',
  unsubscribeUrl = '',
}) {
  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title || 'UPSCGPT')}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #FAF8F5; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0F172A; -webkit-font-smoothing: antialiased;">
  ${preheader ? `<div style="display: none; max-height: 0; overflow: hidden; mso-hide: all;">${escapeHtml(preheader)}</div>` : ''}
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #FAF8F5; padding: 32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width: 560px; background-color: #FFFFFF; border: 1px solid #E5E0D8; border-top: 3px solid #1E3354; border-radius: 12px; overflow: hidden;">
          <!-- Header -->
          <tr>
            <td style="padding: 24px 32px 18px; border-bottom: 1px solid #EFECE6;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td>
                    <span style="font-size: 18px; font-weight: 800; letter-spacing: 0.04em; color: #1E3354;">UPSCGPT</span>
                    <span style="display: inline-block; margin-left: 8px; font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #9A6B16;">${escapeHtml(eyebrow)}</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding: 28px 32px;">
              ${title ? `<h1 style="margin: 0 0 14px; font-size: 20px; font-weight: 800; line-height: 1.3; color: #0F172A;">${escapeHtml(title)}</h1>` : ''}
              ${bodyHtml}
              ${ctaLabel && ctaUrl ? `
              <table role="presentation" cellspacing="0" cellpadding="0" style="margin: 24px 0 6px;">
                <tr>
                  <td align="center" style="background-color: #1E3354; border-radius: 8px;">
                    <a href="${escapeHtml(ctaUrl)}" style="display: inline-block; padding: 12px 22px; font-size: 14px; font-weight: 700; color: #FFFFFF; text-decoration: none; border-radius: 8px;">
                      ${escapeHtml(ctaLabel)}
                    </a>
                  </td>
                </tr>
              </table>` : ''}
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding: 18px 32px; background-color: #FAF8F5; border-top: 1px solid #EFECE6;">
              <p style="margin: 0; font-size: 12px; color: #64748B; line-height: 1.6;">
                <a href="https://www.upscgpt.in" style="color: #1E3354; font-weight: 600; text-decoration: none;">upscgpt.in</a> &middot; Built for serious UPSC aspirants
                ${unsubscribeUrl ? `<br><a href="${escapeHtml(unsubscribeUrl)}" style="color: #64748B; text-decoration: underline;">Unsubscribe from updates</a>` : ''}
              </p>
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
    preheader: `Your UPSCGPT login code is ${safeOtp} (valid for 10 minutes).`,
    eyebrow: 'Sign-in Code',
    title: 'Your verification code',
    bodyHtml: `
      <p style="margin: 0 0 20px; font-size: 15px; line-height: 1.6; color: #334155;">
        Enter this 6-digit code to sign in to your UPSCGPT account:
      </p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin: 0 0 20px;">
        <tr>
          <td align="center" style="background-color: #F8FAFC; border: 1px solid #CBD5E1; border-radius: 10px; padding: 18px 16px;">
            <span style="font-size: 34px; font-weight: 800; letter-spacing: 10px; color: #1E3354; font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; display: inline-block; padding-left: 10px;">
              ${safeOtp}
            </span>
          </td>
        </tr>
      </table>
      <p style="margin: 0 0 14px; font-size: 13.5px; line-height: 1.55; color: #475569;">
        This code expires in <strong>10 minutes</strong>. Do not share it with anyone.
      </p>
      <p style="margin: 0; font-size: 12.5px; line-height: 1.5; color: #64748B;">
        If you didn't request a sign-in code for ${safeEmail}, you can safely ignore this email.
      </p>
    `,
  });
}

/**
 * Branded Responsive Announcement / Update Email Template
 */
export function getAnnouncementEmailHtml({ subject, content, recipientName }) {
  const paragraphs = String(content || '')
    .split('\n\n')
    .filter(Boolean)
    .map(
      (p) =>
        `<p style="margin: 0 0 14px; font-size: 15px; line-height: 1.65; color: #334155;">${escapeHtml(p).replace(/\n/g, '<br/>')}</p>`
    )
    .join('');

  return renderEmailLayout({
    preheader: subject || 'Update from UPSCGPT',
    eyebrow: 'Update',
    title: subject || 'UPSCGPT Update',
    bodyHtml: `
      ${recipientName ? `<p style="margin: 0 0 14px; font-size: 15px; font-weight: 600; color: #0F172A;">Hi ${escapeHtml(recipientName)},</p>` : ''}
      ${paragraphs}
    `,
    ctaLabel: 'Open UPSCGPT',
    ctaUrl: 'https://www.upscgpt.in',
  });
}

/**
 * Payment Confirmation Email Template
 */
export function getPaymentConfirmationEmailHtml({ recipientName, planName, validUntilLabel }) {
  return renderEmailLayout({
    preheader: `Your ${planName} is active until ${validUntilLabel}.`,
    eyebrow: 'Payment Receipt',
    title: 'Your Prelims Pass is active',
    bodyHtml: `
      <p style="margin: 0 0 14px; font-size: 15px; line-height: 1.6; color: #334155;">
        Hi ${escapeHtml(recipientName || 'Aspirant')},
      </p>
      <p style="margin: 0 0 18px; font-size: 15px; line-height: 1.6; color: #334155;">
        Thank you for subscribing. Your payment for <strong>${escapeHtml(planName)}</strong> has been confirmed, and full PRO access is now enabled on your account.
      </p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin: 0 0 8px;">
        <tr>
          <td style="background-color: #F8FAFC; border: 1px solid #E2E8F0; border-left: 3px solid #1E3354; border-radius: 8px; padding: 14px 16px;">
            <div style="font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #64748B; margin-bottom: 4px;">
              Access Valid Until
            </div>
            <div style="font-size: 16px; font-weight: 800; color: #0F172A;">
              ${escapeHtml(validUntilLabel)}
            </div>
          </td>
        </tr>
      </table>
    `,
    ctaLabel: 'Start Practicing',
    ctaUrl: 'https://www.upscgpt.in/prelims/pyq',
  });
}

/**
 * Lifecycle & Checkout Recovery Email Template
 */
export function getLifecycleEmailHtml({ recipientName, title, bodyHtml, ctaLabel, ctaUrl, unsubscribeUrl }) {
  return renderEmailLayout({
    preheader: title || 'UPSCGPT Update',
    eyebrow: 'Account',
    title: title || '',
    bodyHtml: `
      <p style="margin: 0 0 14px; font-size: 15px; line-height: 1.6; color: #334155;">
        Hi ${escapeHtml(recipientName || 'Aspirant')},
      </p>
      ${bodyHtml}
    `,
    ctaLabel,
    ctaUrl,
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
