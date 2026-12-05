<?php
// Admin: montador de cursos (módulos, aulas, arquivos) e página de edição da aula.

const KIND_LABEL = ['pdf' => 'PDF', 'image' => 'Imagem', 'video' => 'Vídeo', 'audio' => 'Áudio', 'file' => 'Arquivo'];
function mb_fmt(int $n): string { return $n >= 1048576 ? number_format($n / 1048576, 1) . ' MB' : max(1, (int) round($n / 1024)) . ' KB'; }
function mod_or_404(string $id): array
{
    $m = DB::one('SELECT * FROM modules WHERE id=?', [num($id) ?: 0]);
    if (!$m) http_error(404, 'Módulo não encontrado.');
    return $m;
}
function kind_chips(array $mats): string
{
    $c = [];
    foreach ($mats as $m) $c[$m['kind']] = ($c[$m['kind']] ?? 0) + 1;
    $o = '';
    foreach ($c as $k => $n) $o .= '<span class="chip">' . kind_icon($k) . $n . ' ' . h(KIND_LABEL[$k] ?? $k) . '</span>';
    return $o;
}
function file_row(array $m): string
{
    $volta = '/admin/' . ($m['lesson_id'] ? 'aulas/' . $m['lesson_id'] : 'cursos/' . $m['course_id'] . '/conteudo');
    return '<li class="f-row">' . kind_icon($m['kind']) . '<div class="f-main"><strong>' . h($m['title']) . '</strong><span class="muted small">' . h($m['original_name']) . ' · ' . h(mb_fmt((int) $m['size'])) . '</span></div>'
        . '<span class="b-act"><a class="btn small" href="/arquivo/' . (int) $m['id'] . '" target="_blank" rel="noopener">Abrir</a>'
        . '<form method="post" action="/admin/materiais/' . (int) $m['id'] . '/excluir" class="inline" data-confirm="Excluir este arquivo?"><input type="hidden" name="volta" value="' . h($volta) . '"><button class="btn small danger" type="submit" aria-label="Excluir">✕</button></form></span></li>';
}
function upload_form(int $courseId, ?int $lessonId): string
{
    return '<form method="post" action="/admin/cursos/' . $courseId . '/arquivos" enctype="multipart/form-data" class="dz-form"><input type="hidden" name="lesson_id" value="' . ($lessonId ?: '') . '">'
        . '<label class="dropzone" data-dropzone><input type="file" name="files[]" multiple accept="' . h(file_accept()) . '" required>'
        . '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3"/></svg>'
        . '<strong>Arraste os arquivos para aqui</strong><span>ou clique para escolher (vários de uma vez)</span><span class="dz-names" aria-live="polite"></span></label>'
        . '<button class="btn primary" type="submit" data-busy="Enviando...">Enviar arquivos</button></form>';
}

admin_route('GET', '/admin/cursos/{id}/conteudo', function ($a) {
    $c = course_or_404($a['id']); $cid = (int) $c['id'];
    $mods = DB::all('SELECT * FROM modules WHERE course_id=? ORDER BY position,id', [$cid]);
    $lessons = DB::all('SELECT * FROM lessons WHERE course_id=? ORDER BY position,id', [$cid]);
    $mats = DB::all('SELECT * FROM materials WHERE course_id=? ORDER BY id', [$cid]);
    $general = array_values(array_filter($mats, fn($m) => !$m['lesson_id']));
    $modIds = array_map(fn($m) => (int) $m['id'], $mods);
    $groups = [['id' => null, 'title' => 'Aulas sem módulo', 'description' => '', 'items' => array_values(array_filter($lessons, fn($l) => !$l['module_id'] || !in_array((int) $l['module_id'], $modIds, true)))]];
    foreach ($mods as $m) $groups[] = $m + ['items' => array_values(array_filter($lessons, fn($l) => (int) $l['module_id'] === (int) $m['id']))];
    $lessonRow = function ($l, $i, $n) use ($mats) {
        $lm = array_filter($mats, fn($m) => (int) $m['lesson_id'] === (int) $l['id']);
        $id = (int) $l['id'];
        return '<li class="b-lesson"><span class="b-grip" aria-hidden="true">⋮⋮</span><div class="b-main"><a href="/admin/aulas/' . $id . '"><strong>' . h($l['title']) . '</strong></a>'
            . '<span class="b-meta">' . ($l['duration'] ? h($l['duration']) . ' · ' : '') . ($l['video_url'] ? 'vídeo por link' : 'sem link de vídeo') . ($l['body'] ? ' · com texto' : '') . '</span><span class="b-chips">' . kind_chips($lm) . '</span></div>'
            . '<span class="b-act"><form method="post" action="/admin/aulas/' . $id . '/mover" class="inline"><input type="hidden" name="dir" value="up"><button class="btn small" type="submit" aria-label="Subir"' . ($i === 0 ? ' disabled' : '') . '>↑</button></form>'
            . '<form method="post" action="/admin/aulas/' . $id . '/mover" class="inline"><input type="hidden" name="dir" value="down"><button class="btn small" type="submit" aria-label="Descer"' . ($i === $n - 1 ? ' disabled' : '') . '>↓</button></form>'
            . '<a class="btn small primary" href="/admin/aulas/' . $id . '#materiais">Materiais</a></span></li>';
    };
    ob_start(); ?>
    <p><a href="/admin/cursos/<?= $cid ?>">← <?= h($c['title']) ?></a></p>
    <div class="page-head"><div><h1>Montar curso</h1><p class="muted" style="margin:0"><?= count($mods) ?> módulo(s) · <?= count($lessons) ?> aula(s) · <?= count($mats) ?> arquivo(s)</p></div>
      <span style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn" href="/aluno/curso/<?= $cid ?>" target="_blank" rel="noopener">Ver como aluno</a><a class="btn" href="/admin/cursos/<?= $cid ?>">Dados do curso</a></span></div>
    <div class="cols"><div class="main stack">
      <?php foreach ($groups as $g): if ($g['id'] === null && !$g['items']) continue; $gid = (int) $g['id']; ?><section class="b-module card"><header class="b-head">
        <?php if ($g['id'] === null): ?><div><h2><?= h($g['title']) ?></h2><p class="muted small" style="margin:0">Mova estas aulas para um módulo abrindo a aula e escolhendo o módulo.</p></div>
        <?php else: $mi = array_search($gid, $modIds, true); ?>
          <form method="post" action="/admin/modulos/<?= $gid ?>" class="b-edit"><span class="b-num"><?= $mi + 1 ?></span>
            <div style="flex:1;min-width:200px"><input name="title" type="text" value="<?= h($g['title']) ?>" maxlength="160" aria-label="Título do módulo" required>
              <input name="description" type="text" value="<?= h($g['description']) ?>" maxlength="400" placeholder="Descrição curta do módulo (opcional)" aria-label="Descrição do módulo" style="margin-top:6px"></div>
            <button class="btn small" type="submit">Salvar</button></form>
          <span class="b-act">
            <form method="post" action="/admin/modulos/<?= $gid ?>/mover" class="inline"><input type="hidden" name="dir" value="up"><button class="btn small" type="submit" aria-label="Subir módulo" <?= $mi === 0 ? 'disabled' : '' ?>>↑</button></form>
            <form method="post" action="/admin/modulos/<?= $gid ?>/mover" class="inline"><input type="hidden" name="dir" value="down"><button class="btn small" type="submit" aria-label="Descer módulo" <?= $mi === count($mods) - 1 ? 'disabled' : '' ?>>↓</button></form>
            <form method="post" action="/admin/modulos/<?= $gid ?>/excluir" class="inline" data-confirm="Excluir o módulo? As aulas ficam no curso, sem módulo."><button class="btn small danger" type="submit">Excluir</button></form></span>
        <?php endif; ?></header>
        <?php if ($g['items']): ?><ul class="b-list"><?php foreach ($g['items'] as $i => $l) echo $lessonRow($l, $i, count($g['items'])); ?></ul><?php else: ?><p class="muted b-empty">Módulo vazio. Adicione a primeira aula abaixo.</p><?php endif; ?>
        <?php if ($g['id'] !== null): ?><form method="post" action="/admin/modulos/<?= $gid ?>/aulas" class="b-add"><input name="title" type="text" maxlength="160" placeholder="+ Título da nova aula" aria-label="Título da nova aula" required><button class="btn small primary" type="submit">Adicionar aula</button></form><?php endif; ?>
      </section><?php endforeach; ?>
      <section class="card b-newmod"><h2>Novo módulo</h2><form method="post" action="/admin/cursos/<?= $cid ?>/modulos" class="b-add"><input name="title" type="text" maxlength="160" placeholder="Ex.: Módulo 1 – Introdução à norma" aria-label="Título do módulo" required><button class="btn primary" type="submit">Criar módulo</button></form></section>
    </div>
    <aside class="side stack">
      <div class="card stack"><h2>Materiais gerais</h2><p class="muted small" style="margin:0">Arquivos do curso inteiro (normas, apostilas, modelos).</p>
        <?php if ($general): ?><ul class="f-list"><?php foreach ($general as $m) echo file_row($m); ?></ul><?php else: ?><p class="muted small">Nenhum arquivo geral.</p><?php endif; ?>
        <?= upload_form($cid, null) ?></div>
      <div class="card stack"><h2>Dica</h2><p class="small muted" style="margin:0">PDF, imagens (PNG, JPG, WEBP, GIF), vídeos (MP4, WEBM), áudio (MP3), Word, PowerPoint, Excel e ZIP. Vídeos grandes também podem ir por link do YouTube ou Vimeo (não listado).</p></div>
    </aside></div>
    <?php render(['title' => 'Montar curso · ' . $c['title'], 'active' => 'cursos']);
});

admin_route('POST', '/admin/cursos/{id}/modulos', function ($a) {
    $c = course_or_404($a['id']); $to = "/admin/cursos/{$c['id']}/conteudo";
    $title = clip(post('title'), 160);
    if (!$title) adm_back($to, 'Informe o título do módulo.');
    $pos = (int) DB::val('SELECT COALESCE(MAX(position),0)+1 FROM modules WHERE course_id=?', [$c['id']]);
    DB::insert('modules', ['course_id' => $c['id'], 'position' => $pos, 'title' => $title, 'description' => '']);
    adm_back($to, 'Módulo criado.', true);
});
admin_route('POST', '/admin/modulos/{id}', function ($a) {
    $m = mod_or_404($a['id']); $to = "/admin/cursos/{$m['course_id']}/conteudo";
    $title = clip(post('title'), 160);
    if (!$title) adm_back($to, 'Informe o título do módulo.');
    DB::update('modules', ['title' => $title, 'description' => clip(post('description'), 400)], 'id=?', [$m['id']]);
    adm_back($to, 'Módulo salvo.', true);
});
admin_route('POST', '/admin/modulos/{id}/mover', function ($a) {
    $m = mod_or_404($a['id']);
    $list = array_map('intval', array_column(DB::all('SELECT id FROM modules WHERE course_id=? ORDER BY position,id', [$m['course_id']]), 'id'));
    $i = array_search((int) $m['id'], $list, true); $j = post('dir') === 'up' ? $i - 1 : $i + 1;
    if ($j >= 0 && $j < count($list)) {
        [$list[$i], $list[$j]] = [$list[$j], $list[$i]];
        DB::begin(); foreach ($list as $k => $id) DB::exec('UPDATE modules SET position=? WHERE id=?', [$k + 1, $id]); DB::commit();
    }
    redirect("/admin/cursos/{$m['course_id']}/conteudo");
});
admin_route('POST', '/admin/modulos/{id}/excluir', function ($a) {
    $m = mod_or_404($a['id']);
    DB::exec('UPDATE lessons SET module_id=NULL WHERE module_id=?', [$m['id']]);
    DB::exec('DELETE FROM modules WHERE id=?', [$m['id']]);
    adm_back("/admin/cursos/{$m['course_id']}/conteudo", 'Módulo excluído. As aulas continuam no curso.', true);
});
admin_route('POST', '/admin/modulos/{id}/aulas', function ($a) {
    $m = mod_or_404($a['id']);
    $title = clip(post('title'), 160);
    if (!$title) adm_back("/admin/cursos/{$m['course_id']}/conteudo", 'Informe o título da aula.');
    $pos = (int) DB::val('SELECT COALESCE(MAX(position),0)+1 FROM lessons WHERE course_id=?', [$m['course_id']]);
    $id = DB::insert('lessons', ['course_id' => $m['course_id'], 'module_id' => $m['id'], 'position' => $pos, 'title' => $title, 'video_url' => '', 'body' => '']);
    redirect("/admin/aulas/$id?ok=" . rawurlencode('Aula criada. Agora anexe os materiais.') . '#materiais');
});

// ---------- Envio de vários arquivos ----------
admin_route('POST', '/admin/cursos/{id}/arquivos', function ($a) {
    $c = course_or_404($a['id']);
    $lid = num(post('lesson_id'));
    $lesson = $lid ? DB::one('SELECT id FROM lessons WHERE id=? AND course_id=?', [$lid, $c['id']]) : null;
    $back = $lesson ? '/admin/aulas/' . $lesson['id'] : "/admin/cursos/{$c['id']}/conteudo";
    $F = $_FILES['files'] ?? null;
    if (!$F || !is_array($F['name']) || !array_filter($F['name'])) adm_back($back, 'Escolha pelo menos um arquivo (ou o arquivo passou do limite de tamanho do servidor).');
    $ok = 0; $rej = [];
    if (!is_dir(UPLOADS)) mkdir(UPLOADS, 0775, true);
    foreach (array_keys($F['name']) as $i) {
        $orig = clip(basename((string) $F['name'][$i]), 200);
        if ($orig === '') continue;
        $tmp = $F['tmp_name'][$i];
        if ($F['error'][$i] !== UPLOAD_ERR_OK || !is_uploaded_file($tmp) || $F['size'][$i] > 500 * 1024 * 1024) { $rej[] = $orig; continue; }
        $info = inspect_file($tmp, $orig);
        if (!$info) { $rej[] = $orig; continue; }
        $stored = bin2hex(random_bytes(16)) . '.' . ($info['ext'] === 'jpeg' ? 'jpg' : $info['ext']);
        if (!move_uploaded_file($tmp, UPLOADS . '/' . $stored)) { $rej[] = $orig; continue; }
        DB::insert('materials', ['course_id' => $c['id'], 'lesson_id' => $lesson ? $lesson['id'] : null, 'title' => preg_replace('/\.[a-z0-9]{2,5}$/i', '', $orig), 'stored_name' => $stored,
            'original_name' => $orig, 'size' => (int) $F['size'][$i], 'kind' => $info['kind'], 'created_at' => now_utc()]);
        $ok++;
    }
    $msg = "$ok arquivo(s) enviado(s)." . ($rej ? ' Recusados (tipo não aceito, arquivo inválido ou grande demais): ' . implode(', ', $rej) . '.' : '');
    adm_back($back, $msg, $ok > 0);
});
admin_route('POST', '/admin/materiais/{id}/renomear', function ($a) {
    $m = DB::one('SELECT * FROM materials WHERE id=?', [num($a['id']) ?: 0]);
    if (!$m) http_error(404, 'Material não encontrado.');
    $t = clip(post('title'), 160);
    if ($t) DB::exec('UPDATE materials SET title=? WHERE id=?', [$t, $m['id']]);
    adm_back($m['lesson_id'] ? '/admin/aulas/' . $m['lesson_id'] : "/admin/cursos/{$m['course_id']}/conteudo", 'Nome atualizado.', true);
});
admin_route('POST', '/admin/materiais/{id}/excluir', function ($a) {
    $m = DB::one('SELECT * FROM materials WHERE id=?', [num($a['id']) ?: 0]);
    if (!$m) http_error(404, 'Material não encontrado.');
    delete_upload($m['stored_name']);
    DB::exec('DELETE FROM materials WHERE id=?', [$m['id']]);
    $back = (string) post('volta');
    adm_back(preg_match('#^/admin/(aulas/\d+|cursos/\d+(/conteudo)?)$#', $back) ? $back : '/admin/cursos/' . $m['course_id'], 'Arquivo excluído.', true);
});

// ---------- Página da aula ----------
admin_route('GET', '/admin/aulas/{id}', function ($a) {
    $l = lesson_or_404($a['id']);
    $mods = DB::all('SELECT * FROM modules WHERE course_id=? ORDER BY position,id', [$l['course_id']]);
    $mats = DB::all('SELECT * FROM materials WHERE lesson_id=? ORDER BY id', [$l['id']]);
    ob_start(); ?>
    <p><a href="/admin/cursos/<?= (int) $l['course_id'] ?>/conteudo">← Voltar à montagem do curso</a></p>
    <div class="page-head"><h1><?= h($l['title']) ?></h1><a class="btn" href="/aluno/aula/<?= (int) $l['id'] ?>" target="_blank" rel="noopener">Ver como aluno</a></div>
    <div class="cols"><div class="main stack">
      <div class="card"><h2>Conteúdo da aula</h2><form method="post" action="/admin/aulas/<?= (int) $l['id'] ?>">
        <div class="two"><div class="field"><label for="lt">Título</label><input id="lt" name="title" type="text" value="<?= h($l['title']) ?>" maxlength="160" required></div>
          <div class="field"><label for="ld">Duração</label><input id="ld" name="duration" type="text" value="<?= h($l['duration']) ?>" placeholder="12:30"></div>
          <div class="field"><label for="lm">Módulo</label><select id="lm" name="module_id"><option value="">Sem módulo</option><?php foreach ($mods as $m): ?><option value="<?= (int) $m['id'] ?>" <?= (int) $l['module_id'] === (int) $m['id'] ? 'selected' : '' ?>><?= h($m['title']) ?></option><?php endforeach; ?></select></div></div>
        <div class="field"><label for="lv">Link do vídeo (YouTube ou Vimeo não listado). Para vídeo em arquivo, envie em Materiais ao lado.</label><input id="lv" name="video_url" type="url" value="<?= h($l['video_url']) ?>"></div>
        <div class="field"><label for="lb">Texto da aula (use "## Título" e "- item")</label><textarea id="lb" name="body" rows="12"><?= h($l['body']) ?></textarea></div>
        <button class="btn primary" type="submit">Salvar aula</button></form></div>
      <div class="card"><h2>Excluir aula</h2><form method="post" action="/admin/aulas/<?= (int) $l['id'] ?>/excluir" data-confirm="Excluir esta aula e os arquivos dela?"><button class="btn danger" type="submit">Excluir aula</button></form></div></div>
    <aside class="side stack" id="materiais"><div class="card stack"><h2>Materiais da aula</h2>
      <?php if ($mats): ?><ul class="f-list"><?php foreach ($mats as $m): echo file_row($m); ?><li class="f-rename"><form method="post" action="/admin/materiais/<?= (int) $m['id'] ?>/renomear"><input name="title" type="text" value="<?= h($m['title']) ?>" maxlength="160" aria-label="Nome exibido ao aluno"><button class="btn small" type="submit">Renomear</button></form></li><?php endforeach; ?></ul>
      <?php else: ?><p class="muted small">Nenhum arquivo nesta aula ainda.</p><?php endif; ?>
      <?= upload_form((int) $l['course_id'], (int) $l['id']) ?>
      <p class="muted small" style="margin:0">Envie apenas o que você tem direito de distribuir. Normas ISO têm direitos autorais.</p></div></aside></div>
    <?php render(['title' => 'Editar aula', 'active' => 'cursos']);
});
admin_route('POST', '/admin/aulas/{id}', function ($a) {
    $l = lesson_or_404($a['id']); $to = '/admin/aulas/' . $l['id'];
    $title = clip(post('title'), 160); $v = clip(post('video_url'), 500);
    if (!$title) adm_back($to, 'Informe o título.');
    if ($v && !embed_for($v)) adm_back($to, 'O link do vídeo precisa começar com http:// ou https://.');
    $mid = num(post('module_id'));
    $mod = $mid ? DB::one('SELECT id FROM modules WHERE id=? AND course_id=?', [$mid, $l['course_id']]) : null;
    DB::update('lessons', ['title' => $title, 'duration' => clip(post('duration'), 20), 'video_url' => $v, 'body' => clip(post('body'), 20000), 'module_id' => $mod ? $mod['id'] : null], 'id=?', [$l['id']]);
    adm_back($to, 'Aula salva.', true);
});
admin_route('POST', '/admin/aulas/{id}/mover', function ($a) {
    $l = lesson_or_404($a['id']);
    $same = DB::all('SELECT id, position FROM lessons WHERE course_id=? AND COALESCE(module_id,0)=? ORDER BY position,id', [$l['course_id'], $l['module_id'] ?: 0]);
    $i = 0; foreach ($same as $k => $x) if ((int) $x['id'] === (int) $l['id']) $i = $k;
    $j = post('dir') === 'up' ? $i - 1 : $i + 1;
    if ($j >= 0 && $j < count($same)) {
        $x = $same[$i]; $y = $same[$j];
        if ((int) $x['position'] === (int) $y['position']) { DB::begin(); foreach ($same as $k => $s) DB::exec('UPDATE lessons SET position=? WHERE id=?', [$k + 1, $s['id']]); DB::commit(); $x['position'] = $i + 1; $y['position'] = $j + 1; }
        DB::begin(); DB::exec('UPDATE lessons SET position=? WHERE id=?', [$y['position'], $x['id']]); DB::exec('UPDATE lessons SET position=? WHERE id=?', [$x['position'], $y['id']]); DB::commit();
    }
    redirect("/admin/cursos/{$l['course_id']}/conteudo");
});

// ============ Certificados ============
function cert_today(): string { return gmdate('Y-m-d'); }
admin_route('GET', '/admin/certificados', function () {
    $rows = DB::all('SELECT ce.*, u.name, u.email, c.title, c.workload FROM certificates ce JOIN users u ON u.id=ce.user_id JOIN courses c ON c.id=ce.course_id ORDER BY ce.id DESC LIMIT 500');
    $pend = array_values(array_filter($rows, fn($x) => $x['status'] === 'pending')); $done = array_values(array_filter($rows, fn($x) => $x['status'] !== 'pending'));
    $students = DB::all("SELECT id,name,email FROM users WHERE role='student' ORDER BY name");
    $courses = DB::all('SELECT id,title FROM courses ORDER BY title');
    $url = base_url() . '/verificar';
    ob_start(); ?>
    <div class="page-head"><div><h1>Certificados</h1><p class="muted" style="margin:0">Os certificados são criados por vocês, fora da plataforma. Aqui se registra cada certificado emitido para que qualquer pessoa possa verificá-lo.</p></div><a class="btn" href="/admin/certificados.csv">Baixar emitidos (CSV)</a></div>
    <div class="card verify-box"><div><strong>Página pública de verificação</strong><br><a href="/verificar" target="_blank" rel="noopener"><?= h($url) ?></a>
      <p class="muted small" style="margin:6px 0 0">Coloque o <strong>código</strong> e o <strong>QR code</strong> de cada certificado no documento. Quem escanear verá se ele é autêntico.</p></div></div>
    <h2 class="sec-title" style="margin-top:28px">Aptos, aguardando emissão (<?= count($pend) ?>)</h2>
    <?php if ($pend): ?><div class="table-wrap"><table><thead><tr><th>Concluiu em</th><th>Aluno</th><th>Curso</th><th>Nota</th><th>Código</th><th></th></tr></thead><tbody>
      <?php foreach ($pend as $x): ?><tr><td><?= h(fmt_date($x['issued_at'])) ?></td><td><a href="/admin/alunos/<?= (int) $x['user_id'] ?>"><?= h($x['name']) ?></a><br><span class="muted small"><?= h($x['email']) ?></span></td><td><?= h($x['title']) ?></td><td><?= $x['final_grade'] !== null ? (int) $x['final_grade'] . '%' : '—' ?></td>
        <td><code><?= h($x['code']) ?></code></td><td><form method="post" action="/admin/certificados/<?= (int) $x['id'] ?>/emitir"><button class="btn small primary" type="submit">Marcar como emitido</button></form></td></tr><?php endforeach; ?></tbody></table></div>
    <?php else: ?><div class="card empty">Ninguém aguardando. Quando um aluno cumprir todos os requisitos, aparece aqui.</div><?php endif; ?>
    <h2 class="sec-title" style="margin-top:28px">Emitidos (<?= count($done) ?>)</h2>
    <?php if ($done): ?><div class="table-wrap"><table><thead><tr><th>Emitido em</th><th>Aluno</th><th>Curso</th><th>Código</th><th>Situação</th><th></th></tr></thead><tbody>
      <?php foreach ($done as $x): $iss = $x['status'] === 'issued'; ?><tr><td><?= h($x['issued_on'] ?: fmt_date($x['issued_at'])) ?></td><td><?= h($x['name']) ?><br><span class="muted small"><?= h($x['email']) ?></span></td><td><?= h($x['title']) ?></td>
        <td><code><?= h($x['code']) ?></code></td><td><?= $iss ? '<span class="badge ok">Válido</span>' : '<span class="badge warn">Revogado</span>' ?></td>
        <td style="white-space:nowrap"><a class="btn small" href="/admin/certificados/<?= (int) $x['id'] ?>">QR e link</a>
          <form method="post" action="/admin/certificados/<?= (int) $x['id'] ?>/<?= $iss ? 'revogar' : 'reativar' ?>" class="inline" <?= $iss ? 'data-confirm="Revogar? A verificação passará a mostrar certificado revogado."' : '' ?>><button class="btn small <?= $iss ? 'danger' : '' ?>" type="submit"><?= $iss ? 'Revogar' : 'Reativar' ?></button></form></td></tr><?php endforeach; ?></tbody></table></div>
    <?php else: ?><div class="card empty">Nenhum certificado emitido ainda.</div><?php endif; ?>
    <h2 class="sec-title" style="margin-top:28px">Registrar certificado manualmente</h2>
    <div class="card"><p class="muted small" style="margin-top:0">Para quem já recebeu certificado antes da plataforma, ou concluiu fora dela.</p>
      <form method="post" action="/admin/certificados/registrar"><div class="two">
        <div class="field"><label for="ru">Aluno</label><select id="ru" name="user_id" required><option value="">Escolha...</option><?php foreach ($students as $s): ?><option value="<?= (int) $s['id'] ?>"><?= h($s['name']) ?> · <?= h($s['email']) ?></option><?php endforeach; ?></select></div>
        <div class="field"><label for="rc">Curso</label><select id="rc" name="course_id" required><option value="">Escolha...</option><?php foreach ($courses as $s): ?><option value="<?= (int) $s['id'] ?>"><?= h($s['title']) ?></option><?php endforeach; ?></select></div>
        <div class="field"><label for="rd">Data de emissão</label><input id="rd" name="issued_on" type="date" value="<?= cert_today() ?>" required></div>
        <div class="field"><label for="rh">Carga horária (opcional)</label><input id="rh" name="hours" type="text" maxlength="40" placeholder="40 horas"></div></div>
        <button class="btn primary" type="submit">Registrar e gerar código</button></form></div>
    <?php render(['title' => 'Certificados', 'active' => 'certificados']);
});
function cert_or_404(string $id): array
{
    $x = DB::one('SELECT * FROM certificates WHERE id=?', [num($id) ?: 0]);
    if (!$x) http_error(404, 'Certificado não encontrado.');
    return $x;
}
admin_route('POST', '/admin/certificados/{id}/emitir', function ($a) {
    $x = cert_or_404($a['id']);
    DB::exec("UPDATE certificates SET status='issued', issued_on=? WHERE id=?", [cert_today(), $x['id']]);
    redirect('/admin/certificados/' . $x['id']);
});
admin_route('POST', '/admin/certificados/{id}/revogar', function ($a) {
    $x = cert_or_404($a['id']);
    DB::exec("UPDATE certificates SET status='revoked' WHERE id=?", [$x['id']]);
    adm_back('/admin/certificados', 'Certificado revogado.', true);
});
admin_route('POST', '/admin/certificados/{id}/reativar', function ($a) {
    $x = cert_or_404($a['id']);
    DB::exec("UPDATE certificates SET status='issued' WHERE id=?", [$x['id']]);
    adm_back('/admin/certificados', 'Certificado reativado.', true);
});
admin_route('POST', '/admin/certificados/registrar', function () {
    $u = DB::one("SELECT id FROM users WHERE id=? AND role='student'", [num(post('user_id')) ?: 0]);
    $c = DB::one('SELECT id,workload FROM courses WHERE id=?', [num(post('course_id')) ?: 0]);
    if (!$u || !$c) adm_back('/admin/certificados', 'Escolha o aluno e o curso.');
    $d = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) post('issued_on')) ? post('issued_on') : cert_today();
    $have = DB::one('SELECT * FROM certificates WHERE user_id=? AND course_id=?', [$u['id'], $c['id']]);
    if ($have) { DB::exec("UPDATE certificates SET status='issued', issued_on=?, hours=? WHERE id=?", [$d, clip(post('hours'), 40), $have['id']]); redirect('/admin/certificados/' . $have['id']); }
    $tries = 0; do { $code = new_cert_code(); $tries++; } while (DB::one('SELECT 1 FROM certificates WHERE code=?', [$code]) && $tries < 5);
    $id = DB::insert('certificates', ['user_id' => $u['id'], 'course_id' => $c['id'], 'code' => $code, 'issued_at' => now_utc(), 'status' => 'issued', 'issued_on' => $d, 'hours' => clip(post('hours'), 40), 'note' => '']);
    redirect('/admin/certificados/' . $id);
});
admin_route('GET', '/admin/certificados/{id}', function ($a) {
    $x = DB::one('SELECT ce.*, u.name, c.title FROM certificates ce JOIN users u ON u.id=ce.user_id JOIN courses c ON c.id=ce.course_id WHERE ce.id=?', [num($a['id']) ?: 0]);
    if (!$x) http_error(404, 'Certificado não encontrado.');
    $link = base_url() . '/verificar/' . $x['code'];
    ob_start(); ?>
    <p><a href="/admin/certificados">← Certificados</a></p>
    <div class="card stack" style="text-align:center">
      <span class="badge <?= $x['status'] === 'issued' ? 'ok' : ($x['status'] === 'pending' ? '' : 'warn') ?>" style="align-self:center"><?= $x['status'] === 'issued' ? 'Emitido · válido' : ($x['status'] === 'pending' ? 'Apto · ainda não emitido' : 'Revogado') ?></span>
      <h1 style="margin:0"><?= h($x['name']) ?></h1><p class="muted" style="margin:0"><?= h($x['title']) ?></p>
      <div class="qr-box" data-qr="<?= h($link) ?>" data-code="<?= h($x['code']) ?>" style="min-height:260px"><noscript>Ative o JavaScript para ver o QR code.</noscript></div>
      <div><span class="muted small">Código do certificado</span><br><code class="big-code"><?= h($x['code']) ?></code></div>
      <a href="<?= h($link) ?>" target="_blank" rel="noopener" class="small" style="word-break:break-all"><?= h($link) ?></a>
      <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap"><button class="btn" type="button" data-qr-svg>Baixar QR (SVG)</button><button class="btn" type="button" data-qr-png>Baixar QR (PNG)</button></div>
      <?php if ($x['status'] === 'pending'): ?><form method="post" action="/admin/certificados/<?= (int) $x['id'] ?>/emitir"><button class="btn primary" type="submit">Marcar como emitido</button></form><?php endif; ?>
      <p class="muted small" style="margin:0">Coloque o código e o QR no certificado que vocês criarem. Quem escanear verá os dados e se o certificado é válido.</p></div>
    <script src="/static/qrcode.min.js"></script><script src="/static/certqr.js"></script>
    <?php render(['title' => 'Certificado ' . $x['code'], 'active' => 'certificados', 'narrow' => true]);
});
admin_route('GET', '/admin/certificados.csv', function () {
    $rows = DB::all("SELECT ce.*, u.name, u.email, c.title FROM certificates ce JOIN users u ON u.id=ce.user_id JOIN courses c ON c.id=ce.course_id WHERE ce.status!='pending' ORDER BY ce.id");
    $lines = [implode(',', array_map('csv_cell', ['Código', 'Aluno', 'E-mail', 'Curso', 'Emitido em', 'Situação']))];
    foreach ($rows as $x) $lines[] = implode(',', array_map('csv_cell', [$x['code'], $x['name'], $x['email'], $x['title'], $x['issued_on'] ?: $x['issued_at'], $x['status'] === 'issued' ? 'Válido' : 'Revogado']));
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="certificados-emitidos.csv"');
    echo "\xEF\xBB\xBF" . implode("\r\n", $lines);
    exit;
});
