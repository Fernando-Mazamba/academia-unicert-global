<?php
// Ficheiros dos cursos, fórum e ficheiros de entregas.

route('GET', '/arquivo/{id}', function ($a) {
    $u = require_login();
    $m = DB::one('SELECT * FROM materials WHERE id=?', [num($a['id']) ?: 0]);
    if (!$m || !can_access_course($u, (int) $m['course_id'])) http_error(404, t('file.notfound'));
    $file = UPLOADS . '/' . basename($m['stored_name']);
    if (!is_file($file)) http_error(404, t('file.notfound'));
    $T = type_from_stored($m['stored_name']);
    $inline = $T['inline'] && !qs('baixar');
    send_file($file, $T['mime'], $inline ? 'inline' : 'attachment', $m['original_name']);
});
route('GET', '/entrega/{id}/arquivo', function ($a) {
    $u = require_login();
    $s = DB::one('SELECT * FROM submissions WHERE id=?', [num($a['id']) ?: 0]);
    if (!$s || !$s['stored_name'] || ($s['user_id'] != $u['id'] && $u['role'] !== 'admin')) http_error(404, t('file.notfound'));
    $file = UPLOADS . '/' . basename($s['stored_name']);
    if (!is_file($file)) http_error(404, t('file.notfound'));
    send_file($file, 'application/octet-stream', 'attachment', $s['original_name']);
});

// ---------- fórum ----------
function forum_back(array $u, int $courseId): string { return $u['role'] === 'admin' ? "/admin/cursos/$courseId" : "/aluno/curso/$courseId"; }

route('GET', '/forum/curso/{id}', function ($a) {
    $u = require_login();
    $id = num($a['id']);
    $c = $id ? can_access_course($u, $id) : null;
    if (!$c) http_error(404, t('f.notfound'));
    $topics = DB::all('SELECT t.*, u.name, u.role, u.photo, u.id uid,
        (SELECT COUNT(*) FROM posts p WHERE p.topic_id=t.id) n,
        (SELECT MAX(created_at) FROM posts p WHERE p.topic_id=t.id) last
        FROM topics t JOIN users u ON u.id=t.user_id WHERE t.course_id=? ORDER BY last DESC, t.id DESC', [$id]);
    ob_start(); ?>
    <p><a href="<?= h(forum_back($u, $id)) ?>">← <?= h($c['title']) ?></a></p><h1><?= h(t('f.title')) ?></h1>
    <div class="cols"><div class="main">
      <?php if ($topics): ?><div class="table-wrap"><table><thead><tr><th><?= h(t('f.topic')) ?></th><th><?= h(t('f.replies')) ?></th><th><?= h(t('f.last')) ?></th></tr></thead><tbody>
        <?php foreach ($topics as $tp): ?><tr><td><div class="person"><?= avatar(['id' => $tp['uid'], 'name' => $tp['name'], 'photo' => $tp['photo']], 'md') ?><div>
          <a href="/forum/topico/<?= (int) $tp['id'] ?>"><strong><?= h($tp['title']) ?></strong></a><br><span class="muted small"><?= h($tp['name']) ?><?= $tp['role'] === 'admin' ? ' (' . h(mb_strtolower(t('f.team'))) . ')' : '' ?></span></div></div></td>
          <td><?= max($tp['n'] - 1, 0) ?></td><td><?= h(fmt_datetime($tp['last'] ?: $tp['created_at'])) ?></td></tr><?php endforeach; ?>
      </tbody></table></div><?php else: ?><div class="card"><p><?= h(t('f.none')) ?></p></div><?php endif; ?>
    </div>
    <aside class="side card"><h2><?= h(t('f.new')) ?></h2>
      <form method="post" action="/forum/curso/<?= $id ?>/topicos">
        <div class="field"><label for="ft"><?= h(t('f.ftitle')) ?></label><input id="ft" name="title" type="text" maxlength="150" required></div>
        <div class="field"><label for="fb"><?= h(t('f.fbody')) ?></label><textarea id="fb" name="body" rows="5" maxlength="5000" required></textarea></div>
        <button class="btn primary" type="submit"><?= h(t('f.publish')) ?></button></form></aside></div>
    <?php render(['title' => t('f.title') . ' · ' . $c['title'], 'active' => 'cursos']);
});
route('POST', '/forum/curso/{id}/topicos', function ($a) {
    $u = require_login();
    $id = num($a['id']);
    if (!$id || !can_access_course($u, $id)) http_error(404, t('f.notfound'));
    $title = clip(post('title'), 150); $body = clip(post('body'), 5000);
    if (!$title || !$body) redirect("/forum/curso/$id", null, t('f.fill'));
    $tid = DB::insert('topics', ['course_id' => $id, 'user_id' => $u['id'], 'title' => $title, 'created_at' => now_utc()]);
    DB::insert('posts', ['topic_id' => $tid, 'user_id' => $u['id'], 'body' => $body, 'created_at' => now_utc()]);
    redirect("/forum/topico/$tid");
});
route('GET', '/forum/topico/{id}', function ($a) {
    $u = require_login();
    $tp = DB::one('SELECT * FROM topics WHERE id=?', [num($a['id']) ?: 0]);
    $c = $tp ? can_access_course($u, (int) $tp['course_id']) : null;
    if (!$c) http_error(404, t('f.topicnotfound'));
    $posts = DB::all('SELECT p.*, u.name, u.role, u.photo, u.id uid FROM posts p JOIN users u ON u.id=p.user_id WHERE p.topic_id=? ORDER BY p.id', [$tp['id']]);
    $admin = $u['role'] === 'admin';
    ob_start(); ?>
    <p><a href="/forum/curso/<?= (int) $c['id'] ?>"><?= h(t('f.backforum', ['title' => $c['title']])) ?></a></p>
    <div class="row"><h1><?= h($tp['title']) ?></h1>
      <?php if ($admin): ?><form method="post" action="/forum/topico/<?= (int) $tp['id'] ?>/excluir" data-confirm="<?= h(t('f.deltopicq')) ?>"><button class="btn danger small" type="submit"><?= h(t('f.deltopic')) ?></button></form><?php endif; ?></div>
    <?php foreach ($posts as $i => $p): ?>
      <div class="post <?= $p['role'] === 'admin' ? 'staff' : '' ?>"><div class="who"><?= avatar(['id' => $p['uid'], 'name' => $p['name'], 'photo' => $p['photo']], 'md') ?><span><?= h($p['name']) ?></span>
        <?php if ($p['role'] === 'admin'): ?><span class="badge ok"><?= h(t('f.team')) ?></span><?php endif; ?>
        <span class="muted small" style="font-weight:400"><?= h(fmt_datetime($p['created_at'])) ?></span>
        <?php if ($admin && $i > 0): ?><form method="post" action="/forum/post/<?= (int) $p['id'] ?>/excluir" class="inline" data-confirm="<?= h(t('f.delpostq')) ?>"><button class="linkbtn" type="submit" style="min-height:0;color:var(--err)"><?= h(t('f.del')) ?></button></form><?php endif; ?></div>
        <p><?= nl2br(h($p['body'])) ?></p></div>
    <?php endforeach; ?>
    <div class="card"><form method="post" action="/forum/topico/<?= (int) $tp['id'] ?>/respostas">
      <div class="field"><label for="rb"><?= h(t('f.yourreply')) ?></label><textarea id="rb" name="body" rows="4" maxlength="5000" required></textarea></div>
      <button class="btn primary" type="submit"><?= h(t('f.reply')) ?></button></form></div>
    <?php render(['title' => $tp['title'], 'active' => 'cursos']);
});
route('POST', '/forum/topico/{id}/respostas', function ($a) {
    $u = require_login();
    $tp = DB::one('SELECT * FROM topics WHERE id=?', [num($a['id']) ?: 0]);
    if (!$tp || !can_access_course($u, (int) $tp['course_id'])) http_error(404, t('f.topicnotfound'));
    $body = clip(post('body'), 5000);
    if (!$body) redirect('/forum/topico/' . $tp['id'], null, t('f.writereply'));
    DB::insert('posts', ['topic_id' => $tp['id'], 'user_id' => $u['id'], 'body' => $body, 'created_at' => now_utc()]);
    redirect('/forum/topico/' . $tp['id']);
});
route('POST', '/forum/topico/{id}/excluir', function ($a) {
    $u = require_login();
    if ($u['role'] !== 'admin') http_error(403, 'Somente a equipe pode excluir.');
    $tp = DB::one('SELECT * FROM topics WHERE id=?', [num($a['id']) ?: 0]);
    if (!$tp) http_error(404, t('f.topicnotfound'));
    DB::exec('DELETE FROM posts WHERE topic_id=?', [$tp['id']]);
    DB::exec('DELETE FROM topics WHERE id=?', [$tp['id']]);
    redirect('/forum/curso/' . $tp['course_id'], 'Tópico excluído.');
});
route('POST', '/forum/post/{id}/excluir', function ($a) {
    $u = require_login();
    if ($u['role'] !== 'admin') http_error(403, 'Somente a equipe pode excluir.');
    $p = DB::one('SELECT * FROM posts WHERE id=?', [num($a['id']) ?: 0]);
    if (!$p) http_error(404, 'Resposta não encontrada.');
    DB::exec('DELETE FROM posts WHERE id=?', [$p['id']]);
    redirect('/forum/topico/' . $p['topic_id'], 'Resposta excluída.');
});
