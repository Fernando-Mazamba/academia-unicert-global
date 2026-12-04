'use strict';
// Envio de e-mail por SMTP (nodemailer). Configure por variáveis de ambiente:
//   SMTP_HOST, SMTP_PORT (587), SMTP_USER, SMTP_PASS, SMTP_SECURE=1 (porta 465), MAIL_FROM="Academia Unicert Global <info@unicertglobal.org>"
// Sem SMTP_HOST o envio fica desligado e a plataforma funciona na mesma (links manuais).
const nodemailer = require('nodemailer');
let transport = null;

const enabled = () => !!process.env.SMTP_HOST;
function tx() {
  if (!transport) {
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT) || 587,
      secure: process.env.SMTP_SECURE === '1',
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '' } : undefined,
    });
  }
  return transport;
}
// Nunca lança erro: devolve true/false.
async function send({ to, subject, text }) {
  if (!enabled() || !to) return false;
  try {
    await tx().sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, to, subject, text });
    return true;
  } catch (e) {
    console.error('[mail] falhou:', e.message);
    return false;
  }
}
module.exports = { enabled, send };
