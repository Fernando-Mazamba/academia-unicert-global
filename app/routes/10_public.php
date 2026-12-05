<?php
// Rotas públicas e de conta: idioma, login, recuperar senha, foto, presença, verificador, pedido de matrícula.

route('GET', '/favicon.ico', function () { header('Location: /static/favicon.svg', true, 301); });
route('GET', '/robots.txt', function () { header('Content-Type: text/plain'); echo "User-agent: *\nAllow: /verificar\nDisallow: /\n"; });
route('GET', '/idioma/{code}', function ($a) {
    if (in_array($a['code'], ['pt', 'es', 'en'], true)) setcookie('lang', $a['code'], ['expires' => time() + 31536000, 'path' => '/', 'secure' => is_https(), 'samesite' => 'Lax']);
    redirect(safe_back((string) qs('volta', '/')));
});
route('GET', '/', function () {
    $u = user();
    redirect(!$u ? '/login' : ($u['role'] === 'admin' ? '/admin' : '/aluno'));
});

// ---------- login / sair / conta ----------
route('GET', '/login', function () {
    if (user()) redirect('/');
    ob_start(); ?>
    <div class="card">
      <p class="eyebrow"><?= h(t('brand.tagline')) ?></p><h1><?= h(t('login.title')) ?></h1><p class="muted"><?= h(t('login.intro')) ?></p>
      <form method="post" action="/login">
        <div class="field"><label for="email"><?= h(t('login.email')) ?></label><input id="email" name="email" type="email" autocomplete="username" required autofocus></div>
        <div class="field"><label for="password"><?= h(t('login.password')) ?></label><input id="password" name="password" type="password" autocomplete="current-password" required></div>
        <button class="btn primary" type="submit"><?= h(t('login.title')) ?></button>
      </form>
      <p style="margin-top:18px"><a href="/esqueci"><?= h(t('rec.link')) ?></a><br><a href="/matricula"><?= h(t('login.enroll')) ?></a><br><a href="/verificar"><?= h(t('login.verify')) ?></a></p>
    </div>
    <?php render(['title' => t('login.title'), 'auth' => true]);
});
route('POST', '/login', function () {
    $email = strtolower(trim((string) post('email')));
    $key = 'login|' . client_ip() . '|' . $email;
    if (rate_count($key, 900) >= 8) redirect('/login', null, t('login.toomany'));
    $u = DB::one('SELECT * FROM users WHERE email=? AND active=1', [$email]);
    if (!$u || !check_password((string) post('password'), $u['password_hash'])) {
        rate_hit($key, 900);
        redirect('/login', null, t('login.bad'));
    }
    rate_clear($key);
    start_session((int) $u['id']);
    redirect($u['must_change'] ? '/conta?primeiro=1' : ($u['role'] === 'admin' ? '/admin' : '/aluno'));
});
route('POST', '/sair', function () { end_session(); redirect('/login'); });

route('GET', '/conta', function () {
    $u = require_login();
    ob_start(); ?>
    <div class="stack">
      <h1><?= h(t('acc.title')) ?></h1>
      <?php if (qs('primeiro')): ?><div class="notice err"><?= h(t('acc.first')) ?></div><?php endif; ?>
      <section class="card profile-card">
        <div class="profile-head"><?= avatar($u, 'xl') ?>
          <div><h2 style="margin:0"><?= h($u['name']) ?></h2><p class="muted" style="margin:2px 0 8px"><?= h($u['email']) ?></p>
            <span class="badge ok"><?= h(t($u['role'] === 'admin' ? 'acc.role.admin' : 'acc.role.student')) ?></span>
            <span class="muted small" style="margin-left:8px"><?= h(fmt_date($u['created_at'])) ?></span></div></div>
        <form method="post" action="/conta/foto" enctype="multipart/form-data" class="photo-form" data-photo-form>
          <h3><?= h(t('photo.title')) ?></h3>
          <div class="photo-row"><div class="photo-preview" data-photo-preview><?= avatar($u, 'xl') ?></div>
            <div class="photo-actions"><label class="btn" for="photo"><?= h(t('photo.choose')) ?></label>
              <input id="photo" class="visually-hidden" name="photo" type="file" accept=".jpg,.jpeg,.png,.webp" data-photo-input>
              <button class="btn primary" type="submit" data-photo-save disabled><?= h(t('photo.save')) ?></button>
              <p class="muted small" style="margin:6px 0 0"><?= h(t('photo.hint')) ?></p></div></div>
        </form>
        <?php if ($u['photo']): ?><form method="post" action="/conta/foto/remover" data-confirm="<?= h(t('photo.removeq')) ?>"><button class="linkbtn danger-link" type="submit"><?= h(t('photo.remove')) ?></button></form><?php endif; ?>
      </section>
      <section class="card"><form method="post" action="/conta"><h2><?= h(t('acc.change')) ?></h2>
        <div class="field"><label for="cur"><?= h(t('acc.current')) ?></label><input id="cur" name="current" type="password" autocomplete="current-password" required></div>
        <div class="field"><label for="n1"><?= h(t('acc.new')) ?></label><input id="n1" name="password" type="password" minlength="8" autocomplete="new-password" required></div>
        <div class="field"><label for="n2"><?= h(t('acc.repeat')) ?></label><input id="n2" name="password2" type="password" minlength="8" autocomplete="new-password" required></div>
        <button class="btn primary" type="submit"><?= h(t('acc.save')) ?></button></form></section>
    </div>
    <?php render(['title' => t('acc.title'), 'active' => 'conta', 'narrow' => true]);
});
route('POST', '/conta', function () {
    $u = require_login();
    if (!check_password((string) post('current'), $u['password_hash'])) redirect('/conta', null, t('acc.wrong'));
    $p = (string) post('password');
    if (mb_strlen($p) < 8) redirect('/conta', null, t('acc.short'));
    if ($p !== (string) post('password2')) redirect('/conta', null, t('acc.mismatch'));
    DB::exec('UPDATE users SET password_hash=?, must_change=0 WHERE id=?', [hash_password($p), $u['id']]);
    end_all_sessions((int) $u['id']);
    start_session((int) $u['id']);
    redirect('/conta', t('acc.done'));
});

// ---------- foto de perfil ----------
function can_see_photo(array $viewer, array $target): bool
{
    if ($viewer['id'] == $target['id'] || $viewer['role'] === 'admin' || $target['role'] === 'admin') return true;
    return (bool) DB::one('SELECT 1 x FROM enrollments a JOIN enrollments b ON a.course_id=b.course_id WHERE a.user_id=? AND b.user_id=? LIMIT 1', [$viewer['id'], $target['id']]);
}
route('GET', '/foto/{id}', function ($a) {
    $viewer = require_login();
    $u = DB::one('SELECT id, role, photo FROM users WHERE id=?', [num($a['id']) ?: 0]);
    if (!$u || !$u['photo'] || !can_see_photo($viewer, $u)) { http_response_code(404); exit; }
    $file = UPLOADS . '/' . basename($u['photo']);
    if (!is_file($file)) { http_response_code(404); exit; }
    $ext = ext_of($u['photo']);
    header('Content-Type: ' . ($ext === 'png' ? 'image/png' : ($ext === 'webp' ? 'image/webp' : 'image/jpeg')));
    header('Cache-Control: private, max-age=86400');
    header('Content-Length: ' . filesize($file));
    readfile($file);
    exit;
});
route('POST', '/conta/foto', function () {
    $u = require_login();
    $r = save_upload('photo', 5 * 1024 * 1024, ['jpg', 'jpeg', 'png', 'webp'], 'foto-' . $u['id'] . '-');
    if (is_string($r)) redirect('/conta', null, t($r === 'big' ? 'photo.toobig' : ($r === 'type' ? 'photo.type' : 'photo.none')));
    $old = DB::val('SELECT photo FROM users WHERE id=?', [$u['id']]);
    DB::exec('UPDATE users SET photo=? WHERE id=?', [$r['stored'], $u['id']]);
    delete_upload($old);
    redirect('/conta', t('photo.saved'));
});
route('POST', '/conta/foto/remover', function () {
    $u = require_login();
    $old = DB::val('SELECT photo FROM users WHERE id=?', [$u['id']]);
    DB::exec('UPDATE users SET photo=NULL WHERE id=?', [$u['id']]);
    delete_upload($old);
    redirect('/conta', t('photo.removed'));
});

// ---------- recuperar senha ----------
function make_reset_link(int $userId, int $hours = 1): string
{
    $token = bin2hex(random_bytes(32));
    DB::exec('DELETE FROM password_resets WHERE user_id=?', [$userId]);
    DB::insert('password_resets', ['token_hash' => hash('sha256', $token), 'user_id' => $userId, 'expires_at' => (time() + $hours * 3600) * 1000]);
    return base_url() . '/redefinir/' . $token;
}
function reset_row(string $token): ?array { return DB::one('SELECT * FROM password_resets WHERE token_hash=? AND expires_at>?', [hash('sha256', $token), now_ms()]); }

route('GET', '/esqueci', function () {
    if (user()) redirect('/conta');
    ob_start(); ?>
    <div class="card"><h1><?= h(t('rec.title')) ?></h1><p class="muted"><?= h(t('rec.intro')) ?></p>
      <form method="post" action="/esqueci"><div class="field"><label for="email"><?= h(t('login.email')) ?></label><input id="email" name="email" type="email" autocomplete="username" required autofocus></div>
        <button class="btn primary" type="submit"><?= h(t('rec.send')) ?></button></form>
      <p style="margin-top:18px"><a href="/login">← <?= h(t('login.title')) ?></a></p></div>
    <?php render(['title' => t('rec.title'), 'auth' => true]);
});
route('POST', '/esqueci', function () {
    $key = 'rec|' . client_ip();
    if (rate_count($key, 900) >= 5) redirect('/esqueci', null, t('rec.toomany'));
    rate_hit($key, 900);
    $email = strtolower(mb_substr(trim((string) post('email')), 0, 200));
    $u = $email ? DB::one('SELECT * FROM users WHERE email=? AND active=1', [$email]) : null;
    if ($u && mail_enabled()) {
        $url = make_reset_link((int) $u['id'], 1);
        send_mail($u['email'], t('rec.mail.subject'), t('rec.mail.body', ['name' => $u['name'], 'url' => $url, 'hours' => 1]));
    }
    redirect('/esqueci', t('rec.sent')); // mesma resposta existindo ou não
});
route('GET', '/redefinir/{token}', function ($a) {
    if (!reset_row($a['token'])) redirect('/esqueci', null, t('rec.bad'));
    ob_start(); ?>
    <div class="card"><h1><?= h(t('rec.new')) ?></h1>
      <form method="post" action="/redefinir/<?= h($a['token']) ?>">
        <div class="field"><label for="n1"><?= h(t('acc.new')) ?></label><input id="n1" name="password" type="password" minlength="8" autocomplete="new-password" required autofocus></div>
        <div class="field"><label for="n2"><?= h(t('acc.repeat')) ?></label><input id="n2" name="password2" type="password" minlength="8" autocomplete="new-password" required></div>
        <button class="btn primary" type="submit"><?= h(t('acc.save')) ?></button></form></div>
    <?php render(['title' => t('rec.new'), 'auth' => true]);
});
route('POST', '/redefinir/{token}', function ($a) {
    $row = reset_row($a['token']);
    if (!$row) redirect('/esqueci', null, t('rec.bad'));
    $back = '/redefinir/' . $a['token'];
    $p = (string) post('password');
    if (mb_strlen($p) < 8) redirect($back, null, t('acc.short'));
    if ($p !== (string) post('password2')) redirect($back, null, t('acc.mismatch'));
    DB::exec('UPDATE users SET password_hash=?, must_change=0 WHERE id=?', [hash_password($p), $row['user_id']]);
    DB::exec('DELETE FROM password_resets WHERE user_id=?', [$row['user_id']]);
    end_all_sessions((int) $row['user_id']);
    redirect('/login', t('rec.done'));
});

// ---------- presença automática (ping a cada 30 s) ----------
function course_from_path(string $p): int
{
    if (preg_match('#^/(?:aluno/curso|forum/curso|aluno/prova)/(\d+)#', $p, $m)) return (int) $m[1];
    if (preg_match('#^/aluno/aula/(\d+)#', $p, $m)) return (int) DB::val('SELECT course_id FROM lessons WHERE id=?', [$m[1]]);
    if (preg_match('#^/aluno/exercicio/(\d+)#', $p, $m)) return (int) DB::val('SELECT course_id FROM assignments WHERE id=?', [$m[1]]);
    return 0;
}
route('POST', '/atividade', function () {
    $u = user();
    if (!$u || $u['role'] !== 'student') { http_response_code(204); exit; }
    $now = now_ms();
    $cid = course_from_path(mb_substr((string) post('path'), 0, 200));
    $day = (new DateTime('@' . intdiv($now, 1000)))->setTimezone(tz())->format('Y-m-d');
    $row = DB::one('SELECT * FROM activity WHERE user_id=? AND day=? AND course_id=?', [$u['id'], $day, $cid]);
    if (!$row) {
        DB::insert('activity', ['user_id' => $u['id'], 'day' => $day, 'course_id' => $cid, 'seconds' => 0, 'visits' => 1, 'first_at' => $now, 'last_at' => $now], true);
        http_response_code(204); exit;
    }
    $gap = ($now - $row['last_at']) / 1000;
    $add = 0; $visit = 0;
    if ($gap < 10) $add = 0;
    elseif ($gap <= 90) $add = min($gap, 60);
    else $visit = 1;
    DB::exec('UPDATE activity SET seconds=seconds+?, visits=visits+?, last_at=? WHERE user_id=? AND day=? AND course_id=?', [(int) round($add), $visit, $now, $u['id'], $day, $cid]);
    http_response_code(204); exit;
});

// ---------- verificador público de certificados ----------
function cert_normalize($raw): string
{
    $s = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', (string) $raw));
    return strlen($s) === 12 ? preg_replace('/(.{4})(.{4})(.{4})/', '$1-$2-$3', $s) : substr($s, 0, 40);
}
function verify_form(string $code = ''): string
{
    return '<form method="post" action="/verificar" class="verify-form"><label for="code">' . h(t('v.code')) . '</label><div class="vf-row">'
        . '<input id="code" name="code" type="text" value="' . h($code) . '" placeholder="XXXX-XXXX-XXXX" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="40" required>'
        . '<button class="btn primary" type="submit">' . h(t('v.check')) . '</button></div></form>';
}
route('GET', '/verificar', function () {
    $name = get_setting('platform_name', 'Academia Unicert Global');
    render(['title' => t('v.title'), 'auth' => true, 'body' => '<p class="eyebrow">' . h($name) . '</p><h1>' . h(t('v.title')) . '</h1><p class="muted">' . h(t('v.intro')) . '</p>'
        . verify_form() . '<p style="margin-top:22px"><a href="/login">← ' . h(t('v.back')) . '</a></p>']);
});
route('POST', '/verificar', function () { redirect('/verificar/' . rawurlencode(cert_normalize(post('code')) ?: '-')); });
route('GET', '/verificar/{code}', function ($a) {
    $key = 'ver|' . client_ip();
    if (rate_count($key, 60) >= 30) { http_response_code(429); render(['title' => t('v.title'), 'auth' => true, 'body' => '<h1>' . h(t('v.title')) . '</h1><p>' . h(t('login.toomany')) . '</p>']); }
    rate_hit($key, 60);
    $code = cert_normalize($a['code']);
    $x = preg_match('/^[A-Z0-9-]{6,40}$/', $code) ? DB::one("SELECT ce.*, u.name, c.title, c.workload FROM certificates ce JOIN users u ON u.id=ce.user_id JOIN courses c ON c.id=ce.course_id WHERE ce.code=? AND ce.status!='pending'", [$code]) : null;
    header('Cache-Control: no-store'); header('X-Robots-Tag: noindex');
    $okI = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M7.500 12.500l3 3 6-6.500"/></svg>';
    $badI = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M8.500 8.500l7 7M15.500 8.500l-7 7"/></svg>';
    $qI = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M9.500 9.500a2.500 2.500 0 114 2c-.9.6-1.500 1-1.500 2M12 17h.01"/></svg>';
    if (!$x) {
        $body = '<div class="vres bad"><span class="vicon">' . $qI . '</span><h1>' . h(t('v.notfound')) . '</h1><p>' . h(t('v.notfound.msg')) . '</p></div>';
    } else {
        $when = $x['issued_on'] ? fmt_date_long($x['issued_on'] . 'T12:00:00Z') : fmt_date_long($x['issued_at']);
        $hours = $x['hours'] ?: $x['workload'];
        if ($x['status'] === 'issued') {
            $body = '<div class="vres ok"><span class="vicon">' . $okI . '</span><h1>' . h(t('v.valid')) . '</h1><p>' . h(t('v.valid.msg')) . '</p><dl class="vdata">'
                . '<div><dt>' . h(t('v.holder')) . '</dt><dd>' . h($x['name']) . '</dd></div><div><dt>' . h(t('v.course')) . '</dt><dd>' . h($x['title']) . '</dd></div>'
                . ($hours ? '<div><dt>' . h(t('v.hours')) . '</dt><dd>' . h($hours) . '</dd></div>' : '')
                . '<div><dt>' . h(t('v.issued')) . '</dt><dd>' . h($when) . '</dd></div><div><dt>' . h(t('v.codelabel')) . '</dt><dd><code>' . h($x['code']) . '</code></dd></div></dl></div>';
        } else {
            $body = '<div class="vres revoked"><span class="vicon">' . $badI . '</span><h1>' . h(t('v.revoked')) . '</h1><p>' . h(t('v.revoked.msg')) . '</p><dl class="vdata"><div><dt>' . h(t('v.codelabel')) . '</dt><dd><code>' . h($x['code']) . '</code></dd></div></dl></div>';
        }
    }
    render(['title' => t('v.title'), 'auth' => true, 'body' => $body . '<h2 style="margin-top:28px;font-size:1.05rem">' . h(t('v.another')) . '</h2>' . verify_form() . '<p style="margin-top:18px"><a href="/login">← ' . h(t('v.back')) . '</a></p>']);
});

// ---------- pedido público de matrícula ----------
route('GET', '/matricula', function () {
    $courses = DB::all('SELECT id,title,category,price_text,modality,lang,workload FROM courses WHERE published=1 ORDER BY category,title');
    $pre = array_flip(array_filter(array_map('num', (array) ($_GET['curso'] ?? []))));
    ob_start(); ?>
    <div class="card"><p class="eyebrow"><?= h(t('brand.tagline')) ?></p><h1><?= h(t('enr.title')) ?></h1><p class="muted"><?= h(t('enr.intro')) ?></p>
    <?php if ($courses): ?>
      <form method="post" action="/matricula">
        <div class="field"><strong><?= h(t('enr.courses')) ?></strong><div class="checks">
          <?php foreach ($courses as $c): ?><label><input type="checkbox" name="course[]" value="<?= (int) $c['id'] ?>" <?= isset($pre[$c['id']]) ? 'checked' : '' ?>> <?= h($c['title']) ?><?= $c['price_text'] ? ' <span class="muted small">· ' . h($c['price_text']) . '</span>' : '' ?> <span class="badge"><?= h(t('mod.' . (in_array($c['modality'], ['live', 'hybrid'], true) ? $c['modality'] : 'async'))) ?></span></label><?php endforeach; ?>
        </div></div>
        <div class="field"><label for="n"><?= h(t('enr.name')) ?></label><input id="n" name="name" type="text" maxlength="120" autocomplete="name" required></div>
        <div class="field"><label for="e"><?= h(t('enr.email')) ?></label><input id="e" name="email" type="email" maxlength="200" autocomplete="email" required></div>
        <div class="field"><label for="p"><?= h(t('enr.phone')) ?></label><input id="p" name="phone" type="tel" maxlength="40" autocomplete="tel" placeholder="+244 900 000 000" required></div>
        <div class="field"><label for="c"><?= h(t('enr.country')) ?></label><input id="c" name="country" type="text" maxlength="60" autocomplete="country-name" required></div>
        <div class="field"><label for="pr"><?= h(t('enr.profession')) ?></label><input id="pr" name="profession" type="text" maxlength="120"></div>
        <div class="field"><label for="m"><?= h(t('enr.message')) ?></label><textarea id="m" name="message" rows="3" maxlength="1000"></textarea></div>
        <div class="field" style="position:absolute;left:-9999px" aria-hidden="true"><label>Website <input name="website" type="text" tabindex="-1" autocomplete="off"></label></div>
        <div class="checks field"><label><input type="checkbox" name="consent" value="1" required> <?= h(t('enr.consent')) ?></label></div>
        <button class="btn primary" type="submit"><?= h(t('enr.submit')) ?></button>
      </form>
    <?php else: ?><p><?= h(t('enr.nocourses')) ?></p><?php endif; ?></div>
    <?php render(['title' => t('enr.title'), 'auth' => true, 'wide' => true]);
});
route('POST', '/matricula', function () {
    if (post('website')) redirect('/matricula/enviada'); // robô: finge sucesso
    $ids = array_values(array_filter(array_map('num', (array) ($_POST['course'] ?? []))));
    $valid = [];
    if ($ids) {
        $valid = array_map('intval', array_column(DB::all('SELECT id FROM courses WHERE published=1 AND id IN (' . implode(',', array_fill(0, count($ids), '?')) . ')', $ids), 'id'));
        $valid = array_slice($valid, 0, 12);
    }
    $keep = '';
    foreach ($valid as $i) $keep .= '&curso[]=' . $i;
    $back = fn($m, $x = '') => redirect('/matricula?err=' . rawurlencode($m) . $x);
    $name = clip(post('name'), 120); $email = strtolower(clip(post('email'), 200)); $phone = clip(post('phone'), 40); $country = clip(post('country'), 60);
    if (mb_strlen($name) < 3 || !email_ok($email) || mb_strlen($phone) < 6 || !$country) $back(t('enr.err.fields'), $keep);
    if (!$valid) $back(t('enr.err.course'));
    if (!post('consent')) $back(t('enr.err.consent'), $keep);
    $key = 'enr|' . client_ip();
    if (rate_count($key, 3600) >= 5) $back(t('enr.err.rate'), $keep);
    rate_hit($key, 3600);
    DB::insert('enrollment_requests', ['name' => $name, 'email' => $email, 'phone' => $phone, 'country' => $country, 'profession' => clip(post('profession'), 120),
        'courses' => json_encode($valid), 'message' => clip(post('message'), 1000), 'lang' => lang(), 'status' => 'new', 'admin_note' => '', 'created_at' => now_utc()]);
    $notify = get_setting('notify_email', '') ?: ($GLOBALS['CFG']['notify_email'] ?? '');
    if ($notify && mail_enabled()) send_mail($notify, "Novo pedido de matrícula: $name", "$name\n$email · $phone · $country\n\nAbrir: " . base_url() . '/admin/matriculas');
    redirect('/matricula/enviada');
});
route('GET', '/matricula/enviada', function () {
    render(['title' => t('enr.done.title'), 'auth' => true, 'body' => '<div class="card stack"><h1>' . h(t('enr.done.title')) . '</h1><p>' . h(t('enr.done.msg')) . '</p><p><a class="btn" href="/login">' . h(t('enr.done.login')) . '</a></p></div>']);
});
