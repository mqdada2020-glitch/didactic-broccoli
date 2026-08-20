const nodemailer = require('nodemailer');

let transporter = null;
const configured = !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);

if (configured) {
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
  });
}

function isConfigured() { return configured; }

async function sendMail(to, subject, text) {
  if (!configured || !to) return { sent: false, reason: !configured ? 'smtp-not-configured' : 'no-recipient' };
  try {
    await transporter.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to, subject, text });
    return { sent: true };
  } catch (e) {
    console.error('فشل إرسال البريد:', e.message);
    return { sent: false, reason: 'send-failed', error: e.message };
  }
}

module.exports = { sendMail, isConfigured };
