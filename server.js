'use strict';
const express = require('express');
const path = require('path');
const A = require('./lib/auth');
const { errorPage } = require('./lib/views');

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY) app.set('trust proxy', 1);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src https://fonts.gstatic.com",
    "img-src 'self' data:",
    "media-src 'self' https:",
    "frame-src https://www.youtube-nocookie.com https://player.vimeo.com",
    "form-action 'self'",
    "base-uri 'self'",
  ].join('; '));
  next();
});

app.get('/favicon.ico', (req, res) => res.redirect(301, '/static/favicon.svg'));
app.get('/robots.txt', (req, res) => res.type('text/plain').send('User-agent: *\nAllow: /verificar\nDisallow: /\n'));
app.use('/static', express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));
app.use(express.urlencoded({ extended: false, limit: '300kb' }));
app.use(require('./lib/i18n').middleware);
app.get('/idioma/:code', (req, res) => {
  const c = req.params.code;
  if (['pt', 'es', 'en'].includes(c)) {
    res.setHeader('Set-Cookie', `lang=${c}; Path=/; Max-Age=31536000; SameSite=Lax${req.secure || process.env.COOKIE_SECURE === '1' ? '; Secure' : ''}`);
  }
  const v = String(req.query.volta || '/');
  res.redirect(/^\/(?![\/\\])/.test(v) ? v : '/');
});
app.use(A.loadUser);
app.use(A.sameOrigin);

app.use(require('./routes/public'));
app.use(require('./routes/verify'));
app.use(require('./routes/auth'));
app.use(require('./routes/recover'));
app.use(require('./routes/avatar'));
app.use(require('./routes/activity'));
app.use(require('./routes/shared'));
app.use('/aluno', require('./routes/student'));
app.use('/admin', require('./routes/admin'));

app.use((req, res) => errorPage(req, res, 404, req.t('err.page')));
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  console.error(err);
  errorPage(req, res, 500, req.t('err.500'));
});

const PORT = Number(process.env.PORT) || 3000;
app.listen(PORT, () => console.log(`Plataforma no ar em http://localhost:${PORT}`));
