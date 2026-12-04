'use strict';
const express = require('express');
const mail = require('../lib/mail');
const { getSetting } = require('../lib/db');
const { db } = require('../lib/db');
const { num } = require('../lib/data');
const { html, page } = require('../lib/views');

const r = express.Router();
const hits = new Map(); // ip -> [timestamps] (limite simples contra spam)
function tooMany(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 3600 * 1000);
  hits.set(ip, list);
  return list.length >= 5;
}
const clip = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);
const emailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

function courseList() {
  return db.prepare('SELECT id,title,category,price_text,modality,lang,workload FROM courses WHERE published=1 ORDER BY category,title').all();
}

r.get('/matricula', (req, res) => {
  const t = req.t;
  const courses = courseList();
  const pre = new Set([].concat(req.query.curso || []).map(num).filter(Boolean));
  const f = req.query || {};
  res.send(page(req, {
    title: t('enr.title'), auth: true, wide: true,
    body: html`<div class="card">
      <p class="eyebrow">${t('brand.tagline')}</p><h1>${t('enr.title')}</h1>
      <p class="muted">${t('enr.intro')}</p>
      ${courses.length ? html`<form method="post" action="/matricula">
        <div class="field"><strong>${t('enr.courses')}</strong><div class="checks">${courses.map((c) => html`<label><input type="checkbox" name="course" value="${c.id}" ${pre.has(c.id) ? 'checked' : ''}> ${c.title}${c.price_text ? html` <span class="muted small">· ${c.price_text}</span>` : ''} <span class="badge">${t('mod.' + (['live', 'hybrid'].includes(c.modality) ? c.modality : 'async'))}</span></label>`)}</div></div>
        <div class="field"><label for="n">${t('enr.name')}</label><input id="n" name="name" type="text" maxlength="120" autocomplete="name" required></div>
        <div class="field"><label for="e">${t('enr.email')}</label><input id="e" name="email" type="email" maxlength="200" autocomplete="email" required></div>
        <div class="field"><label for="p">${t('enr.phone')}</label><input id="p" name="phone" type="tel" maxlength="40" autocomplete="tel" placeholder="+244 900 000 000" required></div>
        <div class="field"><label for="c">${t('enr.country')}</label><input id="c" name="country" type="text" maxlength="60" autocomplete="country-name" required></div>
        <div class="field"><label for="pr">${t('enr.profession')}</label><input id="pr" name="profession" type="text" maxlength="120"></div>
        <div class="field"><label for="m">${t('enr.message')}</label><textarea id="m" name="message" rows="3" maxlength="1000"></textarea></div>
        <div class="field" style="position:absolute;left:-9999px" aria-hidden="true"><label>Website <input name="website" type="text" tabindex="-1" autocomplete="off"></label></div>
        <div class="checks field"><label><input type="checkbox" name="consent" value="1" required> ${t('enr.consent')}</label></div>
        <button class="btn primary" type="submit">${t('enr.submit')}</button>
      </form>` : html`<p>${t('enr.nocourses')}</p>`}
    </div>`,
  }));
});

r.post('/matricula', (req, res) => {
  const t = req.t;
  const b = req.body || {};
  const back = (m, extra = '') => res.redirect('/matricula?err=' + encodeURIComponent(m) + extra);
  if (b.website) return res.redirect('/matricula/enviada'); // robô: finge sucesso
  const ids = [].concat(b.course || []).map(num).filter(Boolean);
  const valid = ids.length ? db.prepare(`SELECT id FROM courses WHERE published=1 AND id IN (${ids.map(() => '?').join(',')})`).all(...ids).map((x) => x.id).slice(0, 12) : [];
  const keep = valid.map((i) => '&curso=' + i).join('');
  const name = clip(b.name, 120), email = clip(b.email, 200).toLowerCase(), phone = clip(b.phone, 40), country = clip(b.country, 60);
  if (name.length < 3 || !emailOk(email) || phone.length < 6 || !country) return back(t('enr.err.fields'), keep);
  if (!valid.length) return back(t('enr.err.course'));
  if (!b.consent) return back(t('enr.err.consent'), keep);
  if (tooMany(req.ip)) return back(t('enr.err.rate'), keep);
  hits.get(req.ip).push(Date.now());
  db.prepare('INSERT INTO enrollment_requests(name,email,phone,country,profession,courses,message,lang) VALUES(?,?,?,?,?,?,?,?)')
    .run(name, email, phone, country, clip(b.profession, 120), JSON.stringify(valid), clip(b.message, 1000), req.lang);
  const notify = getSetting('notify_email', '') || process.env.NOTIFY_EMAIL || '';
  if (notify && mail.enabled()) {
    const base = (process.env.BASE_URL || `${req.protocol}://${req.headers.host}`).replace(/\/$/, '');
    mail.send({ to: notify, subject: `Novo pedido de matrícula: ${name}`, text: `${name}\n${email} · ${phone} · ${country}\n\nAbrir: ${base}/admin/matriculas` });
  }
  res.redirect('/matricula/enviada');
});

r.get('/matricula/enviada', (req, res) => {
  const t = req.t;
  res.send(page(req, {
    title: t('enr.done.title'), auth: true,
    body: html`<div class="card stack"><h1>${t('enr.done.title')}</h1><p>${t('enr.done.msg')}</p><p><a class="btn" href="/login">${t('enr.done.login')}</a></p></div>`,
  }));
});

module.exports = r;
