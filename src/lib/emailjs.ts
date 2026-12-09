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
export const EMAILJS_CONFIG = {
  serviceID: import.meta.env.VITE_EMAILJS_SERVICE_ID || 'YOUR_EMAILJS_SERVICE_ID',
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

  try {
    await emailjs.send(
      cfg.serviceID,
      cfg.templateID,
      {
        to_name: payload.toName,
        to_email: payload.toEmail,
        ign: payload.ign,
        server_ip: payload.serverIp,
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
    const reason =
      error instanceof Error
        ? error.message
        : typeof error === 'object' && error !== null && 'text' in error
          ? String((error as { text?: unknown }).text || 'EmailJS delivery failed')
          : 'EmailJS delivery failed';
    return {
      sent: false,
      message: `Account activated, but EmailJS failed: ${reason}`,
    };
  }
}
