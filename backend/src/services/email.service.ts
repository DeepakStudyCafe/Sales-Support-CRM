import fs from 'fs';
import path from 'path';
import axios from 'axios';
import { env } from '../config/environment';
import { logger } from '../utils/logger';

export interface ZeptoMailInlineImage {
  cid: string;
  name: string;
  mime_type: string;
  content: string;
}

export interface ZeptoMailParams {
  toEmail: string;
  toName?: string | null;
  subject: string;
  htmlBody: string;
  inlineImages?: ZeptoMailInlineImage[];
}

export interface ZeptoMailResult {
  sent: boolean;
  error?: string;
  response?: unknown;
}

export const LOGO_CID_LIGHT = 'automationcafe-logo-light';
export const LOGO_CID_DARK = 'automationcafe-logo-dark';

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function readLogoBase64(fileName: string): string | null {
  const candidates = [
    path.resolve(__dirname, '../../assets', fileName),
    path.resolve(process.cwd(), 'assets', fileName),
    path.resolve(__dirname, '../../../frontend/public', fileName),
    path.resolve(process.cwd(), '../frontend/public', fileName),
  ];

  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        return fs.readFileSync(filePath).toString('base64');
      }
    } catch {
      // try next path
    }
  }
  return null;
}

let cachedLogos: ZeptoMailInlineImage[] | null = null;

/**
 * Loads AutomationCafe light/dark logos as base64 inline CID images for ZeptoMail
 * so logos render reliably in every email client without external URL 404s.
 */
export function getAutomationCafeInlineLogos(): ZeptoMailInlineImage[] {
  if (cachedLogos && cachedLogos.length > 0) return cachedLogos;

  const images: ZeptoMailInlineImage[] = [];
  const lightB64 = readLogoBase64('automationcafe-black.png');
  const darkB64 = readLogoBase64('automationcafe-white.png');

  if (lightB64) {
    images.push({
      cid: LOGO_CID_LIGHT,
      name: 'automationcafe-black.png',
      mime_type: 'image/png',
      content: lightB64,
    });
  }
  if (darkB64) {
    images.push({
      cid: LOGO_CID_DARK,
      name: 'automationcafe-white.png',
      mime_type: 'image/png',
      content: darkB64,
    });
  }

  if (images.length === 2) {
    cachedLogos = images;
  }
  return images;
}

/**
 * Send transactional email via Zoho ZeptoMail REST API.
 */
export async function sendZeptoMail(params: ZeptoMailParams): Promise<ZeptoMailResult> {
  const apiUrl = (env.ZOHO_EMAIL_API_URL || 'https://api.zeptomail.com/v1.1/email').trim();
  const rawKey = (env.ZOHO_EMAIL_API_KEY || '').trim();
  const fromEmail = (env.ZOHO_FROM_EMAIL || 'noreply@automationcafe.in').trim();
  const fromName = (env.ZOHO_FROM_NAME || 'AutomationCafe Support').trim();

  if (!rawKey) {
    logger.warn('ZeptoMail send skipped: ZOHO_EMAIL_API_KEY is missing');
    return { sent: false, error: 'Zoho ZeptoMail API key is not configured on server' };
  }

  const toEmail = String(params.toEmail || '').trim();
  if (!toEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
    return { sent: false, error: 'Valid recipient email is required' };
  }

  const authHeader = rawKey.toLowerCase().startsWith('zoho-enczapikey ')
    ? rawKey
    : `Zoho-enczapikey ${rawKey}`;

  const payload: Record<string, unknown> = {
    from: {
      address: fromEmail,
      name: fromName,
    },
    to: [
      {
        email_address: {
          address: toEmail,
          name: (params.toName || '').trim() || toEmail,
        },
      },
    ],
    subject: params.subject,
    htmlbody: params.htmlBody,
  };

  if (params.inlineImages && params.inlineImages.length > 0) {
    payload.inline_images = params.inlineImages;
  }

  try {
    const response = await axios.post(apiUrl, payload, {
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: authHeader,
      },
      timeout: 15000,
    });

    logger.info('ZeptoMail email sent successfully', {
      toEmail,
      subject: params.subject,
      status: response.status,
      inlineImageCount: params.inlineImages?.length || 0,
    });
    return { sent: true, response: response.data };
  } catch (err: any) {
    const detail =
      err?.response?.data?.message ||
      err?.response?.data?.error?.details?.[0]?.message ||
      err?.message ||
      'ZeptoMail request failed';
    logger.error('ZeptoMail send failed', {
      toEmail,
      subject: params.subject,
      status: err?.response?.status,
      detail,
      responseData: err?.response?.data,
    });
    return { sent: false, error: String(detail) };
  }
}

export interface TicketResolvedEmailData {
  clientName: string;
  ticketNumber: string;
  ticketTitle: string;
  categoryName?: string | null;
  statusLabel: string;
  resolvedAgentName: string;
  resolvedAgentTeam?: string | null;
  feedbackPageUrl: string;
  useInlineLogos?: boolean;
  assetBaseUrl?: string;
}

/**
 * Builds a clean, no-background, human-style email with dark/light inline CID logos
 * and ONLY 5 clickable stars under the agent feedback prompt.
 */
export function buildTicketResolvedFeedbackHtml(data: TicketResolvedEmailData): string {
  const client = escapeHtml(data.clientName || 'there');
  const ticketNo = escapeHtml(data.ticketNumber);
  const title = escapeHtml(data.ticketTitle);
  const category = escapeHtml(data.categoryName || 'Support');
  const statusDisplay = escapeHtml(data.statusLabel || 'Resolved');
  const statusLower = statusDisplay.toLowerCase();
  const agentName = escapeHtml(data.resolvedAgentName || 'our support team');
  const rawTeam = (data.resolvedAgentTeam || '').trim();
  const showTeam =
    rawTeam &&
    rawTeam.toLowerCase() !== (data.resolvedAgentName || '').trim().toLowerCase() &&
    rawTeam.toLowerCase() !== 'super admin';
  const agentRoleLine = showTeam ? `${escapeHtml(rawTeam)}, AutomationCafe Support` : 'AutomationCafe Support';

  const baseUrl = (data.assetBaseUrl || env.FRONTEND_URL || 'https://crm.automationcafe.in').replace(/\/$/, '');
  const lightSrc = data.useInlineLogos ? `cid:${LOGO_CID_LIGHT}` : escapeHtml(`${baseUrl}/automationcafe-black.png`);
  const darkSrc = data.useInlineLogos ? `cid:${LOGO_CID_DARK}` : escapeHtml(`${baseUrl}/automationcafe-white.png`);

  const separator = data.feedbackPageUrl.includes('?') ? '&' : '?';

  const emailFont = "system-ui";
  const starsHtml = [1, 2, 3, 4, 5]
    .map((rating) => {
      const href = escapeHtml(`${data.feedbackPageUrl}${separator}rating=${rating}&auto=1`);
      return `<a href="${href}" title="Rate ${rating} out of 5" class="empty-star" style="text-decoration:none;color:#94a3b8;font-size:38px;line-height:42px;display:inline-block;padding:0 6px;font-family:${emailFont};">&#9734;</a>`;
    })
    .join('');

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light dark" />
  <meta name="supported-color-schemes" content="light dark" />
  <title>${ticketNo} - ${title}</title>
  <style>
    :root {
      color-scheme: light dark;
      supported-color-schemes: light dark;
    }
    .logo-light { display: block !important; margin: 0 auto !important; }
    .logo-dark { display: none !important; margin: 0 auto !important; mso-hide: all; }
    @media (prefers-color-scheme: dark) {
      .logo-light { display: none !important; }
      .logo-dark { display: block !important; margin: 0 auto !important; }
      .email-card { border-color: #2f3542 !important; }
      .divider { border-color: #2f3542 !important; }
      .meta-label { color: #9ca3af !important; }
      .body-text { color: #e5e7eb !important; }
      .heading-text { color: #f9fafb !important; }
      .empty-star { color: #cbd5e1 !important; }
    }
    [data-ogsc] .logo-light { display: none !important; }
    [data-ogsc] .logo-dark { display: block !important; margin: 0 auto !important; }
    [data-ogsc] .email-card { border-color: #2f3542 !important; }
    [data-ogsc] .body-text { color: #e5e7eb !important; }
    [data-ogsc] .heading-text { color: #f9fafb !important; }
    [data-ogsc] .empty-star { color: #cbd5e1 !important; }
  </style>
</head>
<body style="margin:0;padding:0;font-family:${emailFont};color:#1f2937;-webkit-font-smoothing:antialiased;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:24px 12px;font-family:${emailFont};">
    <tr>
      <td align="center" style="font-family:${emailFont};">
        <table role="presentation" class="email-card" width="580" cellspacing="0" cellpadding="0" style="max-width:580px;width:100%;border:1px solid #e5e7eb;border-radius:12px;font-family:${emailFont};">
          <tr>
            <td style="padding:26px 32px;font-family:${emailFont};">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="font-family:${emailFont};">
                <!-- Centered Logo Header -->
                <tr>
                  <td align="center" class="divider" style="padding:0 0 18px 0;border-bottom:1px solid #e5e7eb;text-align:center;">
                    <img src="${lightSrc}" alt="AutomationCafe" height="28" class="logo-light" style="display:block;height:28px;width:auto;border:0;margin:0 auto;" />
                    <!--[if !mso]><!-->
                    <img src="${darkSrc}" alt="AutomationCafe" height="28" class="logo-dark" style="display:none;height:28px;width:auto;border:0;margin:0 auto;" />
                    <!--<![endif]-->
                  </td>
                </tr>

                <!-- Main Human Message -->
                <tr>
                  <td class="body-text" style="padding:22px 0 10px 0;font-size:15px;line-height:24px;color:#1f2937;font-family:${emailFont};">
                    <p class="heading-text" style="margin:0 0 14px 0;color:#111827;font-family:${emailFont};">Hi ${client},</p>

                    <p style="margin:0 0 14px 0;font-family:${emailFont};">
                      Your support ticket <strong>${ticketNo}</strong> (&ldquo;${title}&rdquo;) has been marked as <strong>${statusLower}</strong> by <strong>${agentName}</strong>.
                    </p>

                    <p style="margin:0 0 20px 0;font-family:${emailFont};">
                      We hope everything is working smoothly now. If you still need any help or notice any issue, just reply to this email and we&rsquo;ll be happy to reopen it for you.
                    </p>
                  </td>
                </tr>

                <!-- Minimal Hairline Ticket Details -->
                <tr>
                  <td class="divider" style="padding:14px 0;border-top:1px solid #e5e7eb;border-bottom:1px solid #e5e7eb;">
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="font-size:13px;line-height:22px;font-family:${emailFont};">
                      <tr>
                        <td class="meta-label" width="110" style="color:#6b7280;font-weight:500;font-family:${emailFont};">Ticket ID</td>
                        <td class="heading-text" style="color:#111827;font-weight:600;letter-spacing:0.3px;font-family:${emailFont};">${ticketNo}</td>
                      </tr>
                      <tr>
                        <td class="meta-label" style="color:#6b7280;font-weight:600;font-family:${emailFont};">Category</td>
                        <td class="body-text" style="color:#1f2937;font-family:${emailFont};">${category}</td>
                      </tr>
                      <tr>
                        <td class="meta-label" style="color:#6b7280;font-weight:600;font-family:${emailFont};">Status</td>
                        <td style="color:#059669;font-weight:600;font-family:${emailFont};">${statusDisplay}</td>
                      </tr>
                      <tr>
                        <td class="meta-label" style="color:#6b7280;font-weight:600;font-family:${emailFont};">Handled By</td>
                        <td class="body-text" style="color:#1f2937;font-family:${emailFont};">${agentName}</td>
                      </tr>
                    </table>
                  </td>
                </tr>

                <!-- Centered 5 Empty Outline Stars Only -->
                <tr>
                  <td align="center" style="padding:24px 0 20px 0;text-align:center;font-family:${emailFont};">
                    <p class="heading-text" style="margin:0 0 10px 0;font-size:15px;font-weight:600;color:#111827;text-align:center;font-family:${emailFont};">
                      How did ${agentName} handle your request?
                    </p>
                    <div style="text-align:center;white-space:nowrap;">
                      ${starsHtml}
                    </div>
                  </td>
                </tr>

                <!-- Sign-off -->
                <tr>
                  <td class="body-text" style="padding:6px 0 0 0;font-size:14px;line-height:22px;color:#374151;font-family:${emailFont};">
                    Regards,<br />
                    <strong class="heading-text" style="color:#111827;">${agentName}</strong><br />
                    <span class="meta-label" style="font-size:12px;color:#6b7280;">${agentRoleLine}</span>
                  </td>
                </tr>
              </table>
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
