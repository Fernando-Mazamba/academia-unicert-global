'use strict';
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { db, UPLOAD_DIR } = require('../lib/db');
const { requireLogin } = require('../lib/auth');
const { canAccessCourse, courseStatus, examGrade, maybeIssueCertificate, num, utcIso, startMs } = require('../lib/data');
const { html, raw, richText, embedFor, bar, cover, page, errorPage, fmtDateTime } = require('../lib/views');

const r = express.Router();
r.use(requireLogin);

const ALLOWED_EXT = /\.(pdf|docx?|xlsx?|pptx?|jpe?g|png|zip)$/i;
const MAX_UPLOAD = 20 * 1024 * 1024;
const GRACE_MS = 60 * 1000;
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, f, cb) => cb(null, 'sub-' + crypto.randomBytes(16).toString('hex') + path.extname(f.originalname).toLowerCase()),
  }),
  limits: { fileSize: MAX_UPLOAD, files: 1 },
  fileFilter: (req, f, cb) => { if (ALLOWED_EXT.test(f.originalname)) cb(null, true); else { req.badFile = true; cb(null, false); } },
});

const act = (req) => (req.user.role === 'admin' ? 'aluno' : 'cursos');
const isAdmin = (req) => req.user.role === 'admin';
const rm = (name) => { try { fs.unlinkSync(path.join(UPLOAD_DIR, path.basename(name))); } catch (e) { /* ok */ } };

function lessonsOf(courseId) {
  return db.prepare('SELECT l.* FROM lessons l LEFT JOIN modules m ON m.id=l.module_id WHERE l.course_id=? ORDER BY COALESCE(m.position,0), l.position, l.id').all(courseId);
}
const { KIND_ICON } = require('../lib/files');
const kico = (k) => raw(`<svg class="kind-ico k-${k}" viewBox="0 0 24 24" aria-hidden="true">${KIND_ICON[k] || KIND_ICON.file}</svg>`);
// agrupa as aulas por módulo (aulas sem módulo vêm primeiro). Mantém o índice global para a regra "em sequência".
function lessonGroups(courseId, lessons) {
  const mods = db.prepare('SELECT * FROM modules WHERE course_id=? ORDER BY position,id').all(courseId);
  if (!mods.length) return null;
  const groups = [{ mod: null, items: [] }, ...mods.map((m) => ({ mod: m, items: [] }))];
  const byId = new Map(mods.map((m, i) => [m.id, i + 1]));
  lessons.forEach((l, i) => groups[byId.get(l.module_id) || 0].items.push({ l, i }));
  return groups.filter((g) => g.items.length || g.mod);
}
function materialsView(t, mats) {
  const imgs = mats.filter((m) => m.kind === 'image');
  const vids = mats.filter((m) => m.kind === 'video');
  const auds = mats.filter((m) => m.kind === 'audio');
  const docs = mats.filter((m) => !['image', 'video', 'audio'].includes(m.kind));
  return html`
    ${vids.map((m) => html`<figure class="media"><div class="video"><video controls preload="metadata" controlsList="nodownload" src="/arquivo/${m.id}"></video></div><figcaption>${m.title}</figcaption></figure>`)}
    ${auds.map((m) => html`<figure class="media"><figcaption>${m.title}</figcaption><audio controls preload="none" src="/arquivo/${m.id}" style="width:100%"></audio></figure>`)}
    ${imgs.length ? html`<div class="gallery">${imgs.map((m) => html`<a href="/arquivo/${m.id}" target="_blank" rel="noopener" class="shot"><img src="/arquivo/${m.id}" alt="${m.title}" loading="lazy"><span>${m.title}</span></a>`)}</div>` : ''}
    ${docs.length ? html`<div class="stack">${docs.map((m) => html`<div class="card row matcard">
      <span class="mat-l">${kico(m.kind)}<span><strong>${m.title}</strong><br><span class="muted small">${m.original_name}</span></span></span>
      <span><a class="btn small" href="/arquivo/${m.id}" target="_blank" rel="noopener">${t('c.open')}</a> <a class="btn small" href="/arquivo/${m.id}?baixar=1">${t('c.download')}</a></span></div>`)}</div>` : ''}`;
}
function doneSet(userId) { return new Set(db.prepare('SELECT lesson_id FROM progress WHERE user_id=?').all(userId).map((x) => x.lesson_id)); }
function isLocked(req, course, lessons, idx, done) {
  if (!course.sequential || isAdmin(req)) return false;
  for (let i = 0; i < idx; i++) if (!done.has(lessons[i].id)) return true;
  return false;
}
function nextLessonFor(userId, courseId) {
  const lessons = lessonsOf(courseId);
  const done = doneSet(userId);
  const n = lessons.find((l) => !done.has(l.id));
  return (n || lessons[0] || {}).id || null;
}
const modBadge = (req, c) => html`<span class="badge ${c.modality === 'async' ? '' : 'live'}">${req.t('mod.' + (['live', 'hybrid'].includes(c.modality) ? c.modality : 'async'))}</span>`;
const langBadge = (c) => html`<span class="badge">${String(c.lang || 'pt').toUpperCase()}</span>`;
const localTime = (iso) => html`<time data-local datetime="${utcIso(iso)}">${utcIso(iso)}</time>`;

// ---------- Lista de cursos ----------
r.get('/', (req, res) => {
  const courses = isAdmin(req)
    ? db.prepare('SELECT * FROM courses ORDER BY id DESC').all()
    : db.prepare(`SELECT c.* FROM enrollments e JOIN courses c ON c.id=e.course_id
        WHERE e.user_id=? AND c.published=1 ORDER BY e.created_at DESC`).all(req.user.id);
  const t = req.t;
  const sts = courses.map((c) => ({ c, s: courseStatus(req.user.id, c.id) }));
  const doneSet0 = doneSet(req.user.id);
  const cont = sts.find((x) => x.s.pct > 0 && !x.s.completed) || sts.find((x) => !x.s.completed);
  const nextL = cont && lessonsOf(cont.c.id).find((l) => !doneSet0.has(l.id));
  const nDone = sts.filter((x) => x.s.completed).length;
  const avg = sts.length ? Math.round(sts.reduce((a, x) => a + x.s.pct, 0) / sts.length) : 0;
  const live = isAdmin(req) ? [] : db.prepare(`SELECT s.*, c.title ctitle FROM live_sessions s JOIN courses c ON c.id=s.course_id
      JOIN enrollments e ON e.course_id=s.course_id AND e.user_id=? WHERE c.published=1 AND datetime(s.starts_at, '+' || s.duration_min || ' minutes') >= datetime('now') ORDER BY s.starts_at LIMIT 5`).all(req.user.id);
  res.send(page(req, {
    title: t('my.title'), active: act(req),
    body: html`<section class="hero"><p class="eyebrow">${t('my.title')}</p><h1>${t('my.hello', { name: req.user.name })}</h1>
      <p>${courses.length ? t('my.continue') : t('brand.tagline')}</p>
      ${cont ? html`<a class="btn hero-cta" href="${nextL ? '/aluno/aula/' + nextL.id : '/aluno/curso/' + cont.c.id}">${t('my.resume')}: ${cont.c.title} →</a>` : ''}</section>
      ${courses.length ? html`<div class="kpis">
        <div class="kpi"><b>${courses.length}</b><span>${t('my.k.courses')}</span></div>
        <div class="kpi"><b>${avg}%</b><span>${t('my.k.avg')}</span></div>
        <div class="kpi"><b>${nDone}</b><span>${t('my.k.done')}</span></div></div>` : ''}
      ${live.length ? html`<h2 class="sec-title">${t('my.live')}</h2><div class="live-list">${live.map((x) => html`<div class="card live-item"><div><strong>${x.title}</strong><br><span class="muted small">${x.ctitle} · ${fmtDateTime(x.starts_at, req.lang)}</span></div>${/^https?:\/\//.test(x.url || '') ? html`<a class="btn primary small" href="${x.url}" target="_blank" rel="noopener noreferrer">${t('my.live.join')}</a>` : ''}</div>`)}</div>` : ''}
      ${courses.length ? html`<h2 class="sec-title">${t('my.courses')}</h2><div class="grid">${courses.map((c) => {
        const s = courseStatus(req.user.id, c.id);
        const cert = db.prepare('SELECT code, status FROM certificates WHERE user_id=? AND course_id=?').get(req.user.id, c.id);
        return html`<a class="ccard" href="/aluno/curso/${c.id}">${cover(c)}
          <span class="body"><span>${modBadge(req, c)} ${langBadge(c)}</span><h3>${c.title}</h3>
          ${bar(s.pct)}<span class="muted small">${t('my.pct', { pct: s.pct })} · ${t('c.lessonsof', { done: s.done, total: s.total })}</span>
          ${cert && cert.status === 'issued' ? html`<span class="badge ok">${t('cert.issued')}</span>` : cert && s.completed ? html`<span class="badge ok">${t('badge.cert')}</span>` : s.completed ? html`<span class="badge ok">${t('badge.done')}</span>` : ''}
          </span></a>`;
      })}</div>` : html`<div class="card"><p>${t('my.empty')}</p></div>`}`,
  }));
});

// ---------- Página do curso ----------
function checklistView(req, s) {
  const t = req.t;
  const line = (c) => {
    if (c.key === 'lessons') return t('req.lessons', { a: c.a, b: c.b });
    if (c.key === 'exercises') return t('req.exercises', { a: c.a, b: c.b });
    if (c.key === 'exam') return t('req.exam', { min: c.min, grade: c.grade !== null ? t('req.yourgrade', { g: c.grade }) : '' });
    return c.pending ? t('req.attendance.pending', { min: c.min }) : t('req.attendance', { min: c.min, pct: c.pct });
  };
  return html`<ul class="checklist">${s.checklist.map((c) => html`<li class="${c.ok ? 'ok' : ''}"><span class="tick" aria-hidden="true">${c.ok ? '✓' : ''}</span><span>${line(c)}</span></li>`)}</ul>`;
}

r.get('/curso/:id', (req, res) => {
  const t = req.t;
  const id = num(req.params.id);
  const c = id && canAccessCourse(req.user, id);
  if (!c) return errorPage(req, res, 404, t('c.notfound'));
  const lessons = lessonsOf(id);
  const done = doneSet(req.user.id);
  const mats = db.prepare('SELECT * FROM materials WHERE course_id=? AND lesson_id IS NULL ORDER BY id').all(id);
  const s = courseStatus(req.user.id, id);
  const cert = db.prepare('SELECT * FROM certificates WHERE user_id=? AND course_id=?').get(req.user.id, id);
  const nxt = nextLessonFor(req.user.id, id);
  const sessions = s.att.sessions;
  const nowMs = Date.now();
  const upcoming = sessions.filter((x) => startMs(x.starts_at) + x.duration_min * 60000 > nowMs);
  const past = sessions.filter((x) => startMs(x.starts_at) + x.duration_min * 60000 <= nowMs).reverse();
  const q = s.quiz;
  const examAttempts = q ? db.prepare("SELECT COUNT(*) n FROM attempts WHERE user_id=? AND quiz_id=?").get(req.user.id, q.id).n : 0;
  res.send(page(req, {
    title: c.title, active: act(req),
    body: html`<p><a href="/aluno">${t('c.back')}</a></p>
    <div class="cols">
      <div class="main stack">
        ${cover(c, 'lg')}
        <div><p>${modBadge(req, c)} ${langBadge(c)} <span class="muted small">${t('mod.' + (['live', 'hybrid'].includes(c.modality) ? c.modality : 'async') + '.d')}</span></p>
        <h1>${c.title}</h1><p class="muted">${c.instructor}${c.level ? ' · ' + c.level : ''}${c.workload ? ' · ' + c.workload : ''}</p>
        <div class="prose">${richText(c.description)}</div>
        ${c.learn.trim() ? html`<h2 style="margin-top:20px">${t('c.learn')}</h2><ul>${c.learn.split('\n').filter((x) => x.trim()).map((x) => html`<li>${x.trim()}</li>`)}</ul>` : ''}</div>
        <section><h2>${t('c.lessons')}</h2>
          ${(() => {
            const row = (l, i) => {
              const lock = isLocked(req, c, lessons, i, done);
              return html`<li><a href="/aluno/aula/${l.id}" ${lock ? raw('aria-disabled="true" title="' + t('c.locked').replace(/"/g, '') + '"') : ''}>
              <span class="dot ${done.has(l.id) ? 'done' : ''}">${done.has(l.id) ? '✓' : lock ? '🔒' : i + 1}</span>
              <span class="t">${l.title}</span><span class="d">${l.duration}</span></a></li>`;
            };
            const groups = lessonGroups(id, lessons);
            if (!groups) return html`<ul class="lessons">${lessons.map((l, i) => row(l, i))}</ul>`;
            return html`<div class="mods">${groups.map((g) => {
              const nd = g.items.filter((x) => done.has(x.l.id)).length;
              return html`<div class="mod">${g.mod ? html`<div class="mod-head"><span class="mod-num">${groups.filter((q) => q.mod).findIndex((q) => q.mod.id === g.mod.id) + 1}</span><div class="mod-t"><h3>${g.mod.title}</h3>${g.mod.description ? html`<p class="muted small">${g.mod.description}</p>` : ''}</div><span class="badge ${nd === g.items.length && nd ? 'ok' : ''}">${nd}/${g.items.length}</span></div>` : ''}
                <ul class="lessons">${g.items.map((x) => row(x.l, x.i))}</ul></div>`;
            })}</div>`;
          })()}
          ${lessons.length ? '' : html`<p class="muted">${t('c.nolessons')}</p>`}
        </section>
        ${sessions.length ? html`<section id="ao-vivo"><h2>${t('live.title')}</h2><p class="muted small">${t('live.tzhint')}</p><div class="stack">
          ${upcoming.map((x) => html`<div class="card row"><span><strong>${x.title}</strong><br><span class="muted small">${localTime(x.starts_at)} · ${t('live.min', { n: x.duration_min })}</span>${x.notes ? html`<br><span class="small">${x.notes}</span>` : ''}</span>
            <span>${x.url ? html`<a class="btn primary small" href="${x.url}" target="_blank" rel="noopener noreferrer">${t('live.join')}</a>` : html`<span class="muted small">${t('live.nolink')}</span>`}</span></div>`)}
          ${past.map((x) => html`<div class="card row"><span><strong>${x.title}</strong> ${s.att.att.has(x.id) ? html`<span class="badge ok">${t('live.attended')}</span>` : ''}<br><span class="muted small">${localTime(x.starts_at)} · ${t('live.min', { n: x.duration_min })}</span></span>
            <span>${x.recording_url ? html`<a class="btn small" href="${x.recording_url}" target="_blank" rel="noopener noreferrer">${t('live.rec')}</a>` : ''}</span></div>`)}
        </div></section>` : ''}
        ${s.states.length ? html`<section id="exercicios"><h2>${t('ex.title')}</h2><div class="stack">
          ${s.states.map((st) => html`<a class="card row" href="/aluno/exercicio/${st.a.id}" style="text-decoration:none;color:inherit"><span><strong>${st.a.title}</strong><br>
            <span class="muted small">${st.a.required ? t('ex.required') : t('ex.optional')}${st.a.due_at ? ' · ' + t('ex.due', { date: fmtDateTime(st.a.due_at, req.lang) }) : ''}</span></span>
            <span class="badge ${st.status === 'approved' ? 'ok' : st.status === 'returned' ? 'warn' : ''}">${t('ex.s.' + st.status)}${st.status === 'approved' ? ' · ' + st.approved.score + '%' : ''}</span></a>`)}
        </div></section>` : ''}
        ${mats.length ? html`<section><h2>${t('c.materials')}</h2>${materialsView(t, mats)}</section>` : ''}
      </div>
      <aside class="side stack">
        <div class="card stack">
          <strong>${t('c.progress')}</strong>${bar(s.pct)}<span class="muted small">${t('my.pct', { pct: s.pct })} · ${t('c.lessonsof', { done: s.done, total: s.total })}</span>
          ${nxt ? html`<a class="btn primary" href="/aluno/aula/${nxt}">${s.done ? t('c.continue') : t('c.start')}</a>` : ''}
        </div>
        ${s.checklist.length ? html`<div class="card stack"><strong>${t('req.title')}</strong>${checklistView(req, s)}
          <a href="/aluno/curso/${id}/notas">${t('grades.link')}</a></div>` : ''}
        ${s.hasQuiz ? html`<div class="card stack"><strong>${q.title}</strong>
          <span class="muted small">${t('q.card.min', { pct: q.pass_score })} · ${q.max_attempts ? t('q.card.attempts', { used: examAttempts, max: q.max_attempts }) : t('q.card.free', { used: examAttempts })}</span>
          ${s.exam.grade !== null ? html`<span class="small">${t('q.card.grade', { g: s.exam.grade })} ${s.passed ? html`<span class="badge ok">${t('q.passed')}</span>` : ''}</span>` : ''}
          ${s.done < s.total && !isAdmin(req) ? html`<span class="muted small">${t('q.unlock')}</span>`
            : html`<a class="btn dark" href="/aluno/prova/${id}">${t('q.open')}</a>`}
        </div>` : ''}
        <div class="card stack"><strong>${t('f.title')}</strong>
          <a class="btn" href="/forum/curso/${id}">${t('c.open')}</a></div>
        ${cert && (s.completed || cert.status === 'issued') ? html`<div class="card stack"><strong>${cert.status === 'issued' ? t('cert.issued') : t('done.title')}</strong><span class="small">${cert.status === 'issued' ? t('cert.issued.msg') : t('done.msg')}</span>${cert.final_grade !== null && cert.final_grade !== undefined ? html`<span class="muted small">${t('cert.grade', { g: cert.final_grade })}</span>` : ''}
          ${cert.status === 'issued' ? html`<span class="small">${t('done.code')}: <code>${cert.code}</code></span><a class="small" href="/verificar/${cert.code}" target="_blank" rel="noopener">${t('login.verify')}</a><a class="btn primary small" href="/certificado/${cert.id}/pdf?baixar=1">${t('cert.pdf')}</a>` : ''}</div>` : ''}
      </aside>
    </div>`,
  }));
});

// ---------- Notas (como o "boletim" do Moodle/Canvas) ----------
r.get('/curso/:id/notas', (req, res) => {
  const t = req.t;
  const id = num(req.params.id);
  const c = id && canAccessCourse(req.user, id);
  if (!c) return errorPage(req, res, 404, t('c.notfound'));
  const s = courseStatus(req.user.id, id);
  const attempts = s.quiz ? db.prepare("SELECT * FROM attempts WHERE user_id=? AND quiz_id=? AND status='finished' ORDER BY id").all(req.user.id, s.quiz.id) : [];
  const we = Math.min(100, Math.max(0, c.weight_exam));
  const formula = s.hasQuiz && s.required.length ? t('g.f.both', { we, wa: 100 - we }) : s.hasQuiz ? t('g.f.exam') : t('g.f.ex');
  res.send(page(req, {
    title: t('g.title'), active: act(req),
    body: html`<p><a href="/aluno/curso/${id}">← ${c.title}</a></p><h1>${t('g.title')}</h1>
      <div class="card stack"><strong>${t('req.title')}</strong>${checklistView(req, s)}</div>
      <div class="card stack" style="margin-top:16px"><div class="row"><strong>${t('g.overall')}</strong><span style="font-size:1.6rem;font-weight:700">${s.overall !== null ? s.overall + '%' : '—'}</span></div>
        <span class="muted small">${formula}</span></div>
      ${s.hasQuiz ? html`<h2 style="margin-top:24px">${t('g.exam')}</h2>
        ${attempts.length ? html`<div class="table-wrap"><table class="grid"><thead><tr><th>#</th><th>${t('g.grade')}</th><th></th></tr></thead><tbody>
          ${attempts.map((a, i) => html`<tr><td>${t('g.attempt', { n: i + 1 })} · ${fmtDateTime(a.finished_at || a.created_at, req.lang)}</td><td>${a.score}%</td><td><a href="/aluno/resultado/${a.id}">${t('c.open')}</a></td></tr>`)}
        </tbody></table></div><p class="muted small">${t('q.m.' + (s.quiz.grading_method || 'highest'))}</p>` : html`<p class="muted">${t('g.noattempts')}</p>`}` : ''}
      ${s.states.length ? html`<h2 style="margin-top:24px">${t('g.exercises')}</h2><div class="table-wrap"><table class="grid"><thead><tr><th>${t('g.assignment')}</th><th>${t('g.status')}</th><th>${t('g.grade')}</th></tr></thead><tbody>
        ${s.states.map((st) => html`<tr><td><a href="/aluno/exercicio/${st.a.id}">${st.a.title}</a> <span class="muted small">(${st.a.required ? t('ex.required') : t('ex.optional')})</span></td><td>${t('ex.s.' + st.status)}</td><td>${st.approved ? st.approved.score + '%' : t('g.pending')}</td></tr>`)}
      </tbody></table></div>` : ''}
      ${s.att.sessions.length ? html`<h2 style="margin-top:24px">${t('g.attendance')}</h2><p>${t('g.of', { a: s.att.attended, b: s.att.past.length })} (${s.att.pct}%)</p>` : ''}`,
  }));
});

// ---------- Aula ----------
r.get('/aula/:id', (req, res) => {
  const t = req.t;
  const lid = num(req.params.id);
  const l = lid && db.prepare('SELECT * FROM lessons WHERE id=?').get(lid);
  const c = l && canAccessCourse(req.user, l.course_id);
  if (!c) return errorPage(req, res, 404, t('l.notfound'));
  const lessons = lessonsOf(c.id);
  const idx = lessons.findIndex((x) => x.id === l.id);
  const done = doneSet(req.user.id);
  if (isLocked(req, c, lessons, idx, done)) return res.redirect(`/aluno/curso/${c.id}?err=` + encodeURIComponent(t('l.locked')));
  const prev = lessons[idx - 1], next = lessons[idx + 1];
  const mats = db.prepare('SELECT * FROM materials WHERE lesson_id=? ORDER BY id').all(l.id);
  const emb = embedFor(l.video_url);
  const s = courseStatus(req.user.id, c.id);
  const isDone = done.has(l.id);
  res.send(page(req, {
    title: l.title, active: act(req),
    body: html`<p><a href="/aluno/curso/${c.id}">← ${c.title}</a></p>
    <div class="cols">
      <div class="main stack">
        ${emb && emb.kind === 'iframe' ? html`<div class="video"><iframe src="${emb.src}" title="${l.title}" allow="accelerometer; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>` : ''}
        ${emb && emb.kind === 'video' ? html`<div class="video"><video controls controlsList="nodownload" src="${emb.src}"></video></div>` : ''}
        ${emb && emb.kind === 'link' ? html`<div class="card"><a class="btn" href="${emb.src}" target="_blank" rel="noopener noreferrer">${t('l.openvideo')}</a></div>` : ''}
        <div class="lesson-head"><div><span class="badge">${t('l.of', { n: idx + 1, total: lessons.length })}${l.duration ? ' · ' + l.duration : ''}</span><h1>${l.title}</h1></div>
          <form method="post" action="/aluno/aula/${l.id}/concluir">
            ${isDone ? html`<input type="hidden" name="desfazer" value="1"><button class="btn" type="submit">${t('l.undo')}</button>`
              : html`<button class="btn primary" type="submit">${next ? t('l.marknext') : t('l.mark')}</button>`}
          </form></div>
        ${l.body ? html`<div class="card prose">${richText(l.body)}</div>` : ''}
        ${mats.length ? html`<section><h2>${t('l.materials')}</h2>${materialsView(t, mats)}</section>` : ''}
        <div class="row lesson-nav">${prev ? html`<a class="btn" href="/aluno/aula/${prev.id}">${t('l.prev')}</a>` : html`<span></span>`}
          ${next ? html`<a class="btn" href="/aluno/aula/${next.id}">${t('l.next')}</a>` : ''}</div>
        <p><a href="/forum/curso/${c.id}">${t('l.forum')}</a></p>
      </div>
      <aside class="side card">
        <strong>${t('l.list')}</strong>${bar(s.pct)}<span class="muted small">${t('my.pct', { pct: s.pct })}</span>
        ${(() => {
          const rowS = (x, i) => html`<li><a class="${x.id === l.id ? 'cur' : ''}" href="/aluno/aula/${x.id}"><span class="dot ${done.has(x.id) ? 'done' : ''}">${done.has(x.id) ? '✓' : i + 1}</span><span class="t">${x.title}</span></a></li>`;
          const gs = lessonGroups(c.id, lessons);
          if (!gs) return html`<ul class="lessons" style="margin-top:12px">${lessons.map((x, i) => rowS(x, i))}</ul>`;
          return html`${gs.map((g) => html`${g.mod ? html`<p class="side-mod">${g.mod.title}</p>` : ''}<ul class="lessons" style="margin-bottom:10px">${g.items.map((x) => rowS(x.l, x.i))}</ul>`)}`;
        })()}
      </aside>
    </div>`,
  }));
});

r.post('/aula/:id/concluir', (req, res) => {
  const t = req.t;
  const lid = num(req.params.id);
  const l = lid && db.prepare('SELECT * FROM lessons WHERE id=?').get(lid);
  const c = l && canAccessCourse(req.user, l.course_id);
  if (!c) return errorPage(req, res, 404, t('l.notfound'));
  const lessons = lessonsOf(c.id);
  const idx = lessons.findIndex((x) => x.id === l.id);
  if (isLocked(req, c, lessons, idx, doneSet(req.user.id))) return res.redirect(`/aluno/curso/${c.id}?err=` + encodeURIComponent(t('l.locked')));
  if ((req.body || {}).desfazer) {
    db.prepare('DELETE FROM progress WHERE user_id=? AND lesson_id=?').run(req.user.id, l.id);
    return res.redirect('/aluno/aula/' + l.id);
  }
  db.prepare('INSERT OR IGNORE INTO progress(user_id,lesson_id) VALUES(?,?)').run(req.user.id, l.id);
  const cert = maybeIssueCertificate(req.user.id, c.id);
  const next = lessons[idx + 1];
  if (next) return res.redirect('/aluno/aula/' + next.id);
  res.redirect(`/aluno/curso/${c.id}?ok=` + encodeURIComponent(cert ? t('l.donecourse') : t('l.donelessons')));
});

// ---------- Exercícios práticos ----------
function loadAssignment(req) {
  const a = db.prepare('SELECT * FROM assignments WHERE id=?').get(num(req.params.id) || 0);
  const c = a && canAccessCourse(req.user, a.course_id);
  return c ? { a, c } : {};
}

r.get('/exercicio/:id', (req, res) => {
  const t = req.t;
  const { a, c } = loadAssignment(req);
  if (!a) return errorPage(req, res, 404, t('ex.notfound'));
  const subs = db.prepare('SELECT * FROM submissions WHERE assignment_id=? AND user_id=? ORDER BY attempt_no DESC').all(a.id, req.user.id);
  const last = subs[0];
  const status = last ? last.status : 'none';
  const canSubmit = status === 'none' || status === 'returned';
  res.send(page(req, {
    title: a.title, active: act(req),
    body: html`<p><a href="/aluno/curso/${c.id}#exercicios">← ${c.title}</a></p>
      <h1>${a.title}</h1>
      <p><span class="badge">${a.required ? t('ex.required') : t('ex.optional')}</span> <span class="badge ${status === 'approved' ? 'ok' : status === 'returned' ? 'warn' : ''}">${t('ex.s.' + status)}</span>
        <span class="muted small">${a.due_at ? t('ex.due', { date: fmtDateTime(a.due_at, req.lang) }) + ' · ' : ''}${t('ex.min', { n: a.pass_score })}</span></p>
      <div class="card"><h2>${t('ex.instr')}</h2><div class="prose">${richText(a.instructions)}</div></div>
      ${canSubmit ? html`<div class="card" style="margin-top:16px"><form method="post" action="/aluno/exercicio/${a.id}" enctype="multipart/form-data">
        <div class="field"><label for="body">${t('ex.yourtext')}</label><textarea id="body" name="body" rows="8" maxlength="20000"></textarea></div>
        <div class="field"><label for="file">${t('ex.file')}</label><input id="file" name="file" type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.zip"><span class="muted small">${t('ex.filehelp')}</span></div>
        <button class="btn primary" type="submit">${last ? t('ex.resubmit') : t('ex.submit')}</button></form></div>`
        : html`<div class="notice ${status === 'approved' ? 'ok' : ''}">${status === 'approved' ? t('ex.final') : t('ex.locked')}</div>`}
      ${subs.length ? html`<h2 style="margin-top:24px">${t('ex.history')}</h2><div class="stack">${subs.map((s) => html`<div class="card stack">
        <div class="row"><strong>${t('ex.attempt', { n: s.attempt_no })}</strong><span class="muted small">${fmtDateTime(s.submitted_at, req.lang)}${s.late ? ' · ' + t('ex.late') : ''}</span></div>
        <span class="badge ${s.status === 'approved' ? 'ok' : s.status === 'returned' ? 'warn' : ''}">${t('ex.s.' + s.status)}${s.score !== null ? ' · ' + t('ex.score', { score: s.score }) : ''}</span>
        ${s.body ? html`<div class="prose small">${richText(s.body)}</div>` : ''}
        ${s.stored_name ? html`<a href="/entrega/${s.id}/arquivo">${t('ex.download')}: ${s.original_name}</a>` : ''}
        ${s.feedback ? html`<div class="notice"><strong>${t('ex.feedback')}</strong><br>${s.feedback}</div>` : ''}
      </div>`)}</div>` : ''}`,
  }));
});

r.post('/exercicio/:id', (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    if (err) { req.badFile = true; }
    next();
  });
}, (req, res) => {
  const t = req.t;
  const { a, c } = loadAssignment(req);
  const dropFile = () => { if (req.file) rm(req.file.filename); };
  if (!a) { dropFile(); return errorPage(req, res, 404, t('ex.notfound')); }
  const back = (m, kind = 'err') => res.redirect(`/aluno/exercicio/${a.id}?${kind}=` + encodeURIComponent(m));
  const subs = db.prepare('SELECT * FROM submissions WHERE assignment_id=? AND user_id=? ORDER BY attempt_no DESC').all(a.id, req.user.id);
  if (subs[0] && subs[0].status !== 'returned') { dropFile(); return back(subs[0].status === 'approved' ? t('ex.final') : t('ex.locked')); }
  if (req.badFile) { dropFile(); return back(t('ex.badfile')); }
  const body = String((req.body || {}).body || '').trim().slice(0, 20000);
  if (!body && !req.file) return back(t('ex.empty'));
  const late = a.due_at && Date.now() > startMs(a.due_at) ? 1 : 0;
  db.prepare(`INSERT INTO submissions(assignment_id,user_id,attempt_no,body,stored_name,original_name,size,late)
    VALUES(?,?,?,?,?,?,?,?)`).run(a.id, req.user.id, (subs[0] ? subs[0].attempt_no : 0) + 1, body,
    req.file ? req.file.filename : '', req.file ? req.file.originalname.slice(0, 200) : '', req.file ? req.file.size : 0, late);
  back(t('ex.sent'), 'ok');
});

// ---------- Prova ----------
function loadQuiz(req, courseId) {
  const c = canAccessCourse(req.user, courseId);
  if (!c) return {};
  const quiz = db.prepare('SELECT * FROM quizzes WHERE course_id=?').get(courseId);
  const questions = quiz ? db.prepare('SELECT * FROM questions WHERE quiz_id=? ORDER BY position,id').all(quiz.id).map((q) => ({ ...q, options: JSON.parse(q.options) })) : [];
  return { c, quiz, questions };
}
const deadlineOf = (quiz, att) => (quiz.time_limit > 0 ? startMs(att.created_at) + quiz.time_limit * 60000 : 0);

function gradeAttempt(quiz, questions, answers) {
  let right = 0;
  for (const q of questions) if (answers[q.id] === q.correct) right++;
  const score = questions.length ? Math.round((right / questions.length) * 100) : 0;
  return { score, passed: score >= quiz.pass_score ? 1 : 0 };
}
function finalizeExpired(quiz, att) {
  db.prepare("UPDATE attempts SET status='finished', score=0, passed=0, answers='{}', finished_at=CURRENT_TIMESTAMP WHERE id=?").run(att.id);
}
// Fecha tentativas abertas cujo tempo já acabou (com tolerância).
function closeExpired(quiz, userId) {
  const open = db.prepare("SELECT * FROM attempts WHERE user_id=? AND quiz_id=? AND status='in_progress'").all(userId, quiz.id);
  for (const att of open) { const d = deadlineOf(quiz, att); if (d && Date.now() > d + GRACE_MS) finalizeExpired(quiz, att); }
}

r.get('/prova/:courseId', (req, res) => {
  const t = req.t;
  const { c, quiz, questions } = loadQuiz(req, num(req.params.courseId));
  if (!c || !quiz || !questions.length) return errorPage(req, res, 404, t('q.notavail'));
  const s = courseStatus(req.user.id, c.id);
  if (!isAdmin(req) && s.done < s.total) return res.redirect(`/aluno/curso/${c.id}?err=` + encodeURIComponent(t('q.needlessons')));
  closeExpired(quiz, req.user.id);
  const open = db.prepare("SELECT * FROM attempts WHERE user_id=? AND quiz_id=? AND status='in_progress' ORDER BY id DESC").get(req.user.id, quiz.id);
  const fin = db.prepare("SELECT * FROM attempts WHERE user_id=? AND quiz_id=? AND status='finished' ORDER BY id DESC").all(req.user.id, quiz.id);
  const used = fin.length + (open ? 1 : 0);
  const noMore = quiz.max_attempts && used >= quiz.max_attempts && !open && !isAdmin(req);
  let waitUntil = 0;
  if (quiz.wait_hours > 0 && fin[0] && !isAdmin(req)) waitUntil = startMs(fin[0].finished_at || fin[0].created_at) + quiz.wait_hours * 3600000;
  const waiting = waitUntil > Date.now() && !open;
  res.send(page(req, {
    title: quiz.title, active: act(req),
    body: html`<p><a href="/aluno/curso/${c.id}">← ${c.title}</a></p>
      <h1>${quiz.title}</h1>
      <div class="card stack">
        <p>${t('q.info', { n: questions.length, pct: quiz.pass_score })}</p>
        <ul>
          <li>${quiz.max_attempts ? t('q.card.attempts', { used, max: quiz.max_attempts }) : t('q.card.free', { used })}</li>
          <li>${t('q.m.' + (quiz.grading_method || 'highest'))}</li>
          ${quiz.time_limit > 0 ? html`<li>${t('q.timelimit', { n: quiz.time_limit })}</li>` : ''}
          ${quiz.wait_hours > 0 ? html`<li>${t('q.wait', { n: quiz.wait_hours })}</li>` : ''}
        </ul>
        ${s.exam.grade !== null ? html`<p>${t('q.card.grade', { g: s.exam.grade })} ${s.passed ? html`<span class="badge ok">${t('q.passed')}</span>` : ''}</p>` : ''}
        ${open ? html`<a class="btn primary" href="/aluno/prova/tentativa/${open.id}">${t('q.resume')}</a>`
          : noMore ? html`<div class="notice err">${t('q.noattempts')}</div>`
          : waiting ? html`<div class="notice">${t('q.waitnow', { date: fmtDateTime(new Date(waitUntil).toISOString(), req.lang) })}</div>`
          : html`<form method="post" action="/aluno/prova/${c.id}/iniciar"><button class="btn primary" type="submit">${t('q.start')}</button></form>`}
      </div>
      ${fin.length ? html`<h2 style="margin-top:24px">${t('g.exam')}</h2><div class="table-wrap"><table class="grid"><tbody>
        ${fin.map((a) => html`<tr><td>${fmtDateTime(a.finished_at || a.created_at, req.lang)}</td><td>${a.score}%</td><td><a href="/aluno/resultado/${a.id}">${t('c.open')}</a></td></tr>`)}</tbody></table></div>` : ''}`,
  }));
});

r.post('/prova/:courseId/iniciar', (req, res) => {
  const t = req.t;
  const { c, quiz, questions } = loadQuiz(req, num(req.params.courseId));
  if (!c || !quiz || !questions.length) return errorPage(req, res, 404, t('q.notavail'));
  const s = courseStatus(req.user.id, c.id);
  if (!isAdmin(req) && s.done < s.total) return res.redirect(`/aluno/curso/${c.id}?err=` + encodeURIComponent(t('q.needlessons')));
  closeExpired(quiz, req.user.id);
  const open = db.prepare("SELECT id FROM attempts WHERE user_id=? AND quiz_id=? AND status='in_progress'").get(req.user.id, quiz.id);
  if (open) return res.redirect('/aluno/prova/tentativa/' + open.id);
  const fin = db.prepare("SELECT * FROM attempts WHERE user_id=? AND quiz_id=? AND status='finished' ORDER BY id DESC").all(req.user.id, quiz.id);
  const back = (m) => res.redirect(`/aluno/prova/${c.id}?err=` + encodeURIComponent(m));
  if (!isAdmin(req)) {
    if (quiz.max_attempts && fin.length >= quiz.max_attempts) return back(t('q.noattempts'));
    if (quiz.wait_hours > 0 && fin[0] && startMs(fin[0].finished_at || fin[0].created_at) + quiz.wait_hours * 3600000 > Date.now()) return back(t('q.wait', { n: quiz.wait_hours }));
  }
  const shuffle = (arr) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const order = quiz.shuffle ? shuffle(questions.map((q) => q.id)) : questions.map((q) => q.id);
  const opts = {};
  for (const q of questions) opts[q.id] = quiz.shuffle ? shuffle(q.options.map((_, i) => i)) : q.options.map((_, i) => i);
  const info = db.prepare("INSERT INTO attempts(user_id,quiz_id,score,passed,answers,status,layout) VALUES(?,?,0,0,'{}','in_progress',?)")
    .run(req.user.id, quiz.id, JSON.stringify({ order, opts }));
  res.redirect('/aluno/prova/tentativa/' + info.lastInsertRowid);
});

function loadAttempt(req) {
  const att = db.prepare('SELECT * FROM attempts WHERE id=?').get(num(req.params.id) || 0);
  if (!att || att.user_id !== req.user.id) return {};
  const quiz = db.prepare('SELECT * FROM quizzes WHERE id=?').get(att.quiz_id);
  const c = quiz && canAccessCourse(req.user, quiz.course_id);
  if (!c) return {};
  const questions = db.prepare('SELECT * FROM questions WHERE quiz_id=? ORDER BY position,id').all(quiz.id).map((q) => ({ ...q, options: JSON.parse(q.options) }));
  return { att, quiz, c, questions };
}

r.get('/prova/tentativa/:id', (req, res) => {
  const t = req.t;
  const { att, quiz, c, questions } = loadAttempt(req);
  if (!att) return errorPage(req, res, 404, t('q.notavail'));
  if (att.status !== 'in_progress') return res.redirect('/aluno/resultado/' + att.id);
  const d = deadlineOf(quiz, att);
  if (d && Date.now() > d + GRACE_MS) { finalizeExpired(quiz, att); return res.redirect('/aluno/resultado/' + att.id); }
  let layout;
  try { layout = JSON.parse(att.layout); } catch (e) { layout = null; }
  const byId = new Map(questions.map((q) => [q.id, q]));
  const order = (layout && layout.order || questions.map((q) => q.id)).filter((qid) => byId.has(qid));
  res.send(page(req, {
    title: quiz.title, active: act(req),
    body: html`<h1>${quiz.title}</h1>
      <p class="muted">${t('q.instr')}</p>
      ${d ? html`<div class="timer" data-deadline="${d}" data-form="examform" role="timer"><span>${t('q.remaining')}: </span><span data-clock>--:--</span></div>` : ''}
      <form id="examform" method="post" action="/aluno/prova/tentativa/${att.id}">
        ${order.map((qid, i) => { const q = byId.get(qid); const ord = (layout && layout.opts && layout.opts[qid]) || q.options.map((_, k) => k);
          return html`<fieldset class="q"><legend>${t('q.q', { n: i + 1 })}</legend>
          <p><strong>${q.text}</strong></p>
          ${ord.map((k) => html`<label class="opt"><input type="radio" name="q${q.id}" value="${k}"> <span>${q.options[k]}</span></label>`)}
        </fieldset>`; })}
        <button class="btn primary" type="submit">${t('q.submit')}</button>
      </form>`,
  }));
});

r.post('/prova/tentativa/:id', (req, res) => {
  const t = req.t;
  const { att, quiz, c, questions } = loadAttempt(req);
  if (!att) return errorPage(req, res, 404, t('q.notavail'));
  if (att.status !== 'in_progress') return res.redirect('/aluno/resultado/' + att.id);
  const d = deadlineOf(quiz, att);
  if (d && Date.now() > d + GRACE_MS) { finalizeExpired(quiz, att); return res.redirect('/aluno/resultado/' + att.id); }
  const answers = {};
  for (const q of questions) {
    const v = Number((req.body || {})['q' + q.id]);
    answers[q.id] = (req.body || {})['q' + q.id] !== undefined && Number.isInteger(v) && v >= 0 && v < q.options.length ? v : -1;
  }
  const g = gradeAttempt(quiz, questions, answers);
  db.prepare("UPDATE attempts SET status='finished', score=?, passed=?, answers=?, finished_at=CURRENT_TIMESTAMP WHERE id=?").run(g.score, g.passed, JSON.stringify(answers), att.id);
  maybeIssueCertificate(req.user.id, c.id);
  res.redirect('/aluno/resultado/' + att.id);
});

r.get('/resultado/:id', (req, res) => {
  const t = req.t;
  const a = db.prepare('SELECT * FROM attempts WHERE id=?').get(num(req.params.id) || 0);
  if (!a || (a.user_id !== req.user.id && !isAdmin(req))) return errorPage(req, res, 404, t('q.notavail'));
  if (a.status !== 'finished') return res.redirect('/aluno/prova/tentativa/' + a.id);
  const quiz = db.prepare('SELECT * FROM quizzes WHERE id=?').get(a.quiz_id);
  const c = db.prepare('SELECT * FROM courses WHERE id=?').get(quiz.course_id);
  const questions = db.prepare('SELECT * FROM questions WHERE quiz_id=? ORDER BY position,id').all(quiz.id).map((q) => ({ ...q, options: JSON.parse(q.options) }));
  const answers = JSON.parse(a.answers || '{}');
  const expired = a.score === 0 && Object.keys(answers).length === 0;
  const ex = examGrade(a.user_id, quiz);
  const cert = db.prepare('SELECT code FROM certificates WHERE user_id=? AND course_id=?').get(a.user_id, c.id);
  const showKey = !!a.passed && !expired;
  res.send(page(req, {
    title: t('q.res.review'), active: act(req),
    body: html`<p><a href="/aluno/curso/${c.id}">← ${c.title}</a></p>
      <div class="card stack"><h1>${expired ? t('q.res.expired') : a.passed ? t('q.res.pass') : t('q.res.fail')}</h1>
        <p>${t('q.res.score', { score: a.score, pct: quiz.pass_score, date: fmtDateTime(a.finished_at || a.created_at, req.lang) })}</p>
        <p class="muted small">${t('q.card.grade', { g: ex.grade === null ? '—' : ex.grade })} · ${t('q.m.' + (quiz.grading_method || 'highest'))}</p>
        <div class="row" style="justify-content:flex-start">
          ${!ex.passed ? html`<a class="btn primary" href="/aluno/prova/${c.id}">${t('q.res.retry')}</a>` : ''}
          <a class="btn" href="/aluno/curso/${c.id}">${t('q.res.back')}</a></div>
      </div>
      ${expired ? '' : html`<h2 style="margin-top:28px">${t('q.res.review')}</h2>
      ${showKey ? '' : html`<p class="muted small">${t('q.res.hidekey')}</p>`}
      ${questions.map((q, i) => html`<fieldset class="q"><legend>${t('q.q', { n: i + 1 })} · ${answers[q.id] === q.correct ? t('q.right') : t('q.wrong')}</legend>
        <p><strong>${q.text}</strong></p>
        ${q.options.map((o, k) => html`<div class="opt ${showKey && k === q.correct ? 'right' : ''} ${k === answers[q.id] && k !== q.correct ? 'wrong' : ''} ${k === answers[q.id] && k === q.correct ? 'right' : ''}">
          <span>${k === answers[q.id] ? '●' : '○'}</span><span>${o}${k === answers[q.id] ? t('q.yours') : ''}${showKey && k === q.correct && k !== answers[q.id] ? t('q.correct') : ''}</span></div>`)}
      </fieldset>`)}`}`,
  }));
});

module.exports = r;
