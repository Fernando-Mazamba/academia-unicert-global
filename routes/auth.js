'use strict';
const express = require('express');
const { db } = require('../lib/db');
const A = require('../lib/auth');
const { html, page, fmtDate } = require('../lib/views');
const { avatar } = require('../lib/avatar');
const { ACCEPT_IMG } = { ACCEPT_IMG: '.jpg,.jpeg,.png,.webp' };

const r = express.Router();

r.get('/', (req, res) => {
  if (!req.user) return res.redirect('/login');
  res.redirect(req.user.role === 'admin' ? '/admin' : '/aluno');
});

r.get('/login', (req, res) => {
  if (req.user) return res.redirect('/');
  res.send(page(req, {
    title: req.t('login.title'), auth: true,
    body: html`<div class="card">
      <p class="eyebrow">${req.t('brand.tagline')}</p>
      <h1>${req.t('login.title')}</h1>
      <p class="muted">${req.t('login.intro')}</p>
      <form method="post" action="/login">
        <div class="field"><label for="email">${req.t('login.email')}</label><input id="email" name="email" type="email" autocomplete="username" required autofocus></div>
        <div class="field"><label for="password">${req.t('login.password')}</label><input id="password" name="password" type="password" autocomplete="current-password" required></div>
        <button class="btn primary" type="submit">${req.t('login.title')}</button>
      </form>
      <p style="margin-top:18px"><a href="/esqueci">${req.t('rec.link')}</a><br><a href="/matricula">${req.t('login.enroll')}</a><br><a href="/verificar">${req.t('login.verify')}</a></p>
    </div>`,
  }));
});

r.post('/login', (req, res) => {
  const email = String((req.body || {}).email || '').trim().toLowerCase();
  const password = String((req.body || {}).password || '');
  const key = req.ip + '|' + email;
  if (A.tooManyLogins(key)) return res.redirect('/login?err=' + encodeURIComponent(req.t('login.toomany')));
  const u = db.prepare('SELECT * FROM users WHERE email=? AND active=1').get(email);
  if (!u || !A.checkPassword(password, u.password_hash)) {
    A.noteFailedLogin(key);
    return res.redirect('/login?err=' + encodeURIComponent(req.t('login.bad')));
  }
  A.clearLogins(key);
  A.startSession(req, res, u.id);
  res.redirect(u.must_change ? '/conta?primeiro=1' : u.role === 'admin' ? '/admin' : '/aluno');
});

r.post('/sair', (req, res) => { A.endSession(req, res); res.redirect('/login'); });

r.get('/conta', A.requireLogin, (req, res) => {
  const first = req.query.primeiro;
  res.send(page(req, {
    title: req.t('acc.title'), active: 'conta', narrow: true,
    body: html`<div class="stack">
      <h1>${req.t('acc.title')}</h1>
      ${first ? html`<div class="notice err">${req.t('acc.first')}</div>` : ''}
      <section class="card profile-card">
        <div class="profile-head">
          ${avatar(req.user, 'xl')}
          <div>
            <h2 style="margin:0">${req.user.name}</h2>
            <p class="muted" style="margin:2px 0 8px">${req.user.email}</p>
            <span class="badge ok">${req.t(req.user.role === 'admin' ? 'acc.role.admin' : 'acc.role.student')}</span>
            <span class="muted small" style="margin-left:8px">${fmtDate(req.user.created_at, req.lang)}</span>
          </div>
        </div>
        <form method="post" action="/conta/foto" enctype="multipart/form-data" class="photo-form" data-photo-form>
          <h3>${req.t('photo.title')}</h3>
          <div class="photo-row">
            <div class="photo-preview" data-photo-preview>${avatar(req.user, 'xl')}</div>
            <div class="photo-actions">
              <label class="btn" for="photo">${req.t('photo.choose')}</label>
              <input id="photo" class="visually-hidden" name="photo" type="file" accept="${ACCEPT_IMG}" data-photo-input>
              <button class="btn primary" type="submit" data-photo-save disabled>${req.t('photo.save')}</button>
              <p class="muted small" style="margin:6px 0 0">${req.t('photo.hint')}</p>
            </div>
          </div>
        </form>
        ${req.user.photo ? html`<form method="post" action="/conta/foto/remover" data-confirm="${req.t('photo.removeq')}"><button class="linkbtn danger-link" type="submit">${req.t('photo.remove')}</button></form>` : ''}
      </section>
      <section class="card">
      <form method="post" action="/conta">
        <h2>${req.t('acc.change')}</h2>
        <div class="field"><label for="cur">${req.t('acc.current')}</label><input id="cur" name="current" type="password" autocomplete="current-password" required></div>
        <div class="field"><label for="n1">${req.t('acc.new')}</label><input id="n1" name="password" type="password" minlength="8" autocomplete="new-password" required></div>
        <div class="field"><label for="n2">${req.t('acc.repeat')}</label><input id="n2" name="password2" type="password" minlength="8" autocomplete="new-password" required></div>
        <button class="btn primary" type="submit">${req.t('acc.save')}</button>
      </form>
      </section>
    </div>`,
  }));
});

r.post('/conta', A.requireLogin, (req, res) => {
  const b = req.body || {};
  const back = (m) => res.redirect('/conta?err=' + encodeURIComponent(m));
  if (!A.checkPassword(String(b.current || ''), req.user.password_hash)) return back(req.t('acc.wrong'));
  const p = String(b.password || '');
  if (p.length < 8) return back(req.t('acc.short'));
  if (p !== String(b.password2 || '')) return back(req.t('acc.mismatch'));
  db.prepare('UPDATE users SET password_hash=?, must_change=0 WHERE id=?').run(A.hashPassword(p), req.user.id);
  A.endAllSessions(req.user.id);
  A.startSession(req, res, req.user.id);
  res.redirect('/conta?ok=' + encodeURIComponent(req.t('acc.done')));
});

module.exports = r;
