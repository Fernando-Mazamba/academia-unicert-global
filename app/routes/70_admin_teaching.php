<?php
// Admin: aulas ao vivo, presença, exercícios práticos, correção de entregas e notas.

/** "2026-03-10T19:00" (hora local do navegador) + deslocamento em minutos => UTC "Y-m-d H:i:s" */
function local_to_utc($v, $offset): ?string
{
    if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/', (string) $v, $m)) return null;
    $off = is_numeric($offset) ? (int) $offset : 0;
    $ts = gmmktime((int) $m[4], (int) $m[5], 0, (int) $m[2], (int) $m[3], (int) $m[1]) + $off * 60;
    return gmdate('Y-m-d H:i:s', $ts);
}
function url_ok(string $u): bool { return $u === '' || (bool) preg_match('#^https?://[^\s]+$#i', $u); }
function tz_field(): string { return '<input type="hidden" name="tzoffset" value="0" data-tz>'; }
function time_tag(?string $s): string { return $s ? '<time data-local datetime="' . h(utc_iso($s)) . '">' . h($s) . ' UTC</time>' : ''; }

// ================= AULAS AO VIVO =================
admin_route('GET', '/admin/cursos/{id}/aovivo', function ($a) {
    $c = course_or_404($a['id']); $cid = (int) $c['id'];
    $list = DB::all('SELECT s.*, (SELECT COUNT(*) FROM attendance a WHERE a.session_id=s.id) np FROM live_sessions s WHERE s.course_id=? ORDER BY s.starts_at', [$cid]);
    ob_start(); ?>
    <p><a href="/admin/cursos/<?= $cid ?>">← <?= h($c['title']) ?></a></p><h1>Aulas ao vivo</h1>
    <p class="muted">Os horários que você digita valem para o fuso do seu navegador; cada aluno vê no fuso dele. O link (Zoom, Google Meet, Teams…) só aparece para alunos matriculados.</p>
    <div class="cols"><div class="main stack">
      <?php if ($list): ?><div class="table-wrap"><table><thead><tr><th>Aula</th><th>Quando</th><th>Presenças</th><th></th></tr></thead><tbody>
        <?php foreach ($list as $s): ?><tr><td><strong><?= h($s['title']) ?></strong></td><td><?= time_tag($s['starts_at']) ?><br><span class="muted small"><?= (int) $s['duration_min'] ?> min</span></td><td><?= (int) $s['np'] ?></td>
          <td><a class="btn small" href="/admin/aovivo/<?= (int) $s['id'] ?>">Editar / presença</a></td></tr><?php endforeach; ?></tbody></table></div>
      <?php else: ?><div class="card"><p>Nenhuma aula ao vivo agendada.</p></div><?php endif; ?></div>
      <aside class="side card"><h2>Agendar aula ao vivo</h2><form method="post" action="/admin/cursos/<?= $cid ?>/aovivo" data-tzform><?= tz_field() ?>
        <div class="field"><label for="st">Título</label><input id="st" name="title" type="text" maxlength="160" required></div>
        <div class="field"><label for="sd">Data e hora</label><input id="sd" name="starts_local" type="datetime-local" required></div>
        <div class="field"><label for="sm">Duração (minutos)</label><input id="sm" name="duration_min" type="number" min="5" max="600" value="90" required></div>
        <div class="field"><label for="su">Link da sala (Zoom, Meet, Teams)</label><input id="su" name="url" type="url" placeholder="https://..."></div>
        <div class="field"><label for="sn">Observações para o aluno</label><textarea id="sn" name="notes" rows="2" maxlength="500"></textarea></div>
        <button class="btn primary" type="submit">Agendar</button></form></aside></div>
    <?php render(['title' => 'Aulas ao vivo', 'active' => 'cursos']);
});
function session_fields(): array
{
    $starts = local_to_utc(post('starts_local'), post('tzoffset'));
    $url = clip(post('url'), 500); $rec = clip(post('recording_url'), 500);
    if (!clip(post('title'), 160)) return ['error' => 'Informe o título da aula.'];
    if (!$starts) return ['error' => 'Informe a data e a hora.'];
    if (!url_ok($url) || !url_ok($rec)) return ['error' => 'Os links precisam começar com http:// ou https://.'];
    return ['title' => clip(post('title'), 160), 'starts' => $starts, 'dur' => (int) min(600, max(5, (int) post('duration_min', 60) ?: 60)), 'url' => $url, 'notes' => clip(post('notes'), 500), 'rec' => $rec];
}
admin_route('POST', '/admin/cursos/{id}/aovivo', function ($a) {
    $c = course_or_404($a['id']); $to = "/admin/cursos/{$c['id']}/aovivo";
    $f = session_fields();
    if (isset($f['error'])) adm_back($to, $f['error']);
    DB::insert('live_sessions', ['course_id' => $c['id'], 'title' => $f['title'], 'starts_at' => $f['starts'], 'duration_min' => $f['dur'], 'url' => $f['url'], 'notes' => $f['notes'], 'recording_url' => '']);
    adm_back($to, 'Aula ao vivo agendada.', true);
});
function session_or_404(string $id): array
{
    $s = DB::one('SELECT * FROM live_sessions WHERE id=?', [num($id) ?: 0]);
    if (!$s) http_error(404, 'Aula ao vivo não encontrada.');
    return $s;
}
admin_route('GET', '/admin/aovivo/{id}', function ($a) {
    $s = session_or_404($a['id']);
    $c = DB::one('SELECT * FROM courses WHERE id=?', [$s['course_id']]);
    $students = DB::all("SELECT u.id,u.name,u.email, (SELECT 1 FROM attendance a WHERE a.session_id=? AND a.user_id=u.id) present FROM enrollments e JOIN users u ON u.id=e.user_id WHERE e.course_id=? AND u.role='student' ORDER BY u.name", [$s['id'], $s['course_id']]);
    ob_start(); ?>
    <p><a href="/admin/cursos/<?= (int) $c['id'] ?>/aovivo">← Aulas ao vivo · <?= h($c['title']) ?></a></p><h1><?= h($s['title']) ?></h1>
    <div class="cols"><div class="main stack"><div class="card"><h2>Presença</h2>
      <?php if ($students): ?><form method="post" action="/admin/aovivo/<?= (int) $s['id'] ?>/presenca"><div class="checks field">
        <?php foreach ($students as $u): ?><label><input type="checkbox" name="u[]" value="<?= (int) $u['id'] ?>" <?= $u['present'] ? 'checked' : '' ?>> <?= h($u['name']) ?> <span class="muted small"><?= h($u['email']) ?></span></label><?php endforeach; ?></div>
        <button class="btn primary" type="submit">Salvar presença</button></form>
      <?php else: ?><p class="muted">Nenhum aluno matriculado neste curso.</p><?php endif; ?></div></div>
    <aside class="side card"><h2>Dados da aula</h2><form method="post" action="/admin/aovivo/<?= (int) $s['id'] ?>" data-tzform><?= tz_field() ?>
      <div class="field"><label for="st">Título</label><input id="st" name="title" type="text" value="<?= h($s['title']) ?>" required></div>
      <div class="field"><label for="sd">Data e hora</label><input id="sd" name="starts_local" type="datetime-local" data-utc="<?= h(utc_iso($s['starts_at'])) ?>" required></div>
      <div class="field"><label for="sm">Duração (minutos)</label><input id="sm" name="duration_min" type="number" min="5" max="600" value="<?= (int) $s['duration_min'] ?>" required></div>
      <div class="field"><label for="su">Link da sala</label><input id="su" name="url" type="url" value="<?= h($s['url']) ?>"></div>
      <div class="field"><label for="sr">Link da gravação (depois da aula)</label><input id="sr" name="recording_url" type="url" value="<?= h($s['recording_url']) ?>"></div>
      <div class="field"><label for="sn">Observações</label><textarea id="sn" name="notes" rows="2" maxlength="500"><?= h($s['notes']) ?></textarea></div>
      <button class="btn primary" type="submit">Salvar</button></form>
      <form method="post" action="/admin/aovivo/<?= (int) $s['id'] ?>/excluir" data-confirm="Excluir esta aula ao vivo e as presenças?" style="margin-top:16px"><button class="btn danger" type="submit">Excluir</button></form></aside></div>
    <?php render(['title' => $s['title'], 'active' => 'cursos']);
});
admin_route('POST', '/admin/aovivo/{id}', function ($a) {
    $s = session_or_404($a['id']); $to = '/admin/aovivo/' . $s['id'];
    $f = session_fields();
    if (isset($f['error'])) adm_back($to, $f['error']);
    DB::update('live_sessions', ['title' => $f['title'], 'starts_at' => $f['starts'], 'duration_min' => $f['dur'], 'url' => $f['url'], 'notes' => $f['notes'], 'recording_url' => $f['rec']], 'id=?', [$s['id']]);
    adm_back($to, 'Aula salva.', true);
});
admin_route('POST', '/admin/aovivo/{id}/presenca', function ($a) {
    $s = session_or_404($a['id']);
    $ids = post_ids('u');
    $enrolled = array_map('intval', array_column(DB::all('SELECT user_id FROM enrollments WHERE course_id=?', [$s['course_id']]), 'user_id'));
    DB::begin();
    DB::exec('DELETE FROM attendance WHERE session_id=?', [$s['id']]);
    foreach (array_unique($ids) as $id) if (in_array($id, $enrolled, true)) DB::insert('attendance', ['session_id' => $s['id'], 'user_id' => $id], true);
    DB::commit();
    foreach ($enrolled as $uid) maybe_issue_certificate($uid, (int) $s['course_id']);
    adm_back('/admin/aovivo/' . $s['id'], 'Presença salva.', true);
});
admin_route('POST', '/admin/aovivo/{id}/excluir', function ($a) {
    $s = session_or_404($a['id']);
    DB::exec('DELETE FROM attendance WHERE session_id=?', [$s['id']]);
    DB::exec('DELETE FROM live_sessions WHERE id=?', [$s['id']]);
    adm_back("/admin/cursos/{$s['course_id']}/aovivo", 'Aula ao vivo excluída.', true);
});

// ================= EXERCÍCIOS =================
admin_route('GET', '/admin/cursos/{id}/exercicios', function ($a) {
    $c = course_or_404($a['id']); $cid = (int) $c['id'];
    $list = DB::all("SELECT a.*, (SELECT COUNT(DISTINCT user_id) FROM submissions s WHERE s.assignment_id=a.id) nu, (SELECT COUNT(*) FROM submissions s WHERE s.assignment_id=a.id AND s.status='submitted') pend FROM assignments a WHERE a.course_id=? ORDER BY a.position,a.id", [$cid]);
    ob_start(); ?>
    <p><a href="/admin/cursos/<?= $cid ?>">← <?= h($c['title']) ?></a></p><h1>Exercícios práticos</h1>
    <p class="muted">Exercícios obrigatórios precisam ser aprovados para o aluno ficar apto ao certificado. O aluno envia texto e/ou arquivo; você aprova com nota ou devolve para refazer.</p>
    <div class="cols"><div class="main stack">
      <?php if ($list): ?><div class="table-wrap"><table><thead><tr><th>Exercício</th><th>Tipo</th><th>Alunos</th><th>A corrigir</th><th></th></tr></thead><tbody>
        <?php foreach ($list as $x): ?><tr><td><strong><?= h($x['title']) ?></strong></td><td><?= $x['required'] ? 'Obrigatório' : 'Opcional' ?></td><td><?= (int) $x['nu'] ?></td><td><?= (int) $x['pend'] ?></td><td><a class="btn small" href="/admin/exercicios/<?= (int) $x['id'] ?>">Abrir</a></td></tr><?php endforeach; ?></tbody></table></div>
      <?php else: ?><div class="card"><p>Nenhum exercício criado.</p></div><?php endif; ?></div>
      <aside class="side card"><h2>Novo exercício</h2><form method="post" action="/admin/cursos/<?= $cid ?>/exercicios" data-tzform><?= tz_field() ?>
        <div class="field"><label for="at">Título</label><input id="at" name="title" type="text" maxlength="160" required></div>
        <div class="field"><label for="ai">Instruções</label><textarea id="ai" name="instructions" rows="6" maxlength="8000" required></textarea></div>
        <div class="field"><label for="ad">Prazo (opcional)</label><input id="ad" name="due_local" type="datetime-local"></div>
        <div class="field"><label for="ap">Nota mínima para aprovação (%)</label><input id="ap" name="pass_score" type="number" min="1" max="100" value="60" required></div>
        <div class="checks field"><label><input type="checkbox" name="required" value="1" checked> Obrigatório para concluir o curso</label></div>
        <button class="btn primary" type="submit">Criar exercício</button></form></aside></div>
    <?php render(['title' => 'Exercícios práticos', 'active' => 'cursos']);
});
function assign_fields(): array
{
    $title = clip(post('title'), 160);
    if (!$title) return ['error' => 'Informe o título do exercício.'];
    $ins = clip(post('instructions'), 8000);
    if (!$ins) return ['error' => 'Escreva as instruções.'];
    $due = post('due_local') ? local_to_utc(post('due_local'), post('tzoffset')) : '';
    if (post('due_local') && !$due) return ['error' => 'Prazo inválido.'];
    return ['title' => $title, 'instructions' => $ins, 'due_at' => $due ?: '', 'pass_score' => (int) min(100, max(1, (int) post('pass_score', 60) ?: 60)), 'required' => post('required') ? 1 : 0];
}
admin_route('POST', '/admin/cursos/{id}/exercicios', function ($a) {
    $c = course_or_404($a['id']); $to = "/admin/cursos/{$c['id']}/exercicios";
    $f = assign_fields();
    if (isset($f['error'])) adm_back($to, $f['error']);
    $pos = (int) DB::val('SELECT COALESCE(MAX(position),0)+1 FROM assignments WHERE course_id=?', [$c['id']]);
    DB::insert('assignments', ['course_id' => $c['id'], 'position' => $pos] + $f);
    adm_back($to, 'Exercício criado.', true);
});
function assign_or_404(string $id): array
{
    $a = DB::one('SELECT * FROM assignments WHERE id=?', [num($id) ?: 0]);
    if (!$a) http_error(404, 'Exercício não encontrado.');
    return $a;
}
admin_route('GET', '/admin/exercicios/{id}', function ($x) {
    $a = assign_or_404($x['id']);
    $c = DB::one('SELECT * FROM courses WHERE id=?', [$a['course_id']]);
    $subs = DB::all('SELECT s.*, u.name FROM submissions s JOIN users u ON u.id=s.user_id WHERE s.assignment_id=? ORDER BY s.id DESC', [$a['id']]);
    $lbl = ['submitted' => 'Aguardando correção', 'approved' => 'Aprovado', 'returned' => 'Devolvido'];
    ob_start(); ?>
    <p><a href="/admin/cursos/<?= (int) $c['id'] ?>/exercicios">← Exercícios · <?= h($c['title']) ?></a></p><h1><?= h($a['title']) ?></h1>
    <div class="cols"><div class="main stack"><h2>Entregas</h2>
      <?php if ($subs): ?><div class="table-wrap"><table><thead><tr><th>Aluno</th><th>Envio</th><th>Situação</th><th></th></tr></thead><tbody>
        <?php foreach ($subs as $s): ?><tr><td><?= h($s['name']) ?></td><td>#<?= (int) $s['attempt_no'] ?> · <?= h(fmt_datetime($s['submitted_at'])) ?><?= $s['late'] ? ' <span class="badge warn">atraso</span>' : '' ?></td>
          <td><span class="badge <?= $s['status'] === 'approved' ? 'ok' : ($s['status'] === 'returned' ? 'warn' : '') ?>"><?= h($lbl[$s['status']] ?? $s['status']) ?></span><?= $s['score'] !== null ? ' ' . (int) $s['score'] . '%' : '' ?></td>
          <td><a class="btn small" href="/admin/entregas/<?= (int) $s['id'] ?>">Corrigir</a></td></tr><?php endforeach; ?></tbody></table></div>
      <?php else: ?><div class="card"><p>Ainda não há entregas.</p></div><?php endif; ?></div>
      <aside class="side card"><h2>Editar exercício</h2><form method="post" action="/admin/exercicios/<?= (int) $a['id'] ?>" data-tzform><?= tz_field() ?>
        <div class="field"><label for="at">Título</label><input id="at" name="title" type="text" value="<?= h($a['title']) ?>" required></div>
        <div class="field"><label for="ai">Instruções</label><textarea id="ai" name="instructions" rows="8" required><?= h($a['instructions']) ?></textarea></div>
        <div class="field"><label for="ad">Prazo (opcional)</label><input id="ad" name="due_local" type="datetime-local" <?= $a['due_at'] ? 'data-utc="' . h(utc_iso($a['due_at'])) . '"' : '' ?>></div>
        <div class="field"><label for="ap">Nota mínima (%)</label><input id="ap" name="pass_score" type="number" min="1" max="100" value="<?= (int) $a['pass_score'] ?>" required></div>
        <div class="checks field"><label><input type="checkbox" name="required" value="1" <?= $a['required'] ? 'checked' : '' ?>> Obrigatório para concluir o curso</label></div>
        <button class="btn primary" type="submit">Salvar</button></form>
        <form method="post" action="/admin/exercicios/<?= (int) $a['id'] ?>/excluir" data-confirm="Excluir este exercício e todas as entregas?" style="margin-top:16px"><button class="btn danger" type="submit">Excluir exercício</button></form></aside></div>
    <?php render(['title' => $a['title'], 'active' => 'cursos']);
});
admin_route('POST', '/admin/exercicios/{id}', function ($x) {
    $a = assign_or_404($x['id']);
    $f = assign_fields();
    if (isset($f['error'])) adm_back('/admin/exercicios/' . $a['id'], $f['error']);
    DB::update('assignments', $f, 'id=?', [$a['id']]);
    foreach (DB::all('SELECT DISTINCT user_id FROM submissions WHERE assignment_id=?', [$a['id']]) as $u) maybe_issue_certificate((int) $u['user_id'], (int) $a['course_id']);
    adm_back('/admin/exercicios/' . $a['id'], 'Exercício salvo.', true);
});
admin_route('POST', '/admin/exercicios/{id}/excluir', function ($x) {
    $a = assign_or_404($x['id']);
    foreach (DB::all('SELECT stored_name FROM submissions WHERE assignment_id=?', [$a['id']]) as $s) delete_upload($s['stored_name']);
    DB::exec('DELETE FROM submissions WHERE assignment_id=?', [$a['id']]);
    DB::exec('DELETE FROM assignments WHERE id=?', [$a['id']]);
    adm_back("/admin/cursos/{$a['course_id']}/exercicios", 'Exercício excluído.', true);
});

// ---------- Entregas ----------
admin_route('GET', '/admin/entregas', function () {
    $rows = DB::all("SELECT s.*, u.name, a.title atitle, c.title ctitle FROM submissions s JOIN users u ON u.id=s.user_id JOIN assignments a ON a.id=s.assignment_id JOIN courses c ON c.id=a.course_id WHERE s.status='submitted' ORDER BY s.id");
    ob_start(); ?>
    <h1>Entregas para corrigir</h1>
    <?php if ($rows): ?><div class="table-wrap"><table><thead><tr><th>Aluno</th><th>Exercício</th><th>Curso</th><th>Enviado</th><th></th></tr></thead><tbody>
      <?php foreach ($rows as $s): ?><tr><td><?= h($s['name']) ?></td><td><?= h($s['atitle']) ?></td><td><?= h($s['ctitle']) ?></td><td><?= h(fmt_datetime($s['submitted_at'])) ?><?= $s['late'] ? ' <span class="badge warn">atraso</span>' : '' ?></td><td><a class="btn small primary" href="/admin/entregas/<?= (int) $s['id'] ?>">Corrigir</a></td></tr><?php endforeach; ?></tbody></table></div>
    <?php else: ?><div class="card"><p>Nada para corrigir agora.</p></div><?php endif; ?>
    <?php render(['title' => 'Entregas', 'active' => 'entregas']);
});
function sub_or_404(string $id): array
{
    $s = DB::one('SELECT s.*, u.name uname, u.email, a.title atitle, a.pass_score, a.course_id, a.instructions FROM submissions s JOIN users u ON u.id=s.user_id JOIN assignments a ON a.id=s.assignment_id WHERE s.id=?', [num($id) ?: 0]);
    if (!$s) http_error(404, 'Entrega não encontrada.');
    return $s;
}
admin_route('GET', '/admin/entregas/{id}', function ($a) {
    $s = sub_or_404($a['id']);
    $lbl = ['submitted' => 'aguardando correção', 'approved' => 'aprovado', 'returned' => 'devolvido'];
    ob_start(); ?>
    <p><a href="/admin/exercicios/<?= (int) $s['assignment_id'] ?>">← <?= h($s['atitle']) ?></a></p><h1><?= h($s['atitle']) ?></h1>
    <p class="muted"><?= h($s['uname']) ?> · <?= h($s['email']) ?> · envio #<?= (int) $s['attempt_no'] ?> · <?= h(fmt_datetime($s['submitted_at'])) ?><?= $s['late'] ? ' · enviado com atraso' : '' ?></p>
    <div class="cols"><div class="main stack">
      <div class="card"><h2>Resposta do aluno</h2><?= $s['body'] ? '<div class="prose">' . rich_text($s['body']) . '</div>' : '<p class="muted">Sem texto.</p>' ?>
        <?= $s['stored_name'] ? '<p><a class="btn" href="/entrega/' . (int) $s['id'] . '/arquivo">Baixar ' . h($s['original_name']) . '</a></p>' : '' ?></div>
      <div class="card"><h2>Instruções do exercício</h2><div class="prose"><?= rich_text($s['instructions']) ?></div></div></div>
    <aside class="side card"><h2>Correção</h2>
      <p class="small">Situação atual: <strong><?= h($lbl[$s['status']] ?? $s['status']) ?></strong><?= $s['score'] !== null ? ' · ' . (int) $s['score'] . '%' : '' ?></p>
      <form method="post" action="/admin/entregas/<?= (int) $s['id'] ?>/avaliar">
        <div class="field"><label for="sc">Nota (0 a 100) — mínima <?= (int) $s['pass_score'] ?>%</label><input id="sc" name="score" type="number" min="0" max="100" value="<?= $s['score'] !== null ? (int) $s['score'] : '' ?>"></div>
        <div class="field"><label for="fb">Comentário para o aluno</label><textarea id="fb" name="feedback" rows="6" maxlength="4000"><?= h($s['feedback']) ?></textarea></div>
        <div class="row" style="justify-content:flex-start"><button class="btn primary" name="acao" value="approve" type="submit">Aprovar</button><button class="btn" name="acao" value="return" type="submit">Devolver para refazer</button></div></form></aside></div>
    <?php render(['title' => 'Corrigir entrega', 'active' => 'entregas']);
});
admin_route('POST', '/admin/entregas/{id}/avaliar', function ($a) {
    $s = sub_or_404($a['id']); $back = '/admin/entregas/' . $s['id'];
    $last = (int) DB::val('SELECT MAX(attempt_no) FROM submissions WHERE assignment_id=? AND user_id=?', [$s['assignment_id'], $s['user_id']]);
    if ((int) $s['attempt_no'] !== $last) adm_back($back, 'Só o último envio do aluno pode ser corrigido.');
    $fb = clip(post('feedback'), 4000);
    $raw = trim((string) post('score'));
    $score = $raw === '' ? null : (preg_match('/^\d{1,3}$/', $raw) && (int) $raw <= 100 ? (int) $raw : false);
    if ($score === false) adm_back($back, 'A nota deve ser um número inteiro de 0 a 100.');
    if (post('acao') === 'approve') {
        if ($score === null) adm_back($back, 'Informe a nota para aprovar.');
        if ($score < $s['pass_score']) adm_back($back, "A nota está abaixo do mínimo ({$s['pass_score']}%). Devolva para refazer ou aumente a nota.");
        DB::exec("UPDATE submissions SET status='approved', score=?, feedback=?, graded_at=? WHERE id=?", [$score, $fb, now_utc(), $s['id']]);
        maybe_issue_certificate((int) $s['user_id'], (int) $s['course_id']);
        adm_back('/admin/entregas', 'Entrega aprovada.', true);
    }
    if (post('acao') === 'return') {
        if (!$fb) adm_back($back, 'Escreva um comentário dizendo o que o aluno deve melhorar.');
        DB::exec("UPDATE submissions SET status='returned', score=?, feedback=?, graded_at=? WHERE id=?", [$score, $fb, now_utc(), $s['id']]);
        adm_back('/admin/entregas', 'Entrega devolvida ao aluno.', true);
    }
    adm_back($back, 'Escolha aprovar ou devolver.');
});

// ================= NOTAS =================
function gradebook(array $c): array
{
    $out = [];
    foreach (DB::all("SELECT u.id,u.name,u.email FROM enrollments e JOIN users u ON u.id=e.user_id WHERE e.course_id=? AND u.role='student' ORDER BY u.name", [$c['id']]) as $u)
        $out[] = ['u' => $u, 's' => course_status((int) $u['id'], (int) $c['id']), 'cert' => DB::one('SELECT code FROM certificates WHERE user_id=? AND course_id=?', [$u['id'], $c['id']])];
    return $out;
}
admin_route('GET', '/admin/cursos/{id}/notas', function ($a) {
    $c = course_or_404($a['id']); $cid = (int) $c['id'];
    $rows = gradebook($c);
    ob_start(); ?>
    <p><a href="/admin/cursos/<?= $cid ?>">← <?= h($c['title']) ?></a></p><div class="row"><h1>Notas e progresso</h1><a class="btn" href="/admin/cursos/<?= $cid ?>/notas.csv">Baixar CSV</a></div>
    <?php if ($rows): ?><div class="table-wrap"><table><thead><tr><th>Aluno</th><th>Aulas</th><th>Prova</th><th>Exercícios</th><th>Presença</th><th>Nota final</th><th>Situação</th><th></th></tr></thead><tbody>
      <?php foreach ($rows as ['u' => $u, 's' => $s, 'cert' => $cert]): $ap = count(array_filter($s['states'], fn($x) => $x['a']['required'] && $x['status'] === 'approved')); ?><tr>
        <td><a href="/admin/alunos/<?= (int) $u['id'] ?>"><?= h($u['name']) ?></a></td><td><?= (int) $s['done'] ?>/<?= (int) $s['total'] ?></td>
        <td><?= $s['exam']['grade'] !== null ? (int) $s['exam']['grade'] . '%' : '—' ?> <span class="muted small">(<?= (int) $s['exam']['n'] ?> tent.)</span></td>
        <td><?= $s['required'] ? $ap . '/' . count($s['required']) : '—' ?></td><td><?= $s['att']['required'] ? (int) $s['att']['pct'] . '%' : '—' ?></td><td><?= $s['overall'] !== null ? (int) $s['overall'] . '%' : '—' ?></td>
        <td><?= $cert ? '<span class="badge ok">Apto ao certificado</span>' : ($s['completed'] ? '<span class="badge ok">Concluído</span>' : '<span class="badge">Em andamento</span>') ?></td>
        <td><?php if ($s['hasQuiz'] && $s['exam']['n']): ?><form method="post" action="/admin/cursos/<?= $cid ?>/alunos/<?= (int) $u['id'] ?>/zerar-tentativas" data-confirm="Apagar as tentativas de prova de <?= h($u['name']) ?>? O aluno poderá refazer do zero."><button class="btn small" type="submit">Zerar tentativas</button></form><?php endif; ?></td></tr><?php endforeach; ?>
    </tbody></table></div><?php else: ?><div class="card"><p>Nenhum aluno matriculado.</p></div><?php endif; ?>
    <?php render(['title' => 'Notas', 'active' => 'cursos']);
});
admin_route('GET', '/admin/cursos/{id}/notas.csv', function ($a) {
    $c = course_or_404($a['id']);
    $lines = [implode(',', array_map('csv_cell', ['Aluno', 'E-mail', 'Aulas concluídas', 'Total de aulas', 'Nota da prova', 'Tentativas', 'Exercícios aprovados', 'Exercícios obrigatórios', 'Presença %', 'Nota final', 'Apto ao certificado']))];
    foreach (gradebook($c) as ['u' => $u, 's' => $s, 'cert' => $cert])
        $lines[] = implode(',', array_map('csv_cell', [$u['name'], $u['email'], $s['done'], $s['total'], $s['exam']['grade'] ?? '', $s['exam']['n'],
            count(array_filter($s['states'], fn($x) => $x['a']['required'] && $x['status'] === 'approved')), count($s['required']), $s['att']['required'] ? $s['att']['pct'] : '', $s['overall'] ?? '', $cert ? 'sim' : 'não']));
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="notas-curso-' . (int) $c['id'] . '.csv"');
    echo "\xEF\xBB\xBF" . implode("\r\n", $lines);
    exit;
});
admin_route('POST', '/admin/cursos/{id}/alunos/{uid}/zerar-tentativas', function ($a) {
    $c = course_or_404($a['id']);
    $uid = num($a['uid']); $quiz = DB::one('SELECT id FROM quizzes WHERE course_id=?', [$c['id']]);
    if ($quiz && $uid) DB::exec('DELETE FROM attempts WHERE user_id=? AND quiz_id=?', [$uid, $quiz['id']]);
    adm_back("/admin/cursos/{$c['id']}/notas", 'Tentativas apagadas.', true);
});
