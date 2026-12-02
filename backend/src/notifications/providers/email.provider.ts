export const EMAIL_PROVIDER = Symbol('EMAIL_PROVIDER');

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Implement for SES / SMTP and bind in NotificationsModule. Must throw on failure so the job is retried. */
export interface EmailProvider {
  send(message: EmailMessage): Promise<void>;
}
