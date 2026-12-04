'use strict';
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { db } = require('./db');

const COOKIE = 'sid';
const SESSION_DAYS = 7;

const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const hashPassword = (p) => bcrypt.hashSync(p, 10);
const checkPassword = (p, h) => bcrypt.compareSync(p, h);

function genPassword(len = 10) {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < len; i++) out += chars[crypto.randomInt(chars.length)];
  return out;
}

function parseCookies(header) {
  const out = {};
  (header || '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}

function cookieFlags(req) {
  const secure = req.secure || process.env.COOKIE_SECURE === '1';
  return `Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
}

function startSession(req, res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = Date.now() + SESSION_DAYS * 86400000;
  db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(sha(token), userId, expires);
  res.append('Set-Cookie', `${COOKIE}=${token}; Max-Age=${SESSION_DAYS * 86400}; ${cookieFlags(req)}`);
  db.prepare('UPDATE users SET last_login=CURRENT_TIMESTAMP WHERE id=?').run(userId);
}

function endSession(req, res) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha(token));
  res.append('Set-Cookie', `${COOKIE}=; Max-Age=0; ${cookieFlags(req)}`);
}

function endAllSessions(userId) {
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(userId);
}

function loadUser(req, res, next) {
  req.user = null;
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (token) {
    const row = db.prepare(`SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id
      WHERE s.token_hash=? AND s.expires_at>? AND u.active=1`).get(sha(token), Date.now());
    if (row) req.user = row;
  }
  if (Math.random() < 0.02) db.prepare('DELETE FROM sessions WHERE expires_at<?').run(Date.now());
  next();
}

function requireLogin(req, res, next) {
  if (!req.user) return res.redirect('/login');
  if (req.user.must_change && !/^\/(conta|sair|static)/.test(req.originalUrl) && req.method === 'GET') {
    return res.redirect('/conta?primeiro=1');
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user) return res.redirect('/login');
  if (req.user.role !== 'admin') return res.status(403).send('Acesso negado.');
  next();
}

// Protege contra CSRF: em POST, o Origin (ou Referer) precisa ser o próprio site.
function sameOrigin(req, res, next) {
  if (req.method !== 'POST') return next();
  const src = req.headers.origin || req.headers.referer;
  if (!src) return res.status(403).send('Requisição bloqueada.');
  try {
    if (new URL(src).host !== req.headers.host) return res.status(403).send('Requisição bloqueada.');
  } catch (e) {
    return res.status(403).send('Requisição bloqueada.');
  }
  next();
}

const attempts = new Map();
function tooManyLogins(key) {
  const now = Date.now();
  const list = (attempts.get(key) || []).filter((t) => now - t < 15 * 60000);
  attempts.set(key, list);
  return list.length >= 8;
}
function noteFailedLogin(key) {
  const list = attempts.get(key) || [];
  list.push(Date.now());
  attempts.set(key, list);
}
function clearLogins(key) { attempts.delete(key); }

module.exports = {
  hashPassword, checkPassword, genPassword, startSession, endSession, endAllSessions,
  loadUser, requireLogin, requireAdmin, sameOrigin, tooManyLogins, noteFailedLogin, clearLogins,
};
