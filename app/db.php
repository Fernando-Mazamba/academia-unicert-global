<?php
// Camada de base de dados (PDO). Funciona com MariaDB/MySQL (produção) e SQLite (testes locais).
// Todas as datas são gravadas pelo PHP em UTC ("Y-m-d H:i:s"), para o SQL ser igual nos dois motores.

final class DB
{
    public static PDO $pdo;
    public static string $driver = 'sqlite';

    public static function connect(array $cfg): void
    {
        if (($cfg['driver'] ?? 'sqlite') === 'mysql') {
            self::$driver = 'mysql';
            $dsn = 'mysql:host=' . $cfg['host'] . ';dbname=' . $cfg['name'] . ';charset=utf8mb4' . (!empty($cfg['port']) ? ';port=' . $cfg['port'] : '');
            self::$pdo = new PDO($dsn, $cfg['user'], $cfg['pass'], [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES => false,
            ]);
            self::$pdo->exec("SET SESSION sql_mode='NO_ENGINE_SUBSTITUTION'");
            self::$pdo->exec("SET time_zone='+00:00'");
        } else {
            self::$driver = 'sqlite';
            $dir = dirname($cfg['path']);
            if (!is_dir($dir)) mkdir($dir, 0775, true);
            self::$pdo = new PDO('sqlite:' . $cfg['path'], null, null, [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            ]);
            self::$pdo->exec('PRAGMA journal_mode=WAL');
            self::$pdo->exec('PRAGMA busy_timeout=5000');
        }
    }

    public static function run(string $sql, array $p = []): PDOStatement
    {
        $st = self::$pdo->prepare($sql);
        $st->execute(array_values($p));
        return $st;
    }
    public static function all(string $sql, array $p = []): array { return self::run($sql, $p)->fetchAll(); }
    public static function one(string $sql, array $p = []): ?array { $r = self::run($sql, $p)->fetch(); return $r === false ? null : $r; }
    public static function val(string $sql, array $p = []) { $r = self::run($sql, $p)->fetch(PDO::FETCH_NUM); return $r === false ? null : $r[0]; }
    public static function exec(string $sql, array $p = []): int { return self::run($sql, $p)->rowCount(); }

    /** INSERT a partir de um array coluna=>valor; devolve o novo id. */
    public static function insert(string $table, array $row, bool $ignore = false): int
    {
        $cols = array_keys($row);
        $verb = $ignore ? (self::$driver === 'mysql' ? 'INSERT IGNORE' : 'INSERT OR IGNORE') : 'INSERT';
        $sql = "$verb INTO $table (" . implode(',', array_map(fn($c) => "`$c`", $cols)) . ') VALUES (' . implode(',', array_fill(0, count($cols), '?')) . ')';
        self::run($sql, array_values($row));
        return (int) self::$pdo->lastInsertId();
    }

    /** UPDATE tabela SET ... WHERE id=? */
    public static function update(string $table, array $row, string $where, array $wp): int
    {
        $set = implode(',', array_map(fn($c) => "`$c`=?", array_keys($row)));
        return self::exec("UPDATE $table SET $set WHERE $where", array_merge(array_values($row), $wp));
    }

    /** Insere ou, se a chave já existir, atualiza (chave primária/única nas colunas $keys). */
    public static function upsert(string $table, array $row, array $keys): void
    {
        $cols = array_keys($row);
        $ph = implode(',', array_fill(0, count($cols), '?'));
        $names = implode(',', array_map(fn($c) => "`$c`", $cols));
        $upd = array_values(array_diff($cols, $keys));
        if (self::$driver === 'mysql') {
            $set = implode(',', array_map(fn($c) => "`$c`=VALUES(`$c`)", $upd));
            self::run("INSERT INTO $table ($names) VALUES ($ph) ON DUPLICATE KEY UPDATE $set", array_values($row));
        } else {
            $set = implode(',', array_map(fn($c) => "`$c`=excluded.`$c`", $upd));
            $k = implode(',', array_map(fn($c) => "`$c`", $keys));
            self::run("INSERT INTO $table ($names) VALUES ($ph) ON CONFLICT($k) DO UPDATE SET $set", array_values($row));
        }
    }

    public static function begin(): void { self::$pdo->beginTransaction(); }
    public static function commit(): void { if (self::$pdo->inTransaction()) self::$pdo->commit(); }
    public static function rollback(): void { if (self::$pdo->inTransaction()) self::$pdo->rollBack(); }
}

function now_utc(): string { return gmdate('Y-m-d H:i:s'); }

function get_setting(string $key, string $def = ''): string
{
    if (!isset($GLOBALS['__settings'])) {
        $GLOBALS['__settings'] = [];
        try { foreach (DB::all('SELECT `k`,`v` FROM settings') as $r) $GLOBALS['__settings'][$r['k']] = $r['v']; } catch (Throwable $e) {}
    }
    return array_key_exists($key, $GLOBALS['__settings']) ? $GLOBALS['__settings'][$key] : $def;
}
function set_setting(string $key, string $value): void
{
    DB::upsert('settings', ['k' => $key, 'v' => $value], ['k']);
    unset($GLOBALS['__settings']);
}

/** Cria as tabelas (se não existirem). */
function install_schema(): void
{
    $my = DB::$driver === 'mysql';
    $pk = $my ? 'INT AUTO_INCREMENT PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
    $id = $my ? 'INT' : 'INTEGER';
    $big = $my ? 'BIGINT' : 'INTEGER';
    $s64 = $my ? 'VARCHAR(64)' : 'TEXT';
    $s190 = $my ? 'VARCHAR(190)' : 'TEXT';
    $s100 = $my ? 'VARCHAR(100)' : 'TEXT';
    $s40 = $my ? 'VARCHAR(40)' : 'TEXT';
    $s20 = $my ? 'VARCHAR(20)' : 'TEXT';
    $eng = $my ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '';
    $long = $my ? 'MEDIUMTEXT' : 'TEXT';

    $tables = [
        "CREATE TABLE IF NOT EXISTS users (
            id $pk, name $s190 NOT NULL, email $s190 NOT NULL UNIQUE, password_hash $s100 NOT NULL,
            role $s20 NOT NULL DEFAULT 'student', active $id NOT NULL DEFAULT 1, must_change $id NOT NULL DEFAULT 0,
            created_at $s20 NOT NULL, last_login $s20 NULL, photo $s190 NULL, phone $s40 NULL)$eng",
        "CREATE TABLE IF NOT EXISTS sessions (token_hash $s64 PRIMARY KEY, user_id $id NOT NULL, expires_at $big NOT NULL)$eng",
        "CREATE TABLE IF NOT EXISTS settings (`k` $s100 PRIMARY KEY, `v` $long NOT NULL)$eng",
        "CREATE TABLE IF NOT EXISTS courses (
            id $pk, title $s190 NOT NULL, category $s100 NOT NULL DEFAULT '', level $s100 NOT NULL DEFAULT '',
            instructor $s190 NOT NULL DEFAULT '', description TEXT NOT NULL, learn TEXT NOT NULL,
            price_text $s100 NOT NULL DEFAULT '', workload $s100 NOT NULL DEFAULT '',
            color1 $s20 NOT NULL DEFAULT '#0B3C5D', color2 $s20 NOT NULL DEFAULT '#1F6FA1',
            published $id NOT NULL DEFAULT 0, created_at $s20 NOT NULL,
            modality $s20 NOT NULL DEFAULT 'async', lang $s20 NOT NULL DEFAULT 'pt',
            weight_exam $id NOT NULL DEFAULT 70, min_attendance $id NOT NULL DEFAULT 0,
            sequential $id NOT NULL DEFAULT 0, cover_label $s100 NOT NULL DEFAULT '')$eng",
        "CREATE TABLE IF NOT EXISTS modules (
            id $pk, course_id $id NOT NULL, position $id NOT NULL DEFAULT 0, title $s190 NOT NULL, description TEXT NOT NULL)$eng",
        "CREATE TABLE IF NOT EXISTS lessons (
            id $pk, course_id $id NOT NULL, module_id $id NULL, position $id NOT NULL DEFAULT 0,
            title $s190 NOT NULL, duration $s40 NOT NULL DEFAULT '', video_url TEXT NOT NULL, body $long NOT NULL)$eng",
        "CREATE TABLE IF NOT EXISTS materials (
            id $pk, course_id $id NOT NULL, lesson_id $id NULL, title $s190 NOT NULL, stored_name $s190 NOT NULL,
            original_name $s190 NOT NULL, size $big NOT NULL DEFAULT 0, created_at $s20 NOT NULL, kind $s20 NOT NULL DEFAULT 'pdf')$eng",
        "CREATE TABLE IF NOT EXISTS enrollments (user_id $id NOT NULL, course_id $id NOT NULL, created_at $s20 NOT NULL, PRIMARY KEY (user_id, course_id))$eng",
        "CREATE TABLE IF NOT EXISTS payments (
            id $pk, user_id $id NOT NULL, course_id $id NULL, amount DOUBLE NOT NULL, currency $s20 NOT NULL,
            method $s100 NOT NULL DEFAULT '', note TEXT NOT NULL, created_at $s20 NOT NULL)$eng",
        "CREATE TABLE IF NOT EXISTS progress (user_id $id NOT NULL, lesson_id $id NOT NULL, completed_at $s20 NOT NULL, PRIMARY KEY (user_id, lesson_id))$eng",
        "CREATE TABLE IF NOT EXISTS quizzes (
            id $pk, course_id $id NOT NULL UNIQUE, title $s190 NOT NULL DEFAULT 'Avaliação final', pass_score $id NOT NULL DEFAULT 70,
            max_attempts $id NOT NULL DEFAULT 0, grading_method $s20 NOT NULL DEFAULT 'highest',
            wait_hours $id NOT NULL DEFAULT 0, time_limit $id NOT NULL DEFAULT 0, shuffle $id NOT NULL DEFAULT 1)$eng",
        "CREATE TABLE IF NOT EXISTS questions (
            id $pk, quiz_id $id NOT NULL, position $id NOT NULL DEFAULT 0, text TEXT NOT NULL, options TEXT NOT NULL, correct $id NOT NULL)$eng",
        "CREATE TABLE IF NOT EXISTS attempts (
            id $pk, user_id $id NOT NULL, quiz_id $id NOT NULL, score $id NOT NULL, passed $id NOT NULL,
            answers TEXT NOT NULL, created_at $s20 NOT NULL, status $s20 NOT NULL DEFAULT 'finished',
            layout TEXT NOT NULL, finished_at $s20 NULL)$eng",
        "CREATE TABLE IF NOT EXISTS topics (id $pk, course_id $id NOT NULL, user_id $id NOT NULL, title $s190 NOT NULL, created_at $s20 NOT NULL)$eng",
        "CREATE TABLE IF NOT EXISTS posts (id $pk, topic_id $id NOT NULL, user_id $id NOT NULL, body TEXT NOT NULL, created_at $s20 NOT NULL)$eng",
        "CREATE TABLE IF NOT EXISTS certificates (
            id $pk, user_id $id NOT NULL, course_id $id NOT NULL, code $s40 NOT NULL UNIQUE, issued_at $s20 NOT NULL,
            final_grade $id NULL, status $s20 NOT NULL DEFAULT 'pending', issued_on $s20 NULL,
            note TEXT NOT NULL, hours $s100 NOT NULL DEFAULT '', UNIQUE (user_id, course_id))$eng",
        "CREATE TABLE IF NOT EXISTS activity (
            user_id $id NOT NULL, day $s20 NOT NULL, course_id $id NOT NULL DEFAULT 0, seconds $id NOT NULL DEFAULT 0,
            visits $id NOT NULL DEFAULT 1, first_at $big NOT NULL, last_at $big NOT NULL, PRIMARY KEY (user_id, day, course_id))$eng",
        "CREATE TABLE IF NOT EXISTS password_resets (token_hash $s64 PRIMARY KEY, user_id $id NOT NULL, expires_at $big NOT NULL)$eng",
        "CREATE TABLE IF NOT EXISTS live_sessions (
            id $pk, course_id $id NOT NULL, title $s190 NOT NULL, starts_at $s20 NOT NULL, duration_min $id NOT NULL DEFAULT 60,
            url TEXT NOT NULL, notes TEXT NOT NULL, recording_url TEXT NOT NULL)$eng",
        "CREATE TABLE IF NOT EXISTS attendance (session_id $id NOT NULL, user_id $id NOT NULL, PRIMARY KEY (session_id, user_id))$eng",
        "CREATE TABLE IF NOT EXISTS assignments (
            id $pk, course_id $id NOT NULL, position $id NOT NULL DEFAULT 0, title $s190 NOT NULL, instructions TEXT NOT NULL,
            due_at $s20 NOT NULL DEFAULT '', required $id NOT NULL DEFAULT 1, pass_score $id NOT NULL DEFAULT 60)$eng",
        "CREATE TABLE IF NOT EXISTS submissions (
            id $pk, assignment_id $id NOT NULL, user_id $id NOT NULL, attempt_no $id NOT NULL DEFAULT 1, body TEXT NOT NULL,
            stored_name $s190 NOT NULL DEFAULT '', original_name $s190 NOT NULL DEFAULT '', size $big NOT NULL DEFAULT 0,
            status $s20 NOT NULL DEFAULT 'submitted', score $id NULL, feedback TEXT NOT NULL, late $id NOT NULL DEFAULT 0,
            submitted_at $s20 NOT NULL, graded_at $s20 NULL)$eng",
        "CREATE TABLE IF NOT EXISTS enrollment_requests (
            id $pk, name $s190 NOT NULL, email $s190 NOT NULL, phone $s40 NOT NULL DEFAULT '', country $s100 NOT NULL DEFAULT '',
            profession $s190 NOT NULL DEFAULT '', courses TEXT NOT NULL, message TEXT NOT NULL, lang $s20 NOT NULL DEFAULT 'pt',
            status $s20 NOT NULL DEFAULT 'new', admin_note TEXT NOT NULL, user_id $id NULL, created_at $s20 NOT NULL, handled_at $s20 NULL)$eng",
    ];
    foreach ($tables as $sql) DB::exec($sql);

    $idx = [
        'CREATE INDEX idx_lessons_course ON lessons(course_id, position)',
        'CREATE INDEX idx_modules_course ON modules(course_id, position)',
        'CREATE INDEX idx_topics_course ON topics(course_id)',
        'CREATE INDEX idx_posts_topic ON posts(topic_id)',
        'CREATE INDEX idx_activity_day ON activity(day)',
        'CREATE INDEX idx_sub_assign ON submissions(assignment_id, user_id)',
        'CREATE INDEX idx_attempts_user ON attempts(user_id, quiz_id)',
    ];
    foreach ($idx as $sql) {
        try { DB::exec($my ? $sql : str_replace('CREATE INDEX', 'CREATE INDEX IF NOT EXISTS', $sql)); } catch (Throwable $e) { /* já existe */ }
    }
}
