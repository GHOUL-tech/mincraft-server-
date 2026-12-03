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

export function isEmailJSConfigured(): boolean {
  return (
    EMAILJS_CONFIG.serviceID !== 'YOUR_EMAILJS_SERVICE_ID' &&
    EMAILJS_CONFIG.templateID !== 'YOUR_EMAILJS_TEMPLATE_ID' &&
    EMAILJS_CONFIG.publicKey !== 'YOUR_EMAILJS_PUBLIC_KEY' &&
    Boolean(EMAILJS_CONFIG.serviceID) &&
    Boolean(EMAILJS_CONFIG.templateID) &&
    Boolean(EMAILJS_CONFIG.publicKey)
  );
}

export async function sendApprovalEmail(
  payload: ApprovalEmailPayload
): Promise<{ sent: boolean; message: string }> {
  if (!isEmailJSConfigured()) {
    return {
      sent: false,
      message:
        'Account activated in Firestore. Connect your EmailJS serviceID, templateID, and publicKey in .env to deliver automatic confirmation emails.',
    };
  }

  try {
    await emailjs.send(
      EMAILJS_CONFIG.serviceID,
      EMAILJS_CONFIG.templateID,
      {
        to_name: payload.toName,
        to_email: payload.toEmail,
        ign: payload.ign,
        server_ip: payload.serverIp,
        server_code: payload.serverCode,
        server_name: 'The Lost Soles',
      },
      {
        publicKey: EMAILJS_CONFIG.publicKey,
      }
    );
    return {
      sent: true,
      message: `Confirmation email sent via EmailJS to ${payload.toEmail}.`,
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'EmailJS delivery failed';
    return {
      sent: false,
      message: `Account activated, but EmailJS failed: ${reason}`,
    };
  }
}
