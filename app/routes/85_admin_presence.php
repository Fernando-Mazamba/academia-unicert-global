<?php
// Admin: presença na plataforma (dias de acesso e tempo online).

function p_day(int $ms): string { return (new DateTime('@' . intdiv($ms, 1000)))->setTimezone(tz())->format('Y-m-d'); }
function p_hhmm(int $ms): string { return (new DateTime('@' . intdiv($ms, 1000)))->setTimezone(tz())->format('H:i'); }
function p_dmy(string $d): string { return implode('/', array_reverse(explode('-', $d))); }
function p_date_ok($s): bool { return (bool) preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) $s); }
function p_dur($sec): string
{
    $sec = (int) round($sec ?: 0);
    if ($sec < 60) return $sec > 0 ? '< 1 min' : '0 min';
    $h = intdiv($sec, 3600); $m = (int) round(($sec % 3600) / 60);
    return $h ? sprintf('%d h %02d min', $h, $m) : $m . ' min';
}
function p_range(): array
{
    $ate = p_date_ok(qs('ate')) ? qs('ate') : p_day(now_ms());
    $de = p_date_ok(qs('de')) ? qs('de') : p_day(now_ms() - 29 * 86400000);
    return $de <= $ate ? [$de, $ate] : [$ate, $de];
}
function p_rows(string $de, string $ate, int $courseId): array
{
    $cf = $courseId ? 'AND a.course_id=?' : '';
    $ef = $courseId ? 'AND EXISTS (SELECT 1 FROM enrollments e WHERE e.user_id=u.id AND e.course_id=?)' : '';
    $args = array_merge([$de, $ate], $courseId ? [$courseId, $courseId] : []);
    return DB::all("SELECT u.id,u.name,u.email,u.photo,u.phone,u.last_login, COUNT(DISTINCT a.day) days, COALESCE(SUM(a.seconds),0) secs, MAX(a.last_at) last
        FROM users u LEFT JOIN activity a ON a.user_id=u.id AND a.day BETWEEN ? AND ? $cf
        WHERE u.role='student' AND u.active=1 $ef GROUP BY u.id, u.name, u.email, u.photo, u.phone, u.last_login ORDER BY secs DESC, u.name", $args);
}

admin_route('GET', '/admin/presenca', function () {
    [$de, $ate] = p_range();
    $courseId = num(qs('curso')) ?: 0;
    $courses = DB::all('SELECT id,title FROM courses ORDER BY title');
    $list = p_rows($de, $ate, $courseId);
    $cutoff = now_ms() - 7 * 86400000;
    $lastAny = []; foreach (DB::all('SELECT user_id, MAX(last_at) last FROM activity GROUP BY user_id') as $x) $lastAny[$x['user_id']] = (int) $x['last'];
    foreach ($list as &$x) { $x['lastAny'] = $lastAny[$x['id']] ?? null; $x['idle'] = !$x['lastAny'] || $x['lastAny'] < $cutoff; $x['idleDays'] = $x['lastAny'] ? intdiv(now_ms() - $x['lastAny'], 86400000) : null; }
    unset($x);
    $idleN = count(array_filter($list, fn($x) => $x['idle']));
    $onlyIdle = qs('parados') === '1';
    if ($onlyIdle) $list = array_values(array_filter($list, fn($x) => $x['idle']));
    $total = array_sum(array_map(fn($x) => $x['secs'], $list));
    $activeN = count(array_filter($list, fn($x) => $x['days'] > 0));
    $q = "de=$de&ate=$ate&curso=$courseId";
    $wa = function ($x) { $n = preg_replace('/\D/', '', (string) $x['phone']); return strlen($n) >= 8 ? 'https://wa.me/' . $n . '?text=' . rawurlencode('Olá, ' . explode(' ', $x['name'])[0] . '! Notámos que não tem entrado na Academia Unicert Global. Posso ajudar com alguma dúvida?') : ''; };
    ob_start(); ?>
    <div class="row"><h1>Presença na plataforma</h1><a class="btn" href="/admin/presenca.csv?<?= h($q) ?>">Baixar (CSV)</a></div>
    <p class="muted">Dias em que cada aluno entrou e quanto tempo ficou na plataforma. O tempo conta só enquanto a aba está aberta e visível. A presença nas aulas ao vivo marca-se em cada aula ao vivo, dentro do curso.</p>
    <form method="get" action="/admin/presenca" class="card filters">
      <div class="field"><label for="de">De</label><input id="de" name="de" type="date" value="<?= h($de) ?>"></div>
      <div class="field"><label for="ate">Até</label><input id="ate" name="ate" type="date" value="<?= h($ate) ?>"></div>
      <div class="field"><label for="curso">Curso</label><select id="curso" name="curso"><option value="0">Todos</option><?php foreach ($courses as $c): ?><option value="<?= (int) $c['id'] ?>" <?= (int) $c['id'] === $courseId ? 'selected' : '' ?>><?= h($c['title']) ?></option><?php endforeach; ?></select></div>
      <div class="checks field" style="margin:0"><label><input type="checkbox" name="parados" value="1" <?= $onlyIdle ? 'checked' : '' ?>> Só quem não entra há 7+ dias</label></div>
      <button class="btn primary" type="submit">Filtrar</button></form>
    <?php if ($idleN): ?><div class="notice warn" role="status"><strong><?= $idleN ?></strong> aluno(s) sem entrar há 7 dias ou mais. <a href="/admin/presenca?<?= h($q) ?>&parados=1">Ver só estes</a></div><?php endif; ?>
    <div class="kpis"><div class="kpi"><b><?= $activeN ?>/<?= count($list) ?></b><span>Alunos que entraram</span></div><div class="kpi"><b><?= h(p_dur($total)) ?></b><span>Tempo total</span></div><div class="kpi"><b><?= $list ? h(p_dur($total / count($list))) : '0 min' ?></b><span>Média por aluno</span></div></div>
    <?php if ($list): ?><div class="table-wrap"><table><thead><tr><th>Aluno</th><th>Dias com acesso</th><th>Tempo na plataforma</th><th>Último acesso</th><th></th></tr></thead><tbody>
      <?php foreach ($list as $x): ?><tr><td><div class="person"><?= avatar($x, 'md') ?><div><a href="/admin/presenca/<?= (int) $x['id'] ?>?<?= h($q) ?>"><strong><?= h($x['name']) ?></strong></a><br><span class="muted small"><?= h($x['email']) ?></span></div></div></td>
        <td><?= (int) $x['days'] ?></td><td><?= h(p_dur($x['secs'])) ?></td><td><?= $x['lastAny'] ? h(p_dmy(p_day($x['lastAny'])) . ' ' . p_hhmm($x['lastAny'])) : '<span class="muted">nunca entrou</span>' ?>
          <?= $x['idle'] ? '<br><span class="badge warn">' . ($x['idleDays'] === null ? 'nunca entrou' : 'parado há ' . $x['idleDays'] . ' dias') . '</span>' : '' ?></td>
        <td style="white-space:nowrap"><a class="btn small" href="/admin/presenca/<?= (int) $x['id'] ?>?<?= h($q) ?>">Ver dias</a><?= $x['idle'] && $wa($x) ? ' <a class="btn small" href="' . h($wa($x)) . '" target="_blank" rel="noopener">WhatsApp</a>' : '' ?></td></tr><?php endforeach; ?></tbody></table></div>
    <?php else: ?><div class="card"><p>Nenhum aluno encontrado.</p></div><?php endif; ?>
    <?php render(['title' => 'Presença', 'active' => 'presenca']);
});
admin_route('GET', '/admin/presenca.csv', function () {
    [$de, $ate] = p_range();
    $list = p_rows($de, $ate, num(qs('curso')) ?: 0);
    $lines = ['Aluno,E-mail,WhatsApp,Dias com acesso,Tempo (min),Último acesso'];
    foreach ($list as $x) $lines[] = implode(',', array_map('csv_cell', [$x['name'], $x['email'], $x['phone'] ?: '', $x['days'], (int) round($x['secs'] / 60), $x['last'] ? p_day((int) $x['last']) . ' ' . p_hhmm((int) $x['last']) : '']));
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="presenca-' . $de . '_' . $ate . '.csv"');
    echo "\xEF\xBB\xBF" . implode("\r\n", $lines);
    exit;
});
admin_route('GET', '/admin/presenca/{id}', function ($a) {
    $u = DB::one("SELECT * FROM users WHERE id=? AND role='student'", [num($a['id']) ?: 0]);
    if (!$u) http_error(404, 'Aluno não encontrado.');
    [$de, $ate] = p_range(); $uid = (int) $u['id'];
    $days = DB::all('SELECT a.day, SUM(a.seconds) secs, SUM(a.visits) visits, MIN(a.first_at) first, MAX(a.last_at) last FROM activity a WHERE a.user_id=? AND a.day BETWEEN ? AND ? GROUP BY a.day ORDER BY a.day DESC', [$uid, $de, $ate]);
    foreach ($days as &$d) $d['courses'] = implode(', ', array_column(DB::all('SELECT DISTINCT c.title FROM activity a JOIN courses c ON c.id=a.course_id WHERE a.user_id=? AND a.day=?', [$uid, $d['day']]), 'title'));
    unset($d);
    $byCourse = DB::all("SELECT COALESCE(c.title,'Fora de um curso') title, SUM(a.seconds) secs, COUNT(DISTINCT a.day) days FROM activity a LEFT JOIN courses c ON c.id=a.course_id WHERE a.user_id=? AND a.day BETWEEN ? AND ? GROUP BY a.course_id, c.title ORDER BY secs DESC", [$uid, $de, $ate]);
    $live = array_slice(array_reverse(array_filter(DB::all('SELECT s.title, s.starts_at, c.title ctitle, (SELECT 1 FROM attendance a WHERE a.session_id=s.id AND a.user_id=?) present FROM live_sessions s JOIN courses c ON c.id=s.course_id JOIN enrollments e ON e.course_id=s.course_id AND e.user_id=? ORDER BY s.starts_at', [$uid, $uid]), fn($s) => utc_ms($s['starts_at']) <= now_ms())), 0, 50);
    $total = array_sum(array_map(fn($x) => $x['secs'], $days));
    $q = 'de=' . $de . '&ate=' . $ate . '&curso=' . (num(qs('curso')) ?: 0);
    ob_start(); ?>
    <p><a href="/admin/presenca?<?= h($q) ?>">← Presença</a></p>
    <div class="row"><div class="person"><?= avatar($u, 'lg') ?><div><h1 style="margin:0"><?= h($u['name']) ?></h1><span class="muted"><?= h($u['email']) ?></span></div></div><a class="btn" href="/admin/alunos/<?= $uid ?>">Ficha do aluno</a></div>
    <form method="get" action="/admin/presenca/<?= $uid ?>" class="card filters"><div class="field"><label for="de">De</label><input id="de" name="de" type="date" value="<?= h($de) ?>"></div><div class="field"><label for="ate">Até</label><input id="ate" name="ate" type="date" value="<?= h($ate) ?>"></div><button class="btn primary" type="submit">Filtrar</button></form>
    <div class="kpis"><div class="kpi"><b><?= count($days) ?></b><span>Dias com acesso</span></div><div class="kpi"><b><?= h(p_dur($total)) ?></b><span>Tempo total</span></div><div class="kpi"><b><?= $days ? h(p_dur($total / count($days))) : '0 min' ?></b><span>Média por dia ativo</span></div></div>
    <div class="cols"><div class="main stack"><div class="card"><h2>Dia a dia</h2>
      <?php if ($days): ?><div class="table-wrap"><table><thead><tr><th>Data</th><th>Tempo</th><th>Entradas</th><th>Primeiro / último sinal</th><th>Cursos</th></tr></thead><tbody>
        <?php foreach ($days as $d): ?><tr><td><strong><?= h(p_dmy($d['day'])) ?></strong></td><td><?= h(p_dur($d['secs'])) ?></td><td><?= (int) $d['visits'] ?></td><td><?= h(p_hhmm((int) $d['first'])) ?> – <?= h(p_hhmm((int) $d['last'])) ?></td><td class="small"><?= h($d['courses'] ?: '—') ?></td></tr><?php endforeach; ?></tbody></table></div>
      <?php else: ?><p class="muted">Sem acessos neste período.</p><?php endif; ?></div></div>
    <aside class="side stack"><div class="card"><h2>Por curso</h2><?php if ($byCourse): ?><div class="table-wrap"><table><tbody><?php foreach ($byCourse as $c): ?><tr><td><?= h($c['title']) ?></td><td><?= (int) $c['days'] ?> d</td><td><?= h(p_dur($c['secs'])) ?></td></tr><?php endforeach; ?></tbody></table></div><?php else: ?><p class="muted">—</p><?php endif; ?></div>
      <div class="card"><h2>Aulas ao vivo</h2><?php if ($live): ?><div class="table-wrap"><table><tbody><?php foreach ($live as $s): ?><tr><td><?= h($s['title']) ?><br><span class="muted small"><?= h($s['ctitle']) ?> · <?= h(fmt_date($s['starts_at'])) ?></span></td><td><?= $s['present'] ? '<span class="badge ok">Presente</span>' : '<span class="badge warn">Faltou</span>' ?></td></tr><?php endforeach; ?></tbody></table></div><?php else: ?><p class="muted">Nenhuma aula ao vivo realizada.</p><?php endif; ?></div></aside></div>
    <?php render(['title' => 'Presença · ' . $u['name'], 'active' => 'presenca']);
});
