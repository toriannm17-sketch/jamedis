const nodemailer = require('nodemailer');
const cfg = require('./config');

let transporter = null;
if (cfg.mailMode === 'smtp') {
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
}

// In MAIL_MODE=console the email is printed in the terminal. Demo/dev only: codes appear in server logs.
async function sendMail({ to, subject, text }) {
  if (!transporter) {
    console.log(`\n[mail:console] To: ${to}\n[mail:console] Subject: ${subject}\n${text}\n`);
    return;
  }
  await transporter.sendMail({ from: cfg.mailFrom, to, subject, text });
}

module.exports = { sendMail };
