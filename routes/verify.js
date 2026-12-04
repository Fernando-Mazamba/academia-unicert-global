'use strict';
// Verificador público de certificados (sem login).
const express = require('express');
const QRCode = require('qrcode');
const { db, getSetting } = require('../lib/db');
const { html, raw, page, fmtDateLong } = require('../lib/views');

const r = express.Router();
const baseUrl = (req) => (process.env.BASE_URL || `${req.protocol}://${req.headers.host}`).replace(/\/$/, '');
const hits = new Map();
function tooMany(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 60000);
  list.push(now); hits.set(ip, list);
  return list.length > 30;
}
function normalize(raw0) {
  const s = String(raw0 || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return s.length === 12 ? s.replace(/(.{4})(.{4})(.{4})/, '$1-$2-$3') : s.slice(0, 40);
}
const ICON_OK = raw('<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M7.500 12.500l3 3 6-6.500"/></svg>');
const ICON_BAD = raw('<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M8.500 8.500l7 7M15.500 8.500l-7 7"/></svg>');
const ICON_Q = raw('<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M9.500 9.500a2.500 2.500 0 114 2c-.9.6-1.500 1-1.500 2M12 17h.01"/></svg>');

function form(req, code) {
  const t = req.t;
  return html`<form method="post" action="/verificar" class="verify-form">
    <label for="code">${t('v.code')}</label>
    <div class="vf-row"><input id="code" name="code" type="text" value="${code || ''}" placeholder="XXXX-XXXX-XXXX" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="40" required ${code ? '' : raw('autofocus')}>
    <button class="btn primary" type="submit">${t('v.check')}</button></div></form>`;
}

r.get('/verificar', (req, res) => {
  const t = req.t;
  res.send(page(req, { title: t('v.title'), auth: true, body: html`<p class="eyebrow">${getSetting('platform_name', 'Academia Unicert Global')}</p><h1>${t('v.title')}</h1><p class="muted">${t('v.intro')}</p>${form(req, '')}
    <p style="margin-top:22px"><a href="/login">← ${t('v.back')}</a></p>` }));
});

r.post('/verificar', (req, res) => {
  const code = normalize((req.body || {}).code);
  res.redirect('/verificar/' + encodeURIComponent(code || '-'));
});

r.get('/verificar/:code', (req, res) => {
  const t = req.t;
  if (tooMany(req.ip)) return res.status(429).send(page(req, { title: t('v.title'), auth: true, body: html`<h1>${t('v.title')}</h1><p>${t('login.toomany')}</p>` }));
  const code = normalize(req.params.code);
  const x = /^[A-Z0-9-]{6,40}$/.test(code) ? db.prepare(`SELECT ce.*, u.name, c.title, c.workload FROM certificates ce JOIN users u ON u.id=ce.user_id JOIN courses c ON c.id=ce.course_id WHERE ce.code=? AND ce.status!='pending'`).get(code) : null;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  let body;
  if (!x) {
    body = html`<div class="vres bad"><span class="vicon">${ICON_Q}</span><h1>${t('v.notfound')}</h1><p>${t('v.notfound.msg')}</p></div>`;
  } else {
    const when = x.issued_on ? fmtDateLong(x.issued_on + 'T12:00:00Z', req.lang) : fmtDateLong(x.issued_at, req.lang);
    const hours = x.hours || x.workload;
    body = x.status === 'issued'
      ? html`<div class="vres ok"><span class="vicon">${ICON_OK}</span><h1>${t('v.valid')}</h1><p>${t('v.valid.msg')}</p>
          <dl class="vdata"><div><dt>${t('v.holder')}</dt><dd>${x.name}</dd></div><div><dt>${t('v.course')}</dt><dd>${x.title}</dd></div>
          ${hours ? html`<div><dt>${t('v.hours')}</dt><dd>${hours}</dd></div>` : ''}
          <div><dt>${t('v.issued')}</dt><dd>${when}</dd></div><div><dt>${t('v.codelabel')}</dt><dd><code>${x.code}</code></dd></div></dl></div>`
      : html`<div class="vres revoked"><span class="vicon">${ICON_BAD}</span><h1>${t('v.revoked')}</h1><p>${t('v.revoked.msg')}</p>
          <dl class="vdata"><div><dt>${t('v.codelabel')}</dt><dd><code>${x.code}</code></dd></div></dl></div>`;
  }
  res.send(page(req, { title: t('v.title'), auth: true, body: html`${body}<h2 style="margin-top:28px;font-size:1.05rem">${t('v.another')}</h2>${form(req, '')}<p style="margin-top:18px"><a href="/login">← ${t('v.back')}</a></p>` }));
});

r.get('/verificar/:code/qr.svg', async (req, res) => {
  const code = normalize(req.params.code);
  if (!/^[A-Z0-9-]{6,40}$/.test(code)) return res.sendStatus(404);
  res.type('image/svg+xml').send(await QRCode.toString(`${baseUrl(req)}/verificar/${code}`, { type: 'svg', margin: 1, width: 512 }));
});
r.get('/verificar/:code/qr.png', async (req, res) => {
  const code = normalize(req.params.code);
  if (!/^[A-Z0-9-]{6,40}$/.test(code)) return res.sendStatus(404);
  res.type('image/png').send(await QRCode.toBuffer(`${baseUrl(req)}/verificar/${code}`, { margin: 1, width: 600 }));
});

module.exports = r;
