'use strict';
const express = require('express');
const path = require('path');
const fs = require('fs');
const { db, getSetting, UPLOAD_DIR } = require('../lib/db');
const { requireLogin } = require('../lib/auth');
const { canAccessCourse, num } = require('../lib/data');
const { html, page, errorPage, fmtDateTime, fmtDateLong } = require('../lib/views');
const { avatar } = require('../lib/avatar');

const { typeFromStored } = require('../lib/files');
const certpdf = require('../lib/certpdf');
const r = express.Router();

// ---- PDFs: só para quem tem acesso ao curso ----
r.get('/arquivo/:id', requireLogin, (req, res) => {
  const m = db.prepare('SELECT * FROM materials WHERE id=?').get(num(req.params.id) || 0);
  if (!m || !canAccessCourse(req.user, m.course_id)) return errorPage(req, res, 404, req.t('file.notfound'));
  const file = path.join(UPLOAD_DIR, path.basename(m.stored_name));
  if (!fs.existsSync(file)) return errorPage(req, res, 404, req.t('file.notfound'));
  const T = typeFromStored(m.stored_name);
  const safe = m.original_name.replace(/[^\w.\- ]+/g, '_');
  const inline = T.inline && !req.query.baixar;
  // sendFile atende pedidos "Range" (necessário para avançar/voltar em vídeos)
  res.sendFile(file, {
    dotfiles: 'allow', acceptRanges: true, cacheControl: false,
    headers: {
      'Content-Type': T.mime,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${safe}"`,
    },
  }, (err) => { if (err && !res.headersSent) errorPage(req, res, 404, req.t('file.notfound')); });
});

// ---- Certificado em PDF: a equipa vê qualquer um; o aluno só o seu, depois de emitido ----
r.get('/certificado/:id/pdf', requireLogin, async (req, res) => {
  const cert = db.prepare('SELECT * FROM certificates WHERE id=?').get(num(req.params.id) || 0);
  const mine = cert && cert.user_id === req.user.id && cert.status === 'issued';
  if (!cert || !(req.user.role === 'admin' || mine)) return errorPage(req, res, 404, req.t('file.notfound'));
  const user = db.prepare('SELECT name FROM users WHERE id=?').get(cert.user_id);
  const course = db.prepare('SELECT * FROM courses WHERE id=?').get(cert.course_id);
  const base = (process.env.BASE_URL || `${req.protocol}://${req.headers.host}`).replace(/\/$/, '');
  const buf = await certpdf.build({
    cert, user, course, lang: ['pt', 'es', 'en'].includes(course.lang) ? course.lang : 'pt',
    platform: getSetting('platform_name', 'Academia Unicert Global'),
    signerName: getSetting('signer_name', ''), signerTitle: getSetting('signer_title', ''),
    verifyUrl: `${base}/verificar/${cert.code}`,
  });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${req.query.baixar ? 'attachment' : 'inline'}; filename="certificado-${cert.code}.pdf"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(buf);
});

// ---- Fórum ----
function forumBack(req, courseId) {
  return req.user.role === 'admin' ? `/admin/cursos/${courseId}` : `/aluno/curso/${courseId}`;
}

r.get('/forum/curso/:id', requireLogin, (req, res) => {
  const id = num(req.params.id);
  const c = id && canAccessCourse(req.user, id);
  if (!c) return errorPage(req, res, 404, req.t('f.notfound'));
  const topics = db.prepare(`SELECT t.*, u.name, u.role, u.photo, u.id uid,
      (SELECT COUNT(*) FROM posts p WHERE p.topic_id=t.id) n,
      (SELECT MAX(created_at) FROM posts p WHERE p.topic_id=t.id) last
    FROM topics t JOIN users u ON u.id=t.user_id WHERE t.course_id=? ORDER BY last DESC, t.id DESC`).all(id);
  res.send(page(req, {
    title: req.t('f.title') + ' · ' + c.title, active: req.user.role === 'admin' ? 'cursos' : 'cursos',
    body: html`<p><a href="${forumBack(req, id)}">← ${c.title}</a></p>
      <h1>${req.t('f.title')}</h1>
      <div class="cols"><div class="main">
        ${topics.length ? html`<div class="table-wrap"><table><thead><tr><th>${req.t('f.topic')}</th><th>${req.t('f.replies')}</th><th>${req.t('f.last')}</th></tr></thead><tbody>
          ${topics.map((t) => html`<tr><td><div class="person">${avatar({ id: t.uid, name: t.name, photo: t.photo }, 'md')}<div><a href="/forum/topico/${t.id}"><strong>${t.title}</strong></a><br><span class="muted small">${t.name}${t.role === 'admin' ? ' (' + req.t('f.team').toLowerCase() + ')' : ''}</span></div></div></td><td>${Math.max(t.n - 1, 0)}</td><td>${fmtDateTime(t.last || t.created_at, req.lang)}</td></tr>`)}
        </tbody></table></div>` : html`<div class="card"><p>${req.t('f.none')}</p></div>`}
      </div>
      <aside class="side card"><h2>${req.t('f.new')}</h2>
        <form method="post" action="/forum/curso/${id}/topicos">
          <div class="field"><label for="ft">${req.t('f.ftitle')}</label><input id="ft" name="title" type="text" maxlength="150" required></div>
          <div class="field"><label for="fb">${req.t('f.fbody')}</label><textarea id="fb" name="body" rows="5" maxlength="5000" required></textarea></div>
          <button class="btn primary" type="submit">${req.t('f.publish')}</button>
        </form></aside></div>`,
  }));
});

r.post('/forum/curso/:id/topicos', requireLogin, (req, res) => {
  const id = num(req.params.id);
  const c = id && canAccessCourse(req.user, id);
  if (!c) return errorPage(req, res, 404, req.t('f.notfound'));
  const title = String((req.body || {}).title || '').trim().slice(0, 150);
  const body = String((req.body || {}).body || '').trim().slice(0, 5000);
  if (!title || !body) return res.redirect(`/forum/curso/${id}?err=` + encodeURIComponent(req.t('f.fill')));
  const t = db.prepare('INSERT INTO topics(course_id,user_id,title) VALUES(?,?,?)').run(id, req.user.id, title);
  db.prepare('INSERT INTO posts(topic_id,user_id,body) VALUES(?,?,?)').run(t.lastInsertRowid, req.user.id, body);
  res.redirect('/forum/topico/' + t.lastInsertRowid);
});

r.get('/forum/topico/:id', requireLogin, (req, res) => {
  const t = db.prepare('SELECT * FROM topics WHERE id=?').get(num(req.params.id) || 0);
  const c = t && canAccessCourse(req.user, t.course_id);
  if (!c) return errorPage(req, res, 404, req.t('f.topicnotfound'));
  const posts = db.prepare('SELECT p.*, u.name, u.role, u.photo, u.id uid FROM posts p JOIN users u ON u.id=p.user_id WHERE p.topic_id=? ORDER BY p.id').all(t.id);
  const admin = req.user.role === 'admin';
  res.send(page(req, {
    title: t.title, active: 'cursos', narrow: false,
    body: html`<p><a href="/forum/curso/${c.id}">${req.t('f.backforum', { title: c.title })}</a></p>
      <div class="row"><h1>${t.title}</h1>
        ${admin ? html`<form method="post" action="/forum/topico/${t.id}/excluir" data-confirm="${req.t('f.deltopicq')}"><button class="btn danger small" type="submit">${req.t('f.deltopic')}</button></form>` : ''}</div>
      ${posts.map((p, i) => html`<div class="post ${p.role === 'admin' ? 'staff' : ''}"><div class="who">${avatar({ id: p.uid, name: p.name, photo: p.photo }, 'md')}<span>${p.name}</span>
        ${p.role === 'admin' ? html`<span class="badge ok">${req.t('f.team')}</span>` : ''}<span class="muted small" style="font-weight:400">${fmtDateTime(p.created_at, req.lang)}</span>
        ${admin && i > 0 ? html`<form method="post" action="/forum/post/${p.id}/excluir" class="inline" data-confirm="${req.t('f.delpostq')}"><button class="linkbtn" type="submit" style="min-height:0;color:var(--err)">${req.t('f.del')}</button></form>` : ''}</div>
        <p>${p.body}</p></div>`)}
      <div class="card"><form method="post" action="/forum/topico/${t.id}/respostas">
        <div class="field"><label for="rb">${req.t('f.yourreply')}</label><textarea id="rb" name="body" rows="4" maxlength="5000" required></textarea></div>
        <button class="btn primary" type="submit">${req.t('f.reply')}</button></form></div>`,
  }));
});

r.post('/forum/topico/:id/respostas', requireLogin, (req, res) => {
  const t = db.prepare('SELECT * FROM topics WHERE id=?').get(num(req.params.id) || 0);
  if (!t || !canAccessCourse(req.user, t.course_id)) return errorPage(req, res, 404, req.t('f.topicnotfound'));
  const body = String((req.body || {}).body || '').trim().slice(0, 5000);
  if (!body) return res.redirect('/forum/topico/' + t.id + '?err=' + encodeURIComponent(req.t('f.writereply')));
  db.prepare('INSERT INTO posts(topic_id,user_id,body) VALUES(?,?,?)').run(t.id, req.user.id, body);
  res.redirect('/forum/topico/' + t.id);
});

r.post('/forum/topico/:id/excluir', requireLogin, (req, res) => {
  if (req.user.role !== 'admin') return errorPage(req, res, 403, 'Somente a equipe pode excluir.');
  const t = db.prepare('SELECT * FROM topics WHERE id=?').get(num(req.params.id) || 0);
  if (!t) return errorPage(req, res, 404, req.t('f.topicnotfound'));
  db.prepare('DELETE FROM topics WHERE id=?').run(t.id);
  res.redirect('/forum/curso/' + t.course_id + '?ok=' + encodeURIComponent('Tópico excluído.'));
});

r.post('/forum/post/:id/excluir', requireLogin, (req, res) => {
  if (req.user.role !== 'admin') return errorPage(req, res, 403, 'Somente a equipe pode excluir.');
  const p = db.prepare('SELECT * FROM posts WHERE id=?').get(num(req.params.id) || 0);
  if (!p) return errorPage(req, res, 404, 'Resposta não encontrada.');
  db.prepare('DELETE FROM posts WHERE id=?').run(p.id);
  res.redirect('/forum/topico/' + p.topic_id + '?ok=' + encodeURIComponent('Resposta excluída.'));
});

// ---- Arquivo enviado pelo aluno num exercício (só o próprio aluno e a equipe) ----
r.get('/entrega/:id/arquivo', requireLogin, (req, res) => {
  const s = db.prepare('SELECT * FROM submissions WHERE id=?').get(num(req.params.id) || 0);
  if (!s || !s.stored_name || (s.user_id !== req.user.id && req.user.role !== 'admin')) return errorPage(req, res, 404, req.t('file.notfound'));
  const file = path.join(UPLOAD_DIR, path.basename(s.stored_name));
  if (!fs.existsSync(file)) return errorPage(req, res, 404, req.t('file.notfound'));
  const safe = s.original_name.replace(/[^\w.\- ]+/g, '_');
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Disposition', `attachment; filename="${safe}"`);
  fs.createReadStream(file).pipe(res);
});

module.exports = r;
