<?php
// Admin: pagamentos, resultados (+CSV) e configurações.

function csv_cell($v): string
{
    $x = (string) ($v ?? '');
    if (preg_match('/^[=+\-@\t\r]/', $x)) $x = "'" . $x;
    return '"' . str_replace('"', '""', $x) . '"';
}

admin_route('GET', '/admin/pagamentos', function () {
    $rows = DB::all('SELECT p.*, u.name, c.title ctitle FROM payments p JOIN users u ON u.id=p.user_id LEFT JOIN courses c ON c.id=p.course_id ORDER BY p.id DESC LIMIT 500');
    $tot = DB::all('SELECT currency, SUM(amount) t FROM payments GROUP BY currency');
    $students = DB::all("SELECT id,name FROM users WHERE role='student' ORDER BY name");
    $courses = DB::all('SELECT id,title FROM courses ORDER BY title');
    ob_start(); ?>
    <h1>Pagamentos</h1>
    <p class="muted">Registro manual dos pagamentos confirmados. Totais: <?= $tot ? h(implode(' · ', array_map(fn($x) => money($x['t'], $x['currency']), $tot))) : 'nenhum ainda' ?></p>
    <div class="cols"><div class="main">
      <?php if ($rows): ?><div class="table-wrap"><table><thead><tr><th>Data</th><th>Aluno</th><th>Curso</th><th>Valor</th><th>Forma</th><th></th></tr></thead><tbody>
        <?php foreach ($rows as $p): ?><tr><td><?= h(fmt_date($p['created_at'])) ?></td><td><a href="/admin/alunos/<?= (int) $p['user_id'] ?>"><?= h($p['name']) ?></a></td><td><?= h($p['ctitle']) ?></td><td><?= h(money($p['amount'], $p['currency'])) ?></td><td><?= h($p['method']) ?><?= $p['note'] ? '<br><span class="muted small">' . h($p['note']) . '</span>' : '' ?></td>
          <td><form method="post" action="/admin/pagamentos/<?= (int) $p['id'] ?>/excluir" data-confirm="Excluir este registro?"><button class="btn small danger" type="submit">Excluir</button></form></td></tr><?php endforeach; ?></tbody></table></div>
      <?php else: ?><div class="card"><p>Nenhum pagamento registrado.</p></div><?php endif; ?></div>
      <aside class="side card"><h2>Registrar pagamento</h2><form method="post" action="/admin/pagamentos">
        <div class="field"><label for="u">Aluno</label><select id="u" name="user_id" required><?php foreach ($students as $s): ?><option value="<?= (int) $s['id'] ?>"><?= h($s['name']) ?></option><?php endforeach; ?></select></div>
        <div class="field"><label for="c">Curso</label><select id="c" name="course_id"><option value="">—</option><?php foreach ($courses as $c): ?><option value="<?= (int) $c['id'] ?>"><?= h($c['title']) ?></option><?php endforeach; ?></select></div>
        <div class="field"><label for="amount">Valor</label><input id="amount" name="amount" type="text" inputmode="decimal" required></div>
        <div class="field"><label for="currency">Moeda</label><select id="currency" name="currency"><?php foreach (CURRENCIES as $k => $v): ?><option value="<?= h($k) ?>"><?= h($k) ?> (<?= h($v) ?>)</option><?php endforeach; ?></select></div>
        <div class="field"><label for="method">Forma</label><input id="method" name="method" type="text" value="Transferência bancária"></div>
        <div class="field"><label for="note">Observação</label><input id="note" name="note" type="text"></div>
        <button class="btn primary" type="submit">Registrar</button></form></aside></div>
    <?php render(['title' => 'Pagamentos', 'active' => 'pagamentos']);
});
admin_route('POST', '/admin/pagamentos', function () {
    $uid = num(post('user_id'));
    $u = $uid ? DB::one("SELECT id FROM users WHERE id=? AND role='student'", [$uid]) : null;
    $amount = (float) str_replace(',', '.', (string) post('amount'));
    if (!$u || !($amount > 0)) adm_back('/admin/pagamentos', 'Escolha o aluno e informe um valor maior que zero.');
    $cid = num(post('course_id'));
    $course = $cid ? DB::one('SELECT id FROM courses WHERE id=?', [$cid]) : null;
    record_payment((int) $u['id'], $course ? (int) $course['id'] : null, $_POST);
    adm_back('/admin/pagamentos', 'Pagamento registrado.', true);
});
admin_route('POST', '/admin/pagamentos/{id}/excluir', function ($a) {
    DB::exec('DELETE FROM payments WHERE id=?', [num($a['id']) ?: 0]);
    adm_back('/admin/pagamentos', 'Registro excluído.', true);
});

admin_route('GET', '/admin/resultados', function () {
    $atts = DB::all("SELECT a.*, u.name, c.title FROM attempts a JOIN users u ON u.id=a.user_id JOIN quizzes z ON z.id=a.quiz_id JOIN courses c ON c.id=z.course_id WHERE a.status='finished' ORDER BY a.id DESC LIMIT 300");
    $certs = DB::all('SELECT ce.*, u.name, u.email, c.title FROM certificates ce JOIN users u ON u.id=ce.user_id JOIN courses c ON c.id=ce.course_id ORDER BY ce.id DESC LIMIT 300');
    ob_start(); ?>
    <h1>Resultados</h1><h2>Provas</h2>
    <?php if ($atts): ?><div class="table-wrap"><table><thead><tr><th>Data</th><th>Aluno</th><th>Curso</th><th>Nota</th><th></th></tr></thead><tbody>
      <?php foreach ($atts as $a): ?><tr><td><?= h(fmt_datetime($a['finished_at'] ?: $a['created_at'])) ?></td><td><a href="/admin/alunos/<?= (int) $a['user_id'] ?>"><?= h($a['name']) ?></a></td><td><?= h($a['title']) ?></td><td><?= (int) $a['score'] ?>%</td><td><?= $a['passed'] ? '<span class="badge ok">Aprovado</span>' : '<span class="badge warn">Reprovado</span>' ?> <a href="/aluno/resultado/<?= (int) $a['id'] ?>">ver</a></td></tr><?php endforeach; ?></tbody></table></div>
    <?php else: ?><div class="card"><p>Nenhuma prova feita ainda.</p></div><?php endif; ?>
    <div class="row" style="margin-top:28px"><h2>Alunos aptos ao certificado</h2><a class="btn" href="/admin/resultados/aptos.csv">Baixar lista (CSV)</a></div>
    <p class="muted small">A plataforma não emite certificados. Aqui está a lista de quem cumpriu todos os requisitos, com a nota final, para vocês emitirem os certificados à parte.</p>
    <?php if ($certs): ?><div class="table-wrap"><table><thead><tr><th>Concluído em</th><th>Aluno</th><th>E-mail</th><th>Curso</th><th>Nota final</th></tr></thead><tbody>
      <?php foreach ($certs as $c): ?><tr><td><?= h(fmt_date($c['issued_at'])) ?></td><td><a href="/admin/alunos/<?= (int) $c['user_id'] ?>"><?= h($c['name']) ?></a></td><td><?= h($c['email']) ?></td><td><?= h($c['title']) ?></td><td><?= $c['final_grade'] !== null ? (int) $c['final_grade'] . '%' : '—' ?></td></tr><?php endforeach; ?></tbody></table></div>
    <?php else: ?><div class="card"><p>Ninguém concluiu um curso ainda.</p></div><?php endif; ?>
    <?php render(['title' => 'Resultados', 'active' => 'resultados']);
});
admin_route('GET', '/admin/resultados/aptos.csv', function () {
    $rows = DB::all('SELECT ce.issued_at, ce.final_grade, u.name, u.email, c.title FROM certificates ce JOIN users u ON u.id=ce.user_id JOIN courses c ON c.id=ce.course_id ORDER BY ce.id');
    $lines = [implode(',', array_map('csv_cell', ['Aluno', 'E-mail', 'Curso', 'Nota final (%)', 'Concluído em (UTC)']))];
    foreach ($rows as $x) $lines[] = implode(',', array_map('csv_cell', [$x['name'], $x['email'], $x['title'], $x['final_grade'] === null ? '' : $x['final_grade'], $x['issued_at']]));
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="alunos-aptos-certificado.csv"');
    echo "\xEF\xBB\xBF" . implode("\r\n", $lines);
    exit;
});

admin_route('GET', '/admin/configuracoes', function () {
    ob_start(); ?>
    <div class="card"><h1>Configurações</h1><form method="post" action="/admin/configuracoes">
      <div class="field"><label for="pn">Nome da plataforma</label><input id="pn" name="platform_name" type="text" value="<?= h(get_setting('platform_name', 'Academia Unicert Global')) ?>" required></div>
      <div class="field"><label for="sc">Contato de suporte (aparece no rodapé)</label><input id="sc" name="support_contact" type="text" value="<?= h(get_setting('support_contact', '')) ?>" placeholder="WhatsApp +000 000 000 000 · suporte@seudominio.com"></div>
      <h2 style="margin-top:22px">Tutor (botão "Contactar o tutor")</h2>
      <p class="muted small">Aparece para os alunos em todas as páginas. Por defeito mostra o contacto da Unicert Global. Apague tudo e salve para esconder o botão.</p>
      <div class="field"><label for="tn">Nome do tutor</label><input id="tn" name="tutor_name" type="text" maxlength="100" value="<?= h(tutor('tutor_name')) ?>"></div>
      <div class="field"><label for="tw">WhatsApp (com código do país, só números)</label><input id="tw" name="tutor_whatsapp" type="text" inputmode="tel" maxlength="30" value="<?= h(tutor('tutor_whatsapp')) ?>" placeholder="595981123456"></div>
      <div class="field"><label for="tp">Telefone para mostrar (opcional)</label><input id="tp" name="tutor_phone" type="text" maxlength="40" value="<?= h(tutor('tutor_phone')) ?>" placeholder="+595 981 123 456"></div>
      <div class="field"><label for="te">E-mail do tutor</label><input id="te" name="tutor_email" type="email" maxlength="120" value="<?= h(tutor('tutor_email')) ?>"></div>
      <h2 style="margin-top:22px">E-mails automáticos</h2>
      <p class="muted small">Estado do envio: <?= mail_enabled() ? '<span class="badge ok">ativo</span>' : '<span class="badge warn">desligado</span> — ative em config.local.php (chave "mail"). Sem isto, a recuperação de senha por e-mail fica desligada; use o link manual na ficha do aluno.' ?></p>
      <div class="field"><label for="ne">E-mail da equipa para avisos (novos pedidos de matrícula)</label><input id="ne" name="notify_email" type="email" maxlength="120" value="<?= h(get_setting('notify_email', '')) ?>"></div>
      <button class="btn primary" type="submit">Salvar</button></form>
      <?php if (mail_enabled()): ?><form method="post" action="/admin/configuracoes/teste-email" style="margin-top:12px"><button class="btn" type="submit">Enviar e-mail de teste</button></form><?php endif; ?></div>
    <?php render(['title' => 'Configurações', 'active' => 'config', 'narrow' => true]);
});
admin_route('POST', '/admin/configuracoes/teste-email', function () {
    $to = get_setting('notify_email', '') ?: user()['email'];
    if (send_mail($to, 'Teste de e-mail', 'Se recebeu esta mensagem, o envio de e-mails da plataforma está a funcionar.')) adm_back('/admin/configuracoes', 'E-mail de teste enviado para ' . $to, true);
    adm_back('/admin/configuracoes', 'Falhou o envio. Confira a configuração de e-mail.');
});
admin_route('POST', '/admin/configuracoes', function () {
    $em = fn($k) => email_ok(clip(post($k), 120)) ? clip(post($k), 120) : '';
    set_setting('platform_name', clip(post('platform_name'), 80) ?: 'Academia Unicert Global');
    set_setting('support_contact', clip(post('support_contact'), 200));
    set_setting('notify_email', $em('notify_email'));
    set_setting('tutor_name', clip(post('tutor_name'), 100));
    set_setting('tutor_whatsapp', preg_replace('/\D/', '', clip(post('tutor_whatsapp'), 30)));
    set_setting('tutor_phone', clip(post('tutor_phone'), 40));
    set_setting('tutor_email', $em('tutor_email'));
    adm_back('/admin/configuracoes', 'Configurações salvas.', true);
});
