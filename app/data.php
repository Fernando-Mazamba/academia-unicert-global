<?php
// Regras de negócio: acesso a cursos, nota da prova, exercícios, presença, situação do aluno e certificados.

function can_access_course(?array $user, int $courseId): ?array
{
    if (!$user) return null;
    $c = DB::one('SELECT * FROM courses WHERE id=?', [$courseId]);
    if (!$c) return null;
    if ($user['role'] === 'admin') return $c;
    if (!$c['published']) return null;
    return DB::one('SELECT 1 x FROM enrollments WHERE user_id=? AND course_id=?', [$user['id'], $courseId]) ? $c : null;
}

function exam_grade(int $userId, ?array $quiz): array
{
    if (!$quiz) return ['grade' => null, 'n' => 0, 'passed' => false];
    $rows = array_map('intval', array_column(DB::all("SELECT score FROM attempts WHERE user_id=? AND quiz_id=? AND status='finished' ORDER BY id", [$userId, $quiz['id']]), 'score'));
    if (!$rows) return ['grade' => null, 'n' => 0, 'passed' => false];
    $m = $quiz['grading_method'];
    if ($m === 'first') $g = $rows[0];
    elseif ($m === 'last') $g = $rows[count($rows) - 1];
    elseif ($m === 'average') $g = (int) round(array_sum($rows) / count($rows));
    else $g = max($rows);
    return ['grade' => $g, 'n' => count($rows), 'passed' => $g >= $quiz['pass_score']];
}

function assignment_states(int $userId, int $courseId): array
{
    $out = [];
    foreach (DB::all('SELECT * FROM assignments WHERE course_id=? ORDER BY position,id', [$courseId]) as $a) {
        $subs = DB::all('SELECT * FROM submissions WHERE assignment_id=? AND user_id=? ORDER BY attempt_no', [$a['id'], $userId]);
        $last = $subs ? $subs[count($subs) - 1] : null;
        $approved = null;
        foreach ($subs as $s) if ($s['status'] === 'approved') $approved = $s;
        $out[] = ['a' => $a, 'subs' => $subs, 'last' => $last, 'approved' => $approved, 'status' => $last ? $last['status'] : 'none'];
    }
    return $out;
}

function attendance_info(int $userId, array $course): array
{
    $sessions = DB::all('SELECT * FROM live_sessions WHERE course_id=? ORDER BY starts_at', [$course['id']]);
    $now = now_ms();
    $past = array_values(array_filter($sessions, fn($s) => utc_ms($s['starts_at']) + $s['duration_min'] * 60000 <= $now));
    $att = array_flip(array_map('intval', array_column(DB::all('SELECT session_id FROM attendance WHERE user_id=?', [$userId]), 'session_id')));
    $attended = count(array_filter($past, fn($s) => isset($att[$s['id']])));
    $pct = $past ? (int) round($attended / count($past) * 100) : 0;
    $required = $course['min_attendance'] > 0 && count($sessions) > 0;
    return ['sessions' => $sessions, 'past' => $past, 'att' => $att, 'attended' => $attended, 'pct' => $pct, 'required' => $required,
        'pending' => count($past) === 0, 'ok' => !$required || (count($past) > 0 && $pct >= $course['min_attendance'])];
}

/** Situação completa do aluno no curso (fonte única para certificado e ecrãs). */
function course_status(int $userId, int $courseId): array
{
    $course = DB::one('SELECT * FROM courses WHERE id=?', [$courseId]);
    $total = (int) DB::val('SELECT COUNT(*) FROM lessons WHERE course_id=?', [$courseId]);
    $done = (int) DB::val('SELECT COUNT(*) FROM progress p JOIN lessons l ON l.id=p.lesson_id WHERE p.user_id=? AND l.course_id=?', [$userId, $courseId]);
    $quiz = DB::one('SELECT * FROM quizzes WHERE course_id=?', [$courseId]);
    $qCount = $quiz ? (int) DB::val('SELECT COUNT(*) FROM questions WHERE quiz_id=?', [$quiz['id']]) : 0;
    $hasQuiz = $quiz && $qCount > 0;
    $exam = $hasQuiz ? exam_grade($userId, $quiz) : ['grade' => null, 'n' => 0, 'passed' => false];
    $states = assignment_states($userId, $courseId);
    $required = array_values(array_filter($states, fn($s) => $s['a']['required']));
    $reqApproved = array_values(array_filter($required, fn($s) => $s['status'] === 'approved'));
    $assignAvg = (count($reqApproved) === count($required) && $required)
        ? (int) round(array_sum(array_map(fn($s) => $s['approved']['score'], $required)) / count($required)) : null;
    $att = attendance_info($userId, $course);

    $checklist = [
        ['key' => 'lessons', 'show' => $total > 0, 'ok' => $done === $total, 'a' => $done, 'b' => $total],
        ['key' => 'exercises', 'show' => count($required) > 0, 'ok' => count($reqApproved) === count($required), 'a' => count($reqApproved), 'b' => count($required)],
        ['key' => 'exam', 'show' => $hasQuiz, 'ok' => $exam['passed'], 'grade' => $exam['grade'], 'min' => $quiz ? $quiz['pass_score'] : 0],
        ['key' => 'attendance', 'show' => $att['required'], 'ok' => $att['ok'], 'pct' => $att['pct'], 'pending' => $att['pending'], 'min' => $course['min_attendance']],
    ];
    $shown = array_values(array_filter($checklist, fn($c) => $c['show']));
    $completed = count($shown) > 0 && count(array_filter($shown, fn($c) => !$c['ok'])) === 0;

    $overall = null;
    $we = min(100, max(0, (int) $course['weight_exam']));
    if ($hasQuiz && $exam['grade'] !== null && $required && $assignAvg !== null) $overall = (int) round(($exam['grade'] * $we + $assignAvg * (100 - $we)) / 100);
    elseif ($hasQuiz && !$required && $exam['grade'] !== null) $overall = $exam['grade'];
    elseif (!$hasQuiz && $assignAvg !== null) $overall = $assignAvg;

    $items = count($shown);
    $itemsDone = count(array_filter($shown, fn($c) => $c['ok']));
    $lessonPct = $total ? (int) round($done / $total * 100) : 0;
    $frac = function ($c) {
        if ($c['key'] === 'lessons') return $c['b'] ? $c['a'] / $c['b'] : 0;
        if ($c['key'] === 'exercises') return $c['a'] / $c['b'];
        if ($c['key'] === 'attendance') return min(1, $c['pct'] / max(1, $c['min']));
        return $c['ok'] ? 1 : 0;
    };
    $pct = $items ? (int) round(array_sum(array_map($frac, $shown)) / $items * 100) : 0;
    return ['course' => $course, 'total' => $total, 'done' => $done, 'lessonPct' => $lessonPct, 'pct' => $pct, 'quiz' => $quiz, 'hasQuiz' => $hasQuiz,
        'exam' => $exam, 'passed' => $exam['passed'], 'states' => $states, 'required' => $required, 'assignAvg' => $assignAvg, 'att' => $att,
        'checklist' => $shown, 'completed' => $completed, 'overall' => $overall, 'items' => $items, 'itemsDone' => $itemsDone];
}
function course_progress(int $userId, int $courseId): array
{
    $s = course_status($userId, $courseId);
    return ['total' => $s['total'], 'done' => $s['done'], 'pct' => $s['pct'], 'quiz' => $s['quiz'], 'hasQuiz' => $s['hasQuiz'], 'passed' => $s['passed'], 'completed' => $s['completed']];
}
function new_cert_code(): string
{
    $raw = strtoupper(substr(bin2hex(random_bytes(8)), 0, 12));
    return preg_replace('/(.{4})(.{4})(.{4})/', '$1-$2-$3', $raw);
}
/** Regista o certificado (pendente) quando o aluno cumpre tudo. A emissão do certificado em si é feita fora da plataforma. */
function maybe_issue_certificate(int $userId, int $courseId): ?array
{
    $s = course_status($userId, $courseId);
    if (!$s['completed']) return null;
    $have = DB::one('SELECT * FROM certificates WHERE user_id=? AND course_id=?', [$userId, $courseId]);
    if ($have) return $have;
    $code = new_cert_code();
    DB::insert('certificates', ['user_id' => $userId, 'course_id' => $courseId, 'code' => $code, 'issued_at' => now_utc(), 'final_grade' => $s['overall'], 'status' => 'pending', 'note' => '']);
    return DB::one('SELECT * FROM certificates WHERE code=?', [$code]);
}

// ---------- apagar com cascata (sem chaves estrangeiras na base, o PHP faz a limpeza) ----------
function delete_lesson_rows(array $ids): void
{
    foreach ($ids as $lid) {
        foreach (DB::all('SELECT stored_name FROM materials WHERE lesson_id=?', [$lid]) as $m) delete_upload($m['stored_name']);
        DB::exec('DELETE FROM materials WHERE lesson_id=?', [$lid]);
        DB::exec('DELETE FROM progress WHERE lesson_id=?', [$lid]);
        DB::exec('DELETE FROM lessons WHERE id=?', [$lid]);
    }
}
function delete_course_cascade(int $cid): void
{
    foreach (DB::all('SELECT stored_name FROM materials WHERE course_id=?', [$cid]) as $m) delete_upload($m['stored_name']);
    delete_lesson_rows(array_column(DB::all('SELECT id FROM lessons WHERE course_id=?', [$cid]), 'id'));
    DB::exec('DELETE FROM materials WHERE course_id=?', [$cid]);
    DB::exec('DELETE FROM modules WHERE course_id=?', [$cid]);
    foreach (DB::all('SELECT id FROM quizzes WHERE course_id=?', [$cid]) as $q) {
        DB::exec('DELETE FROM questions WHERE quiz_id=?', [$q['id']]);
        DB::exec('DELETE FROM attempts WHERE quiz_id=?', [$q['id']]);
    }
    DB::exec('DELETE FROM quizzes WHERE course_id=?', [$cid]);
    foreach (DB::all('SELECT id FROM topics WHERE course_id=?', [$cid]) as $tp) DB::exec('DELETE FROM posts WHERE topic_id=?', [$tp['id']]);
    DB::exec('DELETE FROM topics WHERE course_id=?', [$cid]);
    foreach (DB::all('SELECT id FROM assignments WHERE course_id=?', [$cid]) as $a) {
        foreach (DB::all('SELECT stored_name FROM submissions WHERE assignment_id=?', [$a['id']]) as $s) delete_upload($s['stored_name']);
        DB::exec('DELETE FROM submissions WHERE assignment_id=?', [$a['id']]);
    }
    DB::exec('DELETE FROM assignments WHERE course_id=?', [$cid]);
    foreach (DB::all('SELECT id FROM live_sessions WHERE course_id=?', [$cid]) as $ls) DB::exec('DELETE FROM attendance WHERE session_id=?', [$ls['id']]);
    DB::exec('DELETE FROM live_sessions WHERE course_id=?', [$cid]);
    DB::exec('DELETE FROM enrollments WHERE course_id=?', [$cid]);
    DB::exec('DELETE FROM certificates WHERE course_id=?', [$cid]);
    DB::exec('DELETE FROM activity WHERE course_id=?', [$cid]);
    DB::exec('UPDATE payments SET course_id=NULL WHERE course_id=?', [$cid]);
    DB::exec('DELETE FROM courses WHERE id=?', [$cid]);
}
function delete_user_cascade(int $uid): void
{
    $u = DB::one('SELECT photo FROM users WHERE id=?', [$uid]);
    if ($u) delete_upload($u['photo']);
    foreach (DB::all('SELECT stored_name FROM submissions WHERE user_id=?', [$uid]) as $s) delete_upload($s['stored_name']);
    foreach (['sessions', 'enrollments', 'payments', 'progress', 'attempts', 'topics', 'posts', 'certificates', 'activity', 'password_resets', 'attendance', 'submissions'] as $tb)
        DB::exec("DELETE FROM $tb WHERE user_id=?", [$uid]);
    DB::exec('DELETE FROM users WHERE id=?', [$uid]);
}
