import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';

/**
 * Mail transport adapter.
 * - MAIL_TRANSPORT=log (default): writes messages to a local mail log for development.
 * - MAIL_TRANSPORT=smtp: sends via SMTP (SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, MAIL_FROM).
 * - MAIL_TRANSPORT=resend: sends via the Resend HTTP API (RESEND_API_KEY, MAIL_FROM).
 */
export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

type MailLog = { info: (o: unknown, m?: string) => void; warn?: (o: unknown, m?: string) => void };

async function sendViaSmtp(message: MailMessage, log: MailLog) {
  const host = process.env.SMTP_HOST;
  if (!host) throw new Error('MAIL_TRANSPORT=smtp requires SMTP_HOST');
  const port = Number(process.env.SMTP_PORT ?? 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465,
    auth: user ? { user, pass: pass ?? '' } : undefined,
  });
  await transporter.sendMail({
    from: process.env.MAIL_FROM ?? 'Digital Executive Diary <no-reply@localhost>',
    to: message.to,
    subject: message.subject,
    text: message.text,
  });
  log.info({ to: message.to, subject: message.subject, transport: 'smtp' }, 'mail sent');
}

async function sendViaResend(message: MailMessage, log: MailLog) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new Error('MAIL_TRANSPORT=resend requires RESEND_API_KEY');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.MAIL_FROM ?? 'Digital Executive Diary <onboarding@resend.dev>',
      to: [message.to],
      subject: message.subject,
      text: message.text,
    }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Resend API error (${res.status}): ${detail.slice(0, 300)}`);
  }
  log.info({ to: message.to, subject: message.subject, transport: 'resend' }, 'mail sent');
}

export async function sendMail(dbPathDir: string, message: MailMessage, log: MailLog) {
  const transport = (process.env.MAIL_TRANSPORT ?? 'log').toLowerCase();
  if (transport === 'smtp') return sendViaSmtp(message, log);
  if (transport === 'resend') return sendViaResend(message, log);

  if (transport !== 'log' && log.warn) log.warn({ transport }, 'unknown MAIL_TRANSPORT, falling back to local mail log');
  const file = path.join(dbPathDir, 'mail.log');
  const entry = `${new Date().toISOString()}\nTo: ${message.to}\nSubject: ${message.subject}\n\n${message.text}\n\n---\n`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, entry);
  } catch {
    // Non-fatal: mail log directory may be read-only
  }
  log.info({ to: message.to, subject: message.subject, transport: 'log', file }, 'mail queued to local mail log');
}
