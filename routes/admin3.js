'use strict';
const path = require('path');
const fs = require('fs');
const { db, UPLOAD_DIR } = require('../lib/db');
const { num, utcIso, courseStatus, maybeIssueCertificate } = require('../lib/data');
const { html, page, errorPage, fmtDateTime, richText } = require('../lib/views');

// Aulas ao vivo, presença, exercícios práticos, entregas e boletim (notas).
module.exports = function (r, { bad, okTo, str }) {
  const courseOr404 = (req, res) => {
    const c = db.prepare('SELECT * FROM courses WHERE id=?').get(num(req.params.id) || 0);
    if (!c) errorPage(req, res, 404, 'Curso não encontrado.');
    return c;
  };
  const rmFile = (name) => { if (name) { try { fs.unlinkSync(path.join(UPLOAD_DIR, path.basename(name))); } catch (e) { /* ok */ } } };
  const toSqlUtc = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
  // "2026-03-10T19:00" (hora local do navegador) + deslocamento em minutos => UTC "YYYY-MM-DD HH:MM:SS"
  function localToUtc(v, offset) {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(v || ''));
    if (!m) return null;
    const off = Number.isFinite(Number(offset)) ? Number(offset) : 0;
    const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) + off * 60000;
    return Number.isFinite(ms) ? toSqlUtc(ms) : null;
  }
  const urlOk = (u) => { if (!u) return true; try { return /^https?:$/.test(new URL(u).protocol); } catch (e) { return false; } };
  const tzField = html`<input type="hidden" name="tzoffset" value="0" data-tz>`;

  // ================= AULAS AO VIVO =================
  r.get('/cursos/:id/aovivo', (req, res) => {
    const c = courseOr404(req, res); if (!c) return;
    const list = db.prepare('SELECT s.*, (SELECT COUNT(*) FROM attendance a WHERE a.session_id=s.id) np FROM live_sessions s WHERE s.course_id=? ORDER BY s.starts_at').all(c.id);
    res.send(page(req, {
      title: 'Aulas ao vivo', active: 'cursos',
      body: html`<p><a href="/admin/cursos/${c.id}">← ${c.title}</a></p><h1>Aulas ao vivo</h1>
      <p class="muted">Os horários que você digita valem para o fuso do seu navegador; cada aluno vê no fuso dele. O link (Zoom, Google Meet, Teams…) só aparece para alunos matriculados.</p>
      <div class="cols"><div class="main stack">
        ${list.length ? html`<div class="table-wrap"><table><thead><tr><th>Aula</th><th>Quando</th><th>Presenças</th><th></th></tr></thead><tbody>
          ${list.map((s) => html`<tr><td><strong>${s.title}</strong></td><td><time data-local datetime="${utcIso(s.starts_at)}">${s.starts_at} UTC</time><br><span class="muted small">${s.duration_min} min</span></td><td>${s.np}</td>
            <td><a class="btn small" href="/admin/aovivo/${s.id}">Editar / presença</a></td></tr>`)}</tbody></table></div>` : html`<div class="card"><p>Nenhuma aula ao vivo agendada.</p></div>`}
      </div>
      <aside class="side card"><h2>Agendar aula ao vivo</h2><form method="post" action="/admin/cursos/${c.id}/aovivo" data-tzform>
        ${tzField}
        <div class="field"><label for="st">Título</label><input id="st" name="title" type="text" maxlength="160" required></div>
        <div class="field"><label for="sd">Data e hora</label><input id="sd" name="starts_local" type="datetime-local" required></div>
        <div class="field"><label for="sm">Duração (minutos)</label><input id="sm" name="duration_min" type="number" min="5" max="600" value="90" required></div>
        <div class="field"><label for="su">Link da sala (Zoom, Meet, Teams)</label><input id="su" name="url" type="url" placeholder="https://..."></div>
        <div class="field"><label for="sn">Observações para o aluno</label><textarea id="sn" name="notes" rows="2" maxlength="500"></textarea></div>
        <button class="btn primary" type="submit">Agendar</button></form></aside></div>`,
    }));
  });

  function sessionFields(b) {
    const starts = localToUtc(b.starts_local, b.tzoffset);
    const url = str(b.url, 500), rec = str(b.recording_url, 500);
    if (!str(b.title, 160)) return { error: 'Informe o título da aula.' };
    if (!starts) return { error: 'Informe a data e a hora.' };
    if (!urlOk(url) || !urlOk(rec)) return { error: 'Os links precisam começar com http:// ou https://.' };
    return { title: str(b.title, 160), starts, dur: Math.min(600, Math.max(5, Number(b.duration_min) || 60)), url, notes: str(b.notes, 500), rec };
  }

  r.post('/cursos/:id/aovivo', (req, res) => {
    const c = courseOr404(req, res); if (!c) return;
    const f = sessionFields(req.body || {});
    if (f.error) return bad(res, `/admin/cursos/${c.id}/aovivo`, f.error);
    db.prepare('INSERT INTO live_sessions(course_id,title,starts_at,duration_min,url,notes) VALUES(?,?,?,?,?,?)').run(c.id, f.title, f.starts, f.dur, f.url, f.notes);
    okTo(res, `/admin/cursos/${c.id}/aovivo`, 'Aula ao vivo agendada.');
  });

  const sessionOr404 = (req, res) => {
    const s = db.prepare('SELECT * FROM live_sessions WHERE id=?').get(num(req.params.id) || 0);
    if (!s) errorPage(req, res, 404, 'Aula ao vivo não encontrada.');
    return s;
  };

  r.get('/aovivo/:id', (req, res) => {
    const s = sessionOr404(req, res); if (!s) return;
    const c = db.prepare('SELECT * FROM courses WHERE id=?').get(s.course_id);
    const students = db.prepare(`SELECT u.id,u.name,u.email, (SELECT 1 FROM attendance a WHERE a.session_id=? AND a.user_id=u.id) present
      FROM enrollments e JOIN users u ON u.id=e.user_id WHERE e.course_id=? AND u.role='student' ORDER BY u.name`).all(s.id, s.course_id);
    res.send(page(req, {
      title: s.title, active: 'cursos',
      body: html`<p><a href="/admin/cursos/${c.id}/aovivo">← Aulas ao vivo · ${c.title}</a></p><h1>${s.title}</h1>
      <div class="cols"><div class="main stack">
        <div class="card"><h2>Presença</h2>
          ${students.length ? html`<form method="post" action="/admin/aovivo/${s.id}/presenca">
            <div class="checks field">${students.map((u) => html`<label><input type="checkbox" name="u" value="${u.id}" ${u.present ? 'checked' : ''}> ${u.name} <span class="muted small">${u.email}</span></label>`)}</div>
            <button class="btn primary" type="submit">Salvar presença</button></form>` : html`<p class="muted">Nenhum aluno matriculado neste curso.</p>`}</div>
      </div>
      <aside class="side card"><h2>Dados da aula</h2><form method="post" action="/admin/aovivo/${s.id}" data-tzform>
        ${tzField}
        <div class="field"><label for="st">Título</label><input id="st" name="title" type="text" value="${s.title}" required></div>
        <div class="field"><label for="sd">Data e hora</label><input id="sd" name="starts_local" type="datetime-local" data-utc="${utcIso(s.starts_at)}" required></div>
        <div class="field"><label for="sm">Duração (minutos)</label><input id="sm" name="duration_min" type="number" min="5" max="600" value="${s.duration_min}" required></div>
        <div class="field"><label for="su">Link da sala</label><input id="su" name="url" type="url" value="${s.url}"></div>
        <div class="field"><label for="sr">Link da gravação (depois da aula)</label><input id="sr" name="recording_url" type="url" value="${s.recording_url}"></div>
        <div class="field"><label for="sn">Observações</label><textarea id="sn" name="notes" rows="2" maxlength="500">${s.notes}</textarea></div>
        <button class="btn primary" type="submit">Salvar</button></form>
        <form method="post" action="/admin/aovivo/${s.id}/excluir" data-confirm="Excluir esta aula ao vivo e as presenças?" style="margin-top:16px"><button class="btn danger" type="submit">Excluir</button></form></aside></div>`,
    }));
  });

  r.post('/aovivo/:id', (req, res) => {
    const s = sessionOr404(req, res); if (!s) return;
    const f = sessionFields(req.body || {});
    if (f.error) return bad(res, '/admin/aovivo/' + s.id, f.error);
    db.prepare('UPDATE live_sessions SET title=?,starts_at=?,duration_min=?,url=?,notes=?,recording_url=? WHERE id=?').run(f.title, f.starts, f.dur, f.url, f.notes, f.rec, s.id);
    okTo(res, '/admin/aovivo/' + s.id, 'Aula salva.');
  });

  r.post('/aovivo/:id/presenca', (req, res) => {
    const s = sessionOr404(req, res); if (!s) return;
    let ids = (req.body || {}).u || [];
    if (!Array.isArray(ids)) ids = [ids];
    ids = ids.map(num).filter(Boolean);
    const enrolled = new Set(db.prepare('SELECT user_id FROM enrollments WHERE course_id=?').all(s.course_id).map((x) => x.user_id));
    db.transaction(() => {
      db.prepare('DELETE FROM attendance WHERE session_id=?').run(s.id);
      const ins = db.prepare('INSERT OR IGNORE INTO attendance(session_id,user_id) VALUES(?,?)');
      ids.filter((id) => enrolled.has(id)).forEach((id) => ins.run(s.id, id));
    })();
    // a presença pode completar os requisitos do certificado
    for (const uid of enrolled) maybeIssueCertificate(uid, s.course_id);
    okTo(res, '/admin/aovivo/' + s.id, 'Presença salva.');
  });

  r.post('/aovivo/:id/excluir', (req, res) => {
    const s = sessionOr404(req, res); if (!s) return;
    db.prepare('DELETE FROM live_sessions WHERE id=?').run(s.id);
    okTo(res, `/admin/cursos/${s.course_id}/aovivo`, 'Aula ao vivo excluída.');
  });

  // ================= EXERCÍCIOS PRÁTICOS =================
  r.get('/cursos/:id/exercicios', (req, res) => {
    const c = courseOr404(req, res); if (!c) return;
    const list = db.prepare(`SELECT a.*, (SELECT COUNT(DISTINCT user_id) FROM submissions s WHERE s.assignment_id=a.id) nu,
      (SELECT COUNT(*) FROM submissions s WHERE s.assignment_id=a.id AND s.status='submitted') pend FROM assignments a WHERE a.course_id=? ORDER BY a.position,a.id`).all(c.id);
    res.send(page(req, {
      title: 'Exercícios práticos', active: 'cursos',
      body: html`<p><a href="/admin/cursos/${c.id}">← ${c.title}</a></p><h1>Exercícios práticos</h1>
      <p class="muted">Exercícios obrigatórios precisam ser aprovados para o aluno ficar apto ao certificado. O aluno envia texto e/ou arquivo; você aprova com nota ou devolve para refazer.</p>
      <div class="cols"><div class="main stack">
        ${list.length ? html`<div class="table-wrap"><table><thead><tr><th>Exercício</th><th>Tipo</th><th>Alunos</th><th>A corrigir</th><th></th></tr></thead><tbody>
          ${list.map((a) => html`<tr><td><strong>${a.title}</strong></td><td>${a.required ? 'Obrigatório' : 'Opcional'}</td><td>${a.nu}</td><td>${a.pend}</td><td><a class="btn small" href="/admin/exercicios/${a.id}">Abrir</a></td></tr>`)}</tbody></table></div>` : html`<div class="card"><p>Nenhum exercício criado.</p></div>`}
      </div>
      <aside class="side card"><h2>Novo exercício</h2><form method="post" action="/admin/cursos/${c.id}/exercicios" data-tzform>
        ${tzField}
        <div class="field"><label for="at">Título</label><input id="at" name="title" type="text" maxlength="160" required></div>
        <div class="field"><label for="ai">Instruções</label><textarea id="ai" name="instructions" rows="6" maxlength="8000" required></textarea></div>
        <div class="field"><label for="ad">Prazo (opcional)</label><input id="ad" name="due_local" type="datetime-local"></div>
        <div class="field"><label for="ap">Nota mínima para aprovação (%)</label><input id="ap" name="pass_score" type="number" min="1" max="100" value="60" required></div>
        <div class="checks field"><label><input type="checkbox" name="required" value="1" checked> Obrigatório para concluir o curso</label></div>
        <button class="btn primary" type="submit">Criar exercício</button></form></aside></div>`,
    }));
  });

  function assignFields(b) {
    const title = str(b.title, 160);
    if (!title) return { error: 'Informe o título do exercício.' };
    const instructions = str(b.instructions, 8000);
    if (!instructions) return { error: 'Escreva as instruções.' };
    const due = b.due_local ? localToUtc(b.due_local, b.tzoffset) : '';
    if (b.due_local && !due) return { error: 'Prazo inválido.' };
    return { title, instructions, due: due || '', pass: Math.min(100, Math.max(1, Number(b.pass_score) || 60)), required: b.required ? 1 : 0 };
  }

  r.post('/cursos/:id/exercicios', (req, res) => {
    const c = courseOr404(req, res); if (!c) return;
    const f = assignFields(req.body || {});
    if (f.error) return bad(res, `/admin/cursos/${c.id}/exercicios`, f.error);
    const pos = db.prepare('SELECT COALESCE(MAX(position),0)+1 p FROM assignments WHERE course_id=?').get(c.id).p;
    db.prepare('INSERT INTO assignments(course_id,position,title,instructions,due_at,required,pass_score) VALUES(?,?,?,?,?,?,?)').run(c.id, pos, f.title, f.instructions, f.due, f.required, f.pass);
    okTo(res, `/admin/cursos/${c.id}/exercicios`, 'Exercício criado.');
  });

  const assignOr404 = (req, res) => {
    const a = db.prepare('SELECT * FROM assignments WHERE id=?').get(num(req.params.id) || 0);
    if (!a) errorPage(req, res, 404, 'Exercício não encontrado.');
    return a;
  };

  r.get('/exercicios/:id', (req, res) => {
    const a = assignOr404(req, res); if (!a) return;
    const c = db.prepare('SELECT * FROM courses WHERE id=?').get(a.course_id);
    const subs = db.prepare(`SELECT s.*, u.name FROM submissions s JOIN users u ON u.id=s.user_id WHERE s.assignment_id=? ORDER BY s.id DESC`).all(a.id);
    res.send(page(req, {
      title: a.title, active: 'cursos',
      body: html`<p><a href="/admin/cursos/${c.id}/exercicios">← Exercícios · ${c.title}</a></p><h1>${a.title}</h1>
      <div class="cols"><div class="main stack">
        <h2>Entregas</h2>
        ${subs.length ? html`<div class="table-wrap"><table><thead><tr><th>Aluno</th><th>Envio</th><th>Situação</th><th></th></tr></thead><tbody>
          ${subs.map((s) => html`<tr><td>${s.name}</td><td>#${s.attempt_no} · ${fmtDateTime(s.submitted_at)}${s.late ? html` <span class="badge warn">atraso</span>` : ''}</td>
            <td><span class="badge ${s.status === 'approved' ? 'ok' : s.status === 'returned' ? 'warn' : ''}">${{ submitted: 'Aguardando correção', approved: 'Aprovado', returned: 'Devolvido' }[s.status]}</span>${s.score !== null ? ' ' + s.score + '%' : ''}</td>
            <td><a class="btn small" href="/admin/entregas/${s.id}">Corrigir</a></td></tr>`)}</tbody></table></div>` : html`<div class="card"><p>Ainda não há entregas.</p></div>`}
      </div>
      <aside class="side card"><h2>Editar exercício</h2><form method="post" action="/admin/exercicios/${a.id}" data-tzform>
        ${tzField}
        <div class="field"><label for="at">Título</label><input id="at" name="title" type="text" value="${a.title}" required></div>
        <div class="field"><label for="ai">Instruções</label><textarea id="ai" name="instructions" rows="8" required>${a.instructions}</textarea></div>
        <div class="field"><label for="ad">Prazo (opcional)</label><input id="ad" name="due_local" type="datetime-local" ${a.due_at ? html`data-utc="${utcIso(a.due_at)}"` : ''}></div>
        <div class="field"><label for="ap">Nota mínima (%)</label><input id="ap" name="pass_score" type="number" min="1" max="100" value="${a.pass_score}" required></div>
        <div class="checks field"><label><input type="checkbox" name="required" value="1" ${a.required ? 'checked' : ''}> Obrigatório para concluir o curso</label></div>
        <button class="btn primary" type="submit">Salvar</button></form>
        <form method="post" action="/admin/exercicios/${a.id}/excluir" data-confirm="Excluir este exercício e todas as entregas?" style="margin-top:16px"><button class="btn danger" type="submit">Excluir exercício</button></form></aside></div>`,
    }));
  });

  r.post('/exercicios/:id', (req, res) => {
    const a = assignOr404(req, res); if (!a) return;
    const f = assignFields(req.body || {});
    if (f.error) return bad(res, '/admin/exercicios/' + a.id, f.error);
    db.prepare('UPDATE assignments SET title=?,instructions=?,due_at=?,required=?,pass_score=? WHERE id=?').run(f.title, f.instructions, f.due, f.required, f.pass, a.id);
    for (const u of db.prepare('SELECT DISTINCT user_id FROM submissions WHERE assignment_id=?').all(a.id)) maybeIssueCertificate(u.user_id, a.course_id);
    okTo(res, '/admin/exercicios/' + a.id, 'Exercício salvo.');
  });

  r.post('/exercicios/:id/excluir', (req, res) => {
    const a = assignOr404(req, res); if (!a) return;
    for (const s of db.prepare('SELECT stored_name FROM submissions WHERE assignment_id=?').all(a.id)) rmFile(s.stored_name);
    db.prepare('DELETE FROM assignments WHERE id=?').run(a.id);
    okTo(res, `/admin/cursos/${a.course_id}/exercicios`, 'Exercício excluído.');
  });

  // ---------- Entregas pendentes e correção ----------
  r.get('/entregas', (req, res) => {
    const rows = db.prepare(`SELECT s.*, u.name, a.title atitle, c.title ctitle FROM submissions s JOIN users u ON u.id=s.user_id
      JOIN assignments a ON a.id=s.assignment_id JOIN courses c ON c.id=a.course_id WHERE s.status='submitted' ORDER BY s.id`).all();
    res.send(page(req, {
      title: 'Entregas', active: 'entregas',
      body: html`<h1>Entregas para corrigir</h1>
      ${rows.length ? html`<div class="table-wrap"><table><thead><tr><th>Aluno</th><th>Exercício</th><th>Curso</th><th>Enviado</th><th></th></tr></thead><tbody>
        ${rows.map((s) => html`<tr><td>${s.name}</td><td>${s.atitle}</td><td>${s.ctitle}</td><td>${fmtDateTime(s.submitted_at)}${s.late ? html` <span class="badge warn">atraso</span>` : ''}</td><td><a class="btn small primary" href="/admin/entregas/${s.id}">Corrigir</a></td></tr>`)}</tbody></table></div>`
        : html`<div class="card"><p>Nada para corrigir agora.</p></div>`}`,
    }));
  });

  const subOr404 = (req, res) => {
    const s = db.prepare(`SELECT s.*, u.name uname, u.email, a.title atitle, a.pass_score, a.course_id, a.instructions FROM submissions s
      JOIN users u ON u.id=s.user_id JOIN assignments a ON a.id=s.assignment_id WHERE s.id=?`).get(num(req.params.id) || 0);
    if (!s) errorPage(req, res, 404, 'Entrega não encontrada.');
    return s;
  };

  r.get('/entregas/:id', (req, res) => {
    const s = subOr404(req, res); if (!s) return;
    res.send(page(req, {
      title: 'Corrigir entrega', active: 'entregas',
      body: html`<p><a href="/admin/exercicios/${s.assignment_id}">← ${s.atitle}</a></p><h1>${s.atitle}</h1>
      <p class="muted">${s.uname} · ${s.email} · envio #${s.attempt_no} · ${fmtDateTime(s.submitted_at)}${s.late ? ' · enviado com atraso' : ''}</p>
      <div class="cols"><div class="main stack">
        <div class="card"><h2>Resposta do aluno</h2>${s.body ? html`<div class="prose">${richText(s.body)}</div>` : html`<p class="muted">Sem texto.</p>`}
          ${s.stored_name ? html`<p><a class="btn" href="/entrega/${s.id}/arquivo">Baixar ${s.original_name}</a></p>` : ''}</div>
        <div class="card"><h2>Instruções do exercício</h2><div class="prose">${richText(s.instructions)}</div></div>
      </div>
      <aside class="side card"><h2>Correção</h2>
        <p class="small">Situação atual: <strong>${{ submitted: 'aguardando correção', approved: 'aprovado', returned: 'devolvido' }[s.status]}</strong>${s.score !== null ? ' · ' + s.score + '%' : ''}</p>
        <form method="post" action="/admin/entregas/${s.id}/avaliar">
          <div class="field"><label for="sc">Nota (0 a 100) — mínima ${s.pass_score}%</label><input id="sc" name="score" type="number" min="0" max="100" value="${s.score !== null ? s.score : ''}"></div>
          <div class="field"><label for="fb">Comentário para o aluno</label><textarea id="fb" name="feedback" rows="6" maxlength="4000">${s.feedback}</textarea></div>
          <div class="row" style="justify-content:flex-start"><button class="btn primary" name="acao" value="approve" type="submit">Aprovar</button>
          <button class="btn" name="acao" value="return" type="submit">Devolver para refazer</button></div></form></aside></div>`,
    }));
  });

  r.post('/entregas/:id/avaliar', (req, res) => {
    const s = subOr404(req, res); if (!s) return;
    const b = req.body || {};
    const back = '/admin/entregas/' + s.id;
    const last = db.prepare('SELECT MAX(attempt_no) n FROM submissions WHERE assignment_id=? AND user_id=?').get(s.assignment_id, s.user_id).n;
    if (s.attempt_no !== last) return bad(res, back, 'Só o último envio do aluno pode ser corrigido.');
    const fb = str(b.feedback, 4000);
    const score = b.score === '' || b.score == null ? null : Number(b.score);
    if (score !== null && !(Number.isInteger(score) && score >= 0 && score <= 100)) return bad(res, back, 'A nota deve ser um número inteiro de 0 a 100.');
    if (b.acao === 'approve') {
      if (score === null) return bad(res, back, 'Informe a nota para aprovar.');
      if (score < s.pass_score) return bad(res, back, `A nota está abaixo do mínimo (${s.pass_score}%). Devolva para refazer ou aumente a nota.`);
      db.prepare("UPDATE submissions SET status='approved', score=?, feedback=?, graded_at=CURRENT_TIMESTAMP WHERE id=?").run(score, fb, s.id);
      maybeIssueCertificate(s.user_id, s.course_id);
      return okTo(res, '/admin/entregas', 'Entrega aprovada.');
    }
    if (b.acao === 'return') {
      if (!fb) return bad(res, back, 'Escreva um comentário dizendo o que o aluno deve melhorar.');
      db.prepare("UPDATE submissions SET status='returned', score=?, feedback=?, graded_at=CURRENT_TIMESTAMP WHERE id=?").run(score, fb, s.id);
      return okTo(res, '/admin/entregas', 'Entrega devolvida ao aluno.');
    }
    bad(res, back, 'Escolha aprovar ou devolver.');
  });

  // ================= BOLETIM (NOTAS) =================
  function gradebook(c) {
    const students = db.prepare(`SELECT u.id,u.name,u.email FROM enrollments e JOIN users u ON u.id=e.user_id WHERE e.course_id=? AND u.role='student' ORDER BY u.name`).all(c.id);
    return students.map((u) => ({ u, s: courseStatus(u.id, c.id), cert: db.prepare('SELECT code FROM certificates WHERE user_id=? AND course_id=?').get(u.id, c.id) }));
  }

  r.get('/cursos/:id/notas', (req, res) => {
    const c = courseOr404(req, res); if (!c) return;
    const rows = gradebook(c);
    res.send(page(req, {
      title: 'Notas', active: 'cursos',
      body: html`<p><a href="/admin/cursos/${c.id}">← ${c.title}</a></p><div class="row"><h1>Notas e progresso</h1><a class="btn" href="/admin/cursos/${c.id}/notas.csv">Baixar CSV</a></div>
      ${rows.length ? html`<div class="table-wrap"><table><thead><tr><th>Aluno</th><th>Aulas</th><th>Prova</th><th>Exercícios</th><th>Presença</th><th>Nota final</th><th>Situação</th><th></th></tr></thead><tbody>
        ${rows.map(({ u, s, cert }) => html`<tr><td><a href="/admin/alunos/${u.id}">${u.name}</a></td><td>${s.done}/${s.total}</td>
          <td>${s.exam.grade !== null ? s.exam.grade + '%' : '—'} <span class="muted small">(${s.exam.n} tent.)</span></td>
          <td>${s.required.length ? s.states.filter((x) => x.a.required && x.status === 'approved').length + '/' + s.required.length : '—'}</td>
          <td>${s.att.required ? s.att.pct + '%' : '—'}</td><td>${s.overall !== null ? s.overall + '%' : '—'}</td>
          <td>${cert ? html`<span class="badge ok">Apto ao certificado</span>` : s.completed ? html`<span class="badge ok">Concluído</span>` : html`<span class="badge">Em andamento</span>`}</td>
          <td>${s.hasQuiz && s.exam.n ? html`<form method="post" action="/admin/cursos/${c.id}/alunos/${u.id}/zerar-tentativas" data-confirm="Apagar as tentativas de prova de ${u.name}? O aluno poderá refazer do zero."><button class="btn small" type="submit">Zerar tentativas</button></form>` : ''}</td></tr>`)}
      </tbody></table></div>` : html`<div class="card"><p>Nenhum aluno matriculado.</p></div>`}`,
    }));
  });

  const csvCell = (v) => {
    let s = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // evita fórmulas ao abrir no Excel
    return '"' + s.replace(/"/g, '""') + '"';
  };
  r.get('/cursos/:id/notas.csv', (req, res) => {
    const c = courseOr404(req, res); if (!c) return;
    const head = ['Aluno', 'E-mail', 'Aulas concluídas', 'Total de aulas', 'Nota da prova', 'Tentativas', 'Exercícios aprovados', 'Exercícios obrigatórios', 'Presença %', 'Nota final', 'Apto ao certificado'];
    const lines = [head.map(csvCell).join(',')];
    for (const { u, s, cert } of gradebook(c)) {
      lines.push([u.name, u.email, s.done, s.total, s.exam.grade === null ? '' : s.exam.grade, s.exam.n,
        s.states.filter((x) => x.a.required && x.status === 'approved').length, s.required.length, s.att.required ? s.att.pct : '', s.overall === null ? '' : s.overall, cert ? 'sim' : 'não'].map(csvCell).join(','));
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="notas-curso-${c.id}.csv"`);
    res.send('﻿' + lines.join('\r\n'));
  });

  r.post('/cursos/:id/alunos/:uid/zerar-tentativas', (req, res) => {
    const c = courseOr404(req, res); if (!c) return;
    const uid = num(req.params.uid);
    const quiz = db.prepare('SELECT id FROM quizzes WHERE course_id=?').get(c.id);
    if (quiz && uid) db.prepare('DELETE FROM attempts WHERE user_id=? AND quiz_id=?').run(uid, quiz.id);
    okTo(res, `/admin/cursos/${c.id}/notas`, 'Tentativas apagadas.');
  });
};
