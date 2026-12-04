'use strict';
// Montador de cursos (módulos, aulas, materiais) e gestão de certificados emitidos.
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const QRCode = require('qrcode');
const { db, UPLOAD_DIR } = require('../lib/db');
const { num } = require('../lib/data');
const { inspect, ACCEPT } = require('../lib/files');
const { html, raw, page, errorPage, fmtDate, fmtDateTime } = require('../lib/views');

const baseUrl = (req) => (process.env.BASE_URL || `${req.protocol}://${req.headers.host}`).replace(/\/$/, '');
const KIND_LABEL = { pdf: 'PDF', image: 'Imagem', video: 'Vídeo', audio: 'Áudio', file: 'Arquivo' };
const KIND_ICON = {
  pdf: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 13h6M9 17h6"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-8 8"/>',
  video: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9.500v5l4.500-2.500z"/>',
  audio: '<path d="M9 18V6l10-2v12"/><circle cx="6.500" cy="18" r="2.500"/><circle cx="16.500" cy="16" r="2.500"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
};
const kindIcon = (k) => raw(`<svg class="kind-ico k-${k}" viewBox="0 0 24 24" aria-hidden="true">${KIND_ICON[k] || KIND_ICON.file}</svg>`);
const mb = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

module.exports = function (r, { bad, okTo, str }) {
  const upload = multer({
    storage: multer.diskStorage({ destination: UPLOAD_DIR, filename: (req, f, cb) => cb(null, crypto.randomBytes(16).toString('hex') + '.tmp') }),
    limits: { fileSize: 500 * 1024 * 1024, files: 20 },
  });

  const courseOr404 = (req, res) => {
    const c = db.prepare('SELECT * FROM courses WHERE id=?').get(num(req.params.id) || 0);
    if (!c) errorPage(req, res, 404, 'Curso não encontrado.');
    return c;
  };
  const modOr404 = (req, res) => {
    const m = db.prepare('SELECT * FROM modules WHERE id=?').get(num(req.params.id) || 0);
    if (!m) errorPage(req, res, 404, 'Módulo não encontrado.');
    return m;
  };

  // ============ Montador de curso ============
  function chips(mats) {
    const c = {};
    for (const m of mats) c[m.kind] = (c[m.kind] || 0) + 1;
    return Object.entries(c).map(([k, n]) => html`<span class="chip">${kindIcon(k)}${n} ${KIND_LABEL[k] || k}</span>`);
  }

  r.get('/cursos/:id/conteudo', (req, res) => {
    const c = courseOr404(req, res); if (!c) return;
    const mods = db.prepare('SELECT * FROM modules WHERE course_id=? ORDER BY position,id').all(c.id);
    const lessons = db.prepare('SELECT * FROM lessons WHERE course_id=? ORDER BY position,id').all(c.id);
    const mats = db.prepare('SELECT * FROM materials WHERE course_id=? ORDER BY id').all(c.id);
    const general = mats.filter((m) => !m.lesson_id);
    const groups = [{ id: null, title: 'Aulas sem módulo', description: '', items: lessons.filter((l) => !l.module_id || !mods.find((m) => m.id === l.module_id)) },
      ...mods.map((m) => ({ ...m, items: lessons.filter((l) => l.module_id === m.id) }))];
    const nFiles = mats.length;
    const lessonRow = (l, i, arr) => html`<li class="b-lesson">
      <span class="b-grip" aria-hidden="true">⋮⋮</span>
      <div class="b-main"><a href="/admin/aulas/${l.id}"><strong>${l.title}</strong></a>
        <span class="b-meta">${l.duration ? l.duration + ' · ' : ''}${l.video_url ? 'vídeo por link' : 'sem link de vídeo'}${l.body ? ' · com texto' : ''}</span>
        <span class="b-chips">${chips(mats.filter((m) => m.lesson_id === l.id))}</span></div>
      <span class="b-act">
        <form method="post" action="/admin/aulas/${l.id}/mover" class="inline"><input type="hidden" name="dir" value="up"><input type="hidden" name="volta" value="conteudo"><button class="btn small" type="submit" aria-label="Subir" ${i === 0 ? 'disabled' : ''}>↑</button></form>
        <form method="post" action="/admin/aulas/${l.id}/mover" class="inline"><input type="hidden" name="dir" value="down"><input type="hidden" name="volta" value="conteudo"><button class="btn small" type="submit" aria-label="Descer" ${i === arr.length - 1 ? 'disabled' : ''}>↓</button></form>
        <a class="btn small primary" href="/admin/aulas/${l.id}#materiais">Materiais</a></span></li>`;
    res.send(page(req, {
      title: 'Montar curso · ' + c.title, active: 'cursos',
      body: html`<p><a href="/admin/cursos/${c.id}">← ${c.title}</a></p>
      <div class="page-head"><div><h1>Montar curso</h1><p class="muted" style="margin:0">${mods.length} módulo(s) · ${lessons.length} aula(s) · ${nFiles} arquivo(s)</p></div>
        <span style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn" href="/aluno/curso/${c.id}" target="_blank" rel="noopener">Ver como aluno</a><a class="btn" href="/admin/cursos/${c.id}">Dados do curso</a></span></div>
      <div class="cols"><div class="main stack">
        ${groups.map((g) => (g.id === null && !g.items.length) ? '' : html`<section class="b-module card">
          <header class="b-head">
            ${g.id === null ? html`<div><h2>${g.title}</h2><p class="muted small" style="margin:0">Mova estas aulas para um módulo abrindo a aula e escolhendo o módulo.</p></div>` : html`
            <form method="post" action="/admin/modulos/${g.id}" class="b-edit">
              <span class="b-num">${mods.findIndex((m) => m.id === g.id) + 1}</span>
              <div style="flex:1;min-width:200px"><input name="title" type="text" value="${g.title}" maxlength="160" aria-label="Título do módulo" required>
                <input name="description" type="text" value="${g.description}" maxlength="400" placeholder="Descrição curta do módulo (opcional)" aria-label="Descrição do módulo" style="margin-top:6px"></div>
              <button class="btn small" type="submit">Salvar</button></form>
            <span class="b-act">
              <form method="post" action="/admin/modulos/${g.id}/mover" class="inline"><input type="hidden" name="dir" value="up"><button class="btn small" type="submit" aria-label="Subir módulo" ${mods[0].id === g.id ? 'disabled' : ''}>↑</button></form>
              <form method="post" action="/admin/modulos/${g.id}/mover" class="inline"><input type="hidden" name="dir" value="down"><button class="btn small" type="submit" aria-label="Descer módulo" ${mods[mods.length - 1].id === g.id ? 'disabled' : ''}>↓</button></form>
              <form method="post" action="/admin/modulos/${g.id}/excluir" class="inline" data-confirm="Excluir o módulo? As aulas ficam no curso, sem módulo."><button class="btn small danger" type="submit">Excluir</button></form></span>`}
          </header>
          ${g.items.length ? html`<ul class="b-list">${g.items.map((l, i, arr) => lessonRow(l, i, arr))}</ul>` : html`<p class="muted b-empty">Módulo vazio. Adicione a primeira aula abaixo.</p>`}
          ${g.id !== null ? html`<form method="post" action="/admin/modulos/${g.id}/aulas" class="b-add"><input name="title" type="text" maxlength="160" placeholder="+ Título da nova aula" aria-label="Título da nova aula" required><button class="btn small primary" type="submit">Adicionar aula</button></form>` : ''}
        </section>`)}
        <section class="card b-newmod"><h2>Novo módulo</h2>
          <form method="post" action="/admin/cursos/${c.id}/modulos" class="b-add"><input name="title" type="text" maxlength="160" placeholder="Ex.: Módulo 1 – Introdução à norma" aria-label="Título do módulo" required><button class="btn primary" type="submit">Criar módulo</button></form></section>
      </div>
      <aside class="side stack">
        <div class="card stack"><h2>Materiais gerais</h2><p class="muted small" style="margin:0">Arquivos do curso inteiro (normas, apostilas, modelos).</p>
          ${general.length ? html`<ul class="f-list">${general.map((m) => fileRow(m))}</ul>` : html`<p class="muted small">Nenhum arquivo geral.</p>`}
          ${uploadForm(c.id, null)}</div>
        <div class="card stack"><h2>Dica</h2><p class="small muted" style="margin:0">PDF, imagens (PNG, JPG, WEBP, GIF), vídeos (MP4, WEBM), áudio (MP3), Word, PowerPoint, Excel e ZIP. Até 500 MB por arquivo. Vídeos grandes também podem ir por link do YouTube ou Vimeo (não listado).</p></div>
      </aside></div>`,
    }));
  });

  function fileRow(m) {
    return html`<li class="f-row">${kindIcon(m.kind)}<div class="f-main"><strong>${m.title}</strong><span class="muted small">${m.original_name} · ${mb(m.size)}</span></div>
      <span class="b-act"><a class="btn small" href="/arquivo/${m.id}" target="_blank" rel="noopener">Abrir</a>
      <form method="post" action="/admin/materiais/${m.id}/excluir" class="inline" data-confirm="Excluir este arquivo?"><input type="hidden" name="volta" value="${'/admin/' + (m.lesson_id ? 'aulas/' + m.lesson_id : 'cursos/' + m.course_id + '/conteudo')}"><button class="btn small danger" type="submit" aria-label="Excluir">✕</button></form></span></li>`;
  }
  function uploadForm(courseId, lessonId) {
    return html`<form method="post" action="/admin/cursos/${courseId}/arquivos" enctype="multipart/form-data" class="dz-form">
      <input type="hidden" name="lesson_id" value="${lessonId || ''}">
      <label class="dropzone" data-dropzone><input type="file" name="files" multiple accept="${ACCEPT}" required>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3"/></svg>
        <strong>Arraste os arquivos para aqui</strong><span>ou clique para escolher (vários de uma vez)</span><span class="dz-names" aria-live="polite"></span></label>
      <button class="btn primary" type="submit" data-busy="Enviando...">Enviar arquivos</button></form>`;
  }

  r.post('/cursos/:id/modulos', (req, res) => {
    const c = courseOr404(req, res); if (!c) return;
    const title = str((req.body || {}).title, 160);
    if (!title) return bad(res, `/admin/cursos/${c.id}/conteudo`, 'Informe o título do módulo.');
    const pos = db.prepare('SELECT COALESCE(MAX(position),0)+1 p FROM modules WHERE course_id=?').get(c.id).p;
    db.prepare('INSERT INTO modules(course_id,position,title) VALUES(?,?,?)').run(c.id, pos, title);
    okTo(res, `/admin/cursos/${c.id}/conteudo`, 'Módulo criado.');
  });
  r.post('/modulos/:id', (req, res) => {
    const m = modOr404(req, res); if (!m) return;
    const title = str((req.body || {}).title, 160);
    if (!title) return bad(res, `/admin/cursos/${m.course_id}/conteudo`, 'Informe o título do módulo.');
    db.prepare('UPDATE modules SET title=?, description=? WHERE id=?').run(title, str((req.body || {}).description, 400), m.id);
    okTo(res, `/admin/cursos/${m.course_id}/conteudo`, 'Módulo salvo.');
  });
  r.post('/modulos/:id/mover', (req, res) => {
    const m = modOr404(req, res); if (!m) return;
    const list = db.prepare('SELECT id FROM modules WHERE course_id=? ORDER BY position,id').all(m.course_id).map((x) => x.id);
    const i = list.indexOf(m.id), j = (req.body || {}).dir === 'up' ? i - 1 : i + 1;
    if (j >= 0 && j < list.length) {
      [list[i], list[j]] = [list[j], list[i]];
      const up = db.prepare('UPDATE modules SET position=? WHERE id=?');
      db.transaction(() => list.forEach((id, k) => up.run(k + 1, id)))();
    }
    res.redirect(`/admin/cursos/${m.course_id}/conteudo`);
  });
  r.post('/modulos/:id/excluir', (req, res) => {
    const m = modOr404(req, res); if (!m) return;
    db.prepare('UPDATE lessons SET module_id=NULL WHERE module_id=?').run(m.id);
    db.prepare('DELETE FROM modules WHERE id=?').run(m.id);
    okTo(res, `/admin/cursos/${m.course_id}/conteudo`, 'Módulo excluído. As aulas continuam no curso.');
  });
  r.post('/modulos/:id/aulas', (req, res) => {
    const m = modOr404(req, res); if (!m) return;
    const title = str((req.body || {}).title, 160);
    if (!title) return bad(res, `/admin/cursos/${m.course_id}/conteudo`, 'Informe o título da aula.');
    const pos = db.prepare('SELECT COALESCE(MAX(position),0)+1 p FROM lessons WHERE course_id=?').get(m.course_id).p;
    const info = db.prepare('INSERT INTO lessons(course_id,position,title,module_id) VALUES(?,?,?,?)').run(m.course_id, pos, title, m.id);
    res.redirect(`/admin/aulas/${info.lastInsertRowid}?ok=` + encodeURIComponent('Aula criada. Agora anexe os materiais.') + '#materiais');
  });

  // ============ Envio de arquivos (vários de uma vez) ============
  r.post('/cursos/:id/arquivos', (req, res, next) => {
    upload.array('files', 20)(req, res, (err) => {
      if (err) return bad(res, '/admin/cursos/' + num(req.params.id) + '/conteudo', 'Falha no envio: ' + (err.code === 'LIMIT_FILE_SIZE' ? 'arquivo maior que 500 MB.' : err.message));
      next();
    });
  }, (req, res) => {
    const c = courseOr404(req, res);
    const files = req.files || [];
    if (!c) { files.forEach((f) => fs.unlink(f.path, () => {})); return; }
    const lid = num((req.body || {}).lesson_id);
    const lesson = lid && db.prepare('SELECT id FROM lessons WHERE id=? AND course_id=?').get(lid, c.id);
    const back = lesson ? `/admin/aulas/${lesson.id}` : `/admin/cursos/${c.id}/conteudo`;
    if (!files.length) return bad(res, back, 'Escolha pelo menos um arquivo.');
    let okN = 0; const rejected = [];
    const ins = db.prepare('INSERT INTO materials(course_id,lesson_id,title,stored_name,original_name,size,kind) VALUES(?,?,?,?,?,?,?)');
    for (const f of files) {
      const orig = Buffer.from(f.originalname, 'latin1').toString('utf8').slice(0, 200);
      const info = inspect(f.path, orig);
      if (!info) { fs.unlink(f.path, () => {}); rejected.push(orig); continue; }
      const stored = f.filename.replace(/\.tmp$/, '') + '.' + info.ext;
      fs.renameSync(f.path, path.join(UPLOAD_DIR, stored));
      ins.run(c.id, lesson ? lesson.id : null, orig.replace(/\.[a-z0-9]{2,5}$/i, ''), stored, orig, f.size, info.kind);
      okN++;
    }
    const msg = `${okN} arquivo(s) enviado(s).` + (rejected.length ? ` Recusados (tipo não aceito ou arquivo inválido): ${rejected.join(', ')}.` : '');
    if (!okN) return bad(res, back, msg);
    okTo(res, back + (lesson ? '' : ''), msg);
  });

  r.post('/materiais/:id/renomear', (req, res) => {
    const m = db.prepare('SELECT * FROM materials WHERE id=?').get(num(req.params.id) || 0);
    if (!m) return errorPage(req, res, 404, 'Material não encontrado.');
    const t = str((req.body || {}).title, 160);
    if (t) db.prepare('UPDATE materials SET title=? WHERE id=?').run(t, m.id);
    okTo(res, m.lesson_id ? '/admin/aulas/' + m.lesson_id : `/admin/cursos/${m.course_id}/conteudo`, 'Nome atualizado.');
  });



  // ============ Página da aula (substitui a versão simples) ============
  const { embedFor } = require('../lib/views');
  const lessonOr404 = (req, res) => {
    const l = db.prepare('SELECT * FROM lessons WHERE id=?').get(num(req.params.id) || 0);
    if (!l) errorPage(req, res, 404, 'Aula não encontrada.');
    return l;
  };
  r.get('/aulas/:id', (req, res) => {
    const l = lessonOr404(req, res); if (!l) return;
    const mods = db.prepare('SELECT * FROM modules WHERE course_id=? ORDER BY position,id').all(l.course_id);
    const mats = db.prepare('SELECT * FROM materials WHERE lesson_id=? ORDER BY id').all(l.id);
    res.send(page(req, {
      title: 'Editar aula', active: 'cursos',
      body: html`<p><a href="/admin/cursos/${l.course_id}/conteudo">← Voltar à montagem do curso</a></p>
      <div class="page-head"><h1>${l.title}</h1><a class="btn" href="/aluno/aula/${l.id}" target="_blank" rel="noopener">Ver como aluno</a></div>
      <div class="cols"><div class="main stack">
        <div class="card"><h2>Conteúdo da aula</h2>
          <form method="post" action="/admin/aulas/${l.id}">
            <div class="two"><div class="field"><label for="lt">Título</label><input id="lt" name="title" type="text" value="${l.title}" maxlength="160" required></div>
            <div class="field"><label for="ld">Duração</label><input id="ld" name="duration" type="text" value="${l.duration}" placeholder="12:30"></div>
            <div class="field"><label for="lm">Módulo</label><select id="lm" name="module_id"><option value="">Sem módulo</option>${mods.map((m) => html`<option value="${m.id}" ${l.module_id === m.id ? 'selected' : ''}>${m.title}</option>`)}</select></div></div>
            <div class="field"><label for="lv">Link do vídeo (YouTube ou Vimeo não listado). Para vídeo em arquivo, envie em Materiais ao lado.</label><input id="lv" name="video_url" type="url" value="${l.video_url}"></div>
            <div class="field"><label for="lb">Texto da aula (use "## Título" e "- item")</label><textarea id="lb" name="body" rows="12">${l.body}</textarea></div>
            <button class="btn primary" type="submit">Salvar aula</button></form></div>
        <div class="card"><h2>Excluir aula</h2><form method="post" action="/admin/aulas/${l.id}/excluir" data-confirm="Excluir esta aula e os arquivos dela?"><button class="btn danger" type="submit">Excluir aula</button></form></div>
      </div>
      <aside class="side stack" id="materiais">
        <div class="card stack"><h2>Materiais da aula</h2>
          ${mats.length ? html`<ul class="f-list">${mats.map((m) => html`${fileRow(m)}
            <li class="f-rename"><form method="post" action="/admin/materiais/${m.id}/renomear"><input name="title" type="text" value="${m.title}" maxlength="160" aria-label="Nome exibido ao aluno"><button class="btn small" type="submit">Renomear</button></form></li>`)}</ul>` : html`<p class="muted small">Nenhum arquivo nesta aula ainda.</p>`}
          ${uploadForm(l.course_id, l.id)}
          <p class="muted small" style="margin:0">Envie apenas o que você tem direito de distribuir. Normas ISO têm direitos autorais.</p></div>
      </aside></div>`,
    }));
  });
  r.post('/aulas/:id', (req, res) => {
    const l = lessonOr404(req, res); if (!l) return;
    const b = req.body || {};
    const title = str(b.title, 160);
    const v = str(b.video_url, 500);
    if (!title) return bad(res, '/admin/aulas/' + l.id, 'Informe o título.');
    if (v && !embedFor(v)) return bad(res, '/admin/aulas/' + l.id, 'O link do vídeo precisa começar com http:// ou https://.');
    const mid = num(b.module_id);
    const mod = mid && db.prepare('SELECT id FROM modules WHERE id=? AND course_id=?').get(mid, l.course_id);
    db.prepare('UPDATE lessons SET title=?,duration=?,video_url=?,body=?,module_id=? WHERE id=?').run(title, str(b.duration, 20), v, str(b.body, 20000), mod ? mod.id : null, l.id);
    okTo(res, '/admin/aulas/' + l.id, 'Aula salva.');
  });
  r.post('/aulas/:id/mover', (req, res) => {
    const l = lessonOr404(req, res); if (!l) return;
    const same = db.prepare('SELECT id, position FROM lessons WHERE course_id=? AND COALESCE(module_id,0)=? ORDER BY position,id').all(l.course_id, l.module_id || 0);
    const i = same.findIndex((x) => x.id === l.id), j = (req.body || {}).dir === 'up' ? i - 1 : i + 1;
    if (j >= 0 && j < same.length) {
      const a = same[i], b2 = same[j];
      const up = db.prepare('UPDATE lessons SET position=? WHERE id=?');
      db.transaction(() => { up.run(b2.position, a.id); up.run(a.position, b2.id); })();
    }
    res.redirect(`/admin/cursos/${l.course_id}/conteudo`);
  });
  r.post('/materiais/:id/excluir', (req, res) => {
    const m = db.prepare('SELECT * FROM materials WHERE id=?').get(num(req.params.id) || 0);
    if (!m) return errorPage(req, res, 404, 'Material não encontrado.');
    try { fs.unlinkSync(path.join(UPLOAD_DIR, path.basename(m.stored_name))); } catch (e) { /* ok */ }
    db.prepare('DELETE FROM materials WHERE id=?').run(m.id);
    const back = String((req.body || {}).volta || '');
    okTo(res, /^\/admin\/(aulas\/\d+|cursos\/\d+(\/conteudo)?)$/.test(back) ? back : '/admin/cursos/' + m.course_id, 'Arquivo excluído.');
  });

  // ============ Certificados emitidos ============
  const newCode = () => crypto.randomBytes(8).toString('hex').toUpperCase().slice(0, 12).replace(/(.{4})(.{4})(.{4})/, '$1-$2-$3');
  const today = () => new Date().toISOString().slice(0, 10);

  r.get('/certificados', (req, res) => {
    const rows = db.prepare(`SELECT ce.*, u.name, u.email, c.title, c.workload FROM certificates ce JOIN users u ON u.id=ce.user_id JOIN courses c ON c.id=ce.course_id ORDER BY ce.id DESC LIMIT 500`).all();
    const pend = rows.filter((x) => x.status === 'pending');
    const done = rows.filter((x) => x.status !== 'pending');
    const students = db.prepare("SELECT id,name,email FROM users WHERE role='student' ORDER BY name").all();
    const courses = db.prepare('SELECT id,title FROM courses ORDER BY title').all();
    const url = baseUrl(req) + '/verificar';
    res.send(page(req, {
      title: 'Certificados', active: 'certificados',
      body: html`<div class="page-head"><div><h1>Certificados</h1><p class="muted" style="margin:0">Os certificados são criados por vocês, fora da plataforma. Aqui se registra cada certificado emitido para que qualquer pessoa possa verificá-lo.</p></div>
        <a class="btn" href="/admin/certificados.csv">Baixar emitidos (CSV)</a></div>
      <div class="card verify-box"><div><strong>Página pública de verificação</strong><br><a href="/verificar" target="_blank" rel="noopener">${url}</a>
        <p class="muted small" style="margin:6px 0 0">Coloque o <strong>código</strong> e o <strong>QR code</strong> de cada certificado no documento. Quem escanear verá se ele é autêntico.</p></div></div>
      <h2 class="sec-title" style="margin-top:28px">Aptos, aguardando emissão (${pend.length})</h2>
      ${pend.length ? html`<div class="table-wrap"><table><thead><tr><th>Concluiu em</th><th>Aluno</th><th>Curso</th><th>Nota</th><th>Código</th><th></th></tr></thead><tbody>
        ${pend.map((x) => html`<tr><td>${fmtDate(x.issued_at)}</td><td><a href="/admin/alunos/${x.user_id}">${x.name}</a><br><span class="muted small">${x.email}</span></td><td>${x.title}</td><td>${x.final_grade !== null && x.final_grade !== undefined ? x.final_grade + '%' : '—'}</td>
          <td><code>${x.code}</code></td><td><form method="post" action="/admin/certificados/${x.id}/emitir"><button class="btn small primary" type="submit">Marcar como emitido</button></form></td></tr>`)}</tbody></table></div>`
        : html`<div class="card empty">Ninguém aguardando. Quando um aluno cumprir todos os requisitos, aparece aqui.</div>`}
      <h2 class="sec-title" style="margin-top:28px">Emitidos (${done.length})</h2>
      ${done.length ? html`<div class="table-wrap"><table><thead><tr><th>Emitido em</th><th>Aluno</th><th>Curso</th><th>Código</th><th>Situação</th><th></th></tr></thead><tbody>
        ${done.map((x) => html`<tr><td>${x.issued_on || fmtDate(x.issued_at)}</td><td>${x.name}<br><span class="muted small">${x.email}</span></td><td>${x.title}</td>
          <td><code>${x.code}</code></td><td>${x.status === 'issued' ? html`<span class="badge ok">Válido</span>` : html`<span class="badge warn">Revogado</span>`}</td>
          <td style="white-space:nowrap"><a class="btn small" href="/certificado/${x.id}/pdf" target="_blank" rel="noopener">PDF</a> <a class="btn small" href="/admin/certificados/${x.id}">QR e link</a>
          <form method="post" action="/admin/certificados/${x.id}/${x.status === 'issued' ? 'revogar' : 'reativar'}" class="inline" ${x.status === 'issued' ? raw('data-confirm="Revogar? A verificação passará a mostrar certificado revogado."') : ''}><button class="btn small ${x.status === 'issued' ? 'danger' : ''}" type="submit">${x.status === 'issued' ? 'Revogar' : 'Reativar'}</button></form></td></tr>`)}</tbody></table></div>`
        : html`<div class="card empty">Nenhum certificado emitido ainda.</div>`}
      <h2 class="sec-title" style="margin-top:28px">Registrar certificado manualmente</h2>
      <div class="card"><p class="muted small" style="margin-top:0">Para quem já recebeu certificado antes da plataforma, ou concluiu fora dela.</p>
        <form method="post" action="/admin/certificados/registrar"><div class="two">
          <div class="field"><label for="ru">Aluno</label><select id="ru" name="user_id" required><option value="">Escolha...</option>${students.map((s) => html`<option value="${s.id}">${s.name} · ${s.email}</option>`)}</select></div>
          <div class="field"><label for="rc">Curso</label><select id="rc" name="course_id" required><option value="">Escolha...</option>${courses.map((s) => html`<option value="${s.id}">${s.title}</option>`)}</select></div>
          <div class="field"><label for="rd">Data de emissão</label><input id="rd" name="issued_on" type="date" value="${today()}" required></div>
          <div class="field"><label for="rh">Carga horária (opcional)</label><input id="rh" name="hours" type="text" maxlength="40" placeholder="40 horas"></div></div>
          <button class="btn primary" type="submit">Registrar e gerar código</button></form></div>`,
    }));
  });

  r.post('/certificados/:id/emitir', (req, res) => {
    const x = db.prepare('SELECT * FROM certificates WHERE id=?').get(num(req.params.id) || 0);
    if (!x) return errorPage(req, res, 404, 'Certificado não encontrado.');
    db.prepare("UPDATE certificates SET status='issued', issued_on=? WHERE id=?").run(today(), x.id);
    res.redirect('/admin/certificados/' + x.id);
  });
  for (const [act, st] of [['revogar', 'revoked'], ['reativar', 'issued']]) {
    r.post(`/certificados/:id/${act}`, (req, res) => {
      const x = db.prepare('SELECT * FROM certificates WHERE id=?').get(num(req.params.id) || 0);
      if (!x) return errorPage(req, res, 404, 'Certificado não encontrado.');
      db.prepare('UPDATE certificates SET status=? WHERE id=?').run(st, x.id);
      okTo(res, '/admin/certificados', st === 'revoked' ? 'Certificado revogado.' : 'Certificado reativado.');
    });
  }
  r.post('/certificados/registrar', (req, res) => {
    const b = req.body || {};
    const u = db.prepare("SELECT id FROM users WHERE id=? AND role='student'").get(num(b.user_id) || 0);
    const c = db.prepare('SELECT id,workload FROM courses WHERE id=?').get(num(b.course_id) || 0);
    if (!u || !c) return bad(res, '/admin/certificados', 'Escolha o aluno e o curso.');
    const d = /^\d{4}-\d{2}-\d{2}$/.test(b.issued_on || '') ? b.issued_on : today();
    const have = db.prepare('SELECT * FROM certificates WHERE user_id=? AND course_id=?').get(u.id, c.id);
    if (have) {
      db.prepare("UPDATE certificates SET status='issued', issued_on=?, hours=? WHERE id=?").run(d, str(b.hours, 40), have.id);
      return res.redirect('/admin/certificados/' + have.id);
    }
    let code, tries = 0;
    do { code = newCode(); tries++; } while (db.prepare('SELECT 1 FROM certificates WHERE code=?').get(code) && tries < 5);
    const info = db.prepare("INSERT INTO certificates(user_id,course_id,code,status,issued_on,hours) VALUES(?,?,?,'issued',?,?)").run(u.id, c.id, code, d, str(b.hours, 40));
    res.redirect('/admin/certificados/' + info.lastInsertRowid);
  });

  r.get('/certificados/:id', async (req, res) => {
    const x = db.prepare(`SELECT ce.*, u.name, c.title FROM certificates ce JOIN users u ON u.id=ce.user_id JOIN courses c ON c.id=ce.course_id WHERE ce.id=?`).get(num(req.params.id) || 0);
    if (!x) return errorPage(req, res, 404, 'Certificado não encontrado.');
    const link = `${baseUrl(req)}/verificar/${x.code}`;
    const qr = await QRCode.toString(link, { type: 'svg', margin: 1, width: 260 });
    res.send(page(req, {
      title: 'Certificado ' + x.code, active: 'certificados', narrow: true,
      body: html`<p><a href="/admin/certificados">← Certificados</a></p>
      <div class="card stack" style="text-align:center">
        <span class="badge ${x.status === 'issued' ? 'ok' : x.status === 'pending' ? '' : 'warn'}" style="align-self:center">${x.status === 'issued' ? 'Emitido · válido' : x.status === 'pending' ? 'Apto · ainda não emitido' : 'Revogado'}</span>
        <h1 style="margin:0">${x.name}</h1><p class="muted" style="margin:0">${x.title}</p>
        <div class="qr-box">${raw(qr)}</div>
        <div><span class="muted small">Código do certificado</span><br><code class="big-code">${x.code}</code></div>
        <a href="${link}" target="_blank" rel="noopener" class="small" style="word-break:break-all">${link}</a>
        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap"><a class="btn primary" href="/certificado/${x.id}/pdf" target="_blank" rel="noopener">Abrir certificado (PDF)</a><a class="btn" href="/verificar/${x.code}/qr.svg" download="qr-${x.code}.svg">Baixar QR (SVG)</a><a class="btn" href="/verificar/${x.code}/qr.png" download="qr-${x.code}.png">Baixar QR (PNG)</a></div>
        ${x.status === 'pending' ? html`<form method="post" action="/admin/certificados/${x.id}/emitir"><button class="btn primary" type="submit">Marcar como emitido</button></form>` : ''}
        <p class="muted small" style="margin:0">Coloque o código e o QR no certificado que vocês criarem. Quem escanear verá os dados e se o certificado é válido.</p>
      </div>`,
    }));
  });

  r.get('/certificados.csv', (req, res) => {
    const rows = db.prepare(`SELECT ce.*, u.name, u.email, c.title FROM certificates ce JOIN users u ON u.id=ce.user_id JOIN courses c ON c.id=ce.course_id WHERE ce.status!='pending' ORDER BY ce.id`).all();
    const cell = (v) => { let x = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(x)) x = "'" + x; return '"' + x.replace(/"/g, '""') + '"'; };
    const lines = [['Código', 'Aluno', 'E-mail', 'Curso', 'Emitido em', 'Situação'].map(cell).join(',')];
    for (const x of rows) lines.push([x.code, x.name, x.email, x.title, x.issued_on || x.issued_at, x.status === 'issued' ? 'Válido' : 'Revogado'].map(cell).join(','));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="certificados-emitidos.csv"');
    res.send('﻿' + lines.join('\r\n'));
  });
};
