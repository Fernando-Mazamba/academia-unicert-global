'use strict';
// Certificado em PDF (A4 horizontal) com QR de verificação. Texto nos 3 idiomas.
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');
const fs = require('fs');
const path = require('path');
const { MAP } = require('./seals');

const NAVY = '#0B2E5C', GOLD = '#C9962B', INK = '#1A2433', MUTED = '#5B6878';
const T = {
  pt: { title: 'CERTIFICADO', sub: 'DE CONCLUSÃO', certify: 'Certificamos que', did: 'concluiu com aproveitamento o curso', hours: 'Carga horária', grade: 'Nota final', date: 'Emitido em', verify: 'Verifique a autenticidade em', code: 'Código', sign: 'Direção', loc: 'pt-PT' },
  es: { title: 'CERTIFICADO', sub: 'DE FINALIZACIÓN', certify: 'Certificamos que', did: 'completó satisfactoriamente el curso', hours: 'Carga horaria', grade: 'Nota final', date: 'Emitido el', verify: 'Verifica la autenticidad en', code: 'Código', sign: 'Dirección', loc: 'es-ES' },
  en: { title: 'CERTIFICATE', sub: 'OF COMPLETION', certify: 'This is to certify that', did: 'has successfully completed the course', hours: 'Workload', grade: 'Final grade', date: 'Issued on', verify: 'Verify authenticity at', code: 'Code', sign: 'Management', loc: 'en-GB' },
};

function fit(doc, text, font, size, maxW, min = 14) {
  doc.font(font);
  while (size > min && doc.fontSize(size).widthOfString(text) > maxW) size -= 1;
  return size;
}

async function build({ cert, user, course, platform, signerName, signerTitle, verifyUrl, lang }) {
  const L = T[lang] || T.pt;
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 0, info: { Title: `${L.title} ${cert.code}`, Author: platform, Subject: course.title } });
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((res) => doc.on('end', () => res(Buffer.concat(chunks))));
  const W = doc.page.width, H = doc.page.height; // 841.89 x 595.28

  // molduras
  doc.rect(0, 0, W, H).fill('#FFFFFF');
  doc.lineWidth(10).strokeColor(NAVY).rect(18, 18, W - 36, H - 36).stroke();
  doc.lineWidth(1.5).strokeColor(GOLD).rect(32, 32, W - 64, H - 64).stroke();
  // cantos dourados
  for (const [x, y, sx, sy] of [[32, 32, 1, 1], [W - 32, 32, -1, 1], [32, H - 32, 1, -1], [W - 32, H - 32, -1, -1]]) {
    doc.lineWidth(4).strokeColor(GOLD).moveTo(x, y + sy * 26).lineTo(x, y).lineTo(x + sx * 26, y).stroke();
  }

  // cabeçalho
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(13).text(platform.toUpperCase(), 0, 58, { align: 'center', characterSpacing: 3 });
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(40).text(L.title, 0, 84, { align: 'center', characterSpacing: 6 });
  doc.fillColor(GOLD).font('Helvetica-Bold').fontSize(14).text(L.sub, 0, 130, { align: 'center', characterSpacing: 5 });
  doc.lineWidth(1.2).strokeColor(GOLD).moveTo(W / 2 - 60, 156).lineTo(W / 2 + 60, 156).stroke();

  // corpo
  doc.fillColor(MUTED).font('Helvetica').fontSize(13).text(L.certify, 0, 176, { align: 'center' });
  const name = String(user.name).trim();
  const ns = fit(doc, name, 'Helvetica-Bold', 38, W - 200, 20);
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(ns).text(name, 100, 200, { width: W - 200, align: 'center' });
  const ny = 200 + ns + 6;
  doc.lineWidth(1).strokeColor('#C8D0DA').moveTo(W / 2 - 230, ny).lineTo(W / 2 + 230, ny).stroke();
  doc.fillColor(MUTED).font('Helvetica').fontSize(13).text(L.did, 0, ny + 14, { align: 'center' });
  const cs = fit(doc, course.title, 'Helvetica-Bold', 24, W - 220, 15);
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(cs).text(course.title, 110, ny + 38, { width: W - 220, align: 'center' });

  const hours = cert.hours || course.workload || '';
  const when = cert.issued_on || String(cert.issued_at || '').slice(0, 10);
  let dd = when;
  try { const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(when) ? when + 'T12:00:00Z' : when.replace(' ', 'T') + 'Z'); dd = d.toLocaleDateString(L.loc, { timeZone: process.env.TIMEZONE || 'America/Asuncion', dateStyle: 'long' }); } catch (e) { /* mantém */ }
  const bits = [hours && `${L.hours}: ${hours}`, cert.final_grade !== null && cert.final_grade !== undefined && `${L.grade}: ${cert.final_grade}%`, `${L.date} ${dd}`].filter(Boolean).join('   ·   ');
  doc.fillColor(MUTED).font('Helvetica').fontSize(12).text(bits, 60, ny + 38 + cs + 18, { width: W - 120, align: 'center' });

  // selo da norma (se existir)
  const slug = MAP[String(course.cover_label || '').trim().toLowerCase()];
  const pngSeal = slug && path.join(__dirname, 'seals-png', slug + '.png');
  if (pngSeal && fs.existsSync(pngSeal)) doc.image(pngSeal, W / 2 - 38, H - 168, { width: 76 });

  // rodapé: QR à esquerda, assinatura à direita
  const qr = await QRCode.toBuffer(verifyUrl, { margin: 1, width: 300, color: { dark: NAVY, light: '#FFFFFF' } });
  doc.image(qr, 70, H - 160, { width: 92 });
  doc.fillColor(MUTED).font('Helvetica').fontSize(8).text(L.verify, 170, H - 150, { width: 250 });
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(8).text(verifyUrl.replace(/^https?:\/\//, ''), 170, H - 138, { width: 250 });
  doc.fillColor(MUTED).font('Helvetica').fontSize(8).text(L.code, 170, H - 120);
  doc.fillColor(INK).font('Courier-Bold').fontSize(13).text(cert.code, 170, H - 108);

  const sx = W - 70 - 210;
  doc.lineWidth(1).strokeColor(INK).moveTo(sx, H - 100).lineTo(sx + 210, H - 100).stroke();
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(11).text(signerName || platform, sx, H - 94, { width: 210, align: 'center' });
  doc.fillColor(MUTED).font('Helvetica').fontSize(9).text(signerTitle || L.sign, sx, H - 79, { width: 210, align: 'center' });

  doc.end();
  return done;
}
module.exports = { build };
