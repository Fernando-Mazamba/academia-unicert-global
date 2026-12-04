'use strict';
// Recuperar senha por e-mail (link de uso único, válido por 1 hora).
const express = require('express');
const crypto = require('crypto');
const { db } = require('../lib/db');
const A = require('../lib/auth');
const mail = require('../lib/mail');
const { html, page } = require('../lib/views');

const r = express.Router();
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const baseUrl = (req) => (process.env.BASE_URL || `${req.protocol}://${req.headers.host}`).replace(/\/$/, '');
const hits = new Map();
const tooMany = (ip) => { const n = Date.now(); const l = (hits.get(ip) || []).filter((t) => n - t < 900000); hits.set(ip, l); return l.length >= 5; };

// Cria um link de redefinição para um utilizador (usado aqui e pela equipa).
function makeResetLink(req, userId, hours = 1) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('DELETE FROM password_resets WHERE user_id=?').run(userId);
  db.prepare('INSERT INTO password_resets(token_hash,user_id,expires_at) VALUES(?,?,?)').run(sha(token), userId, Date.now() + hours * 3600000);
  return `${baseUrl(req)}/redefinir/${token}`;
}

r.get('/esqueci', (req, res) => {
  if (req.user) return res.redirect('/conta');
  res.send(page(req, { title: req.t('rec.title'), auth: true, body: html`<div class="card">
    <h1>${req.t('rec.title')}</h1><p class="muted">${req.t('rec.intro')}</p>
    <form method="post" action="/esqueci">
      <div class="field"><label for="email">${req.t('login.email')}</label><input id="email" name="email" type="email" autocomplete="username" required autofocus></div>
      <button class="btn primary" type="submit">${req.t('rec.send')}</button></form>
    <p style="margin-top:18px"><a href="/login">← ${req.t('login.title')}</a></p></div>` }));
});

r.post('/esqueci', async (req, res) => {
  if (tooMany(req.ip)) return res.redirect('/esqueci?err=' + encodeURIComponent(req.t('rec.toomany')));
  hits.get(req.ip).push(Date.now());
  const email = String((req.body || {}).email || '').trim().toLowerCase().slice(0, 200);
  const u = email && db.prepare('SELECT * FROM users WHERE email=? AND active=1').get(email);
  if (u && mail.enabled()) {
    const url = makeResetLink(req, u.id, 1);
    await mail.send({ to: u.email, subject: req.t('rec.mail.subject'), text: req.t('rec.mail.body', { name: u.name, url, hours: 1 }) });
  }
  // mesma resposta existindo ou não (não revela quais e-mails estão registados)
  res.redirect('/esqueci?ok=' + encodeURIComponent(req.t('rec.sent')));
});

function tokenRow(token) {
  return db.prepare('SELECT * FROM password_resets WHERE token_hash=? AND expires_at>?').get(sha(String(token || '')), Date.now());
}

r.get('/redefinir/:token', (req, res) => {
  const row = tokenRow(req.params.token);
  if (!row) return res.redirect('/esqueci?err=' + encodeURIComponent(req.t('rec.bad')));
  res.send(page(req, { title: req.t('rec.new'), auth: true, body: html`<div class="card"><h1>${req.t('rec.new')}</h1>
    <form method="post" action="/redefinir/${req.params.token}">
      <div class="field"><label for="n1">${req.t('acc.new')}</label><input id="n1" name="password" type="password" minlength="8" autocomplete="new-password" required autofocus></div>
      <div class="field"><label for="n2">${req.t('acc.repeat')}</label><input id="n2" name="password2" type="password" minlength="8" autocomplete="new-password" required></div>
      <button class="btn primary" type="submit">${req.t('acc.save')}</button></form></div>` }));
});

r.post('/redefinir/:token', (req, res) => {
  const row = tokenRow(req.params.token);
  if (!row) return res.redirect('/esqueci?err=' + encodeURIComponent(req.t('rec.bad')));
  const b = req.body || {};
  const back = (m) => res.redirect(`/redefinir/${req.params.token}?err=` + encodeURIComponent(m));
  const p = String(b.password || '');
  if (p.length < 8) return back(req.t('acc.short'));
  if (p !== String(b.password2 || '')) return back(req.t('acc.mismatch'));
  db.prepare('UPDATE users SET password_hash=?, must_change=0 WHERE id=?').run(A.hashPassword(p), row.user_id);
  db.prepare('DELETE FROM password_resets WHERE user_id=?').run(row.user_id);
  A.endAllSessions(row.user_id);
  res.redirect('/login?ok=' + encodeURIComponent(req.t('rec.done')));
});

module.exports = r;
module.exports.makeResetLink = makeResetLink;
