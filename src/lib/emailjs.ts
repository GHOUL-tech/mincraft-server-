import emailjs from '@emailjs/browser';

/**
 * EmailJS Configuration Placeholders
 * Connect your EmailJS account by setting these environment variables in AI Studio Secrets / .env
 * or replacing the placeholder strings below directly:
 *
 * Suggested EmailJS Template Variables:
 *   {{to_name}}      - Player OC Name
 *   {{to_email}}     - Player Registered Email
 *   {{ign}}          - Minecraft In-Game Name
 *   {{server_ip}}    - Official Server IP / ID
 *   {{server_code}}  - Personal Secret Server Code
 *   {{server_name}}  - "The Lost Soles"
 */
const envServiceId = import.meta.env.VITE_EMAILJS_SERVICE_ID || '';

export const EMAILJS_CONFIG = {
  serviceID: envServiceId.startsWith('service_') ? envServiceId : 'service_ufjq3ra',
  templateID: import.meta.env.VITE_EMAILJS_TEMPLATE_ID || 'YOUR_EMAILJS_TEMPLATE_ID',
  publicKey: import.meta.env.VITE_EMAILJS_PUBLIC_KEY || 'YOUR_EMAILJS_PUBLIC_KEY',
};

export interface ApprovalEmailPayload {
  toName: string;
  toEmail: string;
  ign: string;
  serverIp: string;
  serverCode: string;
}

export function isEmailJSConfigured(cfg = EMAILJS_CONFIG): boolean {
  return (
    cfg.serviceID !== 'YOUR_EMAILJS_SERVICE_ID' &&
    cfg.templateID !== 'YOUR_EMAILJS_TEMPLATE_ID' &&
    cfg.publicKey !== 'YOUR_EMAILJS_PUBLIC_KEY' &&
    Boolean(cfg.serviceID) &&
    Boolean(cfg.templateID) &&
    Boolean(cfg.publicKey)
  );
}

export interface EmailJSConfigStatus {
  configured: boolean;
  serviceIdLooksInvalid: boolean;
  templateIdLooksInvalid: boolean;
  serviceID?: string;
  templateID?: string;
}

export async function fetchEmailJSConfigStatus(authToken: string): Promise<EmailJSConfigStatus | null> {
  if (!authToken) return null;
  try {
    const res = await fetch('/api/admin/emailjs-config', {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<EmailJSConfigStatus>;
    return {
      configured: Boolean(data.configured),
      serviceIdLooksInvalid: Boolean(data.serviceIdLooksInvalid),
      templateIdLooksInvalid: Boolean(data.templateIdLooksInvalid),
      serviceID: data.serviceID,
      templateID: data.templateID,
    };
  } catch {
    return null;
  }
}

async function resolveEmailJSConfig(authToken?: string) {
  if (isEmailJSConfigured(EMAILJS_CONFIG)) {
    return EMAILJS_CONFIG;
  }

  if (authToken) {
    try {
      const res = await fetch('/api/admin/emailjs-config', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const data = (await res.json()) as {
          configured?: boolean;
          serviceID?: string;
          templateID?: string;
          publicKey?: string;
        };
        if (data.configured && data.serviceID && data.templateID && data.publicKey) {
          return {
            serviceID: data.serviceID,
            templateID: data.templateID,
            publicKey: data.publicKey,
          };
        }
      }
    } catch {
      // Fall through to unconfigured message
    }
  }

  return EMAILJS_CONFIG;
}

export async function sendApprovalEmail(
  payload: ApprovalEmailPayload,
  authToken?: string
): Promise<{ sent: boolean; message: string }> {
  const cfg = await resolveEmailJSConfig(authToken);

  if (!isEmailJSConfigured(cfg)) {
    return {
      sent: false,
      message:
        'Account activated. Set EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, and EMAILJS_PUBLIC_KEY in Secrets / Environment Variables to send approval emails.',
    };
  }

  if (!cfg.serviceID.startsWith('service_')) {
    return {
      sent: false,
      message:
        'Email not sent: EMAILJS_SERVICE_ID does not start with "service_". Check EmailJS -> Email Services (make sure you did not paste your Private Key into EMAILJS_SERVICE_ID).',
    };
  }

  const recipientEmail = String(payload.toEmail || '').trim();
  if (!recipientEmail || !recipientEmail.includes('@')) {
    return {
      sent: false,
      message: 'Account activated, but player email address is missing or invalid.',
    };
  }

  try {
    await emailjs.send(
      cfg.serviceID,
      cfg.templateID,
      {
        to_name: payload.toName,
        to_email: recipientEmail,
        email: recipientEmail,
        user_email: recipientEmail,
        to: recipientEmail,
        recipient: recipientEmail,
        ign: payload.ign,
        server_ip: payload.serverIp || 'play.thelostsoles.net',
        server_code: payload.serverCode,
        server_name: 'The Lost Soles',
      },
      {
        publicKey: cfg.publicKey,
      }
    );
    return {
      sent: true,
      message: `Confirmation email sent via EmailJS to ${payload.toEmail}.`,
    };
  } catch (error) {
    const rawReason =
      error instanceof Error
        ? error.message
        : typeof error === 'object' && error !== null && 'text' in error
          ? String((error as { text?: unknown }).text || 'EmailJS delivery failed')
          : 'EmailJS delivery failed';

    let hint = '';
    const lower = rawReason.toLowerCase();
    if (lower.includes('service id')) {
      hint = ' Check EMAILJS_SERVICE_ID under EmailJS -> Email Services.';
    } else if (lower.includes('recipients address is empty')) {
      hint = ' In your EmailJS template settings, set the "To Email" field to {{to_email}}.';
    } else if (lower.includes('template id')) {
      hint = ' Check EMAILJS_TEMPLATE_ID matches your saved EmailJS template.';
    }

    return {
      sent: false,
      message: `Account activated, but EmailJS failed (${rawReason}).${hint}`,
    };
  }
}
