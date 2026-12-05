<?php
// Painel, alunos e pedidos de matrícula.

admin_route('GET', '/admin', function () {
    $n = fn($sql) => (int) DB::val($sql);
    $stats = [
        ['Alunos ativos', $n("SELECT COUNT(*) FROM users WHERE role='student' AND active=1")],
        ['Cursos publicados', $n('SELECT COUNT(*) FROM courses WHERE published=1')],
        ['Matrículas', $n('SELECT COUNT(*) FROM enrollments')],
        ['Matrículas para analisar', $n("SELECT COUNT(*) FROM enrollment_requests WHERE status='new'")],
        ['Alunos aptos ao certificado', $n('SELECT COUNT(*) FROM certificates')],
        ['Entregas para corrigir', $n("SELECT COUNT(*) FROM submissions WHERE status='submitted'")],
    ];
    $rev = DB::all('SELECT currency, SUM(amount) t FROM payments GROUP BY currency');
    $recent = DB::all('SELECT p.*, u.name FROM payments p JOIN users u ON u.id=p.user_id ORDER BY p.id DESC LIMIT 6');
    $topics = DB::all('SELECT t.id, t.title, t.created_at, u.name, c.title ctitle FROM topics t JOIN users u ON u.id=t.user_id JOIN courses c ON c.id=t.course_id ORDER BY t.id DESC LIMIT 6');
    ob_start(); ?>
    <div class="row"><h1>Painel do administrador</h1><span><a class="btn primary" href="/admin/matriculas/nova">Nova matrícula</a> <a class="btn" href="/admin/cursos">Cursos</a></span></div>
    <div class="grid" style="margin-bottom:24px"><?php foreach ($stats as [$l, $v]): ?><div class="stat"><b><?= (int) $v ?></b><span class="muted"><?= h($l) ?></span></div><?php endforeach; ?>
      <div class="stat"><b><?= $rev ? h(implode(' · ', array_map(fn($x) => money($x['t'], $x['currency']), $rev))) : '—' ?></b><span class="muted">Pagamentos registrados</span></div></div>
    <div class="cols"><div class="main"><h2>Últimos pagamentos</h2>
      <?php if ($recent): ?><div class="table-wrap"><table><tbody><?php foreach ($recent as $p): ?><tr><td><?= h($p['name']) ?></td><td><?= h(money($p['amount'], $p['currency'])) ?></td><td><?= h($p['method']) ?></td><td><?= h(fmt_date($p['created_at'])) ?></td></tr><?php endforeach; ?></tbody></table></div>
      <?php else: ?><p class="muted">Nenhum pagamento registrado ainda.</p><?php endif; ?></div>
      <div class="side"><h2>Perguntas no fórum</h2>
      <?php if ($topics): ?><div class="stack"><?php foreach ($topics as $t): ?><div class="card"><a href="/forum/topico/<?= (int) $t['id'] ?>"><strong><?= h($t['title']) ?></strong></a><br><span class="muted small"><?= h($t['name']) ?> · <?= h($t['ctitle']) ?> · <?= h(fmt_date($t['created_at'])) ?></span></div><?php endforeach; ?></div>
      <?php else: ?><p class="muted">Sem perguntas ainda.</p><?php endif; ?></div></div>
    <?php render(['title' => 'Painel', 'active' => 'painel']);
});

// ---------- Alunos ----------
admin_route('GET', '/admin/alunos', function () {
    $q = clip(qs('q'), 80);
    $like = '%' . $q . '%';
    $rows = DB::all("SELECT u.*, (SELECT COUNT(*) FROM enrollments e WHERE e.user_id=u.id) nc FROM users u WHERE u.role='student' AND (?='' OR u.name LIKE ? OR u.email LIKE ?) ORDER BY u.id DESC", [$q, $like, $like]);
    ob_start(); ?>
    <div class="row"><h1>Alunos</h1><a class="btn primary" href="/admin/matriculas/nova">Nova matrícula</a></div>
    <form method="get" action="/admin/alunos" class="row" style="justify-content:flex-start;margin-bottom:16px"><div style="flex:1 1 280px"><label class="small muted" for="q">Buscar por nome ou e-mail</label><input id="q" name="q" type="search" value="<?= h($q) ?>"></div><button class="btn" type="submit">Buscar</button></form>
    <?php if ($rows): ?><div class="table-wrap"><table><thead><tr><th>Nome</th><th>E-mail</th><th>Cursos</th><th>Último acesso</th><th>Situação</th></tr></thead><tbody>
      <?php foreach ($rows as $u): ?><tr><td><div class="person"><?= avatar($u, 'md') ?><a href="/admin/alunos/<?= (int) $u['id'] ?>"><strong><?= h($u['name']) ?></strong></a></div></td><td><?= h($u['email']) ?></td><td><?= (int) $u['nc'] ?></td><td><?= $u['last_login'] ? h(fmt_datetime($u['last_login'])) : 'nunca entrou' ?></td><td><?= $u['active'] ? '<span class="badge ok">Ativo</span>' : '<span class="badge off">Bloqueado</span>' ?></td></tr><?php endforeach; ?>
    </tbody></table></div><?php else: ?><div class="card"><p>Nenhum aluno encontrado.</p></div><?php endif; ?>
    <?php render(['title' => 'Alunos', 'active' => 'alunos']);
});
admin_route('GET', '/admin/alunos/novo', fn() => redirect('/admin/matriculas/nova'));

function course_picks(): string
{
    $o = '<div class="field"><strong>Cursos a liberar</strong><div class="checks course-picks">';
    foreach (DB::all('SELECT id,title,published,price_text FROM courses ORDER BY title') as $c)
        $o .= '<label><input type="checkbox" name="course[]" value="' . (int) $c['id'] . '"> ' . h($c['title']) . ($c['price_text'] ? ' <span class="muted small">· ' . h($c['price_text']) . '</span>' : '') . ($c['published'] ? '' : ' (rascunho)') . '</label>';
    return $o . '</div></div>';
}
admin_route('GET', '/admin/matriculas/nova', function () {
    $students = DB::all("SELECT id,name,email FROM users WHERE role='student' ORDER BY name");
    ob_start(); ?>
    <p><a href="/admin/matriculas">← Matrículas</a></p><h1>Nova matrícula</h1>
    <p class="muted">Registe o aluno, escolha os cursos e o pagamento. O sistema gera o acesso (e-mail + senha) para enviar ao aluno.</p>
    <div class="stack enroll-forms">
      <section class="card"><h2>Aluno novo</h2><form method="post" action="/admin/alunos">
        <div class="field"><label for="name">Nome completo</label><input id="name" name="name" type="text" maxlength="120" required></div>
        <div class="grid2"><div class="field"><label for="email">E-mail (será o login)</label><input id="email" name="email" type="email" required></div>
          <div class="field"><label for="phone">WhatsApp / telefone</label><input id="phone" name="phone" type="tel" maxlength="40" placeholder="+244 900 000 000"></div></div>
        <div class="field"><label for="password">Senha de acesso</label><input id="password" name="password" type="text" minlength="8" placeholder="Em branco = gerar automaticamente"></div>
        <div class="checks field"><label><input type="checkbox" name="must_change" value="1"> Exigir troca de senha no primeiro acesso</label>
          <?php if (mail_enabled()): ?><label><input type="checkbox" name="send_mail" value="1" checked> Enviar o acesso ao aluno por e-mail</label><?php endif; ?></div>
        <?= course_picks() . pay_fields() ?><button class="btn primary" type="submit">Matricular e gerar acesso</button></form></section>
      <section class="card"><h2>Aluno já cadastrado</h2>
      <?php if ($students): ?><form method="post" action="/admin/matriculas/nova">
        <div class="field"><label for="st">Aluno</label><select id="st" name="student" required><option value="">Escolha…</option><?php foreach ($students as $x): ?><option value="<?= (int) $x['id'] ?>"><?= h($x['name']) ?> — <?= h($x['email']) ?></option><?php endforeach; ?></select></div>
        <?= course_picks() . pay_fields() ?><button class="btn primary" type="submit">Liberar cursos</button></form>
      <?php else: ?><p class="muted">Ainda não há alunos. Use o formulário acima.</p><?php endif; ?></section></div>
    <?php render(['title' => 'Nova matrícula', 'active' => 'matriculas']);
});
admin_route('POST', '/admin/matriculas/nova', function () {
    $u = DB::one("SELECT * FROM users WHERE id=? AND role='student'", [num(post('student')) ?: 0]);
    if (!$u) adm_back('/admin/matriculas/nova', 'Escolha o aluno.');
    $ids = post_ids('course');
    if (!$ids) adm_back('/admin/matriculas/nova', 'Escolha pelo menos um curso.');
    foreach ($ids as $cid) enroll_user((int) $u['id'], $cid);
    record_payment((int) $u['id'], count($ids) === 1 ? $ids[0] : null, $_POST);
    adm_back('/admin/alunos/' . $u['id'], count($ids) === 1 ? 'Curso liberado.' : count($ids) . ' cursos liberados.', true);
});
admin_route('POST', '/admin/alunos', function () {
    $name = clip(post('name'), 120); $email = strtolower(clip(post('email'), 200));
    if (!$name || !email_ok($email)) adm_back('/admin/matriculas/nova', 'Informe o nome e um e-mail válido.');
    if (DB::one('SELECT 1 FROM users WHERE email=?', [$email])) adm_back('/admin/matriculas/nova', 'Já existe um usuário com este e-mail.');
    $pw = clip(post('password'), 100);
    if ($pw && strlen($pw) < 8) adm_back('/admin/matriculas/nova', 'A senha precisa ter pelo menos 8 caracteres.');
    if (!$pw) $pw = gen_password();
    $id = DB::insert('users', ['name' => $name, 'email' => $email, 'password_hash' => hash_password($pw), 'role' => 'student', 'must_change' => post('must_change') ? 1 : 0, 'phone' => clip(post('phone'), 40), 'created_at' => now_utc()]);
    $ids = post_ids('course');
    foreach ($ids as $cid) enroll_user($id, $cid);
    record_payment($id, count($ids) === 1 ? $ids[0] : null, $_POST);
    $extra = '';
    if (post('send_mail') && mail_enabled()) {
        $platform = get_setting('platform_name', 'Academia Unicert Global');
        $sent = send_mail($email, "Seu acesso — $platform", "Olá, $name!\n\nSeu acesso à plataforma $platform:\n\nEndereço: " . base_url() . "/login\nE-mail: $email\nSenha: $pw\n\nRecomendamos trocar a senha no primeiro acesso (menu \"Minha conta\").");
        $extra = $sent ? '<div class="notice ok">Acesso enviado por e-mail para ' . h($email) . '.</div>' : '<div class="notice err">Não foi possível enviar o e-mail. Copie a mensagem abaixo e envie manualmente.</div>';
    }
    credentials_page('Aluno criado', ['id' => $id, 'name' => $name, 'email' => $email], $pw, $extra);
});

function student_or_404(string $id): array
{
    $u = DB::one("SELECT * FROM users WHERE id=? AND role='student'", [num($id) ?: 0]);
    if (!$u) http_error(404, 'Aluno não encontrado.');
    return $u;
}
admin_route('GET', '/admin/alunos/{id}', function ($a) {
    $u = student_or_404($a['id']); $uid = (int) $u['id'];
    $enr = DB::all('SELECT c.* FROM enrollments e JOIN courses c ON c.id=e.course_id WHERE e.user_id=? ORDER BY e.created_at', [$uid]);
    $others = DB::all('SELECT id,title FROM courses WHERE id NOT IN (SELECT course_id FROM enrollments WHERE user_id=?) ORDER BY title', [$uid]);
    $pays = DB::all('SELECT p.*, c.title ctitle FROM payments p LEFT JOIN courses c ON c.id=p.course_id WHERE p.user_id=? ORDER BY p.id DESC', [$uid]);
    $atts = DB::all('SELECT a.*, q.course_id, c.title FROM attempts a JOIN quizzes q ON q.id=a.quiz_id JOIN courses c ON c.id=q.course_id WHERE a.user_id=? ORDER BY a.id DESC', [$uid]);
    ob_start(); ?>
    <p><a href="/admin/alunos">← Alunos</a></p>
    <div class="row"><h1><?= h($u['name']) ?></h1><?= $u['active'] ? '<span class="badge ok">Ativo</span>' : '<span class="badge off">Bloqueado</span>' ?></div>
    <div class="cols"><div class="main stack">
      <div class="card"><h2>Cursos e progresso</h2>
        <?php if ($enr): ?><div class="table-wrap"><table><thead><tr><th>Curso</th><th>Progresso</th><th>Prova</th><th></th></tr></thead><tbody>
          <?php foreach ($enr as $c): $p = course_progress($uid, (int) $c['id']); ?><tr><td><?= h($c['title']) ?></td><td style="min-width:150px"><?= bar($p['pct']) ?><span class="small muted"><?= (int) $p['done'] ?>/<?= (int) $p['total'] ?> aulas</span></td>
            <td><?= $p['hasQuiz'] ? ($p['passed'] ? '<span class="badge ok">Aprovado</span>' : '<span class="badge warn">Pendente</span>') : '—' ?></td>
            <td><form method="post" action="/admin/alunos/<?= $uid ?>/matriculas/<?= (int) $c['id'] ?>/remover" data-confirm="Remover o acesso deste curso? O progresso é mantido."><button class="btn small danger" type="submit">Remover acesso</button></form></td></tr><?php endforeach; ?></tbody></table></div>
        <?php else: ?><p class="muted">Sem cursos liberados.</p><?php endif; ?></div>
      <div class="card"><h2>Liberar curso</h2>
        <?php if ($others): ?><form method="post" action="/admin/alunos/<?= $uid ?>/matriculas"><div class="field"><label for="course">Curso</label><select id="course" name="course" required><?php foreach ($others as $c): ?><option value="<?= (int) $c['id'] ?>"><?= h($c['title']) ?></option><?php endforeach; ?></select></div>
          <?= pay_fields() ?><button class="btn primary" type="submit">Liberar acesso</button></form><?php else: ?><p class="muted">O aluno já tem todos os cursos.</p><?php endif; ?></div>
      <div class="card"><h2>Pagamentos</h2><?php if ($pays): ?><div class="table-wrap"><table><tbody><?php foreach ($pays as $p): ?><tr><td><?= h(money($p['amount'], $p['currency'])) ?></td><td><?= h($p['ctitle']) ?></td><td><?= h($p['method']) ?></td><td><?= h(fmt_date($p['created_at'])) ?></td></tr><?php endforeach; ?></tbody></table></div><?php else: ?><p class="muted">Nenhum pagamento registrado.</p><?php endif; ?></div>
      <div class="card"><h2>Provas feitas</h2><?php if ($atts): ?><div class="table-wrap"><table><tbody><?php foreach ($atts as $x): ?><tr><td><?= h($x['title']) ?></td><td><?= (int) $x['score'] ?>%</td><td><?= $x['passed'] ? '<span class="badge ok">Aprovado</span>' : '<span class="badge warn">Reprovado</span>' ?></td><td><?= h(fmt_datetime($x['created_at'])) ?></td></tr><?php endforeach; ?></tbody></table></div><?php else: ?><p class="muted">Nenhuma prova feita.</p><?php endif; ?></div>
    </div>
    <aside class="side stack">
      <div class="card"><h2>Dados</h2><form method="post" action="/admin/alunos/<?= $uid ?>">
        <div class="field"><label for="n">Nome</label><input id="n" name="name" type="text" value="<?= h($u['name']) ?>" required></div>
        <div class="field"><label for="e">E-mail</label><input id="e" name="email" type="email" value="<?= h($u['email']) ?>" required></div>
        <div class="field"><label for="ph">Telefone</label><input id="ph" name="phone" type="tel" maxlength="40" value="<?= h($u['phone']) ?>"></div>
        <div class="checks field"><label><input type="checkbox" name="active" value="1" <?= $u['active'] ? 'checked' : '' ?>> Acesso ativo</label></div>
        <button class="btn primary" type="submit">Salvar</button></form>
        <p class="muted small">Último acesso: <?= $u['last_login'] ? h(fmt_datetime($u['last_login'])) : 'nunca entrou' ?></p>
        <p><a class="btn small" href="/admin/presenca/<?= $uid ?>">Ver presença e tempo online</a></p></div>
      <div class="card"><h2>Nova senha</h2><form method="post" action="/admin/alunos/<?= $uid ?>/senha">
        <div class="field"><label for="np">Senha (em branco = gerar)</label><input id="np" name="password" type="text" minlength="8"></div>
        <div class="checks field"><label><input type="checkbox" name="must_change" value="1"> Exigir troca no próximo acesso</label></div>
        <button class="btn" type="submit">Redefinir senha</button></form>
        <form method="post" action="/admin/alunos/<?= $uid ?>/link-senha" style="margin-top:12px"><button class="btn" type="submit">Gerar link para o aluno criar a senha</button></form></div>
      <div class="card"><h2>Excluir aluno</h2><p class="muted small">Apaga a conta, o progresso e as notas.</p>
        <form method="post" action="/admin/alunos/<?= $uid ?>/excluir" data-confirm="Excluir este aluno definitivamente?"><button class="btn danger" type="submit">Excluir aluno</button></form></div>
    </aside></div>
    <?php render(['title' => $u['name'], 'active' => 'alunos']);
});
admin_route('POST', '/admin/alunos/{id}', function ($a) {
    $u = student_or_404($a['id']); $to = '/admin/alunos/' . $u['id'];
    $name = clip(post('name'), 120); $email = strtolower(clip(post('email'), 200));
    if (!$name || !email_ok($email)) adm_back($to, 'Nome ou e-mail inválido.');
    if (DB::one('SELECT id FROM users WHERE email=? AND id<>?', [$email, $u['id']])) adm_back($to, 'Este e-mail já é usado por outro usuário.');
    $active = post('active') ? 1 : 0;
    DB::exec('UPDATE users SET name=?, email=?, phone=?, active=? WHERE id=?', [$name, $email, clip(post('phone'), 40), $active, $u['id']]);
    if (!$active) end_all_sessions((int) $u['id']);
    adm_back($to, 'Dados salvos.', true);
});
admin_route('POST', '/admin/alunos/{id}/senha', function ($a) {
    $u = student_or_404($a['id']);
    $pw = clip(post('password'), 100);
    if ($pw && strlen($pw) < 8) adm_back('/admin/alunos/' . $u['id'], 'A senha precisa ter pelo menos 8 caracteres.');
    if (!$pw) $pw = gen_password();
    DB::exec('UPDATE users SET password_hash=?, must_change=? WHERE id=?', [hash_password($pw), post('must_change') ? 1 : 0, $u['id']]);
    end_all_sessions((int) $u['id']);
    credentials_page('Senha redefinida', $u, $pw);
});
admin_route('POST', '/admin/alunos/{id}/link-senha', function ($a) {
    $u = student_or_404($a['id']);
    $url = make_reset_link((int) $u['id'], 24);
    $sent = mail_enabled() && send_mail($u['email'], 'Criar nova senha', "Olá, {$u['name']}.\n\nPara criar uma nova senha, abra este link (válido por 24 h):\n$url");
    ob_start(); ?>
    <div class="card stack"><h1>Link para criar senha</h1><p class="muted">Válido por 24 horas e de uso único. Envie-o ao aluno (por exemplo, por WhatsApp).</p>
      <?php if ($sent): ?><div class="notice ok">Também enviado por e-mail para <?= h($u['email']) ?>.</div><?php endif; ?>
      <div class="cred" id="cred"><?= h($url) ?></div>
      <div class="row" style="justify-content:flex-start"><button class="btn primary" type="button" data-copy="cred">Copiar link</button><a class="btn" href="/admin/alunos/<?= (int) $u['id'] ?>">Voltar ao aluno</a></div></div>
    <?php render(['title' => 'Link de senha', 'active' => 'alunos', 'narrow' => true]);
});
admin_route('POST', '/admin/alunos/{id}/matriculas', function ($a) {
    $u = student_or_404($a['id']); $to = '/admin/alunos/' . $u['id'];
    $cid = num(post('course'));
    if (!$cid || !DB::one('SELECT id FROM courses WHERE id=?', [$cid])) adm_back($to, 'Curso inválido.');
    enroll_user((int) $u['id'], $cid);
    record_payment((int) $u['id'], $cid, $_POST);
    adm_back($to, 'Acesso liberado.', true);
});
admin_route('POST', '/admin/alunos/{id}/matriculas/{cid}/remover', function ($a) {
    $u = student_or_404($a['id']);
    DB::exec('DELETE FROM enrollments WHERE user_id=? AND course_id=?', [$u['id'], num($a['cid']) ?: 0]);
    adm_back('/admin/alunos/' . $u['id'], 'Acesso removido.', true);
});
admin_route('POST', '/admin/alunos/{id}/excluir', function ($a) {
    $u = student_or_404($a['id']);
    delete_user_cascade((int) $u['id']);
    adm_back('/admin/alunos', 'Aluno excluído.', true);
});

// ---------- Pedidos de matrícula ----------
admin_route('GET', '/admin/matriculas', function () {
    $st = in_array(qs('s'), ['new', 'approved', 'rejected'], true) ? qs('s') : 'new';
    $rows = DB::all('SELECT * FROM enrollment_requests WHERE status=? ORDER BY id DESC LIMIT 300', [$st]);
    $counts = []; foreach (DB::all('SELECT status, COUNT(*) n FROM enrollment_requests GROUP BY status') as $x) $counts[$x['status']] = $x['n'];
    $titles = []; foreach (DB::all('SELECT id,title FROM courses') as $c) $titles[$c['id']] = $c['title'];
    $tabs = ['new' => 'Novos', 'approved' => 'Aprovados', 'rejected' => 'Recusados'];
    ob_start(); ?>
    <div class="row"><h1>Pedidos de matrícula</h1><a class="btn primary" href="/admin/matriculas/nova">Nova matrícula</a></div>
    <p class="muted">Link público do formulário para divulgar: <strong><?= h(base_url()) ?>/matricula</strong> (para um curso específico: <code>/matricula?curso=NÚMERO</code>)</p>
    <p><?php foreach ($tabs as $k => $l): ?><a class="btn small <?= $st === $k ? 'primary' : '' ?>" href="/admin/matriculas?s=<?= $k ?>"><?= h($l) ?> (<?= (int) ($counts[$k] ?? 0) ?>)</a> <?php endforeach; ?></p>
    <?php if ($rows): ?><div class="table-wrap"><table><thead><tr><th>Data</th><th>Nome</th><th>Contacto</th><th>Cursos pedidos</th><th></th></tr></thead><tbody>
      <?php foreach ($rows as $q): ?><tr><td><?= h(fmt_datetime($q['created_at'])) ?></td><td><strong><?= h($q['name']) ?></strong><br><span class="muted small"><?= h($q['country']) ?></span></td>
        <td><?= h($q['email']) ?><br><span class="muted small"><?= h($q['phone']) ?></span></td>
        <td><?= h(implode('; ', array_map(fn($i) => $titles[$i] ?? '(curso removido)', json_decode($q['courses'], true) ?: []))) ?></td>
        <td><a class="btn small primary" href="/admin/matriculas/<?= (int) $q['id'] ?>">Abrir</a></td></tr><?php endforeach; ?></tbody></table></div>
    <?php else: ?><div class="card"><p>Nada por aqui.</p></div><?php endif; ?>
    <?php render(['title' => 'Matrículas', 'active' => 'matriculas']);
});
function request_or_404(string $id): array
{
    $q = DB::one('SELECT * FROM enrollment_requests WHERE id=?', [num($id) ?: 0]);
    if (!$q) http_error(404, 'Pedido não encontrado.');
    return $q;
}
admin_route('GET', '/admin/matriculas/{id}', function ($a) {
    $q = request_or_404($a['id']);
    $ids = array_flip(json_decode($q['courses'], true) ?: []);
    $all = DB::all('SELECT id,title,price_text,published FROM courses ORDER BY title');
    $existing = DB::one('SELECT id,name FROM users WHERE email=?', [$q['email']]);
    ob_start(); ?>
    <p><a href="/admin/matriculas">← Matrículas</a></p><h1><?= h($q['name']) ?></h1>
    <div class="cols"><div class="main stack">
      <div class="card small"><p><strong>E-mail:</strong> <?= h($q['email']) ?></p><p><strong>Telefone/WhatsApp:</strong> <?= h($q['phone']) ?></p><p><strong>País:</strong> <?= h($q['country']) ?></p>
        <?= $q['profession'] ? '<p><strong>Profissão/empresa:</strong> ' . h($q['profession']) . '</p>' : '' ?>
        <p><strong>Idioma do pedido:</strong> <?= h(strtoupper($q['lang'])) ?> · <strong>Enviado:</strong> <?= h(fmt_datetime($q['created_at'])) ?></p>
        <?= $q['message'] ? '<p><strong>Mensagem:</strong><br>' . h($q['message']) . '</p>' : '' ?></div>
      <?php if ($q['status'] === 'new'): ?><div class="card"><h2>Aprovar e criar o acesso</h2>
        <?php if ($existing): ?><div class="notice">Já existe um aluno com este e-mail (<?= h($existing['name']) ?>). Os cursos serão liberados na conta dele, sem criar senha nova.</div>
        <?php else: ?><p class="muted small">Será criada uma conta com este e-mail e uma senha automática, que aparece uma única vez para você enviar ao aluno.</p><?php endif; ?>
        <form method="post" action="/admin/matriculas/<?= (int) $q['id'] ?>/aprovar"><div class="field"><strong>Cursos a liberar (confirme o pagamento antes)</strong><div class="checks">
          <?php foreach ($all as $c): ?><label><input type="checkbox" name="course[]" value="<?= (int) $c['id'] ?>" <?= isset($ids[$c['id']]) ? 'checked' : '' ?>> <?= h($c['title']) ?><?= $c['price_text'] ? ' · ' . h($c['price_text']) : '' ?><?= $c['published'] ? '' : ' (rascunho)' ?></label><?php endforeach; ?></div></div>
          <?= pay_fields() ?><button class="btn primary" type="submit">Aprovar e liberar acesso</button></form></div>
        <div class="card"><h2>Recusar</h2><form method="post" action="/admin/matriculas/<?= (int) $q['id'] ?>/recusar"><div class="field"><label for="an">Motivo (só para vocês)</label><input id="an" name="admin_note" type="text" maxlength="300"></div><button class="btn danger" type="submit">Recusar pedido</button></form></div>
      <?php else: ?><div class="card"><p>Situação: <strong><?= $q['status'] === 'approved' ? 'Aprovado' : 'Recusado' ?></strong><?= $q['handled_at'] ? ' em ' . h(fmt_datetime($q['handled_at'])) : '' ?>.<?= $q['admin_note'] ? ' ' . h($q['admin_note']) : '' ?></p>
        <?= $q['user_id'] ? '<p><a class="btn" href="/admin/alunos/' . (int) $q['user_id'] . '">Ver aluno</a></p>' : '' ?></div><?php endif; ?>
    </div></div>
    <?php render(['title' => 'Pedido de matrícula', 'active' => 'matriculas']);
});
admin_route('POST', '/admin/matriculas/{id}/aprovar', function ($a) {
    $q = request_or_404($a['id']); $to = '/admin/matriculas/' . $q['id'];
    if ($q['status'] !== 'new') adm_back($to, 'Este pedido já foi tratado.');
    $ids = post_ids('course');
    if (!$ids) adm_back($to, 'Marque pelo menos um curso para liberar.');
    $user = DB::one('SELECT * FROM users WHERE email=?', [$q['email']]); $pw = null;
    if ($user && $user['role'] !== 'student') adm_back($to, 'Este e-mail pertence a um administrador.');
    if (!$user) {
        $pw = gen_password();
        $uid = DB::insert('users', ['name' => $q['name'], 'email' => $q['email'], 'password_hash' => hash_password($pw), 'role' => 'student', 'must_change' => 1, 'phone' => clip($q['phone'], 40), 'created_at' => now_utc()]);
        $user = ['id' => $uid, 'name' => $q['name'], 'email' => $q['email']];
    }
    foreach ($ids as $cid) enroll_user((int) $user['id'], $cid);
    record_payment((int) $user['id'], count($ids) === 1 ? $ids[0] : null, $_POST);
    DB::exec("UPDATE enrollment_requests SET status='approved', user_id=?, handled_at=? WHERE id=?", [$user['id'], now_utc(), $q['id']]);
    if ($pw) credentials_page('Matrícula aprovada', $user, $pw);
    adm_back('/admin/alunos/' . $user['id'], 'Matrícula aprovada: cursos liberados na conta existente.', true);
});
admin_route('POST', '/admin/matriculas/{id}/recusar', function ($a) {
    $q = request_or_404($a['id']);
    if ($q['status'] !== 'new') adm_back('/admin/matriculas/' . $q['id'], 'Este pedido já foi tratado.');
    DB::exec("UPDATE enrollment_requests SET status='rejected', admin_note=?, handled_at=? WHERE id=?", [clip(post('admin_note'), 300), now_utc(), $q['id']]);
    adm_back('/admin/matriculas', 'Pedido recusado.', true);
});
