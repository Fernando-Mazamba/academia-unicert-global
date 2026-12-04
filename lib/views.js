'use strict';
const { getSetting } = require('./db');
const { LOCALE } = require('./i18n');
const avatarMod = () => require('./avatar');

class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const raw = (s) => new Raw(String(s));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function render(v) {
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(render).join('');
  if (v == null || v === false) return '';
  return esc(v);
}
// Template com escape automático: qualquer ${valor} é escapado, a menos que seja html`` ou raw().
function html(strings, ...vals) {
  let out = '';
  strings.forEach((s, i) => { out += s; if (i < vals.length) out += render(vals[i]); });
  return new Raw(out);
}

const TZ = process.env.TIMEZONE || 'America/Asuncion';
function toDate(s) { return new Date(String(s).includes('T') ? s : String(s).replace(' ', 'T') + 'Z'); }
const loc = (lang) => LOCALE[lang] || 'pt-PT';
const fmtDate = (s, lang) => (s ? toDate(s).toLocaleDateString(loc(lang), { timeZone: TZ }) : '');
const fmtDateTime = (s, lang) => (s ? toDate(s).toLocaleString(loc(lang), { timeZone: TZ, dateStyle: 'short', timeStyle: 'short' }) : '');
// Data longa para o certificado.
const fmtDateLong = (s, lang) => (s ? toDate(s).toLocaleDateString(loc(lang), { timeZone: TZ, dateStyle: 'long' }) : '');

// Texto simples com "## título", "- item" e parágrafos. Tudo escapado.
function richText(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  const out = [];
  let list = null;
  let para = [];
  const flushPara = () => { if (para.length) { out.push(html`<p>${para.join(' ')}</p>`); para = []; } };
  const flushList = () => { if (list) { out.push(html`<ul>${list.map((i) => html`<li>${i}</li>`)}</ul>`); list = null; } };
  for (const ln of lines) {
    if (/^##\s+/.test(ln)) { flushPara(); flushList(); out.push(html`<h3>${ln.replace(/^##\s+/, '')}</h3>`); }
    else if (/^[-*]\s+/.test(ln)) { flushPara(); (list = list || []).push(ln.replace(/^[-*]\s+/, '')); }
    else if (!ln.trim()) { flushPara(); flushList(); }
    else { flushList(); para.push(ln.trim()); }
  }
  flushPara(); flushList();
  return html`${out}`;
}

function embedFor(url) {
  if (!url) return null;
  let u;
  try { u = new URL(url); } catch (e) { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.replace(/^www\./, '');
  let m;
  if (host === 'youtu.be') { m = u.pathname.slice(1); }
  else if (host.endsWith('youtube.com')) {
    m = u.searchParams.get('v') || (u.pathname.match(/\/(embed|shorts|live)\/([\w-]{6,})/) || [])[2];
  }
  if (m && /^[\w-]{6,}$/.test(m)) return { kind: 'iframe', src: `https://www.youtube-nocookie.com/embed/${m}` };
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const id = (u.pathname.match(/(\d{6,})/) || [])[1];
    if (id) {
      const h = u.searchParams.get('h');
      return { kind: 'iframe', src: `https://player.vimeo.com/video/${id}${h ? '?h=' + encodeURIComponent(h) : ''}` };
    }
  }
  if (/\.(mp4|webm|ogg)(\?|$)/i.test(u.pathname)) return { kind: 'video', src: u.href };
  return { kind: 'link', src: u.href };
}

const bar = (pct) => html`<span class="bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><span style="width:${pct}%"></span></span>`;
const cover = (c, cls = '') => { const S = require('./seals'); const seal = S.sealUrl(c.cover_label); const art = !seal ? S.artUrl(c.category) : null; return html`<span class="cover ${cls} ${seal || art ? 'has-seal' : ''} ${art ? 'has-art' : ''}" style="background:${c.color1}"><span class="circle" style="background:${c.color2}"></span>${seal || art ? html`<img class="seal" src="${seal || art}" alt="" loading="lazy" width="160" height="160">` : ''}<span class="cat">${c.category}</span>${c.cover_label ? html`<span class="lbl">${c.cover_label}</span>` : ''}</span>`; };

const ICONS = {
  painel: '<path d="M3 12l9-8 9 8"/><path d="M5 10v10h14V10"/>',
  matriculas: '<path d="M4 4h16v16H4z"/><path d="M8 9h8M8 13h8M8 17h5"/>',
  alunos: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M16 4.7a3.5 3.5 0 010 6.6M18.5 14.8c1.7.7 2.7 2.4 3 5.2"/>',
  cursos: '<path d="M3 5.5C5.5 4 9 4 12 6c3-2 6.5-2 9-.5V19c-2.500-1.500-6-1.500-9 .5-3-2-6.500-2-9-.5z"/><path d="M12 6v13.500"/>',
  entregas: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 20h16"/>',
  pagamentos: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18M7 15h3"/>',
  certificados: '<circle cx="12" cy="9" r="5"/><path d="M9 13.500L7.500 21 12 18.500 16.500 21 15 13.500"/>',
  presenca: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  resultados: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  config: '<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 00-.1-1.300l2-1.500-2-3.400-2.300.9a7 7 0 00-2.200-1.300L14 3h-4l-.4 2.400a7 7 0 00-2.200 1.300l-2.300-.9-2 3.400 2 1.500a7 7 0 000 2.600l-2 1.500 2 3.400 2.300-.9a7 7 0 002.200 1.300L10 21h4l.4-2.400a7 7 0 002.200-1.300l2.300.9 2-3.400-2-1.500c.1-.4.100-.9.100-1.300z"/>',
  aluno: '<circle cx="12" cy="8" r="4"/><path d="M4 21c.8-4.300 4-6.500 8-6.500s7.200 2.200 8 6.500"/>',
};
const icon = (k) => raw(`<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[k] || ICONS.cursos}</svg>`);
const themeBtn = raw('<button class="theme-btn" type="button" data-theme-toggle aria-label="Tema claro/escuro" title="Tema claro/escuro"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="moon" d="M20 14.5A8 8 0 019.500 4 8 8 0 1020 14.500z"/><g class="sun"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.500 1.500M17.500 17.500L19 19M19 5l-1.500 1.500M6.500 17.500L5 19"/></g></svg></button>');
const markSvg = raw('<span class="mark" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11.500V16c0 1.500 2.700 3 6 3s6-1.500 6-3v-4.500"/></svg></span>');

function page(req, { title, body, active = '', narrow = false, auth = false, wide = false }) {
  const name = getSetting('platform_name', 'Academia Unicert Global');
  const u = req.user;
  const t = req.t || ((k) => k);
  const lang = req.lang || 'pt';
  const isAdmin = u && u.role === 'admin';
  const adminLinks = [['/admin', 'Painel', 'painel'], ['/admin/matriculas', 'Matrículas', 'matriculas'], ['/admin/alunos', 'Alunos', 'alunos'], ['/admin/cursos', 'Cursos', 'cursos'], ['/admin/entregas', 'Entregas', 'entregas'], ['/admin/pagamentos', 'Pagamentos', 'pagamentos'], ['/admin/presenca', 'Presença', 'presenca'], ['/admin/resultados', 'Resultados', 'resultados'], ['/admin/certificados', 'Certificados', 'certificados'], ['/admin/configuracoes', 'Configurações', 'config']];
  const studentLinks = [['/aluno', t('nav.courses'), 'cursos']];
  const flash = [];
  if (req.query && req.query.ok) flash.push(html`<div class="notice ok" role="status">${req.query.ok}</div>`);
  if (req.query && req.query.err) flash.push(html`<div class="notice err" role="alert">${req.query.err}</div>`);
  const langs = html`<div class="langs" role="group" aria-label="Language">${['pt', 'es', 'en'].map((c) => html`<a href="/idioma/${c}?volta=${encodeURIComponent(req.originalUrl || '/')}" class="${lang === c ? 'on' : ''}" lang="${c}" hreflang="${c}" ${lang === c ? raw('aria-current="true"') : ''}>${c.toUpperCase()}</a>`)}</div>`;
  const head = html`<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#0B2E5C">
<link rel="icon" type="image/svg+xml" href="/static/favicon.svg">
<meta name="robots" content="noindex">
<title>${title} · ${name}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,700&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/static/style.css">
<script src="/static/theme.js"></script>`;

  const tutorBox = (() => {
    if (!u || u.role !== 'student') return '';
    const { tutor } = require('./tutor');
    const tn = tutor('tutor_name'), tw = String(tutor('tutor_whatsapp')).replace(/\D/g, ''), te = tutor('tutor_email'), tp = tutor('tutor_phone');
    if (!tn && !tw && !te && !tp) return '';
    const msg = encodeURIComponent(t('tutor.msg', { name: u.name }));
    return html`<details class="tutor"><summary><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a8 8 0 01-11.700 7L4 20l1.200-4.600A8 8 0 1121 12z"/></svg><span>${t('tutor.btn')}</span></summary>
      <div class="tutor-pop"><strong>${t('tutor.title')}</strong>${tn ? html`<p class="tutor-name">${tn}</p>` : ''}
        ${tp || tw ? html`<p class="tutor-num">${tp || '+' + tw}</p>` : ''}
        ${tw ? html`<a class="btn primary" href="https://wa.me/${tw}?text=${msg}" target="_blank" rel="noopener">${t('tutor.wa')}</a>` : ''}
        ${tp || tw ? html`<a class="btn" href="tel:+${(tp || tw).replace(/\D/g, '')}">${t('tutor.call')}</a>` : ''}
        ${te ? html`<a class="btn" href="mailto:${te}">${t('tutor.mail')}</a>` : ''}</div></details>`;
  })();
  const tail = html`${tutorBox}<script src="/static/app.js" defer></script>`;
  let out;
  if (auth) {
    out = html`<!doctype html>
<html lang="${lang}"><head>${head}</head>
<body class="auth">
<a class="skip" href="#main">${t('nav.skip')}</a>
<aside class="auth-hero">
  <a class="brand" href="/login">${markSvg}<span>${name}</span></a>
  <div>
    <h2>${t('brand.hero')}</h2>
    <p>${t('brand.tagline')}</p>
    <div class="seal-row">${["iso-9001","iso-14001","iso-45001","iso-27001","iso-22000","iso-50001"].map((x) => html`<img src="/static/seals/${x}.webp" alt="${x.toUpperCase().replace("-", " ")}" width="60" height="60" loading="lazy">`)}</div>
    <ul class="feats">
      <li><i>●</i>${t('brand.f1')}</li>
      <li><i>●</i>${t('brand.f2')}</li>
      <li><i>●</i>${t('brand.f3')}</li>
    </ul>
  </div>
  <small style="color:#9DB4D0;position:relative;z-index:1">© ${new Date().getFullYear()} ${name}</small>
</aside>
<div class="auth-main">
  <div style="display:flex;align-items:center;gap:8px;justify-content:flex-end">${langs}${themeBtn}</div>
  <main id="main" class="auth-card ${wide ? 'wide' : ''}">${flash}${body}</main>
</div>
${tail}</body></html>`;
    return out.s;
  }
  if (isAdmin) {
    out = html`<!doctype html>
<html lang="${lang}"><head>${head}</head>
<body class="has-side">
<a class="skip" href="#main">${t('nav.skip')}</a>
<aside class="side-nav" id="side" aria-label="Admin">
  <a class="brand" href="/admin">${markSvg}<span>${name}</span></a>
  <span class="tag">Gestão</span>
  ${adminLinks.map(([href, label, key]) => html`<a class="item ${active === key ? 'on' : ''}" href="${href}" ${active === key ? raw('aria-current="page"') : ''}>${icon(key)}<span>${label}</span></a>`)}
  <span class="tag">Atalhos</span>
  <a class="item ${active === 'aluno' ? 'on' : ''}" href="/aluno">${icon('aluno')}<span>Ver como aluno</span></a>
  <a class="who" href="/conta">${avatarMod().avatar(u, 'md')}<span><strong>${u.name}</strong>${u.email}</span></a>
</aside>
<div class="scrim" data-menu-toggle></div>
<header class="top">
  <button class="menu-btn" type="button" data-menu-toggle aria-label="Menu" aria-controls="side"><svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
  <a class="brand" href="/admin">${markSvg}<span>${name}</span></a>
  ${langs}${themeBtn}
  <nav aria-label="Conta"><a href="/conta" class="me ${active === 'conta' ? 'on' : ''}">${avatarMod().avatar(u, 'sm')}<span>${u.name.split(' ')[0]}</span></a>
    <form method="post" action="/sair" class="inline"><button class="linkbtn" type="submit">${t('nav.logout')}</button></form></nav>
</header>
<main id="main" class="wrap ${narrow ? 'narrow' : ''}">
${flash}
${body}
</main>
<footer class="foot"><span>${name}</span>${getSetting('support_contact', '') ? html` · ${t('foot.support')}: ${getSetting('support_contact')}` : ''}</footer>
${tail}</body></html>`;
    return out.s;
  }
  out = html`<!doctype html>
<html lang="${lang}"><head>${head}</head>
<body ${u && u.role === 'student' ? raw('data-track') : ''}>
<a class="skip" href="#main">${t('nav.skip')}</a>
<header class="top">
  <a class="brand" href="${u ? '/aluno' : '/login'}">${markSvg}<span>${name}</span></a>
  ${langs}${themeBtn}
  ${u ? html`<nav aria-label="Principal">
    ${studentLinks.map(([href, label, key]) => html`<a href="${href}" class="${active === key ? 'on' : ''}">${label}</a>`)}
    <a href="/conta" class="me ${active === 'conta' ? 'on' : ''}">${avatarMod().avatar(u, 'sm')}<span>${u.name.split(' ')[0]}</span></a>
    <form method="post" action="/sair" class="inline"><button class="linkbtn" type="submit">${t('nav.logout')}</button></form>
  </nav>` : ''}
</header>
<main id="main" class="wrap ${narrow ? 'narrow' : ''}">
${flash}
${body}
</main>
<footer class="foot"><span>${name}</span>${getSetting('support_contact', '') ? html` · ${t('foot.support')}: ${getSetting('support_contact')}` : ''}</footer>
${tail}</body></html>`;
  return out.s;
}

const errorPage = (req, res, code, msg) => {
  const t = req.t || ((k) => k);
  return res.status(code).send(page(req, { title: t('err.generic'), narrow: true, body: html`<h1>${code === 404 ? t('err.404') : t('err.generic')}</h1><p>${msg}</p><p><a class="btn" href="/">${t('err.home')}</a></p>` }));
};

module.exports = { html, raw, esc, fmtDate, fmtDateTime, fmtDateLong, richText, embedFor, bar, cover, page, errorPage };
