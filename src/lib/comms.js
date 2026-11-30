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
export function getOtpEmailHtml({ otp, email }) {
  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Your UPSCGPT Verification Code</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0b1120; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #f1f5f9;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #0b1120; padding: 40px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 560px; background-color: #111c34; border: 1px solid rgba(255, 255, 255, 0.12); border-radius: 20px; overflow: hidden; box-shadow: 0 20px 50px rgba(0,0,0,0.5);" cellspacing="0" cellpadding="0">
          <!-- Header -->
          <tr>
            <td style="padding: 32px 36px; background: linear-gradient(135deg, #1e3a8a 0%, #0f172a 100%); border-bottom: 1px solid rgba(255,255,255,0.08);">
              <table role="presentation" width="100%">
                <tr>
                  <td>
                    <div style="font-size: 22px; font-weight: 900; letter-spacing: 0.05em; color: #ffffff;">
                      UPSCGPT <span style="color: #38bdf8; font-size: 15px; font-weight: 700;">· ATLAS & STUDIO</span>
                    </div>
                    <div style="font-size: 12px; color: #94a3b8; margin-top: 4px; letter-spacing: 0.08em; text-transform: uppercase;">
                      Secure Account Authentication
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Content Body -->
          <tr>
            <td style="padding: 36px 36px 28px;">
              <h2 style="font-size: 20px; font-weight: 800; color: #ffffff; margin: 0 0 14px;">Your One-Time Passcode (OTP)</h2>
              <p style="font-size: 15px; line-height: 1.6; color: #cbd5e1; margin: 0 0 24px;">
                Use the following 6-digit verification code to complete your login to <strong>UPSCGPT Atlas</strong>.
              </p>

              <!-- OTP Code Display -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin: 0 0 26px;">
                <tr>
                  <td align="center" style="background: rgba(56, 189, 248, 0.08); border: 2px dashed #0284c7; border-radius: 14px; padding: 22px 16px;">
                    <span style="font-size: 38px; font-weight: 900; letter-spacing: 12px; color: #38bdf8; font-family: monospace; display: inline-block; padding-left: 12px;">
                      ${otp}
                    </span>
                  </td>
                </tr>
              </table>

              <!-- Expiry & Security Warning -->
              <div style="background: rgba(245, 158, 11, 0.1); border-left: 3px solid #f59e0b; padding: 12px 16px; border-radius: 6px; margin-bottom: 24px;">
                <p style="margin: 0; font-size: 13.5px; color: #fbbf24; line-height: 1.5;">
                  ⏱️ This code is valid for <strong>10 minutes</strong>. Never share your OTP with anyone.
                </p>
              </div>

              <p style="font-size: 13px; line-height: 1.5; color: #64748b; margin: 0;">
                If you did not request this verification email for <span style="color: #94a3b8;">${email}</span>, you can safely ignore this message.
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding: 24px 36px; background-color: #0b1120; border-top: 1px solid rgba(255, 255, 255, 0.06); text-align: center;">
              <p style="margin: 0; font-size: 12px; color: #64748b; line-height: 1.5;">
                UPSCGPT Knowledge Systems · India's Intelligent UPSC Preparation Ecosystem<br>
                <a href="https://upscgpt.in" style="color: #38bdf8; text-decoration: none;">upscgpt.in</a>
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
 * Branded Responsive Announcement / Update Email Template
 */
export function getAnnouncementEmailHtml({ subject, content, recipientName }) {
  const paragraphs = String(content || '')
    .split('\n\n')
    .filter(Boolean)
    .map(p => `<p style="font-size: 15.5px; line-height: 1.65; color: #cbd5e1; margin: 0 0 16px;">${p.replace(/\n/g, '<br/>')}</p>`)
    .join('');

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject || 'UPSCGPT Update'}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0b1120; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #f1f5f9;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #0b1120; padding: 40px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 600px; background-color: #111c34; border: 1px solid rgba(255, 255, 255, 0.12); border-radius: 20px; overflow: hidden; box-shadow: 0 20px 50px rgba(0,0,0,0.5);" cellspacing="0" cellpadding="0">
          <!-- Header -->
          <tr>
            <td style="padding: 32px 38px; background: linear-gradient(135deg, #1e3a8a 0%, #0f172a 100%); border-bottom: 1px solid rgba(255,255,255,0.08);">
              <div style="font-size: 22px; font-weight: 900; letter-spacing: 0.05em; color: #ffffff;">
                UPSCGPT <span style="color: #38bdf8; font-size: 15px; font-weight: 700;">· OFFICIAL UPDATE</span>
              </div>
            </td>
          </tr>

          <!-- Content Body -->
          <tr>
            <td style="padding: 36px 38px 28px;">
              ${recipientName ? `<p style="font-size: 16px; font-weight: 700; color: #ffffff; margin: 0 0 18px;">Hi ${recipientName},</p>` : ''}
              
              <h1 style="font-size: 22px; font-weight: 800; color: #ffffff; margin: 0 0 20px; line-height: 1.35;">
                ${subject || 'UPSCGPT Platform Announcement'}
              </h1>

              <div style="margin-bottom: 28px;">
                ${paragraphs}
              </div>

              <!-- CTA Button -->
              <table role="presentation" cellspacing="0" cellpadding="0" style="margin: 30px 0 20px;">
                <tr>
                  <td align="center" style="background: linear-gradient(135deg, #2563eb 0%, #38bdf8 100%); border-radius: 12px;">
                    <a href="https://upscgpt.in" style="display: inline-block; padding: 14px 28px; font-size: 15px; font-weight: 800; color: #ffffff; text-decoration: none; border-radius: 12px; letter-spacing: 0.02em;">
                      Open UPSCGPT Platform →
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding: 24px 38px; background-color: #0b1120; border-top: 1px solid rgba(255, 255, 255, 0.06); text-align: center;">
              <p style="margin: 0; font-size: 12px; color: #64748b; line-height: 1.5;">
                UPSCGPT Knowledge Systems · You are receiving this because you have an account on UPSCGPT.<br>
                To manage your preferences or unsubscribe, visit your account settings.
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
