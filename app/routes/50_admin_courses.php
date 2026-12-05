<?php
// Admin: cursos, aulas, PDFs e prova.

function course_or_404(string $id): array
{
    $c = DB::one('SELECT * FROM courses WHERE id=?', [num($id) ?: 0]);
    if (!$c) http_error(404, 'Curso não encontrado.');
    return $c;
}
function sel_opts(array $opts, $cur): string { $o = ''; foreach ($opts as $v => $l) $o .= '<option value="' . h($v) . '"' . ($cur == $v ? ' selected' : '') . '>' . h($l) . '</option>'; return $o; }
function upload_error_msg(string $code): string { return ['big' => 'O arquivo é maior que o limite permitido.', 'type' => 'Tipo de arquivo não aceito.', 'none' => 'Escolha um arquivo.'][$code] ?? 'Falha no envio.'; }

admin_route('GET', '/admin/cursos', function () {
    $rows = DB::all('SELECT c.*, (SELECT COUNT(*) FROM lessons l WHERE l.course_id=c.id) nl, (SELECT COUNT(*) FROM enrollments e WHERE e.course_id=c.id) ne FROM courses c ORDER BY c.id DESC');
    $mods = ['async' => 'Assíncrono', 'live' => 'Ao vivo', 'hybrid' => 'Híbrido'];
    ob_start(); ?>
    <div class="row"><h1>Cursos</h1></div>
    <div class="cols"><div class="main">
      <?php if ($rows): ?><div class="table-wrap"><table><thead><tr><th>Curso</th><th>Área</th><th>Modalidade</th><th>Aulas</th><th>Alunos</th><th>Preço</th><th>Situação</th></tr></thead><tbody>
        <?php foreach ($rows as $c): ?><tr><td><a href="/admin/cursos/<?= (int) $c['id'] ?>"><strong><?= h($c['title']) ?></strong></a></td><td><?= h($c['category']) ?></td><td><?= h($mods[$c['modality']] ?? 'Assíncrono') ?> · <?= h(strtoupper($c['lang'] ?: 'pt')) ?></td><td><?= (int) $c['nl'] ?></td><td><?= (int) $c['ne'] ?></td><td><?= h($c['price_text']) ?></td>
          <td><?= $c['published'] ? '<span class="badge ok">Publicado</span>' : '<span class="badge off">Rascunho</span>' ?></td></tr><?php endforeach; ?></tbody></table></div>
      <?php else: ?><div class="card"><p>Nenhum curso ainda. Crie o primeiro ao lado.</p></div><?php endif; ?></div>
      <aside class="side card"><h2>Novo curso</h2><form method="post" action="/admin/cursos"><div class="field"><label for="t">Título</label><input id="t" name="title" type="text" maxlength="160" required></div><button class="btn primary" type="submit">Criar curso</button></form></aside></div>
    <?php render(['title' => 'Cursos', 'active' => 'cursos']);
});
admin_route('POST', '/admin/cursos', function () {
    $title = clip(post('title'), 160);
    if (!$title) adm_back('/admin/cursos', 'Informe o título do curso.');
    $id = DB::insert('courses', ['title' => $title, 'description' => '', 'learn' => '', 'created_at' => now_utc()]);
    adm_back('/admin/cursos/' . $id, 'Curso criado. Complete os dados, adicione aulas e publique.', true);
});

admin_route('GET', '/admin/cursos/{id}', function ($a) {
    $c = course_or_404($a['id']); $cid = (int) $c['id'];
    $lessons = DB::all('SELECT * FROM lessons WHERE course_id=? ORDER BY position,id', [$cid]);
    $mats = DB::all('SELECT m.*, l.title ltitle FROM materials m LEFT JOIN lessons l ON l.id=m.lesson_id WHERE m.course_id=? ORDER BY m.id', [$cid]);
    $quiz = DB::one('SELECT * FROM quizzes WHERE course_id=?', [$cid]);
    $nq = $quiz ? (int) DB::val('SELECT COUNT(*) FROM questions WHERE quiz_id=?', [$quiz['id']]) : 0;
    $ne = (int) DB::val('SELECT COUNT(*) FROM enrollments WHERE course_id=?', [$cid]);
    ob_start(); ?>
    <p><a href="/admin/cursos">← Cursos</a></p>
    <div class="row"><h1><?= h($c['title']) ?></h1><span><?= $c['published'] ? '<span class="badge ok">Publicado</span>' : '<span class="badge off">Rascunho</span>' ?>
      <a class="btn small" href="/aluno/curso/<?= $cid ?>">Ver como aluno</a> <a class="btn small" href="/forum/curso/<?= $cid ?>">Fórum</a></span></div>
    <div class="cols"><div class="main stack">
      <div class="card"><h2>Dados do curso</h2><form method="post" action="/admin/cursos/<?= $cid ?>">
        <div class="field"><label for="title">Título</label><input id="title" name="title" type="text" value="<?= h($c['title']) ?>" maxlength="160" required></div>
        <div class="two">
          <div class="field"><label for="cat">Área</label><input id="cat" name="category" type="text" value="<?= h($c['category']) ?>" placeholder="Normas ISO, Auditoria, Saúde"></div>
          <div class="field"><label for="lvl">Nível</label><input id="lvl" name="level" type="text" value="<?= h($c['level']) ?>" placeholder="Iniciante"></div>
          <div class="field"><label for="ins">Instrutor</label><input id="ins" name="instructor" type="text" value="<?= h($c['instructor']) ?>"></div>
          <div class="field"><label for="wl">Carga horária</label><input id="wl" name="workload" type="text" value="<?= h($c['workload']) ?>" placeholder="20 horas"></div>
          <div class="field"><label for="cvl">Texto grande da capa</label><input id="cvl" name="cover_label" type="text" maxlength="30" value="<?= h($c['cover_label']) ?>" placeholder="ISO 45001"></div>
          <div class="field"><label for="pr">Preço (texto exibido)</label><input id="pr" name="price_text" type="text" value="<?= h($c['price_text']) ?>" placeholder="US$ 100"></div>
          <div class="field"><label for="mo">Modalidade</label><select id="mo" name="modality"><?= sel_opts(['async' => 'Assíncrono (no ritmo do aluno)', 'live' => 'Ao vivo (aulas em horário marcado)', 'hybrid' => 'Híbrido (gravadas + ao vivo)'], $c['modality']) ?></select></div>
          <div class="field"><label for="cl">Idioma do curso</label><select id="cl" name="lang"><?= sel_opts(['pt' => 'Português', 'es' => 'Español', 'en' => 'English'], $c['lang']) ?></select></div>
          <div class="field"><label for="we">Peso da prova na nota final (%)</label><input id="we" name="weight_exam" type="number" min="0" max="100" value="<?= (int) $c['weight_exam'] ?>"><span class="muted small">O restante vale para os exercícios práticos.</span></div>
          <div class="field"><label for="ma">Presença mínima nas aulas ao vivo (%)</label><input id="ma" name="min_attendance" type="number" min="0" max="100" value="<?= (int) $c['min_attendance'] ?>"><span class="muted small">0 = presença não é exigida.</span></div>
          <div class="field"><label for="c1">Cores da capa</label><span style="display:flex;gap:10px"><input id="c1" name="color1" type="color" value="<?= h($c['color1']) ?>" aria-label="Cor principal"><input name="color2" type="color" value="<?= h($c['color2']) ?>" aria-label="Cor de detalhe"></span></div>
        </div>
        <div class="field"><label for="desc">Descrição</label><textarea id="desc" name="description" rows="4"><?= h($c['description']) ?></textarea></div>
        <div class="field"><label for="learn">O que o aluno vai aprender (um item por linha)</label><textarea id="learn" name="learn" rows="3"><?= h($c['learn']) ?></textarea></div>
        <div class="checks field"><label><input type="checkbox" name="sequential" value="1" <?= $c['sequential'] ? 'checked' : '' ?>> Aulas em sequência (o aluno só abre a aula seguinte depois de concluir a anterior)</label>
          <label><input type="checkbox" name="published" value="1" <?= $c['published'] ? 'checked' : '' ?>> Publicado (alunos matriculados conseguem acessar)</label></div>
        <button class="btn primary" type="submit">Salvar dados</button></form></div>

      <div class="card"><h2>Aulas</h2>
        <?php if ($lessons): ?><div class="table-wrap"><table><tbody><?php foreach ($lessons as $i => $l): ?><tr>
          <td style="width:48px"><?= $i + 1 ?></td><td><a href="/admin/aulas/<?= (int) $l['id'] ?>"><strong><?= h($l['title']) ?></strong></a><br><span class="muted small"><?= h($l['duration']) ?><?= $l['video_url'] ? ' · com vídeo' : ' · sem vídeo' ?></span></td>
          <td style="white-space:nowrap">
            <form method="post" action="/admin/aulas/<?= (int) $l['id'] ?>/mover" class="inline"><input type="hidden" name="dir" value="up"><button class="btn small" type="submit" aria-label="Subir aula" <?= $i === 0 ? 'disabled' : '' ?>>↑</button></form>
            <form method="post" action="/admin/aulas/<?= (int) $l['id'] ?>/mover" class="inline"><input type="hidden" name="dir" value="down"><button class="btn small" type="submit" aria-label="Descer aula" <?= $i === count($lessons) - 1 ? 'disabled' : '' ?>>↓</button></form>
            <a class="btn small" href="/admin/aulas/<?= (int) $l['id'] ?>">Editar</a></td></tr><?php endforeach; ?></tbody></table></div>
        <?php else: ?><p class="muted">Nenhuma aula ainda.</p><?php endif; ?>
        <h3 style="margin-top:20px">Adicionar aula</h3>
        <form method="post" action="/admin/cursos/<?= $cid ?>/aulas">
          <div class="two"><div class="field"><label for="lt">Título da aula</label><input id="lt" name="title" type="text" maxlength="160" required></div>
            <div class="field"><label for="ld">Duração</label><input id="ld" name="duration" type="text" placeholder="12:30"></div></div>
          <div class="field"><label for="lv">Link do vídeo (YouTube ou Vimeo não listado, ou arquivo .mp4)</label><input id="lv" name="video_url" type="url" placeholder="https://www.youtube.com/watch?v=..."></div>
          <div class="field"><label for="lb">Texto da aula (opcional; use "## Título" e "- item")</label><textarea id="lb" name="body" rows="4"></textarea></div>
          <button class="btn primary" type="submit">Adicionar aula</button></form></div>

      <div class="card"><h2>Materiais em PDF (normas, apostilas)</h2>
        <?php if ($mats): ?><div class="table-wrap"><table><tbody><?php foreach ($mats as $m): ?><tr><td><strong><?= h($m['title']) ?></strong><br><span class="muted small"><?= h($m['original_name']) ?> · <?= number_format($m['size'] / 1048576, 1) ?> MB · <?= $m['ltitle'] ? 'Aula: ' . h($m['ltitle']) : 'Geral do curso' ?></span></td>
          <td style="white-space:nowrap"><a class="btn small" href="/arquivo/<?= (int) $m['id'] ?>" target="_blank" rel="noopener">Abrir</a>
          <form method="post" action="/admin/materiais/<?= (int) $m['id'] ?>/excluir" class="inline" data-confirm="Excluir este arquivo?"><button class="btn small danger" type="submit">Excluir</button></form></td></tr><?php endforeach; ?></tbody></table></div>
        <?php else: ?><p class="muted">Nenhum PDF enviado.</p><?php endif; ?>
        <h3 style="margin-top:20px">Enviar PDF</h3>
        <form method="post" action="/admin/cursos/<?= $cid ?>/materiais" enctype="multipart/form-data">
          <div class="two"><div class="field"><label for="mt">Nome exibido ao aluno</label><input id="mt" name="title" type="text" maxlength="160" placeholder="ISO 9001:2015 - Requisitos"></div>
            <div class="field"><label for="ml">Onde aparece</label><select id="ml" name="lesson_id"><option value="">Geral do curso</option><?php foreach ($lessons as $l): ?><option value="<?= (int) $l['id'] ?>">Aula: <?= h($l['title']) ?></option><?php endforeach; ?></select></div></div>
          <div class="field"><label for="mf">Arquivo PDF (até 80 MB)</label><input id="mf" name="file" type="file" accept="application/pdf,.pdf" required></div>
          <button class="btn primary" type="submit">Enviar PDF</button></form>
        <p class="muted small">Atenção: envie apenas documentos que você tem direito de distribuir. Normas ISO são protegidas por direitos autorais.</p></div>
    </div>
    <aside class="side stack">
      <div class="card stack build-cta"><h2>Conteúdo do curso</h2><p class="small muted" style="margin:0">Organize em módulos e envie PDF, imagens e vídeos.</p><a class="btn primary" href="/admin/cursos/<?= $cid ?>/conteudo">Montar curso</a></div>
      <div class="card stack"><h2>Prova final</h2><span><?= $quiz ? $nq . ' questões · nota mínima ' . (int) $quiz['pass_score'] . '%' : 'Ainda não criada.' ?></span><a class="btn dark" href="/admin/cursos/<?= $cid ?>/prova"><?= $quiz ? 'Editar prova' : 'Criar prova' ?></a></div>
      <div class="card stack"><h2>Aulas ao vivo e exercícios</h2><a class="btn" href="/admin/cursos/<?= $cid ?>/aovivo">Aulas ao vivo</a><a class="btn" href="/admin/cursos/<?= $cid ?>/exercicios">Exercícios práticos</a><a class="btn" href="/admin/cursos/<?= $cid ?>/notas">Notas e progresso</a></div>
      <div class="card stack"><h2>Alunos</h2><span><?= $ne ?> <?= $ne === 1 ? 'matriculado' : 'matriculados' ?></span><span class="muted small">Para liberar acesso, abra o aluno em Alunos e use "Liberar curso".</span></div>
      <div class="card stack"><h2>Excluir curso</h2><p class="muted small">Apaga aulas, PDFs, prova e fórum deste curso.</p>
        <form method="post" action="/admin/cursos/<?= $cid ?>/excluir" data-confirm="Excluir este curso e todo o conteúdo?"><button class="btn danger" type="submit">Excluir curso</button></form></div>
    </aside></div>
    <?php render(['title' => $c['title'], 'active' => 'cursos']);
});
admin_route('POST', '/admin/cursos/{id}', function ($a) {
    $c = course_or_404($a['id']); $to = '/admin/cursos/' . $c['id'];
    $title = clip(post('title'), 160);
    if (!$title) adm_back($to, 'O título é obrigatório.');
    $pct = fn($k) => (int) min(100, max(0, (int) post($k, 0)));
    DB::update('courses', ['title' => $title, 'category' => clip(post('category'), 60), 'level' => clip(post('level'), 40), 'instructor' => clip(post('instructor'), 100),
        'workload' => clip(post('workload'), 40), 'price_text' => clip(post('price_text'), 40), 'description' => clip(post('description'), 4000), 'learn' => clip(post('learn'), 2000),
        'color1' => color_ok(post('color1'), $c['color1']), 'color2' => color_ok(post('color2'), $c['color2']), 'cover_label' => clip(post('cover_label'), 30),
        'published' => post('published') ? 1 : 0, 'modality' => in_array(post('modality'), ['async', 'live', 'hybrid'], true) ? post('modality') : 'async',
        'lang' => in_array(post('lang'), ['pt', 'es', 'en'], true) ? post('lang') : 'pt', 'weight_exam' => $pct('weight_exam'), 'min_attendance' => $pct('min_attendance'),
        'sequential' => post('sequential') ? 1 : 0], 'id=?', [$c['id']]);
    adm_back($to, 'Curso salvo.', true);
});
admin_route('POST', '/admin/cursos/{id}/excluir', function ($a) {
    $c = course_or_404($a['id']);
    delete_course_cascade((int) $c['id']);
    adm_back('/admin/cursos', 'Curso excluído.', true);
});

// ---------- Aulas ----------
function lesson_fields(): array
{
    $v = clip(post('video_url'), 500);
    if ($v && !embed_for($v)) return ['error' => 'O link do vídeo precisa começar com http:// ou https://.'];
    return ['title' => clip(post('title'), 160), 'duration' => clip(post('duration'), 20), 'video_url' => $v, 'body' => clip(post('body'), 20000)];
}
admin_route('POST', '/admin/cursos/{id}/aulas', function ($a) {
    $c = course_or_404($a['id']); $to = '/admin/cursos/' . $c['id'];
    $f = lesson_fields();
    if (isset($f['error']) || !$f['title']) adm_back($to, $f['error'] ?? 'Informe o título da aula.');
    $pos = (int) DB::val('SELECT COALESCE(MAX(position),0)+1 FROM lessons WHERE course_id=?', [$c['id']]);
    DB::insert('lessons', ['course_id' => $c['id'], 'position' => $pos] + $f);
    adm_back($to, 'Aula adicionada.', true);
});
function lesson_or_404(string $id): array
{
    $l = DB::one('SELECT * FROM lessons WHERE id=?', [num($id) ?: 0]);
    if (!$l) http_error(404, 'Aula não encontrada.');
    return $l;
}
admin_route('POST', '/admin/aulas/{id}/excluir', function ($a) {
    $l = lesson_or_404($a['id']);
    delete_lesson_rows([(int) $l['id']]);
    adm_back('/admin/cursos/' . $l['course_id'], 'Aula excluída.', true);
});
// ---------- PDFs ----------
admin_route('POST', '/admin/cursos/{id}/materiais', function ($a) {
    $c = course_or_404($a['id']); $back = '/admin/cursos/' . $c['id'];
    $r = save_upload('file', 80 * 1024 * 1024, ['pdf']);
    if (is_string($r)) adm_back($back, upload_error_msg($r));
    $lid = num(post('lesson_id'));
    $lesson = $lid ? DB::one('SELECT id FROM lessons WHERE id=? AND course_id=?', [$lid, $c['id']]) : null;
    $title = clip(post('title'), 160) ?: preg_replace('/\.pdf$/i', '', $r['original']);
    DB::insert('materials', ['course_id' => $c['id'], 'lesson_id' => $lesson ? $lesson['id'] : null, 'title' => $title, 'stored_name' => $r['stored'],
        'original_name' => $r['original'], 'size' => $r['size'], 'kind' => 'pdf', 'created_at' => now_utc()]);
    adm_back($back, 'PDF enviado.', true);
});
// ---------- Prova ----------
admin_route('GET', '/admin/cursos/{id}/prova', function ($a) {
    $c = course_or_404($a['id']); $cid = (int) $c['id'];
    $quiz = DB::one('SELECT * FROM quizzes WHERE course_id=?', [$cid]);
    $qs = $quiz ? DB::all('SELECT * FROM questions WHERE quiz_id=? ORDER BY position,id', [$quiz['id']]) : [];
    ob_start(); ?>
    <p><a href="/admin/cursos/<?= $cid ?>">← <?= h($c['title']) ?></a></p><h1>Prova final</h1>
    <div class="cols"><div class="main stack">
      <?php foreach ($qs as $i => $q): $opts = json_decode($q['options'], true) ?: []; ?><div class="card"><div class="row"><strong><?= $i + 1 ?>. <?= h($q['text']) ?></strong><a class="btn small" href="/admin/perguntas/<?= (int) $q['id'] ?>">Editar</a></div>
        <ol type="A" class="small"><?php foreach ($opts as $k => $o): ?><li><?= h($o) ?><?= $k === (int) $q['correct'] ? ' <span class="badge ok">correta</span>' : '' ?></li><?php endforeach; ?></ol></div><?php endforeach; ?>
      <?php if ($quiz): ?><div class="card"><h2>Nova questão</h2><form method="post" action="/admin/cursos/<?= $cid ?>/prova/perguntas">
        <div class="field"><label for="qt">Enunciado</label><textarea id="qt" name="text" rows="3" maxlength="1500" required></textarea></div>
        <div class="field"><label for="qo">Alternativas (uma por linha, de 2 a 6)</label><textarea id="qo" name="options" rows="5" required></textarea></div>
        <div class="field" style="max-width:260px"><label for="qc">Número da alternativa correta</label><input id="qc" name="correct" type="number" min="1" max="6" value="1" required></div>
        <button class="btn primary" type="submit">Adicionar questão</button></form></div>
      <?php else: ?><div class="card"><p>Salve as configurações ao lado para começar a adicionar questões.</p></div><?php endif; ?>
    </div>
    <aside class="side card"><h2>Configurações</h2><form method="post" action="/admin/cursos/<?= $cid ?>/prova">
      <div class="field"><label for="pt">Título</label><input id="pt" name="title" type="text" value="<?= h($quiz ? $quiz['title'] : 'Avaliação final') ?>" required></div>
      <div class="field"><label for="ps">Nota mínima para aprovação (%)</label><input id="ps" name="pass_score" type="number" min="1" max="100" value="<?= $quiz ? (int) $quiz['pass_score'] : 70 ?>" required></div>
      <div class="field"><label for="pm">Máximo de tentativas (0 = sem limite)</label><input id="pm" name="max_attempts" type="number" min="0" max="50" value="<?= $quiz ? (int) $quiz['max_attempts'] : 0 ?>" required></div>
      <div class="field"><label for="gm">Qual nota vale quando há várias tentativas</label><select id="gm" name="grading_method"><?= sel_opts(['highest' => 'A melhor nota', 'last' => 'A última tentativa', 'first' => 'A primeira tentativa', 'average' => 'A média das tentativas'], $quiz['grading_method'] ?? 'highest') ?></select></div>
      <div class="field"><label for="tl">Tempo limite em minutos (0 = sem limite)</label><input id="tl" name="time_limit" type="number" min="0" max="600" value="<?= $quiz ? (int) $quiz['time_limit'] : 0 ?>"></div>
      <div class="field"><label for="wh">Espera entre tentativas, em horas (0 = sem espera)</label><input id="wh" name="wait_hours" type="number" min="0" max="720" value="<?= $quiz ? (int) $quiz['wait_hours'] : 0 ?>"></div>
      <div class="checks field"><label><input type="checkbox" name="shuffle" value="1" <?= !$quiz || $quiz['shuffle'] ? 'checked' : '' ?>> Embaralhar questões e alternativas</label></div>
      <button class="btn primary" type="submit">Salvar configurações</button></form>
      <?= $quiz && $qs ? '<p><a class="btn" href="/aluno/prova/' . $cid . '">Pré-visualizar a prova</a></p>' : '' ?>
      <p class="muted small">A prova só libera depois que o aluno conclui todas as aulas. A correção é feita no servidor e o certificado sai quando o aluno é aprovado.</p></aside></div>
    <?php render(['title' => 'Prova · ' . $c['title'], 'active' => 'cursos']);
});
admin_route('POST', '/admin/cursos/{id}/prova', function ($a) {
    $c = course_or_404($a['id']);
    $rng = fn($k, $min, $max, $def) => (int) min($max, max($min, (int) post($k, $def) ?: ($min > 0 ? $def : 0)));
    $data = ['title' => clip(post('title'), 120) ?: 'Avaliação final', 'pass_score' => $rng('pass_score', 1, 100, 70), 'max_attempts' => $rng('max_attempts', 0, 50, 0),
        'grading_method' => in_array(post('grading_method'), ['highest', 'last', 'first', 'average'], true) ? post('grading_method') : 'highest',
        'time_limit' => $rng('time_limit', 0, 600, 0), 'wait_hours' => $rng('wait_hours', 0, 720, 0), 'shuffle' => post('shuffle') ? 1 : 0];
    if (DB::one('SELECT id FROM quizzes WHERE course_id=?', [$c['id']])) DB::update('quizzes', $data, 'course_id=?', [$c['id']]);
    else DB::insert('quizzes', $data + ['course_id' => $c['id']]);
    adm_back("/admin/cursos/{$c['id']}/prova", 'Configurações salvas.', true);
});
function question_fields(): array
{
    $text = clip(post('text'), 1500);
    $opts = array_values(array_filter(array_map(fn($s) => clip(trim($s), 300), explode("\n", str_replace("\r", '', (string) post('options'))))));
    $correct = (int) post('correct') - 1;
    if (!$text) return ['error' => 'Escreva o enunciado.'];
    if (count($opts) < 2 || count($opts) > 6) return ['error' => 'Informe de 2 a 6 alternativas, uma por linha.'];
    if ($correct < 0 || $correct >= count($opts)) return ['error' => 'O número da alternativa correta está fora da lista.'];
    return ['text' => $text, 'options' => json_encode($opts, JSON_UNESCAPED_UNICODE), 'correct' => $correct];
}
admin_route('POST', '/admin/cursos/{id}/prova/perguntas', function ($a) {
    $c = course_or_404($a['id']); $back = "/admin/cursos/{$c['id']}/prova";
    $quiz = DB::one('SELECT * FROM quizzes WHERE course_id=?', [$c['id']]);
    if (!$quiz) adm_back($back, 'Salve as configurações da prova primeiro.');
    $f = question_fields();
    if (isset($f['error'])) adm_back($back, $f['error']);
    $pos = (int) DB::val('SELECT COALESCE(MAX(position),0)+1 FROM questions WHERE quiz_id=?', [$quiz['id']]);
    DB::insert('questions', ['quiz_id' => $quiz['id'], 'position' => $pos] + $f);
    adm_back($back, 'Questão adicionada.', true);
});
function question_or_404(string $id): array
{
    $q = DB::one('SELECT q.*, z.course_id FROM questions q JOIN quizzes z ON z.id=q.quiz_id WHERE q.id=?', [num($id) ?: 0]);
    if (!$q) http_error(404, 'Questão não encontrada.');
    return $q;
}
admin_route('GET', '/admin/perguntas/{id}', function ($a) {
    $q = question_or_404($a['id']); $opts = json_decode($q['options'], true) ?: [];
    ob_start(); ?>
    <p><a href="/admin/cursos/<?= (int) $q['course_id'] ?>/prova">← Prova</a></p><div class="card"><h1>Editar questão</h1>
      <form method="post" action="/admin/perguntas/<?= (int) $q['id'] ?>">
        <div class="field"><label for="qt">Enunciado</label><textarea id="qt" name="text" rows="3" required><?= h($q['text']) ?></textarea></div>
        <div class="field"><label for="qo">Alternativas (uma por linha)</label><textarea id="qo" name="options" rows="6" required><?= h(implode("\n", $opts)) ?></textarea></div>
        <div class="field" style="max-width:260px"><label for="qc">Número da alternativa correta</label><input id="qc" name="correct" type="number" min="1" max="6" value="<?= (int) $q['correct'] + 1 ?>" required></div>
        <button class="btn primary" type="submit">Salvar questão</button></form>
      <form method="post" action="/admin/perguntas/<?= (int) $q['id'] ?>/excluir" data-confirm="Excluir esta questão?" style="margin-top:20px"><button class="btn danger" type="submit">Excluir questão</button></form></div>
    <?php render(['title' => 'Editar questão', 'active' => 'cursos']);
});
admin_route('POST', '/admin/perguntas/{id}', function ($a) {
    $q = question_or_404($a['id']);
    $f = question_fields();
    if (isset($f['error'])) adm_back('/admin/perguntas/' . $q['id'], $f['error']);
    DB::update('questions', $f, 'id=?', [$q['id']]);
    adm_back("/admin/cursos/{$q['course_id']}/prova", 'Questão salva.', true);
});
admin_route('POST', '/admin/perguntas/{id}/excluir', function ($a) {
    $q = question_or_404($a['id']);
    DB::exec('DELETE FROM questions WHERE id=?', [$q['id']]);
    adm_back("/admin/cursos/{$q['course_id']}/prova", 'Questão excluída.', true);
});
