import nodemailer from 'nodemailer';

// Returns null until SMTP settings are present.
export function smtp(env = process.env) {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM } = env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) return null;
  const port = Number(SMTP_PORT) || 587;
  const transport = nodemailer.createTransport({ host: SMTP_HOST, port, secure: port === 465, auth: { user: SMTP_USER, pass: SMTP_PASS } });
  const from = MAIL_FROM?.includes('@') ? MAIL_FROM : SMTP_USER;
  return {
    sendNote: (to, subject, text) => transport.sendMail({ from, to, subject, text }),
    sendCode: (to, code) => transport.sendMail({
      // A sender without an address goes out blank and the mail can vanish, so ignore it.
      from, to,
      subject: 'Your FrostPrep code',
      text: `Your verification code is ${code}. It works for 10 minutes. If you did not sign up, ignore this email.`,
    }),
  };
}
