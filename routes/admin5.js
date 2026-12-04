'use strict';
// Presença na plataforma: dias de acesso e tempo online de cada aluno (para tutores e administradores).
const { db } = require('../lib/db');
const { num } = require('../lib/data');
const { avatar } = require('../lib/avatar');
const { html, page, errorPage, fmtDate } = require('../lib/views');

const TZ = process.env.TIMEZONE || 'America/Asuncion';
const dayOf = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
const hhmm = (ms) => new Date(ms).toLocaleTimeString('pt-PT', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
const dmy = (d) => d.split('-').reverse().join('/');
const dateOk = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
function dur(sec) {
  sec = Math.round(sec || 0);
  if (sec < 60) return sec > 0 ? '< 1 min' : '0 min';
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`;
}
const csvCell = (v) => { let s = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };

function range(q) {
  const today = dayOf(Date.now());
  const ate = dateOk(q.ate) ? q.ate : today;
  const de = dateOk(q.de) ? q.de : dayOf(Date.now() - 29 * 86400000);
  return de <= ate ? { de, ate } : { de: ate, ate: de };
}

function rows(rg, courseId) {
  const cf = courseId ? 'AND a.course_id=?' : '';
  const ef = courseId ? 'AND EXISTS (SELECT 1 FROM enrollments e WHERE e.user_id=u.id AND e.course_id=?)' : '';
  const args = [rg.de, rg.ate].concat(courseId ? [courseId, courseId] : []);
  return db.prepare(`SELECT u.id,u.name,u.email,u.photo,u.phone,u.last_login,
      COUNT(DISTINCT a.day) days, COALESCE(SUM(a.seconds),0) secs, MAX(a.last_at) last
    FROM users u LEFT JOIN activity a ON a.user_id=u.id AND a.day BETWEEN ? AND ? ${cf}
    WHERE u.role='student' AND u.active=1 ${ef}
    GROUP BY u.id ORDER BY secs DESC, u.name`).all(...args);
}

module.exports = function (r) {
  r.get('/presenca', (req, res) => {
    const rg = range(req.query);
    const courseId = num(req.query.curso) || 0;
    const courses = db.prepare('SELECT id,title FROM courses ORDER BY title').all();
    let list = rows(rg, courseId);
    const cutoff = Date.now() - 7 * 86400000;
    // "Parado" = sem sinal de presença nos últimos 7 dias (nunca entrou também conta)
    const lastAny = Object.fromEntries(db.prepare('SELECT user_id, MAX(last_at) last FROM activity GROUP BY user_id').all().map((x) => [x.user_id, x.last]));
    list.forEach((x) => { x.lastAny = lastAny[x.id] || null; x.idle = !x.lastAny || x.lastAny < cutoff; x.idleDays = x.lastAny ? Math.floor((Date.now() - x.lastAny) / 86400000) : null; });
    const idleN = list.filter((x) => x.idle).length;
    const onlyIdle = req.query.parados === '1';
    if (onlyIdle) list = list.filter((x) => x.idle);
    const totalSecs = list.reduce((a, x) => a + x.secs, 0);
    const activeN = list.filter((x) => x.days > 0).length;
    const qs = `de=${rg.de}&ate=${rg.ate}&curso=${courseId}`;
    const wa = (x) => { const n = String(x.phone || '').replace(/\D/g, ''); return n.length >= 8 ? `https://wa.me/${n}?text=${encodeURIComponent('Olá, ' + x.name.split(' ')[0] + '! Notámos que não tem entrado na Academia Unicert Global. Posso ajudar com alguma dúvida?')}` : ''; };
    res.send(page(req, {
      title: 'Presença', active: 'presenca',
      body: html`<div class="row"><h1>Presença na plataforma</h1><a class="btn" href="/admin/presenca.csv?${qs}">Baixar (CSV)</a></div>
        <p class="muted">Dias em que cada aluno entrou e quanto tempo ficou na plataforma. O tempo conta só enquanto a aba está aberta e visível. A presença nas aulas ao vivo marca-se em cada aula ao vivo, dentro do curso.</p>
        <form method="get" action="/admin/presenca" class="card filters">
          <div class="field"><label for="de">De</label><input id="de" name="de" type="date" value="${rg.de}"></div>
          <div class="field"><label for="ate">Até</label><input id="ate" name="ate" type="date" value="${rg.ate}"></div>
          <div class="field"><label for="curso">Curso</label><select id="curso" name="curso"><option value="0">Todos</option>${courses.map((c) => html`<option value="${c.id}" ${c.id === courseId ? 'selected' : ''}>${c.title}</option>`)}</select></div>
          <div class="checks field" style="margin:0"><label><input type="checkbox" name="parados" value="1" ${onlyIdle ? 'checked' : ''}> Só quem não entra há 7+ dias</label></div>
          <button class="btn primary" type="submit">Filtrar</button>
        </form>
        ${idleN ? html`<div class="notice warn" role="status"><strong>${idleN}</strong> aluno(s) sem entrar há 7 dias ou mais. <a href="/admin/presenca?${qs}&parados=1">Ver só estes</a></div>` : ''}
        <div class="kpis"><div class="kpi"><b>${activeN}/${list.length}</b><span>Alunos que entraram</span></div>
          <div class="kpi"><b>${dur(totalSecs)}</b><span>Tempo total</span></div>
          <div class="kpi"><b>${list.length ? dur(totalSecs / list.length) : '0 min'}</b><span>Média por aluno</span></div></div>
        ${list.length ? html`<div class="table-wrap"><table><thead><tr><th>Aluno</th><th>Dias com acesso</th><th>Tempo na plataforma</th><th>Último acesso</th><th></th></tr></thead><tbody>
          ${list.map((x) => html`<tr><td><div class="person">${avatar(x, 'md')}<div><a href="/admin/presenca/${x.id}?${qs}"><strong>${x.name}</strong></a><br><span class="muted small">${x.email}</span></div></div></td>
            <td>${x.days}</td><td>${dur(x.secs)}</td><td>${x.lastAny ? dmy(dayOf(x.lastAny)) + ' ' + hhmm(x.lastAny) : html`<span class="muted">nunca entrou</span>`}
              ${x.idle ? html`<br><span class="badge warn">${x.idleDays === null ? 'nunca entrou' : 'parado há ' + x.idleDays + ' dias'}</span>` : ''}</td>
            <td style="white-space:nowrap"><a class="btn small" href="/admin/presenca/${x.id}?${qs}">Ver dias</a>${x.idle && wa(x) ? html` <a class="btn small" href="${wa(x)}" target="_blank" rel="noopener">WhatsApp</a>` : ''}</td></tr>`)}
        </tbody></table></div>` : html`<div class="card"><p>Nenhum aluno encontrado.</p></div>`}`,
    }));
  });

  r.get('/presenca.csv', (req, res) => {
    const rg = range(req.query);
    const list = rows(rg, num(req.query.curso) || 0);
    const out = ['Aluno,E-mail,WhatsApp,Dias com acesso,Tempo (min),Último acesso'].concat(list.map((x) =>
      [x.name, x.email, x.phone || '', x.days, Math.round(x.secs / 60), x.last ? dayOf(x.last) + ' ' + hhmm(x.last) : ''].map(csvCell).join(',')));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="presenca-${rg.de}_${rg.ate}.csv"`);
    res.send('﻿' + out.join('\r\n'));
  });

  r.get('/presenca/:id', (req, res) => {
    const u = db.prepare("SELECT * FROM users WHERE id=? AND role='student'").get(num(req.params.id) || 0);
    if (!u) return errorPage(req, res, 404, 'Aluno não encontrado.');
    const rg = range(req.query);
    const days = db.prepare(`SELECT a.day, SUM(a.seconds) secs, SUM(a.visits) visits, MIN(a.first_at) first, MAX(a.last_at) last,
        GROUP_CONCAT(DISTINCT c.title) courses
      FROM activity a LEFT JOIN courses c ON c.id=a.course_id
      WHERE a.user_id=? AND a.day BETWEEN ? AND ? GROUP BY a.day ORDER BY a.day DESC`).all(u.id, rg.de, rg.ate);
    const byCourse = db.prepare(`SELECT COALESCE(c.title,'Fora de um curso') title, SUM(a.seconds) secs, COUNT(DISTINCT a.day) days
      FROM activity a LEFT JOIN courses c ON c.id=a.course_id WHERE a.user_id=? AND a.day BETWEEN ? AND ? GROUP BY a.course_id ORDER BY secs DESC`).all(u.id, rg.de, rg.ate);
    const live = db.prepare(`SELECT s.title, s.starts_at, c.title ctitle, (SELECT 1 FROM attendance a WHERE a.session_id=s.id AND a.user_id=?) present
      FROM live_sessions s JOIN courses c ON c.id=s.course_id JOIN enrollments e ON e.course_id=s.course_id AND e.user_id=?
      WHERE datetime(s.starts_at) <= datetime('now') ORDER BY s.starts_at DESC LIMIT 50`).all(u.id, u.id);
    const total = days.reduce((a, x) => a + x.secs, 0);
    const qs = `de=${rg.de}&ate=${rg.ate}&curso=${num(req.query.curso) || 0}`;
    res.send(page(req, {
      title: 'Presença · ' + u.name, active: 'presenca',
      body: html`<p><a href="/admin/presenca?${qs}">← Presença</a></p>
        <div class="row"><div class="person">${avatar(u, 'lg')}<div><h1 style="margin:0">${u.name}</h1><span class="muted">${u.email}</span></div></div>
          <a class="btn" href="/admin/alunos/${u.id}">Ficha do aluno</a></div>
        <form method="get" action="/admin/presenca/${u.id}" class="card filters">
          <div class="field"><label for="de">De</label><input id="de" name="de" type="date" value="${rg.de}"></div>
          <div class="field"><label for="ate">Até</label><input id="ate" name="ate" type="date" value="${rg.ate}"></div>
          <button class="btn primary" type="submit">Filtrar</button></form>
        <div class="kpis"><div class="kpi"><b>${days.length}</b><span>Dias com acesso</span></div>
          <div class="kpi"><b>${dur(total)}</b><span>Tempo total</span></div>
          <div class="kpi"><b>${days.length ? dur(total / days.length) : '0 min'}</b><span>Média por dia ativo</span></div></div>
        <div class="cols"><div class="main stack">
          <div class="card"><h2>Dia a dia</h2>${days.length ? html`<div class="table-wrap"><table><thead><tr><th>Data</th><th>Tempo</th><th>Entradas</th><th>Primeiro / último sinal</th><th>Cursos</th></tr></thead><tbody>
            ${days.map((d) => html`<tr><td><strong>${dmy(d.day)}</strong></td><td>${dur(d.secs)}</td><td>${d.visits}</td><td>${hhmm(d.first)} – ${hhmm(d.last)}</td><td class="small">${d.courses || '—'}</td></tr>`)}
          </tbody></table></div>` : html`<p class="muted">Sem acessos neste período.</p>`}</div>
        </div>
        <aside class="side stack">
          <div class="card"><h2>Por curso</h2>${byCourse.length ? html`<div class="table-wrap"><table><tbody>${byCourse.map((c) => html`<tr><td>${c.title}</td><td>${c.days} d</td><td>${dur(c.secs)}</td></tr>`)}</tbody></table></div>` : html`<p class="muted">—</p>`}</div>
          <div class="card"><h2>Aulas ao vivo</h2>${live.length ? html`<div class="table-wrap"><table><tbody>${live.map((s) => html`<tr><td>${s.title}<br><span class="muted small">${s.ctitle} · ${fmtDate(s.starts_at)}</span></td><td>${s.present ? html`<span class="badge ok">Presente</span>` : html`<span class="badge warn">Faltou</span>`}</td></tr>`)}</tbody></table></div>` : html`<p class="muted">Nenhuma aula ao vivo realizada.</p>`}</div>
        </aside></div>`,
    }));
  });
};
