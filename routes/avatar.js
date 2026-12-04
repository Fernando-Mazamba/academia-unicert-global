'use strict';
// Foto de perfil: enviar, trocar, remover e servir (com controlo de quem pode ver).
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { db, UPLOAD_DIR } = require('../lib/db');
const { requireLogin } = require('../lib/auth');
const { num } = require('../lib/data');
const { inspect } = require('../lib/files');
const { errorPage } = require('../lib/views');

const r = express.Router();
const OK = { jpg: 1, jpeg: 1, png: 1, webp: 1 };
const MAX = 5 * 1024 * 1024;
const upload = multer({
  storage: multer.diskStorage({ destination: UPLOAD_DIR, filename: (req, f, cb) => cb(null, crypto.randomBytes(16).toString('hex') + '.tmp') }),
  limits: { fileSize: MAX, files: 1 },
});
const rm = (name) => { if (name) fs.unlink(path.join(UPLOAD_DIR, path.basename(name)), () => {}); };

// Quem pode ver a foto: o próprio, a equipe, qualquer pessoa vendo um membro da equipe,
// ou colegas que partilham pelo menos um curso (para o fórum).
function canSee(viewer, target) {
  if (viewer.id === target.id || viewer.role === 'admin' || target.role === 'admin') return true;
  return !!db.prepare(`SELECT 1 FROM enrollments a JOIN enrollments b ON a.course_id=b.course_id
    WHERE a.user_id=? AND b.user_id=? LIMIT 1`).get(viewer.id, target.id);
}

r.get('/foto/:id', requireLogin, (req, res) => {
  const u = db.prepare('SELECT id, role, photo FROM users WHERE id=?').get(num(req.params.id) || 0);
  if (!u || !u.photo || !canSee(req.user, u)) return res.status(404).end();
  const file = path.join(UPLOAD_DIR, path.basename(u.photo));
  if (!fs.existsSync(file)) return res.status(404).end();
  const ext = path.extname(u.photo).slice(1);
  res.sendFile(file, {
    dotfiles: 'allow', cacheControl: false,
    headers: {
      'Content-Type': ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=86400',
    },
  }, () => {});
});

r.post('/conta/foto', requireLogin, (req, res) => {
  upload.single('photo')(req, res, (err) => {
    const back = (m, ok) => res.redirect('/conta?' + (ok ? 'ok=' : 'err=') + encodeURIComponent(m));
    if (err) { if (req.file) rm(req.file.filename); return back(req.t('photo.toobig')); }
    if (!req.file) return back(req.t('photo.none'));
    const T = inspect(req.file.path, req.file.originalname);
    if (!T || !OK[T.ext]) { rm(req.file.filename); return back(req.t('photo.type')); }
    const name = 'foto-' + req.user.id + '-' + crypto.randomBytes(8).toString('hex') + '.' + (T.ext === 'jpeg' ? 'jpg' : T.ext);
    fs.renameSync(req.file.path, path.join(UPLOAD_DIR, name));
    const old = db.prepare('SELECT photo FROM users WHERE id=?').get(req.user.id).photo;
    db.prepare('UPDATE users SET photo=? WHERE id=?').run(name, req.user.id);
    rm(old);
    back(req.t('photo.saved'), true);
  });
});

r.post('/conta/foto/remover', requireLogin, (req, res) => {
  const old = db.prepare('SELECT photo FROM users WHERE id=?').get(req.user.id).photo;
  db.prepare('UPDATE users SET photo=NULL WHERE id=?').run(req.user.id);
  rm(old);
  res.redirect('/conta?ok=' + encodeURIComponent(req.t('photo.removed')));
});

module.exports = r;
