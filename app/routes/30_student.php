<?php
// Área do aluno: Minhas aulas, curso, notas, aulas, exercícios práticos e provas.

const GRACE_MS = 60000;
function act(): string { return user()['role'] === 'admin' ? 'aluno' : 'cursos'; }
function is_admin(): bool { return user()['role'] === 'admin'; }
function utc_iso(?string $s): string { return $s ? str_replace(' ', 'T', $s) . (str_contains($s, 'Z') ? '' : 'Z') : ''; }
function local_time(?string $s): string { return '<time data-local datetime="' . h(utc_iso($s)) . '">' . h(utc_iso($s)) . '</time>'; }

function lessons_of(int $courseId): array
{
    return DB::all('SELECT l.* FROM lessons l LEFT JOIN modules m ON m.id=l.module_id WHERE l.course_id=? ORDER BY COALESCE(m.position,0), l.position, l.id', [$courseId]);
}
function lesson_groups(int $courseId, array $lessons): ?array
{
    $mods = DB::all('SELECT * FROM modules WHERE course_id=? ORDER BY position,id', [$courseId]);
    if (!$mods) return null;
    $groups = [['mod' => null, 'items' => []]];
    $byId = [];
    foreach ($mods as $i => $m) { $groups[] = ['mod' => $m, 'items' => []]; $byId[$m['id']] = $i + 1; }
    foreach ($lessons as $i => $l) $groups[$byId[$l['module_id']] ?? 0]['items'][] = ['l' => $l, 'i' => $i];
    return array_values(array_filter($groups, fn($g) => $g['items'] || $g['mod']));
}
function done_set(int $userId): array { return array_flip(array_map('intval', array_column(DB::all('SELECT lesson_id FROM progress WHERE user_id=?', [$userId]), 'lesson_id'))); }
function is_locked(array $course, array $lessons, int $idx, array $done): bool
{
    if (!$course['sequential'] || is_admin()) return false;
    for ($i = 0; $i < $idx; $i++) if (!isset($done[$lessons[$i]['id']])) return true;
    return false;
}
function next_lesson_for(int $userId, int $courseId): ?int
{
    $lessons = lessons_of($courseId); $done = done_set($userId);
    foreach ($lessons as $l) if (!isset($done[$l['id']])) return (int) $l['id'];
    return $lessons ? (int) $lessons[0]['id'] : null;
}
function kind_icon(string $k): string
{
    static $I = [
        'pdf' => '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 13h6M9 17h6"/>',
        'image' => '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-8 8"/>',
        'video' => '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9.500v5l4.500-2.500z"/>',
        'audio' => '<path d="M9 18V6l10-2v12"/><circle cx="6.500" cy="18" r="2.500"/><circle cx="16.500" cy="16" r="2.500"/>',
        'file' => '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
    ];
    return '<svg class="kind-ico k-' . h($k) . '" viewBox="0 0 24 24" aria-hidden="true">' . ($I[$k] ?? $I['file']) . '</svg>';
}
function materials_view(array $mats): string
{
    $o = '';
    $imgs = array_filter($mats, fn($m) => $m['kind'] === 'image');
    $docs = array_filter($mats, fn($m) => !in_array($m['kind'], ['image', 'video', 'audio'], true));
    foreach ($mats as $m) {
        if ($m['kind'] === 'video') $o .= '<figure class="media"><div class="video"><video controls preload="metadata" controlsList="nodownload" src="/arquivo/' . (int) $m['id'] . '"></video></div><figcaption>' . h($m['title']) . '</figcaption></figure>';
        elseif ($m['kind'] === 'audio') $o .= '<figure class="media"><figcaption>' . h($m['title']) . '</figcaption><audio controls preload="none" src="/arquivo/' . (int) $m['id'] . '" style="width:100%"></audio></figure>';
    }
    if ($imgs) {
        $o .= '<div class="gallery">';
        foreach ($imgs as $m) $o .= '<a href="/arquivo/' . (int) $m['id'] . '" target="_blank" rel="noopener" class="shot"><img src="/arquivo/' . (int) $m['id'] . '" alt="' . h($m['title']) . '" loading="lazy"><span>' . h($m['title']) . '</span></a>';
        $o .= '</div>';
    }
    if ($docs) {
        $o .= '<div class="stack">';
        foreach ($docs as $m) $o .= '<div class="card row matcard"><span class="mat-l">' . kind_icon($m['kind']) . '<span><strong>' . h($m['title']) . '</strong><br><span class="muted small">' . h($m['original_name']) . '</span></span></span>'
            . '<span><a class="btn small" href="/arquivo/' . (int) $m['id'] . '" target="_blank" rel="noopener">' . h(t('c.open')) . '</a> <a class="btn small" href="/arquivo/' . (int) $m['id'] . '?baixar=1">' . h(t('c.download')) . '</a></span></div>';
        $o .= '</div>';
    }
    return $o;
}
function mod_badge(array $c): string
{
    $m = in_array($c['modality'], ['live', 'hybrid'], true) ? $c['modality'] : 'async';
    return '<span class="badge ' . ($c['modality'] === 'async' ? '' : 'live') . '">' . h(t('mod.' . $m)) . '</span>';
}
function lang_badge(array $c): string { return '<span class="badge">' . h(strtoupper($c['lang'] ?: 'pt')) . '</span>'; }

route('GET', '/aluno', function () {
    $u = require_login();
    $courses = is_admin() ? DB::all('SELECT * FROM courses ORDER BY id DESC')
        : DB::all('SELECT c.* FROM enrollments e JOIN courses c ON c.id=e.course_id WHERE e.user_id=? AND c.published=1 ORDER BY e.created_at DESC', [$u['id']]);
    $sts = array_map(fn($c) => ['c' => $c, 's' => course_status((int) $u['id'], (int) $c['id'])], $courses);
    $done = done_set((int) $u['id']);
    $cont = null;
    foreach ($sts as $x) if ($x['s']['pct'] > 0 && !$x['s']['completed']) { $cont = $x; break; }
    if (!$cont) foreach ($sts as $x) if (!$x['s']['completed']) { $cont = $x; break; }
    $nextL = null;
    if ($cont) foreach (lessons_of((int) $cont['c']['id']) as $l) if (!isset($done[$l['id']])) { $nextL = $l; break; }
    $nDone = count(array_filter($sts, fn($x) => $x['s']['completed']));
    $avg = $sts ? (int) round(array_sum(array_map(fn($x) => $x['s']['pct'], $sts)) / count($sts)) : 0;
    $live = [];
    if (!is_admin()) {
        $now = now_ms();
        foreach (DB::all('SELECT s.*, c.title ctitle FROM live_sessions s JOIN courses c ON c.id=s.course_id JOIN enrollments e ON e.course_id=s.course_id AND e.user_id=? WHERE c.published=1 ORDER BY s.starts_at', [$u['id']]) as $s)
            if (utc_ms($s['starts_at']) + $s['duration_min'] * 60000 >= $now) $live[] = $s;
        $live = array_slice($live, 0, 5);
    }
    ob_start(); ?>
    <section class="hero"><p class="eyebrow"><?= h(t('my.title')) ?></p><h1><?= h(t('my.hello', ['name' => $u['name']])) ?></h1>
      <p><?= h($courses ? t('my.continue') : t('brand.tagline')) ?></p>
      <?php if ($cont): ?><a class="btn hero-cta" href="<?= $nextL ? '/aluno/aula/' . (int) $nextL['id'] : '/aluno/curso/' . (int) $cont['c']['id'] ?>"><?= h(t('my.resume')) ?>: <?= h($cont['c']['title']) ?> →</a><?php endif; ?></section>
    <?php if ($courses): ?><div class="kpis"><div class="kpi"><b><?= count($courses) ?></b><span><?= h(t('my.k.courses')) ?></span></div>
      <div class="kpi"><b><?= $avg ?>%</b><span><?= h(t('my.k.avg')) ?></span></div><div class="kpi"><b><?= $nDone ?></b><span><?= h(t('my.k.done')) ?></span></div></div><?php endif; ?>
    <?php if ($live): ?><h2 class="sec-title"><?= h(t('my.live')) ?></h2><div class="live-list">
      <?php foreach ($live as $x): ?><div class="card live-item"><div><strong><?= h($x['title']) ?></strong><br><span class="muted small"><?= h($x['ctitle']) ?> · <?= h(fmt_datetime($x['starts_at'])) ?></span></div>
        <?php if (preg_match('#^https?://#', (string) $x['url'])): ?><a class="btn primary small" href="<?= h($x['url']) ?>" target="_blank" rel="noopener noreferrer"><?= h(t('my.live.join')) ?></a><?php endif; ?></div><?php endforeach; ?></div><?php endif; ?>
    <?php if ($courses): ?><h2 class="sec-title"><?= h(t('my.courses')) ?></h2><div class="grid">
      <?php foreach ($sts as $x): $c = $x['c']; $s = $x['s'];
        $cert = DB::one('SELECT code, status FROM certificates WHERE user_id=? AND course_id=?', [$u['id'], $c['id']]); ?>
        <a class="ccard" href="/aluno/curso/<?= (int) $c['id'] ?>"><?= cover($c) ?><span class="body"><span><?= mod_badge($c) ?> <?= lang_badge($c) ?></span><h3><?= h($c['title']) ?></h3>
          <?= bar($s['pct']) ?><span class="muted small"><?= h(t('my.pct', ['pct' => $s['pct']])) ?> · <?= h(t('c.lessonsof', ['done' => $s['done'], 'total' => $s['total']])) ?></span>
          <?php if ($cert && $cert['status'] === 'issued'): ?><span class="badge ok"><?= h(t('cert.issued')) ?></span>
          <?php elseif ($cert && $s['completed']): ?><span class="badge ok"><?= h(t('badge.cert')) ?></span>
          <?php elseif ($s['completed']): ?><span class="badge ok"><?= h(t('badge.done')) ?></span><?php endif; ?></span></a>
      <?php endforeach; ?></div>
    <?php else: ?><div class="card"><p><?= h(t('my.empty')) ?></p></div><?php endif; ?>
    <?php render(['title' => t('my.title'), 'active' => act()]);
});

function checklist_view(array $s): string
{
    $o = '<ul class="checklist">';
    foreach ($s['checklist'] as $c) {
        if ($c['key'] === 'lessons') $line = t('req.lessons', ['a' => $c['a'], 'b' => $c['b']]);
        elseif ($c['key'] === 'exercises') $line = t('req.exercises', ['a' => $c['a'], 'b' => $c['b']]);
        elseif ($c['key'] === 'exam') $line = t('req.exam', ['min' => $c['min'], 'grade' => $c['grade'] !== null ? t('req.yourgrade', ['g' => $c['grade']]) : '']);
        else $line = $c['pending'] ? t('req.attendance.pending', ['min' => $c['min']]) : t('req.attendance', ['min' => $c['min'], 'pct' => $c['pct']]);
        $o .= '<li class="' . ($c['ok'] ? 'ok' : '') . '"><span class="tick" aria-hidden="true">' . ($c['ok'] ? '✓' : '') . '</span><span>' . h($line) . '</span></li>';
    }
    return $o . '</ul>';
}
function load_course_or_404(string $id): array
{
    $cid = num($id);
    $c = $cid ? can_access_course(user(), $cid) : null;
    if (!$c) http_error(404, t('c.notfound'));
    return $c;
}

route('GET', '/aluno/curso/{id}', function ($a) {
    $u = require_login();
    $c = load_course_or_404($a['id']); $id = (int) $c['id'];
    $lessons = lessons_of($id); $done = done_set((int) $u['id']);
    $mats = DB::all('SELECT * FROM materials WHERE course_id=? AND lesson_id IS NULL ORDER BY id', [$id]);
    $s = course_status((int) $u['id'], $id);
    $cert = DB::one('SELECT * FROM certificates WHERE user_id=? AND course_id=?', [$u['id'], $id]);
    $nxt = next_lesson_for((int) $u['id'], $id);
    $sessions = $s['att']['sessions']; $now = now_ms();
    $upcoming = array_values(array_filter($sessions, fn($x) => utc_ms($x['starts_at']) + $x['duration_min'] * 60000 > $now));
    $past = array_reverse(array_values(array_filter($sessions, fn($x) => utc_ms($x['starts_at']) + $x['duration_min'] * 60000 <= $now)));
    $q = $s['quiz'];
    $examAttempts = $q ? (int) DB::val('SELECT COUNT(*) FROM attempts WHERE user_id=? AND quiz_id=?', [$u['id'], $q['id']]) : 0;
    $modKey = in_array($c['modality'], ['live', 'hybrid'], true) ? $c['modality'] : 'async';
    $row = function (array $l, int $i) use ($c, $lessons, $done) {
        $lock = is_locked($c, $lessons, $i, $done); $d = isset($done[$l['id']]);
        return '<li><a href="/aluno/aula/' . (int) $l['id'] . '"' . ($lock ? ' aria-disabled="true" title="' . h(t('c.locked')) . '"' : '') . '><span class="dot ' . ($d ? 'done' : '') . '">' . ($d ? '✓' : ($lock ? '🔒' : $i + 1)) . '</span><span class="t">' . h($l['title']) . '</span><span class="d">' . h($l['duration']) . '</span></a></li>';
    };
    ob_start(); ?>
    <p><a href="/aluno"><?= h(t('c.back')) ?></a></p>
    <div class="cols"><div class="main stack">
      <?= cover($c, 'lg') ?>
      <div><p><?= mod_badge($c) ?> <?= lang_badge($c) ?> <span class="muted small"><?= h(t('mod.' . $modKey . '.d')) ?></span></p>
        <h1><?= h($c['title']) ?></h1><p class="muted"><?= h($c['instructor'] . ($c['level'] ? ' · ' . $c['level'] : '') . ($c['workload'] ? ' · ' . $c['workload'] : '')) ?></p>
        <div class="prose"><?= rich_text($c['description']) ?></div>
        <?php if (trim($c['learn'])): ?><h2 style="margin-top:20px"><?= h(t('c.learn')) ?></h2><ul><?php foreach (explode("\n", $c['learn']) as $x) if (trim($x)) echo '<li>' . h(trim($x)) . '</li>'; ?></ul><?php endif; ?></div>
      <section><h2><?= h(t('c.lessons')) ?></h2>
        <?php $groups = lesson_groups($id, $lessons);
        if (!$groups) { echo '<ul class="lessons">'; foreach ($lessons as $i => $l) echo $row($l, $i); echo '</ul>'; }
        else { echo '<div class="mods">'; $mn = 0; foreach ($groups as $g) { $nd = count(array_filter($g['items'], fn($x) => isset($done[$x['l']['id']])));
          echo '<div class="mod">';
          if ($g['mod']) { $mn++; echo '<div class="mod-head"><span class="mod-num">' . $mn . '</span><div class="mod-t"><h3>' . h($g['mod']['title']) . '</h3>' . ($g['mod']['description'] ? '<p class="muted small">' . h($g['mod']['description']) . '</p>' : '') . '</div><span class="badge ' . ($nd === count($g['items']) && $nd ? 'ok' : '') . '">' . $nd . '/' . count($g['items']) . '</span></div>'; }
          echo '<ul class="lessons">'; foreach ($g['items'] as $x) echo $row($x['l'], $x['i']); echo '</ul></div>'; } echo '</div>'; }
        if (!$lessons) echo '<p class="muted">' . h(t('c.nolessons')) . '</p>'; ?>
      </section>
      <?php if ($sessions): ?><section id="ao-vivo"><h2><?= h(t('live.title')) ?></h2><p class="muted small"><?= h(t('live.tzhint')) ?></p><div class="stack">
        <?php foreach ($upcoming as $x): ?><div class="card row"><span><strong><?= h($x['title']) ?></strong><br><span class="muted small"><?= local_time($x['starts_at']) ?> · <?= h(t('live.min', ['n' => $x['duration_min']])) ?></span><?= $x['notes'] ? '<br><span class="small">' . h($x['notes']) . '</span>' : '' ?></span>
          <span><?= $x['url'] ? '<a class="btn primary small" href="' . h($x['url']) . '" target="_blank" rel="noopener noreferrer">' . h(t('live.join')) . '</a>' : '<span class="muted small">' . h(t('live.nolink')) . '</span>' ?></span></div><?php endforeach; ?>
        <?php foreach ($past as $x): ?><div class="card row"><span><strong><?= h($x['title']) ?></strong> <?= isset($s['att']['att'][$x['id']]) ? '<span class="badge ok">' . h(t('live.attended')) . '</span>' : '' ?><br><span class="muted small"><?= local_time($x['starts_at']) ?> · <?= h(t('live.min', ['n' => $x['duration_min']])) ?></span></span>
          <span><?= $x['recording_url'] ? '<a class="btn small" href="' . h($x['recording_url']) . '" target="_blank" rel="noopener noreferrer">' . h(t('live.rec')) . '</a>' : '' ?></span></div><?php endforeach; ?>
      </div></section><?php endif; ?>
      <?php if ($s['states']): ?><section id="exercicios"><h2><?= h(t('ex.title')) ?></h2><div class="stack">
        <?php foreach ($s['states'] as $st): ?><a class="card row" href="/aluno/exercicio/<?= (int) $st['a']['id'] ?>" style="text-decoration:none;color:inherit"><span><strong><?= h($st['a']['title']) ?></strong><br>
          <span class="muted small"><?= h($st['a']['required'] ? t('ex.required') : t('ex.optional')) ?><?= $st['a']['due_at'] ? ' · ' . h(t('ex.due', ['date' => fmt_datetime($st['a']['due_at'])])) : '' ?></span></span>
          <span class="badge <?= $st['status'] === 'approved' ? 'ok' : ($st['status'] === 'returned' ? 'warn' : '') ?>"><?= h(t('ex.s.' . $st['status'])) ?><?= $st['status'] === 'approved' ? ' · ' . (int) $st['approved']['score'] . '%' : '' ?></span></a><?php endforeach; ?></div></section><?php endif; ?>
      <?php if ($mats): ?><section><h2><?= h(t('c.materials')) ?></h2><?= materials_view($mats) ?></section><?php endif; ?>
    </div>
    <aside class="side stack">
      <div class="card stack"><strong><?= h(t('c.progress')) ?></strong><?= bar($s['pct']) ?><span class="muted small"><?= h(t('my.pct', ['pct' => $s['pct']])) ?> · <?= h(t('c.lessonsof', ['done' => $s['done'], 'total' => $s['total']])) ?></span>
        <?php if ($nxt): ?><a class="btn primary" href="/aluno/aula/<?= $nxt ?>"><?= h($s['done'] ? t('c.continue') : t('c.start')) ?></a><?php endif; ?></div>
      <?php if ($s['checklist']): ?><div class="card stack"><strong><?= h(t('req.title')) ?></strong><?= checklist_view($s) ?><a href="/aluno/curso/<?= $id ?>/notas"><?= h(t('grades.link')) ?></a></div><?php endif; ?>
      <?php if ($s['hasQuiz']): ?><div class="card stack"><strong><?= h($q['title']) ?></strong>
        <span class="muted small"><?= h(t('q.card.min', ['pct' => $q['pass_score']])) ?> · <?= h($q['max_attempts'] ? t('q.card.attempts', ['used' => $examAttempts, 'max' => $q['max_attempts']]) : t('q.card.free', ['used' => $examAttempts])) ?></span>
        <?php if ($s['exam']['grade'] !== null): ?><span class="small"><?= h(t('q.card.grade', ['g' => $s['exam']['grade']])) ?> <?= $s['passed'] ? '<span class="badge ok">' . h(t('q.passed')) . '</span>' : '' ?></span><?php endif; ?>
        <?php if ($s['done'] < $s['total'] && !is_admin()): ?><span class="muted small"><?= h(t('q.unlock')) ?></span><?php else: ?><a class="btn dark" href="/aluno/prova/<?= $id ?>"><?= h(t('q.open')) ?></a><?php endif; ?></div><?php endif; ?>
      <div class="card stack"><strong><?= h(t('f.title')) ?></strong><a class="btn" href="/forum/curso/<?= $id ?>"><?= h(t('c.open')) ?></a></div>
      <?php if ($cert && ($s['completed'] || $cert['status'] === 'issued')): $iss = $cert['status'] === 'issued'; ?><div class="card stack"><strong><?= h($iss ? t('cert.issued') : t('done.title')) ?></strong><span class="small"><?= h($iss ? t('cert.issued.msg') : t('done.msg')) ?></span>
        <?php if ($cert['final_grade'] !== null): ?><span class="muted small"><?= h(t('cert.grade', ['g' => $cert['final_grade']])) ?></span><?php endif; ?>
        <?php if ($iss): ?><span class="small"><?= h(t('done.code')) ?>: <code><?= h($cert['code']) ?></code></span><a class="small" href="/verificar/<?= h($cert['code']) ?>" target="_blank" rel="noopener"><?= h(t('login.verify')) ?></a><?php endif; ?></div><?php endif; ?>
    </aside></div>
    <?php render(['title' => $c['title'], 'active' => act()]);
});

route('GET', '/aluno/curso/{id}/notas', function ($a) {
    $u = require_login();
    $c = load_course_or_404($a['id']); $id = (int) $c['id'];
    $s = course_status((int) $u['id'], $id);
    $attempts = $s['quiz'] ? DB::all("SELECT * FROM attempts WHERE user_id=? AND quiz_id=? AND status='finished' ORDER BY id", [$u['id'], $s['quiz']['id']]) : [];
    $we = min(100, max(0, (int) $c['weight_exam']));
    $formula = $s['hasQuiz'] && $s['required'] ? t('g.f.both', ['we' => $we, 'wa' => 100 - $we]) : ($s['hasQuiz'] ? t('g.f.exam') : t('g.f.ex'));
    ob_start(); ?>
    <p><a href="/aluno/curso/<?= $id ?>">← <?= h($c['title']) ?></a></p><h1><?= h(t('g.title')) ?></h1>
    <div class="card stack"><strong><?= h(t('req.title')) ?></strong><?= checklist_view($s) ?></div>
    <div class="card stack" style="margin-top:16px"><div class="row"><strong><?= h(t('g.overall')) ?></strong><span style="font-size:1.6rem;font-weight:700"><?= $s['overall'] !== null ? (int) $s['overall'] . '%' : '—' ?></span></div><span class="muted small"><?= h($formula) ?></span></div>
    <?php if ($s['hasQuiz']): ?><h2 style="margin-top:24px"><?= h(t('g.exam')) ?></h2>
      <?php if ($attempts): ?><div class="table-wrap"><table class="grid"><thead><tr><th>#</th><th><?= h(t('g.grade')) ?></th><th></th></tr></thead><tbody>
        <?php foreach ($attempts as $i => $at): ?><tr><td><?= h(t('g.attempt', ['n' => $i + 1])) ?> · <?= h(fmt_datetime($at['finished_at'] ?: $at['created_at'])) ?></td><td><?= (int) $at['score'] ?>%</td><td><a href="/aluno/resultado/<?= (int) $at['id'] ?>"><?= h(t('c.open')) ?></a></td></tr><?php endforeach; ?>
      </tbody></table></div><p class="muted small"><?= h(t('q.m.' . ($s['quiz']['grading_method'] ?: 'highest'))) ?></p>
      <?php else: ?><p class="muted"><?= h(t('g.noattempts')) ?></p><?php endif; endif; ?>
    <?php if ($s['states']): ?><h2 style="margin-top:24px"><?= h(t('g.exercises')) ?></h2><div class="table-wrap"><table class="grid"><thead><tr><th><?= h(t('g.assignment')) ?></th><th><?= h(t('g.status')) ?></th><th><?= h(t('g.grade')) ?></th></tr></thead><tbody>
      <?php foreach ($s['states'] as $st): ?><tr><td><a href="/aluno/exercicio/<?= (int) $st['a']['id'] ?>"><?= h($st['a']['title']) ?></a> <span class="muted small">(<?= h($st['a']['required'] ? t('ex.required') : t('ex.optional')) ?>)</span></td><td><?= h(t('ex.s.' . $st['status'])) ?></td><td><?= $st['approved'] ? (int) $st['approved']['score'] . '%' : h(t('g.pending')) ?></td></tr><?php endforeach; ?></tbody></table></div><?php endif; ?>
    <?php if ($s['att']['sessions']): ?><h2 style="margin-top:24px"><?= h(t('g.attendance')) ?></h2><p><?= h(t('g.of', ['a' => $s['att']['attended'], 'b' => count($s['att']['past'])])) ?> (<?= (int) $s['att']['pct'] ?>%)</p><?php endif; ?>
    <?php render(['title' => t('g.title'), 'active' => act()]);
});

// ---------- aula ----------
function load_lesson(string $id): array
{
    $l = ($lid = num($id)) ? DB::one('SELECT * FROM lessons WHERE id=?', [$lid]) : null;
    $c = $l ? can_access_course(user(), (int) $l['course_id']) : null;
    if (!$c) http_error(404, t('l.notfound'));
    return [$l, $c];
}
route('GET', '/aluno/aula/{id}', function ($a) {
    $u = require_login();
    [$l, $c] = load_lesson($a['id']);
    $lessons = lessons_of((int) $c['id']);
    $idx = 0; foreach ($lessons as $i => $x) if ($x['id'] == $l['id']) $idx = $i;
    $done = done_set((int) $u['id']);
    if (is_locked($c, $lessons, $idx, $done)) redirect('/aluno/curso/' . $c['id'], null, t('l.locked'));
    $prev = $lessons[$idx - 1] ?? null; $next = $lessons[$idx + 1] ?? null;
    $mats = DB::all('SELECT * FROM materials WHERE lesson_id=? ORDER BY id', [$l['id']]);
    $emb = embed_for((string) $l['video_url']);
    $s = course_status((int) $u['id'], (int) $c['id']);
    $isDone = isset($done[$l['id']]);
    $rowS = fn($x, $i) => '<li><a class="' . ($x['id'] == $l['id'] ? 'cur' : '') . '" href="/aluno/aula/' . (int) $x['id'] . '"><span class="dot ' . (isset($done[$x['id']]) ? 'done' : '') . '">' . (isset($done[$x['id']]) ? '✓' : $i + 1) . '</span><span class="t">' . h($x['title']) . '</span></a></li>';
    ob_start(); ?>
    <p><a href="/aluno/curso/<?= (int) $c['id'] ?>">← <?= h($c['title']) ?></a></p>
    <div class="cols"><div class="main stack">
      <?php if ($emb && $emb['kind'] === 'iframe'): ?><div class="video"><iframe src="<?= h($emb['src']) ?>" title="<?= h($l['title']) ?>" allow="accelerometer; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div><?php endif; ?>
      <?php if ($emb && $emb['kind'] === 'video'): ?><div class="video"><video controls controlsList="nodownload" src="<?= h($emb['src']) ?>"></video></div><?php endif; ?>
      <?php if ($emb && $emb['kind'] === 'link'): ?><div class="card"><a class="btn" href="<?= h($emb['src']) ?>" target="_blank" rel="noopener noreferrer"><?= h(t('l.openvideo')) ?></a></div><?php endif; ?>
      <div class="lesson-head"><div><span class="badge"><?= h(t('l.of', ['n' => $idx + 1, 'total' => count($lessons)])) ?><?= $l['duration'] ? ' · ' . h($l['duration']) : '' ?></span><h1><?= h($l['title']) ?></h1></div>
        <form method="post" action="/aluno/aula/<?= (int) $l['id'] ?>/concluir">
          <?php if ($isDone): ?><input type="hidden" name="desfazer" value="1"><button class="btn" type="submit"><?= h(t('l.undo')) ?></button>
          <?php else: ?><button class="btn primary" type="submit"><?= h($next ? t('l.marknext') : t('l.mark')) ?></button><?php endif; ?></form></div>
      <?php if ($l['body']): ?><div class="card prose"><?= rich_text($l['body']) ?></div><?php endif; ?>
      <?php if ($mats): ?><section><h2><?= h(t('l.materials')) ?></h2><?= materials_view($mats) ?></section><?php endif; ?>
      <div class="row lesson-nav"><?= $prev ? '<a class="btn" href="/aluno/aula/' . (int) $prev['id'] . '">' . h(t('l.prev')) . '</a>' : '<span></span>' ?><?= $next ? '<a class="btn" href="/aluno/aula/' . (int) $next['id'] . '">' . h(t('l.next')) . '</a>' : '' ?></div>
      <p><a href="/forum/curso/<?= (int) $c['id'] ?>"><?= h(t('l.forum')) ?></a></p>
    </div>
    <aside class="side card"><strong><?= h(t('l.list')) ?></strong><?= bar($s['pct']) ?><span class="muted small"><?= h(t('my.pct', ['pct' => $s['pct']])) ?></span>
      <?php $gs = lesson_groups((int) $c['id'], $lessons);
      if (!$gs) { echo '<ul class="lessons" style="margin-top:12px">'; foreach ($lessons as $i => $x) echo $rowS($x, $i); echo '</ul>'; }
      else foreach ($gs as $g) { if ($g['mod']) echo '<p class="side-mod">' . h($g['mod']['title']) . '</p>'; echo '<ul class="lessons" style="margin-bottom:10px">'; foreach ($g['items'] as $x) echo $rowS($x['l'], $x['i']); echo '</ul>'; } ?>
    </aside></div>
    <?php render(['title' => $l['title'], 'active' => act()]);
});
route('POST', '/aluno/aula/{id}/concluir', function ($a) {
    $u = require_login();
    [$l, $c] = load_lesson($a['id']);
    $lessons = lessons_of((int) $c['id']);
    $idx = 0; foreach ($lessons as $i => $x) if ($x['id'] == $l['id']) $idx = $i;
    if (is_locked($c, $lessons, $idx, done_set((int) $u['id']))) redirect('/aluno/curso/' . $c['id'], null, t('l.locked'));
    if (post('desfazer')) { DB::exec('DELETE FROM progress WHERE user_id=? AND lesson_id=?', [$u['id'], $l['id']]); redirect('/aluno/aula/' . $l['id']); }
    DB::insert('progress', ['user_id' => $u['id'], 'lesson_id' => $l['id'], 'completed_at' => now_utc()], true);
    $cert = maybe_issue_certificate((int) $u['id'], (int) $c['id']);
    $next = $lessons[$idx + 1] ?? null;
    if ($next) redirect('/aluno/aula/' . $next['id']);
    redirect('/aluno/curso/' . $c['id'], $cert ? t('l.donecourse') : t('l.donelessons'));
});

// ---------- exercícios práticos ----------
function load_assignment(string $id): array
{
    $a = DB::one('SELECT * FROM assignments WHERE id=?', [num($id) ?: 0]);
    $c = $a ? can_access_course(user(), (int) $a['course_id']) : null;
    if (!$c) http_error(404, t('ex.notfound'));
    return [$a, $c];
}
route('GET', '/aluno/exercicio/{id}', function ($x) {
    $u = require_login();
    [$a, $c] = load_assignment($x['id']);
    $subs = DB::all('SELECT * FROM submissions WHERE assignment_id=? AND user_id=? ORDER BY attempt_no DESC', [$a['id'], $u['id']]);
    $last = $subs[0] ?? null; $status = $last ? $last['status'] : 'none';
    $canSubmit = $status === 'none' || $status === 'returned';
    ob_start(); ?>
    <p><a href="/aluno/curso/<?= (int) $c['id'] ?>#exercicios">← <?= h($c['title']) ?></a></p><h1><?= h($a['title']) ?></h1>
    <p><span class="badge"><?= h($a['required'] ? t('ex.required') : t('ex.optional')) ?></span> <span class="badge <?= $status === 'approved' ? 'ok' : ($status === 'returned' ? 'warn' : '') ?>"><?= h(t('ex.s.' . $status)) ?></span>
      <span class="muted small"><?= $a['due_at'] ? h(t('ex.due', ['date' => fmt_datetime($a['due_at'])])) . ' · ' : '' ?><?= h(t('ex.min', ['n' => $a['pass_score']])) ?></span></p>
    <div class="card"><h2><?= h(t('ex.instr')) ?></h2><div class="prose"><?= rich_text($a['instructions']) ?></div></div>
    <?php if ($canSubmit): ?><div class="card" style="margin-top:16px"><form method="post" action="/aluno/exercicio/<?= (int) $a['id'] ?>" enctype="multipart/form-data">
      <div class="field"><label for="body"><?= h(t('ex.yourtext')) ?></label><textarea id="body" name="body" rows="8" maxlength="20000"></textarea></div>
      <div class="field"><label for="file"><?= h(t('ex.file')) ?></label><input id="file" name="file" type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.zip"><span class="muted small"><?= h(t('ex.filehelp')) ?></span></div>
      <button class="btn primary" type="submit"><?= h($last ? t('ex.resubmit') : t('ex.submit')) ?></button></form></div>
    <?php else: ?><div class="notice <?= $status === 'approved' ? 'ok' : '' ?>"><?= h($status === 'approved' ? t('ex.final') : t('ex.locked')) ?></div><?php endif; ?>
    <?php if ($subs): ?><h2 style="margin-top:24px"><?= h(t('ex.history')) ?></h2><div class="stack">
      <?php foreach ($subs as $s): ?><div class="card stack"><div class="row"><strong><?= h(t('ex.attempt', ['n' => $s['attempt_no']])) ?></strong><span class="muted small"><?= h(fmt_datetime($s['submitted_at'])) ?><?= $s['late'] ? ' · ' . h(t('ex.late')) : '' ?></span></div>
        <span class="badge <?= $s['status'] === 'approved' ? 'ok' : ($s['status'] === 'returned' ? 'warn' : '') ?>"><?= h(t('ex.s.' . $s['status'])) ?><?= $s['score'] !== null ? ' · ' . h(t('ex.score', ['score' => $s['score']])) : '' ?></span>
        <?php if ($s['body']): ?><div class="prose small"><?= rich_text($s['body']) ?></div><?php endif; ?>
        <?php if ($s['stored_name']): ?><a href="/entrega/<?= (int) $s['id'] ?>/arquivo"><?= h(t('ex.download')) ?>: <?= h($s['original_name']) ?></a><?php endif; ?>
        <?php if ($s['feedback']): ?><div class="notice"><strong><?= h(t('ex.feedback')) ?></strong><br><?= h($s['feedback']) ?></div><?php endif; ?></div><?php endforeach; ?></div><?php endif; ?>
    <?php render(['title' => $a['title'], 'active' => act()]);
});
route('POST', '/aluno/exercicio/{id}', function ($x) {
    $u = require_login();
    [$a, $c] = load_assignment($x['id']);
    $back = fn($m, $kind = 'err') => redirect('/aluno/exercicio/' . $a['id'], $kind === 'ok' ? $m : null, $kind === 'ok' ? null : $m);
    $subs = DB::all('SELECT * FROM submissions WHERE assignment_id=? AND user_id=? ORDER BY attempt_no DESC', [$a['id'], $u['id']]);
    if ($subs && $subs[0]['status'] !== 'returned') $back($subs[0]['status'] === 'approved' ? t('ex.final') : t('ex.locked'));
    $stored = ''; $orig = ''; $size = 0;
    $f = $_FILES['file'] ?? null;
    if ($f && $f['error'] !== UPLOAD_ERR_NO_FILE) {
        $ext = ext_of($f['name']);
        if ($f['error'] !== UPLOAD_ERR_OK || $f['size'] > 20 * 1024 * 1024 || !preg_match('/^(pdf|docx?|xlsx?|pptx?|jpe?g|png|zip)$/', $ext) || !is_uploaded_file($f['tmp_name'])) $back(t('ex.badfile'));
        $stored = 'sub-' . bin2hex(random_bytes(16)) . '.' . $ext;
        if (!is_dir(UPLOADS)) mkdir(UPLOADS, 0775, true);
        move_uploaded_file($f['tmp_name'], UPLOADS . '/' . $stored);
        $orig = clip(basename($f['name']), 200); $size = (int) $f['size'];
    }
    $body = clip(post('body'), 20000);
    if (!$body && !$stored) $back(t('ex.empty'));
    $late = $a['due_at'] && now_ms() > utc_ms($a['due_at']) ? 1 : 0;
    DB::insert('submissions', ['assignment_id' => $a['id'], 'user_id' => $u['id'], 'attempt_no' => ($subs ? $subs[0]['attempt_no'] : 0) + 1, 'body' => $body,
        'stored_name' => $stored, 'original_name' => $orig, 'size' => $size, 'status' => 'submitted', 'feedback' => '', 'late' => $late, 'submitted_at' => now_utc()]);
    $back(t('ex.sent'), 'ok');
});

// ---------- prova ----------
function load_quiz(int $courseId): array
{
    $c = can_access_course(user(), $courseId);
    if (!$c) return [null, null, []];
    $quiz = DB::one('SELECT * FROM quizzes WHERE course_id=?', [$courseId]);
    $qs = [];
    if ($quiz) foreach (DB::all('SELECT * FROM questions WHERE quiz_id=? ORDER BY position,id', [$quiz['id']]) as $q) { $q['options'] = json_decode($q['options'], true) ?: []; $q['correct'] = (int) $q['correct']; $qs[] = $q; }
    return [$c, $quiz, $qs];
}
function deadline_of(array $quiz, array $att): int { return $quiz['time_limit'] > 0 ? utc_ms($att['created_at']) + $quiz['time_limit'] * 60000 : 0; }
function finalize_expired(array $att): void { DB::exec("UPDATE attempts SET status='finished', score=0, passed=0, answers='{}', finished_at=? WHERE id=?", [now_utc(), $att['id']]); }
function close_expired(array $quiz, int $userId): void
{
    foreach (DB::all("SELECT * FROM attempts WHERE user_id=? AND quiz_id=? AND status='in_progress'", [$userId, $quiz['id']]) as $att) {
        $d = deadline_of($quiz, $att);
        if ($d && now_ms() > $d + GRACE_MS) finalize_expired($att);
    }
}
function shuffle_arr(array $a): array { for ($i = count($a) - 1; $i > 0; $i--) { $j = random_int(0, $i); [$a[$i], $a[$j]] = [$a[$j], $a[$i]]; } return $a; }

route('GET', '/aluno/prova/{cid}', function ($x) {
    $u = require_login();
    [$c, $quiz, $questions] = load_quiz(num($x['cid']) ?: 0);
    if (!$c || !$quiz || !$questions) http_error(404, t('q.notavail'));
    $s = course_status((int) $u['id'], (int) $c['id']);
    if (!is_admin() && $s['done'] < $s['total']) redirect('/aluno/curso/' . $c['id'], null, t('q.needlessons'));
    close_expired($quiz, (int) $u['id']);
    $open = DB::one("SELECT * FROM attempts WHERE user_id=? AND quiz_id=? AND status='in_progress' ORDER BY id DESC", [$u['id'], $quiz['id']]);
    $fin = DB::all("SELECT * FROM attempts WHERE user_id=? AND quiz_id=? AND status='finished' ORDER BY id DESC", [$u['id'], $quiz['id']]);
    $used = count($fin) + ($open ? 1 : 0);
    $noMore = $quiz['max_attempts'] && $used >= $quiz['max_attempts'] && !$open && !is_admin();
    $waitUntil = 0;
    if ($quiz['wait_hours'] > 0 && $fin && !is_admin()) $waitUntil = utc_ms($fin[0]['finished_at'] ?: $fin[0]['created_at']) + $quiz['wait_hours'] * 3600000;
    $waiting = $waitUntil > now_ms() && !$open;
    ob_start(); ?>
    <p><a href="/aluno/curso/<?= (int) $c['id'] ?>">← <?= h($c['title']) ?></a></p><h1><?= h($quiz['title']) ?></h1>
    <div class="card stack"><p><?= h(t('q.info', ['n' => count($questions), 'pct' => $quiz['pass_score']])) ?></p>
      <ul><li><?= h($quiz['max_attempts'] ? t('q.card.attempts', ['used' => $used, 'max' => $quiz['max_attempts']]) : t('q.card.free', ['used' => $used])) ?></li>
        <li><?= h(t('q.m.' . ($quiz['grading_method'] ?: 'highest'))) ?></li>
        <?= $quiz['time_limit'] > 0 ? '<li>' . h(t('q.timelimit', ['n' => $quiz['time_limit']])) . '</li>' : '' ?>
        <?= $quiz['wait_hours'] > 0 ? '<li>' . h(t('q.wait', ['n' => $quiz['wait_hours']])) . '</li>' : '' ?></ul>
      <?php if ($s['exam']['grade'] !== null): ?><p><?= h(t('q.card.grade', ['g' => $s['exam']['grade']])) ?> <?= $s['passed'] ? '<span class="badge ok">' . h(t('q.passed')) . '</span>' : '' ?></p><?php endif; ?>
      <?php if ($open): ?><a class="btn primary" href="/aluno/prova/tentativa/<?= (int) $open['id'] ?>"><?= h(t('q.resume')) ?></a>
      <?php elseif ($noMore): ?><div class="notice err"><?= h(t('q.noattempts')) ?></div>
      <?php elseif ($waiting): ?><div class="notice"><?= h(t('q.waitnow', ['date' => fmt_datetime(gmdate('Y-m-d H:i:s', intdiv($waitUntil, 1000)))])) ?></div>
      <?php else: ?><form method="post" action="/aluno/prova/<?= (int) $c['id'] ?>/iniciar"><button class="btn primary" type="submit"><?= h(t('q.start')) ?></button></form><?php endif; ?></div>
    <?php if ($fin): ?><h2 style="margin-top:24px"><?= h(t('g.exam')) ?></h2><div class="table-wrap"><table class="grid"><tbody>
      <?php foreach ($fin as $at): ?><tr><td><?= h(fmt_datetime($at['finished_at'] ?: $at['created_at'])) ?></td><td><?= (int) $at['score'] ?>%</td><td><a href="/aluno/resultado/<?= (int) $at['id'] ?>"><?= h(t('c.open')) ?></a></td></tr><?php endforeach; ?></tbody></table></div><?php endif; ?>
    <?php render(['title' => $quiz['title'], 'active' => act()]);
});
route('POST', '/aluno/prova/{cid}/iniciar', function ($x) {
    $u = require_login();
    [$c, $quiz, $questions] = load_quiz(num($x['cid']) ?: 0);
    if (!$c || !$quiz || !$questions) http_error(404, t('q.notavail'));
    $s = course_status((int) $u['id'], (int) $c['id']);
    if (!is_admin() && $s['done'] < $s['total']) redirect('/aluno/curso/' . $c['id'], null, t('q.needlessons'));
    close_expired($quiz, (int) $u['id']);
    $open = DB::one("SELECT id FROM attempts WHERE user_id=? AND quiz_id=? AND status='in_progress'", [$u['id'], $quiz['id']]);
    if ($open) redirect('/aluno/prova/tentativa/' . $open['id']);
    $fin = DB::all("SELECT * FROM attempts WHERE user_id=? AND quiz_id=? AND status='finished' ORDER BY id DESC", [$u['id'], $quiz['id']]);
    $back = fn($m) => redirect('/aluno/prova/' . $c['id'], null, $m);
    if (!is_admin()) {
        if ($quiz['max_attempts'] && count($fin) >= $quiz['max_attempts']) $back(t('q.noattempts'));
        if ($quiz['wait_hours'] > 0 && $fin && utc_ms($fin[0]['finished_at'] ?: $fin[0]['created_at']) + $quiz['wait_hours'] * 3600000 > now_ms()) $back(t('q.wait', ['n' => $quiz['wait_hours']]));
    }
    $ids = array_map(fn($q) => (int) $q['id'], $questions);
    $order = $quiz['shuffle'] ? shuffle_arr($ids) : $ids;
    $opts = [];
    foreach ($questions as $q) { $idx = array_keys($q['options']); $opts[$q['id']] = $quiz['shuffle'] ? shuffle_arr($idx) : $idx; }
    $aid = DB::insert('attempts', ['user_id' => $u['id'], 'quiz_id' => $quiz['id'], 'score' => 0, 'passed' => 0, 'answers' => '{}', 'created_at' => now_utc(), 'status' => 'in_progress', 'layout' => json_encode(['order' => $order, 'opts' => $opts])]);
    redirect('/aluno/prova/tentativa/' . $aid);
});
function load_attempt(string $id): array
{
    $att = DB::one('SELECT * FROM attempts WHERE id=?', [num($id) ?: 0]);
    if (!$att || $att['user_id'] != user()['id']) return [null, null, null, []];
    $quiz = DB::one('SELECT * FROM quizzes WHERE id=?', [$att['quiz_id']]);
    $c = $quiz ? can_access_course(user(), (int) $quiz['course_id']) : null;
    if (!$c) return [null, null, null, []];
    $qs = [];
    foreach (DB::all('SELECT * FROM questions WHERE quiz_id=? ORDER BY position,id', [$quiz['id']]) as $q) { $q['options'] = json_decode($q['options'], true) ?: []; $q['correct'] = (int) $q['correct']; $qs[] = $q; }
    return [$att, $quiz, $c, $qs];
}
route('GET', '/aluno/prova/tentativa/{id}', function ($x) {
    require_login();
    [$att, $quiz, $c, $questions] = load_attempt($x['id']);
    if (!$att) http_error(404, t('q.notavail'));
    if ($att['status'] !== 'in_progress') redirect('/aluno/resultado/' . $att['id']);
    $d = deadline_of($quiz, $att);
    if ($d && now_ms() > $d + GRACE_MS) { finalize_expired($att); redirect('/aluno/resultado/' . $att['id']); }
    $layout = json_decode((string) $att['layout'], true);
    $byId = []; foreach ($questions as $q) $byId[$q['id']] = $q;
    $order = array_values(array_filter($layout['order'] ?? array_keys($byId), fn($qid) => isset($byId[$qid])));
    ob_start(); ?>
    <h1><?= h($quiz['title']) ?></h1><p class="muted"><?= h(t('q.instr')) ?></p>
    <?php if ($d): ?><div class="timer" data-deadline="<?= $d ?>" data-form="examform" role="timer"><span><?= h(t('q.remaining')) ?>: </span><span data-clock>--:--</span></div><?php endif; ?>
    <form id="examform" method="post" action="/aluno/prova/tentativa/<?= (int) $att['id'] ?>">
      <?php foreach ($order as $i => $qid): $q = $byId[$qid]; $ord = $layout['opts'][$qid] ?? array_keys($q['options']); ?>
        <fieldset class="q"><legend><?= h(t('q.q', ['n' => $i + 1])) ?></legend><p><strong><?= h($q['text']) ?></strong></p>
          <?php foreach ($ord as $k): if (!isset($q['options'][$k])) continue; ?><label class="opt"><input type="radio" name="q<?= (int) $q['id'] ?>" value="<?= (int) $k ?>"> <span><?= h($q['options'][$k]) ?></span></label><?php endforeach; ?></fieldset>
      <?php endforeach; ?>
      <button class="btn primary" type="submit"><?= h(t('q.submit')) ?></button></form>
    <?php render(['title' => $quiz['title'], 'active' => act()]);
});
route('POST', '/aluno/prova/tentativa/{id}', function ($x) {
    $u = require_login();
    [$att, $quiz, $c, $questions] = load_attempt($x['id']);
    if (!$att) http_error(404, t('q.notavail'));
    if ($att['status'] !== 'in_progress') redirect('/aluno/resultado/' . $att['id']);
    $d = deadline_of($quiz, $att);
    if ($d && now_ms() > $d + GRACE_MS) { finalize_expired($att); redirect('/aluno/resultado/' . $att['id']); }
    $answers = []; $right = 0;
    foreach ($questions as $q) {
        $raw = $_POST['q' . $q['id']] ?? null;
        $v = ($raw !== null && preg_match('/^\d+$/', (string) $raw) && (int) $raw < count($q['options'])) ? (int) $raw : -1;
        $answers[$q['id']] = $v;
        if ($v === $q['correct']) $right++;
    }
    $score = $questions ? (int) round($right / count($questions) * 100) : 0;
    DB::exec("UPDATE attempts SET status='finished', score=?, passed=?, answers=?, finished_at=? WHERE id=?", [$score, $score >= $quiz['pass_score'] ? 1 : 0, json_encode($answers), now_utc(), $att['id']]);
    maybe_issue_certificate((int) $u['id'], (int) $c['id']);
    redirect('/aluno/resultado/' . $att['id']);
});
route('GET', '/aluno/resultado/{id}', function ($x) {
    $u = require_login();
    $at = DB::one('SELECT * FROM attempts WHERE id=?', [num($x['id']) ?: 0]);
    if (!$at || ($at['user_id'] != $u['id'] && !is_admin())) http_error(404, t('q.notavail'));
    if ($at['status'] !== 'finished') redirect('/aluno/prova/tentativa/' . $at['id']);
    $quiz = DB::one('SELECT * FROM quizzes WHERE id=?', [$at['quiz_id']]);
    $c = DB::one('SELECT * FROM courses WHERE id=?', [$quiz['course_id']]);
    $questions = [];
    foreach (DB::all('SELECT * FROM questions WHERE quiz_id=? ORDER BY position,id', [$quiz['id']]) as $q) { $q['options'] = json_decode($q['options'], true) ?: []; $q['correct'] = (int) $q['correct']; $questions[] = $q; }
    $answers = json_decode($at['answers'] ?: '{}', true) ?: [];
    $expired = (int) $at['score'] === 0 && !$answers;
    $ex = exam_grade((int) $at['user_id'], $quiz);
    $showKey = $at['passed'] && !$expired;
    ob_start(); ?>
    <p><a href="/aluno/curso/<?= (int) $c['id'] ?>">← <?= h($c['title']) ?></a></p>
    <div class="card stack"><h1><?= h($expired ? t('q.res.expired') : ($at['passed'] ? t('q.res.pass') : t('q.res.fail'))) ?></h1>
      <p><?= h(t('q.res.score', ['score' => $at['score'], 'pct' => $quiz['pass_score'], 'date' => fmt_datetime($at['finished_at'] ?: $at['created_at'])])) ?></p>
      <p class="muted small"><?= h(t('q.card.grade', ['g' => $ex['grade'] === null ? '—' : $ex['grade']])) ?> · <?= h(t('q.m.' . ($quiz['grading_method'] ?: 'highest'))) ?></p>
      <div class="row" style="justify-content:flex-start"><?php if (!$ex['passed']): ?><a class="btn primary" href="/aluno/prova/<?= (int) $c['id'] ?>"><?= h(t('q.res.retry')) ?></a><?php endif; ?><a class="btn" href="/aluno/curso/<?= (int) $c['id'] ?>"><?= h(t('q.res.back')) ?></a></div></div>
    <?php if (!$expired): ?><h2 style="margin-top:28px"><?= h(t('q.res.review')) ?></h2>
      <?php if (!$showKey): ?><p class="muted small"><?= h(t('q.res.hidekey')) ?></p><?php endif; ?>
      <?php foreach ($questions as $i => $q): $mine = $answers[$q['id']] ?? -1; ?>
        <fieldset class="q"><legend><?= h(t('q.q', ['n' => $i + 1])) ?> · <?= h($mine === $q['correct'] ? t('q.right') : t('q.wrong')) ?></legend><p><strong><?= h($q['text']) ?></strong></p>
          <?php foreach ($q['options'] as $k => $o): ?><div class="opt <?= $showKey && $k === $q['correct'] ? 'right' : '' ?> <?= $k === $mine && $k !== $q['correct'] ? 'wrong' : '' ?> <?= $k === $mine && $k === $q['correct'] ? 'right' : '' ?>">
            <span><?= $k === $mine ? '●' : '○' ?></span><span><?= h($o) ?><?= $k === $mine ? h(t('q.yours')) : '' ?><?= $showKey && $k === $q['correct'] && $k !== $mine ? h(t('q.correct')) : '' ?></span></div><?php endforeach; ?></fieldset>
      <?php endforeach; endif; ?>
    <?php render(['title' => t('q.res.review'), 'active' => act()]);
});
