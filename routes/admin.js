'use strict';
const mail = require('../lib/mail');
const { makeResetLink } = require('./recover');
const { avatar } = require('../lib/avatar');
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { db, getSetting, setSetting, UPLOAD_DIR } = require('../lib/db');
const A = require('../lib/auth');
const { courseProgress, num, colorOk } = require('../lib/data');
const { html, page, errorPage, fmtDateTime, fmtDate, embedFor, bar } = require('../lib/views');

const r = express.Router();
r.use(A.requireAdmin);

const CURRENCIES = { USD: 'US$', AOA: 'Kz', PYG: 'Gs.', BRL: 'R$', EUR: '€' };
const money = (a, cur) => `${CURRENCIES[cur] || cur} ${Number(a).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}`;
const bad = (res, to, msg) => res.redirect(to + (to.includes('?') ? '&' : '?') + 'err=' + encodeURIComponent(msg));
const okTo = (res, to, msg) => res.redirect(to + (to.includes('?') ? '&' : '?') + 'ok=' + encodeURIComponent(msg));
const baseUrl = (req) => (process.env.BASE_URL || `${req.protocol}://${req.headers.host}`).replace(/\/$/, '');
const str = (v, max = 300) => String(v == null ? '' : v).trim().slice(0, max);
const emailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

// ---------- Painel ----------
r.get('/', (req, res) => {
  const n = (sql, ...a) => db.prepare(sql).get(...a).n;
  const stats = [
    ['Alunos ativos', n("SELECT COUNT(*) n FROM users WHERE role='student' AND active=1")],
    ['Cursos publicados', n('SELECT COUNT(*) n FROM courses WHERE published=1')],
    ['Matrículas', n('SELECT COUNT(*) n FROM enrollments')],
    ['Matrículas para analisar', n("SELECT COUNT(*) n FROM enrollment_requests WHERE status='new'")],
    ['Alunos aptos ao certificado', n('SELECT COUNT(*) n FROM certificates')],
    ['Entregas para corrigir', n("SELECT COUNT(*) n FROM submissions WHERE status='submitted'")],
  ];
  const rev = db.prepare('SELECT currency, SUM(amount) t FROM payments GROUP BY currency').all();
  const recent = db.prepare(`SELECT p.*, u.name FROM payments p JOIN users u ON u.id=p.user_id ORDER BY p.id DESC LIMIT 6`).all();
  const topics = db.prepare(`SELECT t.id, t.title, t.created_at, u.name, c.title ctitle FROM topics t JOIN users u ON u.id=t.user_id JOIN courses c ON c.id=t.course_id ORDER BY t.id DESC LIMIT 6`).all();
  res.send(page(req, {
    title: 'Painel', active: 'painel',
    body: html`<div class="row"><h1>Painel do administrador</h1>
      <span><a class="btn primary" href="/admin/matriculas/nova">Nova matrícula</a> <a class="btn" href="/admin/cursos">Cursos</a></span></div>
      <div class="grid" style="margin-bottom:24px">${stats.map(([l, v]) => html`<div class="stat"><b>${v}</b><span class="muted">${l}</span></div>`)}
        <div class="stat"><b>${rev.length ? rev.map((x) => money(x.t, x.currency)).join(' · ') : '—'}</b><span class="muted">Pagamentos registrados</span></div></div>
      <div class="cols"><div class="main"><h2>Últimos pagamentos</h2>
        ${recent.length ? html`<div class="table-wrap"><table><tbody>${recent.map((p) => html`<tr><td>${p.name}</td><td>${money(p.amount, p.currency)}</td><td>${p.method}</td><td>${fmtDate(p.created_at)}</td></tr>`)}</tbody></table></div>` : html`<p class="muted">Nenhum pagamento registrado ainda.</p>`}</div>
      <div class="side"><h2>Perguntas no fórum</h2>
        ${topics.length ? html`<div class="stack">${topics.map((t) => html`<div class="card"><a href="/forum/topico/${t.id}"><strong>${t.title}</strong></a><br><span class="muted small">${t.name} · ${t.ctitle} · ${fmtDate(t.created_at)}</span></div>`)}</div>` : html`<p class="muted">Sem perguntas ainda.</p>`}</div></div>`,
  }));
});

// ---------- Alunos ----------
function credentialsPage(req, res, { title, user, password, extra }) {
  const login = baseUrl(req) + '/login';
  const platform = getSetting('platform_name', 'Academia Unicert Global');
  const msg = `Olá, ${user.name}!\nSeu acesso à plataforma ${platform}:\n\nEndereço: ${login}\nE-mail: ${user.email}\nSenha: ${password}\n\nRecomendamos trocar a senha no primeiro acesso (menu com seu nome > Trocar senha).`;
  res.send(page(req, {
    title, active: 'alunos', narrow: true,
    body: html`<div class="card stack"><h1>${title}</h1>
      <div class="notice err">Esta senha aparece só agora. Copie e envie ao aluno; depois ela não pode ser vista de novo (só redefinida).</div>
      <div class="cred" id="cred">${msg}</div>
      ${extra || ''}
      <div class="row" style="justify-content:flex-start"><button class="btn primary" type="button" data-copy="cred">Copiar mensagem</button>
        <a class="btn" href="/admin/alunos/${user.id}">Ver aluno</a><a class="btn" href="/admin/alunos">Lista de alunos</a></div></div>`,
  }));
}

function recordPayment(userId, courseId, b) {
  const amount = Number(String(b.amount || '').replace(',', '.'));
  if (!(amount > 0)) return false;
  const cur = CURRENCIES[b.currency] ? b.currency : 'USD';
  db.prepare('INSERT INTO payments(user_id,course_id,amount,currency,method,note) VALUES(?,?,?,?,?,?)')
    .run(userId, courseId || null, amount, cur, str(b.method, 60), str(b.note, 200));
  return true;
}

const payFields = html`<div class="two">
  <div class="field"><label for="amount">Valor pago (opcional)</label><input id="amount" name="amount" type="text" inputmode="decimal" placeholder="100"></div>
  <div class="field"><label for="currency">Moeda</label><select id="currency" name="currency">${Object.entries(CURRENCIES).map(([k, v]) => html`<option value="${k}">${k} (${v})</option>`)}</select></div>
  <div class="field"><label for="method">Forma de pagamento</label><select id="method" name="method"><option>Transferência bancária</option><option>Multicaixa Express</option><option>Cartão</option><option>Dinheiro</option><option>Outro</option></select></div>
  <div class="field"><label for="note">Observação</label><input id="note" name="note" type="text" maxlength="200"></div></div>`;

r.get('/alunos', (req, res) => {
  const q = str(req.query.q, 80);
  const rows = db.prepare(`SELECT u.*, (SELECT COUNT(*) FROM enrollments e WHERE e.user_id=u.id) nc FROM users u
    WHERE u.role='student' AND (?='' OR u.name LIKE '%'||?||'%' OR u.email LIKE '%'||?||'%') ORDER BY u.id DESC`).all(q, q, q);
  res.send(page(req, {
    title: 'Alunos', active: 'alunos',
    body: html`<div class="row"><h1>Alunos</h1><a class="btn primary" href="/admin/matriculas/nova">Nova matrícula</a></div>
      <form method="get" action="/admin/alunos" class="row" style="justify-content:flex-start;margin-bottom:16px"><div style="flex:1 1 280px"><label class="small muted" for="q">Buscar por nome ou e-mail</label><input id="q" name="q" type="search" value="${q}"></div><button class="btn" type="submit">Buscar</button></form>
      ${rows.length ? html`<div class="table-wrap"><table><thead><tr><th>Nome</th><th>E-mail</th><th>Cursos</th><th>Último acesso</th><th>Situação</th></tr></thead><tbody>
        ${rows.map((u) => html`<tr><td><div class="person">${avatar(u, 'md')}<a href="/admin/alunos/${u.id}"><strong>${u.name}</strong></a></div></td><td>${u.email}</td><td>${u.nc}</td><td>${u.last_login ? fmtDateTime(u.last_login) : 'nunca entrou'}</td><td>${u.active ? html`<span class="badge ok">Ativo</span>` : html`<span class="badge off">Bloqueado</span>`}</td></tr>`)}
      </tbody></table></div>` : html`<div class="card"><p>Nenhum aluno encontrado.</p></div>`}`,
  }));
});

r.get('/alunos/novo', (req, res) => res.redirect('/admin/matriculas/nova'));

// ---------- Nova matrícula (formulário da equipe) ----------
r.get('/matriculas/nova', (req, res) => {
  const courses = db.prepare('SELECT id,title,published,price_text FROM courses ORDER BY title').all();
  const students = db.prepare("SELECT id,name,email FROM users WHERE role='student' ORDER BY name").all();
  const picks = html`<div class="field"><strong>Cursos a liberar</strong><div class="checks course-picks">${courses.map((c) => html`<label><input type="checkbox" name="course" value="${c.id}"> ${c.title}${c.price_text ? html` <span class="muted small">· ${c.price_text}</span>` : ''}${c.published ? '' : ' (rascunho)'}</label>`)}</div></div>`;
  res.send(page(req, {
    title: 'Nova matrícula', active: 'matriculas',
    body: html`<p><a href="/admin/matriculas">← Matrículas</a></p><h1>Nova matrícula</h1>
      <p class="muted">Registe o aluno, escolha os cursos e o pagamento. O sistema gera o acesso (e-mail + senha) para enviar ao aluno.</p>
      <div class="stack enroll-forms">
        <section class="card"><h2>Aluno novo</h2>
          <form method="post" action="/admin/alunos">
            <div class="field"><label for="name">Nome completo</label><input id="name" name="name" type="text" maxlength="120" required></div>
            <div class="grid2"><div class="field"><label for="email">E-mail (será o login)</label><input id="email" name="email" type="email" required></div>
            <div class="field"><label for="phone">WhatsApp / telefone</label><input id="phone" name="phone" type="tel" maxlength="40" placeholder="+244 900 000 000"></div></div>
            <div class="field"><label for="password">Senha de acesso</label><input id="password" name="password" type="text" minlength="8" placeholder="Em branco = gerar automaticamente"></div>
            <div class="checks field"><label><input type="checkbox" name="must_change" value="1"> Exigir troca de senha no primeiro acesso</label>
              ${mail.enabled() ? html`<label><input type="checkbox" name="send_mail" value="1" checked> Enviar o acesso ao aluno por e-mail</label>` : ''}</div>
            ${picks}${payFields}
            <button class="btn primary" type="submit">Matricular e gerar acesso</button>
          </form></section>
        <section class="card"><h2>Aluno já cadastrado</h2>
        ${students.length ? html`<form method="post" action="/admin/matriculas/nova">
          <div class="field"><label for="st">Aluno</label><select id="st" name="student" required><option value="">Escolha…</option>${students.map((x) => html`<option value="${x.id}">${x.name} — ${x.email}</option>`)}</select></div>
          ${picks}${payFields}
          <button class="btn primary" type="submit">Liberar cursos</button></form>` : html`<p class="muted">Ainda não há alunos. Use o formulário ao lado.</p>`}
      </section></div>`,
  }));
});

r.post('/matriculas/nova', (req, res) => {
  const b = req.body || {};
  const u = db.prepare("SELECT * FROM users WHERE id=? AND role='student'").get(num(b.student) || 0);
  if (!u) return bad(res, '/admin/matriculas/nova', 'Escolha o aluno.');
  const ids = [].concat(b.course || []).map(num).filter(Boolean).filter((cid) => db.prepare('SELECT 1 FROM courses WHERE id=?').get(cid));
  if (!ids.length) return bad(res, '/admin/matriculas/nova', 'Escolha pelo menos um curso.');
  for (const cid of ids) db.prepare('INSERT OR IGNORE INTO enrollments(user_id,course_id) VALUES(?,?)').run(u.id, cid);
  recordPayment(u.id, ids.length === 1 ? ids[0] : null, b);
  okTo(res, '/admin/alunos/' + u.id, ids.length === 1 ? 'Curso liberado.' : ids.length + ' cursos liberados.');
});

r.post('/alunos', async (req, res) => {
  const b = req.body || {};
  const name = str(b.name, 120), email = str(b.email, 200).toLowerCase();
  if (!name || !emailOk(email)) return bad(res, '/admin/matriculas/nova', 'Informe o nome e um e-mail válido.');
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) return bad(res, '/admin/matriculas/nova', 'Já existe um usuário com este e-mail.');
  let password = str(b.password, 100);
  if (password && password.length < 8) return bad(res, '/admin/matriculas/nova', 'A senha precisa ter pelo menos 8 caracteres.');
  if (!password) password = A.genPassword();
  const info = db.prepare('INSERT INTO users(name,email,password_hash,role,must_change,phone) VALUES(?,?,?,?,?,?)')
    .run(name, email, A.hashPassword(password), 'student', b.must_change ? 1 : 0, str(b.phone, 40));
  const ids = [].concat(b.course || []).map(num).filter(Boolean);
  for (const cid of ids) db.prepare('INSERT OR IGNORE INTO enrollments(user_id,course_id) SELECT ?,id FROM courses WHERE id=?').run(info.lastInsertRowid, cid);
  recordPayment(info.lastInsertRowid, ids.length === 1 ? ids[0] : null, b);
  let extra = '';
  if (b.send_mail && mail.enabled()) {
    const platform = getSetting('platform_name', 'Academia Unicert Global');
    const sent = await mail.send({ to: email, subject: `Seu acesso — ${platform}`, text: `Olá, ${name}!\n\nSeu acesso à plataforma ${platform}:\n\nEndereço: ${baseUrl(req)}/login\nE-mail: ${email}\nSenha: ${password}\n\nRecomendamos trocar a senha no primeiro acesso (menu "Minha conta").` });
    extra = sent ? html`<div class="notice ok">Acesso enviado por e-mail para ${email}.</div>` : html`<div class="notice err">Não foi possível enviar o e-mail. Copie a mensagem abaixo e envie manualmente.</div>`;
  }
  credentialsPage(req, res, { title: 'Aluno criado', user: { id: info.lastInsertRowid, name, email }, password, extra });
});

function studentOr404(req, res) {
  const u = db.prepare("SELECT * FROM users WHERE id=? AND role='student'").get(num(req.params.id) || 0);
  if (!u) errorPage(req, res, 404, 'Aluno não encontrado.');
  return u;
}

r.get('/alunos/:id', (req, res) => {
  const u = studentOr404(req, res); if (!u) return;
  const enr = db.prepare('SELECT c.* FROM enrollments e JOIN courses c ON c.id=e.course_id WHERE e.user_id=? ORDER BY e.created_at').all(u.id);
  const others = db.prepare('SELECT id,title FROM courses WHERE id NOT IN (SELECT course_id FROM enrollments WHERE user_id=?) ORDER BY title').all(u.id);
  const pays = db.prepare('SELECT p.*, c.title ctitle FROM payments p LEFT JOIN courses c ON c.id=p.course_id WHERE p.user_id=? ORDER BY p.id DESC').all(u.id);
  const atts = db.prepare(`SELECT a.*, q.course_id, c.title FROM attempts a JOIN quizzes q ON q.id=a.quiz_id JOIN courses c ON c.id=q.course_id WHERE a.user_id=? ORDER BY a.id DESC`).all(u.id);
  res.send(page(req, {
    title: u.name, active: 'alunos',
    body: html`<p><a href="/admin/alunos">← Alunos</a></p>
    <div class="row"><h1>${u.name}</h1>${u.active ? html`<span class="badge ok">Ativo</span>` : html`<span class="badge off">Bloqueado</span>`}</div>
    <div class="cols"><div class="main stack">
      <div class="card"><h2>Cursos e progresso</h2>
        ${enr.length ? html`<div class="table-wrap"><table><thead><tr><th>Curso</th><th>Progresso</th><th>Prova</th><th></th></tr></thead><tbody>${enr.map((c) => {
          const p = courseProgress(u.id, c.id);
          return html`<tr><td>${c.title}</td><td style="min-width:150px">${bar(p.pct)}<span class="small muted">${p.done}/${p.total} aulas</span></td>
            <td>${p.hasQuiz ? (p.passed ? html`<span class="badge ok">Aprovado</span>` : html`<span class="badge warn">Pendente</span>`) : '—'}</td>
            <td><form method="post" action="/admin/alunos/${u.id}/matriculas/${c.id}/remover" data-confirm="Remover o acesso deste curso? O progresso é mantido."><button class="btn small danger" type="submit">Remover acesso</button></form></td></tr>`;
        })}</tbody></table></div>` : html`<p class="muted">Sem cursos liberados.</p>`}</div>
      <div class="card"><h2>Liberar curso</h2>
        ${others.length ? html`<form method="post" action="/admin/alunos/${u.id}/matriculas">
          <div class="field"><label for="course">Curso</label><select id="course" name="course" required>${others.map((c) => html`<option value="${c.id}">${c.title}</option>`)}</select></div>
          ${payFields}<button class="btn primary" type="submit">Liberar acesso</button></form>` : html`<p class="muted">O aluno já tem todos os cursos.</p>`}</div>
      <div class="card"><h2>Pagamentos</h2>${pays.length ? html`<div class="table-wrap"><table><tbody>${pays.map((p) => html`<tr><td>${money(p.amount, p.currency)}</td><td>${p.ctitle || ''}</td><td>${p.method}</td><td>${fmtDate(p.created_at)}</td></tr>`)}</tbody></table></div>` : html`<p class="muted">Nenhum pagamento registrado.</p>`}</div>
      <div class="card"><h2>Provas feitas</h2>${atts.length ? html`<div class="table-wrap"><table><tbody>${atts.map((a) => html`<tr><td>${a.title}</td><td>${a.score}%</td><td>${a.passed ? html`<span class="badge ok">Aprovado</span>` : html`<span class="badge warn">Reprovado</span>`}</td><td>${fmtDateTime(a.created_at)}</td></tr>`)}</tbody></table></div>` : html`<p class="muted">Nenhuma prova feita.</p>`}</div>
    </div>
    <aside class="side stack">
      <div class="card"><h2>Dados</h2><form method="post" action="/admin/alunos/${u.id}">
        <div class="field"><label for="n">Nome</label><input id="n" name="name" type="text" value="${u.name}" required></div>
        <div class="field"><label for="e">E-mail</label><input id="e" name="email" type="email" value="${u.email}" required></div>
        <div class="checks field"><label><input type="checkbox" name="active" value="1" ${u.active ? 'checked' : ''}> Acesso ativo</label></div>
        <button class="btn primary" type="submit">Salvar</button></form>
        ${u.phone ? html`<p class="small">📞 ${u.phone}</p>` : ''}<p class="muted small">Último acesso: ${u.last_login ? fmtDateTime(u.last_login) : 'nunca entrou'}</p>
        <p><a class="btn small" href="/admin/presenca/${u.id}">Ver presença e tempo online</a></p></div>
      <div class="card"><h2>Nova senha</h2><form method="post" action="/admin/alunos/${u.id}/senha">
        <div class="field"><label for="np">Senha (em branco = gerar)</label><input id="np" name="password" type="text" minlength="8"></div>
        <div class="checks field"><label><input type="checkbox" name="must_change" value="1"> Exigir troca no próximo acesso</label></div>
        <button class="btn" type="submit">Redefinir senha</button></form>
        <form method="post" action="/admin/alunos/${u.id}/link-senha" style="margin-top:12px"><button class="btn" type="submit">Gerar link para o aluno criar a senha</button></form></div>
      <div class="card"><h2>Excluir aluno</h2><p class="muted small">Apaga a conta, o progresso e as notas.</p>
        <form method="post" action="/admin/alunos/${u.id}/excluir" data-confirm="Excluir este aluno definitivamente?"><button class="btn danger" type="submit">Excluir aluno</button></form></div>
    </aside></div>`,
  }));
});

r.post('/alunos/:id', (req, res) => {
  const u = studentOr404(req, res); if (!u) return;
  const b = req.body || {};
  const name = str(b.name, 120), email = str(b.email, 200).toLowerCase();
  const to = '/admin/alunos/' + u.id;
  if (!name || !emailOk(email)) return bad(res, to, 'Nome ou e-mail inválido.');
  const dup = db.prepare('SELECT id FROM users WHERE email=? AND id<>?').get(email, u.id);
  if (dup) return bad(res, to, 'Este e-mail já é usado por outro usuário.');
  const active = b.active ? 1 : 0;
  db.prepare('UPDATE users SET name=?, email=?, active=? WHERE id=?').run(name, email, active, u.id);
  if (!active) A.endAllSessions(u.id);
  okTo(res, to, 'Dados salvos.');
});

r.post('/alunos/:id/senha', (req, res) => {
  const u = studentOr404(req, res); if (!u) return;
  const b = req.body || {};
  let password = str(b.password, 100);
  if (password && password.length < 8) return bad(res, '/admin/alunos/' + u.id, 'A senha precisa ter pelo menos 8 caracteres.');
  if (!password) password = A.genPassword();
  db.prepare('UPDATE users SET password_hash=?, must_change=? WHERE id=?').run(A.hashPassword(password), b.must_change ? 1 : 0, u.id);
  A.endAllSessions(u.id);
  credentialsPage(req, res, { title: 'Senha redefinida', user: u, password });
});

r.post('/alunos/:id/link-senha', async (req, res) => {
  const u = studentOr404(req, res); if (!u) return;
  const url = makeResetLink(req, u.id, 24);
  let sent = false;
  if (mail.enabled()) sent = await mail.send({ to: u.email, subject: 'Criar nova senha', text: `Olá, ${u.name}.\n\nPara criar uma nova senha, abra este link (válido por 24 h):\n${url}` });
  res.send(page(req, { title: 'Link de senha', active: 'alunos', narrow: true,
    body: html`<div class="card stack"><h1>Link para criar senha</h1>
      <p class="muted">Válido por 24 horas e de uso único. Envie-o ao aluno (por exemplo, por WhatsApp).</p>
      ${sent ? html`<div class="notice ok">Também enviado por e-mail para ${u.email}.</div>` : ''}
      <div class="cred" id="cred">${url}</div>
      <div class="row" style="justify-content:flex-start"><button class="btn primary" type="button" data-copy="cred">Copiar link</button><a class="btn" href="/admin/alunos/${u.id}">Voltar ao aluno</a></div></div>` }));
});

r.post('/alunos/:id/matriculas', (req, res) => {
  const u = studentOr404(req, res); if (!u) return;
  const cid = num((req.body || {}).course);
  const c = cid && db.prepare('SELECT id FROM courses WHERE id=?').get(cid);
  if (!c) return bad(res, '/admin/alunos/' + u.id, 'Curso inválido.');
  db.prepare('INSERT OR IGNORE INTO enrollments(user_id,course_id) VALUES(?,?)').run(u.id, cid);
  recordPayment(u.id, cid, req.body);
  okTo(res, '/admin/alunos/' + u.id, 'Acesso liberado.');
});

r.post('/alunos/:id/matriculas/:cid/remover', (req, res) => {
  const u = studentOr404(req, res); if (!u) return;
  db.prepare('DELETE FROM enrollments WHERE user_id=? AND course_id=?').run(u.id, num(req.params.cid) || 0);
  okTo(res, '/admin/alunos/' + u.id, 'Acesso removido.');
});

r.post('/alunos/:id/excluir', (req, res) => {
  const u = studentOr404(req, res); if (!u) return;
  for (const s of db.prepare('SELECT stored_name FROM submissions WHERE user_id=? AND stored_name!=\'\'').all(u.id)) {
    try { fs.unlinkSync(path.join(UPLOAD_DIR, path.basename(s.stored_name))); } catch (e) { /* ok */ }
  }
  db.prepare('DELETE FROM users WHERE id=?').run(u.id);
  okTo(res, '/admin/alunos', 'Aluno excluído.');
});


// ---------- Pedidos de matrícula (formulário público) ----------
r.get('/matriculas', (req, res) => {
  const st = ['new', 'approved', 'rejected'].includes(req.query.s) ? req.query.s : 'new';
  const rows = db.prepare('SELECT * FROM enrollment_requests WHERE status=? ORDER BY id DESC LIMIT 300').all(st);
  const counts = Object.fromEntries(db.prepare('SELECT status, COUNT(*) n FROM enrollment_requests GROUP BY status').all().map((x) => [x.status, x.n]));
  const titles = Object.fromEntries(db.prepare('SELECT id,title FROM courses').all().map((c) => [c.id, c.title]));
  const tabs = [['new', 'Novos'], ['approved', 'Aprovados'], ['rejected', 'Recusados']];
  res.send(page(req, {
    title: 'Matrículas', active: 'matriculas',
    body: html`<div class="row"><h1>Pedidos de matrícula</h1><a class="btn primary" href="/admin/matriculas/nova">Nova matrícula</a></div>
      <p class="muted">Link público do formulário para divulgar: <strong>${baseUrl(req)}/matricula</strong> (para um curso específico: <code>/matricula?curso=NÚMERO</code>)</p>
      <p>${tabs.map(([k, l]) => html`<a class="btn small ${st === k ? 'primary' : ''}" href="/admin/matriculas?s=${k}">${l} (${counts[k] || 0})</a> `)}</p>
      ${rows.length ? html`<div class="table-wrap"><table><thead><tr><th>Data</th><th>Nome</th><th>Contacto</th><th>Cursos pedidos</th><th></th></tr></thead><tbody>
        ${rows.map((q) => html`<tr><td>${fmtDateTime(q.created_at)}</td><td><strong>${q.name}</strong><br><span class="muted small">${q.country}</span></td>
          <td>${q.email}<br><span class="muted small">${q.phone}</span></td>
          <td>${JSON.parse(q.courses).map((i) => titles[i] || '(curso removido)').join('; ')}</td>
          <td><a class="btn small primary" href="/admin/matriculas/${q.id}">Abrir</a></td></tr>`)}</tbody></table></div>` : html`<div class="card"><p>Nada por aqui.</p></div>`}`,
  }));
});

const reqOr404 = (req, res) => {
  const q = db.prepare('SELECT * FROM enrollment_requests WHERE id=?').get(num(req.params.id) || 0);
  if (!q) errorPage(req, res, 404, 'Pedido não encontrado.');
  return q;
};

r.get('/matriculas/:id', (req, res) => {
  const q = reqOr404(req, res); if (!q) return;
  const ids = new Set(JSON.parse(q.courses));
  const all = db.prepare('SELECT id,title,price_text,published FROM courses ORDER BY title').all();
  const existing = db.prepare("SELECT id,name FROM users WHERE email=?").get(q.email);
  res.send(page(req, {
    title: 'Pedido de matrícula', active: 'matriculas',
    body: html`<p><a href="/admin/matriculas">← Matrículas</a></p><h1>${q.name}</h1>
      <div class="cols"><div class="main stack">
        <div class="card"><dl class="small">
          <p><strong>E-mail:</strong> ${q.email}</p><p><strong>Telefone/WhatsApp:</strong> ${q.phone}</p><p><strong>País:</strong> ${q.country}</p>
          ${q.profession ? html`<p><strong>Profissão/empresa:</strong> ${q.profession}</p>` : ''}
          <p><strong>Idioma do pedido:</strong> ${q.lang.toUpperCase()} · <strong>Enviado:</strong> ${fmtDateTime(q.created_at)}</p>
          ${q.message ? html`<p><strong>Mensagem:</strong><br>${q.message}</p>` : ''}</dl></div>
        ${q.status === 'new' ? html`<div class="card"><h2>Aprovar e criar o acesso</h2>
          ${existing ? html`<div class="notice">Já existe um aluno com este e-mail (${existing.name}). Os cursos serão liberados na conta dele, sem criar senha nova.</div>` : html`<p class="muted small">Será criada uma conta com este e-mail e uma senha automática, que aparece uma única vez para você enviar ao aluno.</p>`}
          <form method="post" action="/admin/matriculas/${q.id}/aprovar">
            <div class="field"><strong>Cursos a liberar (confirme o pagamento antes)</strong><div class="checks">${all.map((c) => html`<label><input type="checkbox" name="course" value="${c.id}" ${ids.has(c.id) ? 'checked' : ''}> ${c.title}${c.price_text ? ' · ' + c.price_text : ''}${c.published ? '' : ' (rascunho)'}</label>`)}</div></div>
            ${payFields}
            <button class="btn primary" type="submit">Aprovar e liberar acesso</button></form></div>
          <div class="card"><h2>Recusar</h2><form method="post" action="/admin/matriculas/${q.id}/recusar">
            <div class="field"><label for="an">Motivo (só para vocês)</label><input id="an" name="admin_note" type="text" maxlength="300"></div>
            <button class="btn danger" type="submit">Recusar pedido</button></form></div>`
          : html`<div class="card"><p>Situação: <strong>${q.status === 'approved' ? 'Aprovado' : 'Recusado'}</strong>${q.handled_at ? ' em ' + fmtDateTime(q.handled_at) : ''}.${q.admin_note ? ' ' + q.admin_note : ''}</p>
            ${q.user_id ? html`<p><a class="btn" href="/admin/alunos/${q.user_id}">Ver aluno</a></p>` : ''}</div>`}
      </div></div>`,
  }));
});

r.post('/matriculas/:id/aprovar', (req, res) => {
  const q = reqOr404(req, res); if (!q) return;
  if (q.status !== 'new') return bad(res, '/admin/matriculas/' + q.id, 'Este pedido já foi tratado.');
  const b = req.body || {};
  const ids = [].concat(b.course || []).map(num).filter(Boolean);
  if (!ids.length) return bad(res, '/admin/matriculas/' + q.id, 'Marque pelo menos um curso para liberar.');
  let user = db.prepare('SELECT * FROM users WHERE email=?').get(q.email);
  let password = null;
  if (user && user.role !== 'student') return bad(res, '/admin/matriculas/' + q.id, 'Este e-mail pertence a um administrador.');
  if (!user) {
    password = A.genPassword();
    const info = db.prepare('INSERT INTO users(name,email,password_hash,role,must_change) VALUES(?,?,?,?,1)').run(q.name, q.email, A.hashPassword(password), 'student');
    user = { id: info.lastInsertRowid, name: q.name, email: q.email };
  }
  for (const cid of ids) db.prepare('INSERT OR IGNORE INTO enrollments(user_id,course_id) SELECT ?,id FROM courses WHERE id=?').run(user.id, cid);
  recordPayment(user.id, ids.length === 1 ? ids[0] : null, b);
  db.prepare("UPDATE enrollment_requests SET status='approved', user_id=?, handled_at=CURRENT_TIMESTAMP WHERE id=?").run(user.id, q.id);
  if (password) return credentialsPage(req, res, { title: 'Matrícula aprovada', user, password });
  okTo(res, '/admin/alunos/' + user.id, 'Matrícula aprovada: cursos liberados na conta existente.');
});

r.post('/matriculas/:id/recusar', (req, res) => {
  const q = reqOr404(req, res); if (!q) return;
  if (q.status !== 'new') return bad(res, '/admin/matriculas/' + q.id, 'Este pedido já foi tratado.');
  db.prepare("UPDATE enrollment_requests SET status='rejected', admin_note=?, handled_at=CURRENT_TIMESTAMP WHERE id=?").run(str((req.body || {}).admin_note, 300), q.id);
  okTo(res, '/admin/matriculas', 'Pedido recusado.');
});

module.exports = r;
require('./admin4')(r, { bad, okTo, str });
require('./admin5')(r, { bad, okTo, str });
require('./admin2')(r, { money, bad, okTo, str, emailOk, CURRENCIES });
require('./admin3')(r, { bad, okTo, str });
