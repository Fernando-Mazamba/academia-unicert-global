'use strict';
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { db, getSetting, setSetting, UPLOAD_DIR } = require('../lib/db');
const { num, colorOk } = require('../lib/data');
const mail = require('../lib/mail');
const { html, page, errorPage, fmtDateTime, fmtDate, embedFor } = require('../lib/views');

module.exports = function (r, { money, bad, okTo, str, emailOk, CURRENCIES }) {
  const upload = multer({
    storage: multer.diskStorage({ destination: UPLOAD_DIR, filename: (req, f, cb) => cb(null, crypto.randomBytes(16).toString('hex') + '.pdf') }),
    limits: { fileSize: 80 * 1024 * 1024, files: 1 },
    fileFilter: (req, f, cb) => cb(null, /\.pdf$/i.test(f.originalname)),
  });

  const courseOr404 = (req, res) => {
    const c = db.prepare('SELECT * FROM courses WHERE id=?').get(num(req.params.id) || 0);
    if (!c) errorPage(req, res, 404, 'Curso não encontrado.');
    return c;
  };

  // ---------- Cursos ----------
  r.get('/cursos', (req, res) => {
    const rows = db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM lessons l WHERE l.course_id=c.id) nl,
      (SELECT COUNT(*) FROM enrollments e WHERE e.course_id=c.id) ne FROM courses c ORDER BY c.id DESC`).all();
    res.send(page(req, {
      title: 'Cursos', active: 'cursos',
      body: html`<div class="row"><h1>Cursos</h1></div>
      <div class="cols"><div class="main">
        ${rows.length ? html`<div class="table-wrap"><table><thead><tr><th>Curso</th><th>Área</th><th>Modalidade</th><th>Aulas</th><th>Alunos</th><th>Preço</th><th>Situação</th></tr></thead><tbody>
          ${rows.map((c) => html`<tr><td><a href="/admin/cursos/${c.id}"><strong>${c.title}</strong></a></td><td>${c.category}</td><td>${{ async: 'Assíncrono', live: 'Ao vivo', hybrid: 'Híbrido' }[c.modality] || 'Assíncrono'} · ${String(c.lang || 'pt').toUpperCase()}</td><td>${c.nl}</td><td>${c.ne}</td><td>${c.price_text}</td>
            <td>${c.published ? html`<span class="badge ok">Publicado</span>` : html`<span class="badge off">Rascunho</span>`}</td></tr>`)}</tbody></table></div>` : html`<div class="card"><p>Nenhum curso ainda. Crie o primeiro ao lado.</p></div>`}
      </div>
      <aside class="side card"><h2>Novo curso</h2><form method="post" action="/admin/cursos">
        <div class="field"><label for="t">Título</label><input id="t" name="title" type="text" maxlength="160" required></div>
        <button class="btn primary" type="submit">Criar curso</button></form></aside></div>`,
    }));
  });

  r.post('/cursos', (req, res) => {
    const title = str((req.body || {}).title, 160);
    if (!title) return bad(res, '/admin/cursos', 'Informe o título do curso.');
    const info = db.prepare('INSERT INTO courses(title) VALUES(?)').run(title);
    okTo(res, '/admin/cursos/' + info.lastInsertRowid, 'Curso criado. Complete os dados, adicione aulas e publique.');
  });

  r.get('/cursos/:id', (req, res) => {
    const c = courseOr404(req, res); if (!c) return;
    const lessons = db.prepare('SELECT * FROM lessons WHERE course_id=? ORDER BY position,id').all(c.id);
    const mats = db.prepare('SELECT m.*, l.title ltitle FROM materials m LEFT JOIN lessons l ON l.id=m.lesson_id WHERE m.course_id=? ORDER BY m.id').all(c.id);
    const quiz = db.prepare('SELECT * FROM quizzes WHERE course_id=?').get(c.id);
    const nq = quiz ? db.prepare('SELECT COUNT(*) n FROM questions WHERE quiz_id=?').get(quiz.id).n : 0;
    const ne = db.prepare('SELECT COUNT(*) n FROM enrollments WHERE course_id=?').get(c.id).n;
    res.send(page(req, {
      title: c.title, active: 'cursos',
      body: html`<p><a href="/admin/cursos">← Cursos</a></p>
      <div class="row"><h1>${c.title}</h1><span>${c.published ? html`<span class="badge ok">Publicado</span>` : html`<span class="badge off">Rascunho</span>`}
        <a class="btn small" href="/aluno/curso/${c.id}">Ver como aluno</a> <a class="btn small" href="/forum/curso/${c.id}">Fórum</a></span></div>
      <div class="cols"><div class="main stack">
        <div class="card"><h2>Dados do curso</h2><form method="post" action="/admin/cursos/${c.id}">
          <div class="field"><label for="title">Título</label><input id="title" name="title" type="text" value="${c.title}" maxlength="160" required></div>
          <div class="two">
            <div class="field"><label for="cat">Área</label><input id="cat" name="category" type="text" value="${c.category}" placeholder="Normas ISO, Auditoria, Saúde"></div>
            <div class="field"><label for="lvl">Nível</label><input id="lvl" name="level" type="text" value="${c.level}" placeholder="Iniciante"></div>
            <div class="field"><label for="ins">Instrutor</label><input id="ins" name="instructor" type="text" value="${c.instructor}"></div>
            <div class="field"><label for="wl">Carga horária</label><input id="wl" name="workload" type="text" value="${c.workload}" placeholder="20 horas"></div>
            <div class="field"><label for="cvl">Texto grande da capa</label><input id="cvl" name="cover_label" type="text" maxlength="30" value="${c.cover_label}" placeholder="ISO 45001"></div>
            <div class="field"><label for="pr">Preço (texto exibido)</label><input id="pr" name="price_text" type="text" value="${c.price_text}" placeholder="US$ 100"></div>
            <div class="field"><label for="mo">Modalidade</label><select id="mo" name="modality">${[['async', 'Assíncrono (no ritmo do aluno)'], ['live', 'Ao vivo (aulas em horário marcado)'], ['hybrid', 'Híbrido (gravadas + ao vivo)']].map(([v, l]) => html`<option value="${v}" ${c.modality === v ? 'selected' : ''}>${l}</option>`)}</select></div>
            <div class="field"><label for="cl">Idioma do curso</label><select id="cl" name="lang">${[['pt', 'Português'], ['es', 'Español'], ['en', 'English']].map(([v, l]) => html`<option value="${v}" ${c.lang === v ? 'selected' : ''}>${l}</option>`)}</select></div>
            <div class="field"><label for="we">Peso da prova na nota final (%)</label><input id="we" name="weight_exam" type="number" min="0" max="100" value="${c.weight_exam}"><span class="muted small">O restante vale para os exercícios práticos.</span></div>
            <div class="field"><label for="ma">Presença mínima nas aulas ao vivo (%)</label><input id="ma" name="min_attendance" type="number" min="0" max="100" value="${c.min_attendance}"><span class="muted small">0 = presença não é exigida.</span></div>
            <div class="field"><label for="c1">Cores da capa</label><span style="display:flex;gap:10px"><input id="c1" name="color1" type="color" value="${c.color1}" aria-label="Cor principal"><input name="color2" type="color" value="${c.color2}" aria-label="Cor de detalhe"></span></div>
          </div>
          <div class="field"><label for="desc">Descrição</label><textarea id="desc" name="description" rows="4">${c.description}</textarea></div>
          <div class="field"><label for="learn">O que o aluno vai aprender (um item por linha)</label><textarea id="learn" name="learn" rows="3">${c.learn}</textarea></div>
          <div class="checks field"><label><input type="checkbox" name="sequential" value="1" ${c.sequential ? 'checked' : ''}> Aulas em sequência (o aluno só abre a aula seguinte depois de concluir a anterior)</label>
          <label><input type="checkbox" name="published" value="1" ${c.published ? 'checked' : ''}> Publicado (alunos matriculados conseguem acessar)</label></div>
          <button class="btn primary" type="submit">Salvar dados</button></form></div>

        <div class="card"><h2>Aulas</h2>
          ${lessons.length ? html`<div class="table-wrap"><table><tbody>${lessons.map((l, i) => html`<tr>
            <td style="width:48px">${i + 1}</td><td><a href="/admin/aulas/${l.id}"><strong>${l.title}</strong></a><br><span class="muted small">${l.duration}${l.video_url ? ' · com vídeo' : ' · sem vídeo'}</span></td>
            <td style="white-space:nowrap">
              <form method="post" action="/admin/aulas/${l.id}/mover" class="inline"><input type="hidden" name="dir" value="up"><button class="btn small" type="submit" aria-label="Subir aula" ${i === 0 ? 'disabled' : ''}>↑</button></form>
              <form method="post" action="/admin/aulas/${l.id}/mover" class="inline"><input type="hidden" name="dir" value="down"><button class="btn small" type="submit" aria-label="Descer aula" ${i === lessons.length - 1 ? 'disabled' : ''}>↓</button></form>
              <a class="btn small" href="/admin/aulas/${l.id}">Editar</a></td></tr>`)}</tbody></table></div>` : html`<p class="muted">Nenhuma aula ainda.</p>`}
          <h3 style="margin-top:20px">Adicionar aula</h3>
          <form method="post" action="/admin/cursos/${c.id}/aulas">
            <div class="two"><div class="field"><label for="lt">Título da aula</label><input id="lt" name="title" type="text" maxlength="160" required></div>
            <div class="field"><label for="ld">Duração</label><input id="ld" name="duration" type="text" placeholder="12:30"></div></div>
            <div class="field"><label for="lv">Link do vídeo (YouTube ou Vimeo não listado, ou arquivo .mp4)</label><input id="lv" name="video_url" type="url" placeholder="https://www.youtube.com/watch?v=..."></div>
            <div class="field"><label for="lb">Texto da aula (opcional; use "## Título" e "- item")</label><textarea id="lb" name="body" rows="4"></textarea></div>
            <button class="btn primary" type="submit">Adicionar aula</button></form></div>

        <div class="card"><h2>Materiais em PDF (normas, apostilas)</h2>
          ${mats.length ? html`<div class="table-wrap"><table><tbody>${mats.map((m) => html`<tr><td><strong>${m.title}</strong><br><span class="muted small">${m.original_name} · ${(m.size / 1048576).toFixed(1)} MB · ${m.ltitle ? 'Aula: ' + m.ltitle : 'Geral do curso'}</span></td>
            <td style="white-space:nowrap"><a class="btn small" href="/arquivo/${m.id}" target="_blank" rel="noopener">Abrir</a>
            <form method="post" action="/admin/materiais/${m.id}/excluir" class="inline" data-confirm="Excluir este PDF?"><button class="btn small danger" type="submit">Excluir</button></form></td></tr>`)}</tbody></table></div>` : html`<p class="muted">Nenhum PDF enviado.</p>`}
          <h3 style="margin-top:20px">Enviar PDF</h3>
          <form method="post" action="/admin/cursos/${c.id}/materiais" enctype="multipart/form-data">
            <div class="two"><div class="field"><label for="mt">Nome exibido ao aluno</label><input id="mt" name="title" type="text" maxlength="160" placeholder="ISO 9001:2015 - Requisitos"></div>
            <div class="field"><label for="ml">Onde aparece</label><select id="ml" name="lesson_id"><option value="">Geral do curso</option>${lessons.map((l) => html`<option value="${l.id}">Aula: ${l.title}</option>`)}</select></div></div>
            <div class="field"><label for="mf">Arquivo PDF (até 80 MB)</label><input id="mf" name="file" type="file" accept="application/pdf,.pdf" required></div>
            <button class="btn primary" type="submit">Enviar PDF</button></form>
          <p class="muted small">Atenção: envie apenas documentos que você tem direito de distribuir. Normas ISO são protegidas por direitos autorais.</p></div>
      </div>
      <aside class="side stack">
        <div class="card stack build-cta"><h2>Conteúdo do curso</h2><p class="small muted" style="margin:0">Organize em módulos e envie PDF, imagens e vídeos.</p>
          <a class="btn primary" href="/admin/cursos/${c.id}/conteudo">Montar curso</a></div>
        <div class="card stack"><h2>Prova final</h2>
          <span>${quiz ? `${nq} questões · nota mínima ${quiz.pass_score}%` : 'Ainda não criada.'}</span>
          <a class="btn dark" href="/admin/cursos/${c.id}/prova">${quiz ? 'Editar prova' : 'Criar prova'}</a></div>
        <div class="card stack"><h2>Aulas ao vivo e exercícios</h2>
          <a class="btn" href="/admin/cursos/${c.id}/aovivo">Aulas ao vivo</a>
          <a class="btn" href="/admin/cursos/${c.id}/exercicios">Exercícios práticos</a>
          <a class="btn" href="/admin/cursos/${c.id}/notas">Notas e progresso</a></div>
        <div class="card stack"><h2>Alunos</h2><span>${ne} ${ne === 1 ? 'matriculado' : 'matriculados'}</span><span class="muted small">Para liberar acesso, abra o aluno em Alunos e use "Liberar curso".</span></div>
        <div class="card stack"><h2>Excluir curso</h2><p class="muted small">Apaga aulas, PDFs, prova e fórum deste curso.</p>
          <form method="post" action="/admin/cursos/${c.id}/excluir" data-confirm="Excluir este curso e todo o conteúdo?"><button class="btn danger" type="submit">Excluir curso</button></form></div>
      </aside></div>`,
    }));
  });

  r.post('/cursos/:id', (req, res) => {
    const c = courseOr404(req, res); if (!c) return;
    const b = req.body || {};
    const title = str(b.title, 160);
    if (!title) return bad(res, '/admin/cursos/' + c.id, 'O título é obrigatório.');
    db.prepare(`UPDATE courses SET title=?,category=?,level=?,instructor=?,workload=?,price_text=?,description=?,learn=?,color1=?,color2=?,cover_label=?,published=?,modality=?,lang=?,weight_exam=?,min_attendance=?,sequential=? WHERE id=?`)
      .run(title, str(b.category, 60), str(b.level, 40), str(b.instructor, 100), str(b.workload, 40), str(b.price_text, 40), str(b.description, 4000), str(b.learn, 2000),
        colorOk(b.color1, c.color1), colorOk(b.color2, c.color2), str(b.cover_label, 30), b.published ? 1 : 0,
        ['async', 'live', 'hybrid'].includes(b.modality) ? b.modality : 'async', ['pt', 'es', 'en'].includes(b.lang) ? b.lang : 'pt',
        Math.min(100, Math.max(0, Number(b.weight_exam) || 0)), Math.min(100, Math.max(0, Number(b.min_attendance) || 0)), b.sequential ? 1 : 0, c.id);
    okTo(res, '/admin/cursos/' + c.id, 'Curso salvo.');
  });

  r.post('/cursos/:id/excluir', (req, res) => {
    const c = courseOr404(req, res); if (!c) return;
    for (const m of db.prepare('SELECT stored_name FROM materials WHERE course_id=?').all(c.id)) {
      try { fs.unlinkSync(path.join(UPLOAD_DIR, path.basename(m.stored_name))); } catch (e) { /* já removido */ }
    }
    for (const s of db.prepare('SELECT s.stored_name FROM submissions s JOIN assignments a ON a.id=s.assignment_id WHERE a.course_id=? AND s.stored_name!=\'\'').all(c.id)) {
      try { fs.unlinkSync(path.join(UPLOAD_DIR, path.basename(s.stored_name))); } catch (e) { /* ok */ }
    }
    db.prepare('DELETE FROM courses WHERE id=?').run(c.id);
    okTo(res, '/admin/cursos', 'Curso excluído.');
  });

  // ---------- Aulas ----------
  function lessonFields(b) {
    const v = str(b.video_url, 500);
    if (v && !embedFor(v)) return { error: 'O link do vídeo precisa começar com http:// ou https://.' };
    return { title: str(b.title, 160), duration: str(b.duration, 20), video_url: v, body: str(b.body, 20000) };
  }

  r.post('/cursos/:id/aulas', (req, res) => {
    const c = courseOr404(req, res); if (!c) return;
    const f = lessonFields(req.body || {});
    if (f.error || !f.title) return bad(res, '/admin/cursos/' + c.id, f.error || 'Informe o título da aula.');
    const pos = db.prepare('SELECT COALESCE(MAX(position),0)+1 p FROM lessons WHERE course_id=?').get(c.id).p;
    db.prepare('INSERT INTO lessons(course_id,position,title,duration,video_url,body) VALUES(?,?,?,?,?,?)').run(c.id, pos, f.title, f.duration, f.video_url, f.body);
    okTo(res, '/admin/cursos/' + c.id, 'Aula adicionada.');
  });

  const lessonOr404 = (req, res) => {
    const l = db.prepare('SELECT * FROM lessons WHERE id=?').get(num(req.params.id) || 0);
    if (!l) errorPage(req, res, 404, 'Aula não encontrada.');
    return l;
  };

  r.get('/aulas/:id', (req, res) => {
    const l = lessonOr404(req, res); if (!l) return;
    res.send(page(req, {
      title: 'Editar aula', active: 'cursos', narrow: false,
      body: html`<p><a href="/admin/cursos/${l.course_id}">← Voltar ao curso</a></p><div class="card"><h1>Editar aula</h1>
        <form method="post" action="/admin/aulas/${l.id}">
          <div class="two"><div class="field"><label for="lt">Título</label><input id="lt" name="title" type="text" value="${l.title}" required></div>
          <div class="field"><label for="ld">Duração</label><input id="ld" name="duration" type="text" value="${l.duration}"></div></div>
          <div class="field"><label for="lv">Link do vídeo</label><input id="lv" name="video_url" type="url" value="${l.video_url}"></div>
          <div class="field"><label for="lb">Texto da aula</label><textarea id="lb" name="body" rows="10">${l.body}</textarea></div>
          <button class="btn primary" type="submit">Salvar aula</button> <a class="btn" href="/aluno/aula/${l.id}">Ver como aluno</a></form>
        <form method="post" action="/admin/aulas/${l.id}/excluir" data-confirm="Excluir esta aula?" style="margin-top:20px"><button class="btn danger" type="submit">Excluir aula</button></form></div>`,
    }));
  });

  r.post('/aulas/:id', (req, res) => {
    const l = lessonOr404(req, res); if (!l) return;
    const f = lessonFields(req.body || {});
    if (f.error || !f.title) return bad(res, '/admin/aulas/' + l.id, f.error || 'Informe o título.');
    db.prepare('UPDATE lessons SET title=?,duration=?,video_url=?,body=? WHERE id=?').run(f.title, f.duration, f.video_url, f.body, l.id);
    okTo(res, '/admin/cursos/' + l.course_id, 'Aula salva.');
  });

  r.post('/aulas/:id/excluir', (req, res) => {
    const l = lessonOr404(req, res); if (!l) return;
    for (const m of db.prepare('SELECT stored_name FROM materials WHERE lesson_id=?').all(l.id)) {
      try { fs.unlinkSync(path.join(UPLOAD_DIR, path.basename(m.stored_name))); } catch (e) { /* ok */ }
    }
    db.prepare('DELETE FROM lessons WHERE id=?').run(l.id);
    okTo(res, '/admin/cursos/' + l.course_id, 'Aula excluída.');
  });

  r.post('/aulas/:id/mover', (req, res) => {
    const l = lessonOr404(req, res); if (!l) return;
    const list = db.prepare('SELECT id FROM lessons WHERE course_id=? ORDER BY position,id').all(l.course_id).map((x) => x.id);
    const i = list.indexOf(l.id);
    const j = (req.body || {}).dir === 'up' ? i - 1 : i + 1;
    if (j >= 0 && j < list.length) {
      [list[i], list[j]] = [list[j], list[i]];
      const up = db.prepare('UPDATE lessons SET position=? WHERE id=?');
      db.transaction(() => list.forEach((id, k) => up.run(k + 1, id)))();
    }
    res.redirect('/admin/cursos/' + l.course_id);
  });

  // ---------- PDFs ----------
  r.post('/cursos/:id/materiais', (req, res, next) => {
    upload.single('file')(req, res, (err) => {
      if (err) return bad(res, '/admin/cursos/' + num(req.params.id), 'Falha no envio: ' + err.message);
      next();
    });
  }, (req, res) => {
    const c = courseOr404(req, res);
    if (!c) { if (req.file) fs.unlink(req.file.path, () => {}); return; }
    const back = '/admin/cursos/' + c.id;
    if (!req.file) return bad(res, back, 'Escolha um arquivo PDF.');
    const fd = fs.openSync(req.file.path, 'r');
    const head = Buffer.alloc(5); fs.readSync(fd, head, 0, 5, 0); fs.closeSync(fd);
    if (head.toString() !== '%PDF-') { fs.unlinkSync(req.file.path); return bad(res, back, 'O arquivo não é um PDF válido.'); }
    const orig = Buffer.from(req.file.originalname, 'latin1').toString('utf8').slice(0, 200);
    const lid = num((req.body || {}).lesson_id);
    const lesson = lid && db.prepare('SELECT id FROM lessons WHERE id=? AND course_id=?').get(lid, c.id);
    const title = str((req.body || {}).title, 160) || orig.replace(/\.pdf$/i, '');
    db.prepare('INSERT INTO materials(course_id,lesson_id,title,stored_name,original_name,size) VALUES(?,?,?,?,?,?)')
      .run(c.id, lesson ? lesson.id : null, title, req.file.filename, orig, req.file.size);
    okTo(res, back, 'PDF enviado.');
  });

  r.post('/materiais/:id/excluir', (req, res) => {
    const m = db.prepare('SELECT * FROM materials WHERE id=?').get(num(req.params.id) || 0);
    if (!m) return errorPage(req, res, 404, 'Material não encontrado.');
    try { fs.unlinkSync(path.join(UPLOAD_DIR, path.basename(m.stored_name))); } catch (e) { /* ok */ }
    db.prepare('DELETE FROM materials WHERE id=?').run(m.id);
    okTo(res, '/admin/cursos/' + m.course_id, 'PDF excluído.');
  });

  // ---------- Prova ----------
  r.get('/cursos/:id/prova', (req, res) => {
    const c = courseOr404(req, res); if (!c) return;
    const quiz = db.prepare('SELECT * FROM quizzes WHERE course_id=?').get(c.id);
    const qs = quiz ? db.prepare('SELECT * FROM questions WHERE quiz_id=? ORDER BY position,id').all(quiz.id).map((q) => ({ ...q, options: JSON.parse(q.options) })) : [];
    res.send(page(req, {
      title: 'Prova · ' + c.title, active: 'cursos',
      body: html`<p><a href="/admin/cursos/${c.id}">← ${c.title}</a></p><h1>Prova final</h1>
      <div class="cols"><div class="main stack">
        ${qs.map((q, i) => html`<div class="card"><div class="row"><strong>${i + 1}. ${q.text}</strong><a class="btn small" href="/admin/perguntas/${q.id}">Editar</a></div>
          <ol type="A" class="small">${q.options.map((o, k) => html`<li>${o}${k === q.correct ? html` <span class="badge ok">correta</span>` : ''}</li>`)}</ol></div>`)}
        ${quiz ? html`<div class="card"><h2>Nova questão</h2>
          <form method="post" action="/admin/cursos/${c.id}/prova/perguntas">
            <div class="field"><label for="qt">Enunciado</label><textarea id="qt" name="text" rows="3" maxlength="1500" required></textarea></div>
            <div class="field"><label for="qo">Alternativas (uma por linha, de 2 a 6)</label><textarea id="qo" name="options" rows="5" required></textarea></div>
            <div class="field" style="max-width:260px"><label for="qc">Número da alternativa correta</label><input id="qc" name="correct" type="number" min="1" max="6" value="1" required></div>
            <button class="btn primary" type="submit">Adicionar questão</button></form></div>` : html`<div class="card"><p>Salve as configurações ao lado para começar a adicionar questões.</p></div>`}
      </div>
      <aside class="side card"><h2>Configurações</h2><form method="post" action="/admin/cursos/${c.id}/prova">
        <div class="field"><label for="pt">Título</label><input id="pt" name="title" type="text" value="${quiz ? quiz.title : 'Avaliação final'}" required></div>
        <div class="field"><label for="ps">Nota mínima para aprovação (%)</label><input id="ps" name="pass_score" type="number" min="1" max="100" value="${quiz ? quiz.pass_score : 70}" required></div>
        <div class="field"><label for="pm">Máximo de tentativas (0 = sem limite)</label><input id="pm" name="max_attempts" type="number" min="0" max="50" value="${quiz ? quiz.max_attempts : 0}" required></div>
        <div class="field"><label for="gm">Qual nota vale quando há várias tentativas</label><select id="gm" name="grading_method">${[['highest', 'A melhor nota'], ['last', 'A última tentativa'], ['first', 'A primeira tentativa'], ['average', 'A média das tentativas']].map(([v, l]) => html`<option value="${v}" ${quiz && quiz.grading_method === v ? 'selected' : ''}>${l}</option>`)}</select></div>
        <div class="field"><label for="tl">Tempo limite em minutos (0 = sem limite)</label><input id="tl" name="time_limit" type="number" min="0" max="600" value="${quiz ? quiz.time_limit : 0}"></div>
        <div class="field"><label for="wh">Espera entre tentativas, em horas (0 = sem espera)</label><input id="wh" name="wait_hours" type="number" min="0" max="720" value="${quiz ? quiz.wait_hours : 0}"></div>
        <div class="checks field"><label><input type="checkbox" name="shuffle" value="1" ${!quiz || quiz.shuffle ? 'checked' : ''}> Embaralhar questões e alternativas</label></div>
        <button class="btn primary" type="submit">Salvar configurações</button></form>
        ${quiz && qs.length ? html`<p><a class="btn" href="/aluno/prova/${c.id}">Pré-visualizar a prova</a></p>` : ''}
        <p class="muted small">A prova só libera depois que o aluno conclui todas as aulas. A correção é feita no servidor e o certificado sai quando o aluno é aprovado.</p></aside></div>`,
    }));
  });

  r.post('/cursos/:id/prova', (req, res) => {
    const c = courseOr404(req, res); if (!c) return;
    const b = req.body || {};
    const score = Math.min(100, Math.max(1, Number(b.pass_score) || 70));
    const max = Math.min(50, Math.max(0, Number(b.max_attempts) || 0));
    const title = str(b.title, 120) || 'Avaliação final';
    const method = ['highest', 'last', 'first', 'average'].includes(b.grading_method) ? b.grading_method : 'highest';
    const tl = Math.min(600, Math.max(0, Number(b.time_limit) || 0));
    const wh = Math.min(720, Math.max(0, Number(b.wait_hours) || 0));
    db.prepare(`INSERT INTO quizzes(course_id,title,pass_score,max_attempts,grading_method,time_limit,wait_hours,shuffle) VALUES(?,?,?,?,?,?,?,?)
      ON CONFLICT(course_id) DO UPDATE SET title=excluded.title, pass_score=excluded.pass_score, max_attempts=excluded.max_attempts,
        grading_method=excluded.grading_method, time_limit=excluded.time_limit, wait_hours=excluded.wait_hours, shuffle=excluded.shuffle`).run(c.id, title, score, max, method, tl, wh, b.shuffle ? 1 : 0);
    okTo(res, `/admin/cursos/${c.id}/prova`, 'Configurações salvas.');
  });

  function questionFields(b) {
    const text = str(b.text, 1500);
    const options = String(b.options || '').split('\n').map((s) => s.trim().slice(0, 300)).filter(Boolean);
    const correct = Number(b.correct) - 1;
    if (!text) return { error: 'Escreva o enunciado.' };
    if (options.length < 2 || options.length > 6) return { error: 'Informe de 2 a 6 alternativas, uma por linha.' };
    if (!Number.isInteger(correct) || correct < 0 || correct >= options.length) return { error: 'O número da alternativa correta está fora da lista.' };
    return { text, options: JSON.stringify(options), correct };
  }

  r.post('/cursos/:id/prova/perguntas', (req, res) => {
    const c = courseOr404(req, res); if (!c) return;
    const quiz = db.prepare('SELECT * FROM quizzes WHERE course_id=?').get(c.id);
    const back = `/admin/cursos/${c.id}/prova`;
    if (!quiz) return bad(res, back, 'Salve as configurações da prova primeiro.');
    const f = questionFields(req.body || {});
    if (f.error) return bad(res, back, f.error);
    const pos = db.prepare('SELECT COALESCE(MAX(position),0)+1 p FROM questions WHERE quiz_id=?').get(quiz.id).p;
    db.prepare('INSERT INTO questions(quiz_id,position,text,options,correct) VALUES(?,?,?,?,?)').run(quiz.id, pos, f.text, f.options, f.correct);
    okTo(res, back, 'Questão adicionada.');
  });

  const questionOr404 = (req, res) => {
    const q = db.prepare('SELECT q.*, z.course_id FROM questions q JOIN quizzes z ON z.id=q.quiz_id WHERE q.id=?').get(num(req.params.id) || 0);
    if (!q) errorPage(req, res, 404, 'Questão não encontrada.');
    return q;
  };

  r.get('/perguntas/:id', (req, res) => {
    const q = questionOr404(req, res); if (!q) return;
    const opts = JSON.parse(q.options);
    res.send(page(req, {
      title: 'Editar questão', active: 'cursos',
      body: html`<p><a href="/admin/cursos/${q.course_id}/prova">← Prova</a></p><div class="card"><h1>Editar questão</h1>
        <form method="post" action="/admin/perguntas/${q.id}">
          <div class="field"><label for="qt">Enunciado</label><textarea id="qt" name="text" rows="3" required>${q.text}</textarea></div>
          <div class="field"><label for="qo">Alternativas (uma por linha)</label><textarea id="qo" name="options" rows="6" required>${opts.join('\n')}</textarea></div>
          <div class="field" style="max-width:260px"><label for="qc">Número da alternativa correta</label><input id="qc" name="correct" type="number" min="1" max="6" value="${q.correct + 1}" required></div>
          <button class="btn primary" type="submit">Salvar questão</button></form>
        <form method="post" action="/admin/perguntas/${q.id}/excluir" data-confirm="Excluir esta questão?" style="margin-top:20px"><button class="btn danger" type="submit">Excluir questão</button></form></div>`,
    }));
  });

  r.post('/perguntas/:id', (req, res) => {
    const q = questionOr404(req, res); if (!q) return;
    const f = questionFields(req.body || {});
    if (f.error) return bad(res, '/admin/perguntas/' + q.id, f.error);
    db.prepare('UPDATE questions SET text=?, options=?, correct=? WHERE id=?').run(f.text, f.options, f.correct, q.id);
    okTo(res, `/admin/cursos/${q.course_id}/prova`, 'Questão salva.');
  });

  r.post('/perguntas/:id/excluir', (req, res) => {
    const q = questionOr404(req, res); if (!q) return;
    db.prepare('DELETE FROM questions WHERE id=?').run(q.id);
    okTo(res, `/admin/cursos/${q.course_id}/prova`, 'Questão excluída.');
  });

  // ---------- Pagamentos ----------
  r.get('/pagamentos', (req, res) => {
    const rows = db.prepare(`SELECT p.*, u.name, c.title ctitle FROM payments p JOIN users u ON u.id=p.user_id LEFT JOIN courses c ON c.id=p.course_id ORDER BY p.id DESC LIMIT 500`).all();
    const tot = db.prepare('SELECT currency, SUM(amount) t FROM payments GROUP BY currency').all();
    const students = db.prepare("SELECT id,name FROM users WHERE role='student' ORDER BY name").all();
    const courses = db.prepare('SELECT id,title FROM courses ORDER BY title').all();
    res.send(page(req, {
      title: 'Pagamentos', active: 'pagamentos',
      body: html`<h1>Pagamentos</h1>
      <p class="muted">Registro manual dos pagamentos confirmados. Totais: ${tot.length ? tot.map((x) => money(x.t, x.currency)).join(' · ') : 'nenhum ainda'}</p>
      <div class="cols"><div class="main">
        ${rows.length ? html`<div class="table-wrap"><table><thead><tr><th>Data</th><th>Aluno</th><th>Curso</th><th>Valor</th><th>Forma</th><th></th></tr></thead><tbody>
          ${rows.map((p) => html`<tr><td>${fmtDate(p.created_at)}</td><td><a href="/admin/alunos/${p.user_id}">${p.name}</a></td><td>${p.ctitle || ''}</td><td>${money(p.amount, p.currency)}</td><td>${p.method}${p.note ? html`<br><span class="muted small">${p.note}</span>` : ''}</td>
            <td><form method="post" action="/admin/pagamentos/${p.id}/excluir" data-confirm="Excluir este registro?"><button class="btn small danger" type="submit">Excluir</button></form></td></tr>`)}</tbody></table></div>` : html`<div class="card"><p>Nenhum pagamento registrado.</p></div>`}
      </div>
      <aside class="side card"><h2>Registrar pagamento</h2><form method="post" action="/admin/pagamentos">
        <div class="field"><label for="u">Aluno</label><select id="u" name="user_id" required>${students.map((s) => html`<option value="${s.id}">${s.name}</option>`)}</select></div>
        <div class="field"><label for="c">Curso</label><select id="c" name="course_id"><option value="">—</option>${courses.map((c) => html`<option value="${c.id}">${c.title}</option>`)}</select></div>
        <div class="field"><label for="amount">Valor</label><input id="amount" name="amount" type="text" inputmode="decimal" required></div>
        <div class="field"><label for="currency">Moeda</label><select id="currency" name="currency">${Object.entries(CURRENCIES).map(([k, v]) => html`<option value="${k}">${k} (${v})</option>`)}</select></div>
        <div class="field"><label for="method">Forma</label><input id="method" name="method" type="text" value="Transferência bancária"></div>
        <div class="field"><label for="note">Observação</label><input id="note" name="note" type="text"></div>
        <button class="btn primary" type="submit">Registrar</button></form></aside></div>`,
    }));
  });

  r.post('/pagamentos', (req, res) => {
    const b = req.body || {};
    const uid = num(b.user_id);
    const u = uid && db.prepare("SELECT id FROM users WHERE id=? AND role='student'").get(uid);
    const amount = Number(String(b.amount || '').replace(',', '.'));
    if (!u || !(amount > 0)) return bad(res, '/admin/pagamentos', 'Escolha o aluno e informe um valor maior que zero.');
    const cid = num(b.course_id);
    const course = cid && db.prepare('SELECT id FROM courses WHERE id=?').get(cid);
    db.prepare('INSERT INTO payments(user_id,course_id,amount,currency,method,note) VALUES(?,?,?,?,?,?)')
      .run(u.id, course ? course.id : null, amount, CURRENCIES[b.currency] ? b.currency : 'USD', str(b.method, 60), str(b.note, 200));
    okTo(res, '/admin/pagamentos', 'Pagamento registrado.');
  });

  r.post('/pagamentos/:id/excluir', (req, res) => {
    db.prepare('DELETE FROM payments WHERE id=?').run(num(req.params.id) || 0);
    okTo(res, '/admin/pagamentos', 'Registro excluído.');
  });

  // ---------- Resultados ----------
  r.get('/resultados', (req, res) => {
    const atts = db.prepare(`SELECT a.*, u.name, c.title FROM attempts a JOIN users u ON u.id=a.user_id JOIN quizzes z ON z.id=a.quiz_id JOIN courses c ON c.id=z.course_id WHERE a.status='finished' ORDER BY a.id DESC LIMIT 300`).all();
    const certs = db.prepare(`SELECT ce.*, u.name, u.email, c.title FROM certificates ce JOIN users u ON u.id=ce.user_id JOIN courses c ON c.id=ce.course_id ORDER BY ce.id DESC LIMIT 300`).all();
    res.send(page(req, {
      title: 'Resultados', active: 'resultados',
      body: html`<h1>Resultados</h1>
      <h2>Provas</h2>${atts.length ? html`<div class="table-wrap"><table><thead><tr><th>Data</th><th>Aluno</th><th>Curso</th><th>Nota</th><th></th></tr></thead><tbody>
        ${atts.map((a) => html`<tr><td>${fmtDateTime(a.finished_at || a.created_at)}</td><td><a href="/admin/alunos/${a.user_id}">${a.name}</a></td><td>${a.title}</td><td>${a.score}%</td><td>${a.passed ? html`<span class="badge ok">Aprovado</span>` : html`<span class="badge warn">Reprovado</span>`} <a href="/aluno/resultado/${a.id}">ver</a></td></tr>`)}</tbody></table></div>` : html`<div class="card"><p>Nenhuma prova feita ainda.</p></div>`}
      <div class="row" style="margin-top:28px"><h2>Alunos aptos ao certificado</h2><a class="btn" href="/admin/resultados/aptos.csv">Baixar lista (CSV)</a></div>
      <p class="muted small">A plataforma não emite certificados. Aqui está a lista de quem cumpriu todos os requisitos, com a nota final, para vocês emitirem os certificados à parte.</p>
      ${certs.length ? html`<div class="table-wrap"><table><thead><tr><th>Concluído em</th><th>Aluno</th><th>E-mail</th><th>Curso</th><th>Nota final</th></tr></thead><tbody>
        ${certs.map((c) => html`<tr><td>${fmtDate(c.issued_at)}</td><td><a href="/admin/alunos/${c.user_id}">${c.name}</a></td><td>${c.email}</td><td>${c.title}</td><td>${c.final_grade !== null && c.final_grade !== undefined ? c.final_grade + '%' : '—'}</td></tr>`)}</tbody></table></div>` : html`<div class="card"><p>Ninguém concluiu um curso ainda.</p></div>`}`,
    }));
  });

  r.get('/resultados/aptos.csv', (req, res) => {
    const rows = db.prepare(`SELECT ce.issued_at, ce.final_grade, u.name, u.email, c.title FROM certificates ce JOIN users u ON u.id=ce.user_id JOIN courses c ON c.id=ce.course_id ORDER BY ce.id`).all();
    const cell = (v) => { let x = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(x)) x = "'" + x; return '"' + x.replace(/"/g, '""') + '"'; };
    const lines = [['Aluno', 'E-mail', 'Curso', 'Nota final (%)', 'Concluído em (UTC)'].map(cell).join(',')];
    for (const x of rows) lines.push([x.name, x.email, x.title, x.final_grade === null ? '' : x.final_grade, x.issued_at].map(cell).join(','));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="alunos-aptos-certificado.csv"');
    res.send('\ufeff' + lines.join('\r\n'));
  });

  // ---------- Configurações ----------
  r.get('/configuracoes', (req, res) => {
    res.send(page(req, {
      title: 'Configurações', active: 'config', narrow: true,
      body: html`<div class="card"><h1>Configurações</h1><form method="post" action="/admin/configuracoes">
        <div class="field"><label for="pn">Nome da plataforma</label><input id="pn" name="platform_name" type="text" value="${getSetting('platform_name', 'Academia Unicert Global')}" required></div>
        <div class="field"><label for="sc">Contato de suporte (aparece no rodapé)</label><input id="sc" name="support_contact" type="text" value="${getSetting('support_contact', '')}" placeholder="WhatsApp +000 000 000 000 · suporte@seudominio.com"></div>
        <h2 style="margin-top:22px">Tutor (botão "Contactar o tutor")</h2>
        <p class="muted small">Aparece para os alunos em todas as páginas. Deixe tudo em branco para esconder o botão.</p>
        <div class="field"><label for="tn">Nome do tutor</label><input id="tn" name="tutor_name" type="text" maxlength="100" value="${getSetting('tutor_name', '')}"></div>
        <div class="field"><label for="tw">WhatsApp (com código do país, só números)</label><input id="tw" name="tutor_whatsapp" type="text" inputmode="tel" maxlength="30" value="${getSetting('tutor_whatsapp', '')}" placeholder="595981123456"></div>
        <div class="field"><label for="tp">Telefone para mostrar (opcional)</label><input id="tp" name="tutor_phone" type="text" maxlength="40" value="${getSetting('tutor_phone', '')}" placeholder="+595 981 123 456"></div>
        <div class="field"><label for="te">E-mail do tutor</label><input id="te" name="tutor_email" type="email" maxlength="120" value="${getSetting('tutor_email', '')}"></div>
        <h2 style="margin-top:22px">Certificado em PDF</h2>
        <div class="grid2"><div class="field"><label for="sn">Nome de quem assina</label><input id="sn" name="signer_name" type="text" maxlength="100" value="${getSetting('signer_name', '')}"></div>
        <div class="field"><label for="st">Cargo</label><input id="st" name="signer_title" type="text" maxlength="100" value="${getSetting('signer_title', '')}" placeholder="Diretor Académico"></div></div>
        <h2 style="margin-top:22px">E-mails automáticos</h2>
        <p class="muted small">Estado do envio (SMTP): ${mail.enabled() ? html`<span class="badge ok">configurado</span>` : html`<span class="badge warn">não configurado</span>`}${mail.enabled() ? '' : ' — veja o README (variáveis SMTP_*). Sem isto, a recuperação de senha por e-mail fica desligada e use o link manual na ficha do aluno.'}</p>
        <div class="field"><label for="ne">E-mail da equipa para avisos (novos pedidos de matrícula)</label><input id="ne" name="notify_email" type="email" maxlength="120" value="${getSetting('notify_email', '')}"></div>
        <button class="btn primary" type="submit">Salvar</button></form>
        ${mail.enabled() ? html`<form method="post" action="/admin/configuracoes/teste-email" style="margin-top:12px"><button class="btn" type="submit">Enviar e-mail de teste</button></form>` : ''}</div>`,
    }));
  });

  r.post('/configuracoes/teste-email', async (req, res) => {
    const to = getSetting('notify_email', '') || req.user.email;
    const sent = await mail.send({ to, subject: 'Teste de e-mail', text: 'Se recebeu esta mensagem, o envio de e-mails da plataforma está a funcionar.' });
    if (sent) okTo(res, '/admin/configuracoes', 'E-mail de teste enviado para ' + to); else bad(res, '/admin/configuracoes', 'Falhou o envio. Confira as variáveis SMTP.');
  });

  r.post('/configuracoes', (req, res) => {
    const b = req.body || {};
    setSetting('platform_name', str(b.platform_name, 80) || 'Academia Unicert Global');
    setSetting('support_contact', str(b.support_contact, 200));
    setSetting('notify_email', emailOk(str(b.notify_email, 120)) ? str(b.notify_email, 120) : '');
    setSetting('signer_name', str(b.signer_name, 100));
    setSetting('signer_title', str(b.signer_title, 100));
    setSetting('tutor_name', str(b.tutor_name, 100));
    setSetting('tutor_whatsapp', str(b.tutor_whatsapp, 30).replace(/[^\d]/g, ''));
    setSetting('tutor_phone', str(b.tutor_phone, 40));
    setSetting('tutor_email', emailOk(str(b.tutor_email, 120)) ? str(b.tutor_email, 120) : '');
    okTo(res, '/admin/configuracoes', 'Configurações salvas.');
  });
};
