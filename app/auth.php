<?php
// Autenticação: sessões por cookie (token sha256 na base), limites de tentativas e proteção CSRF.

const SESSION_DAYS = 7;

function hash_password(string $p): string { return password_hash($p, PASSWORD_BCRYPT, ['cost' => 10]); }
function check_password(string $p, string $h): bool { return password_verify($p, $h); }
function gen_password(int $len = 10): string
{
    $chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    $o = '';
    for ($i = 0; $i < $len; $i++) $o .= $chars[random_int(0, strlen($chars) - 1)];
    return $o;
}
function cookie_opts(int $ttl): array
{
    return ['expires' => $ttl ? time() + $ttl : 1, 'path' => '/', 'secure' => is_https(), 'httponly' => true, 'samesite' => 'Lax'];
}
function start_session(int $userId): void
{
    $token = bin2hex(random_bytes(32));
    DB::insert('sessions', ['token_hash' => hash('sha256', $token), 'user_id' => $userId, 'expires_at' => (time() + SESSION_DAYS * 86400) * 1000]);
    setcookie('sid', $token, cookie_opts(SESSION_DAYS * 86400));
    DB::exec('UPDATE users SET last_login=? WHERE id=?', [now_utc(), $userId]);
}
function end_session(): void
{
    if (!empty($_COOKIE['sid'])) DB::exec('DELETE FROM sessions WHERE token_hash=?', [hash('sha256', $_COOKIE['sid'])]);
    setcookie('sid', '', cookie_opts(0));
}
function end_all_sessions(int $userId): void { DB::exec('DELETE FROM sessions WHERE user_id=?', [$userId]); }

function load_user(): void
{
    $GLOBALS['USER'] = null;
    if (!empty($_COOKIE['sid']) && is_string($_COOKIE['sid'])) {
        $row = DB::one('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.active=1',
            [hash('sha256', $_COOKIE['sid']), now_ms()]);
        if ($row) $GLOBALS['USER'] = $row;
    }
    if (mt_rand(1, 50) === 1) DB::exec('DELETE FROM sessions WHERE expires_at<?', [now_ms()]);
}
function user(): ?array { return $GLOBALS['USER'] ?? null; }
function require_login(): array
{
    $u = user();
    if (!$u) redirect('/login');
    $path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
    if ($u['must_change'] && $_SERVER['REQUEST_METHOD'] === 'GET' && !preg_match('#^/(conta|sair|static)#', $path)) redirect('/conta?primeiro=1');
    return $u;
}
function require_admin(): array
{
    $u = user();
    if (!$u) redirect('/login');
    if ($u['role'] !== 'admin') { http_response_code(403); exit('Acesso negado.'); }
    return $u;
}
/** Em POST, o Origin (ou Referer) tem de ser o próprio site. */
function check_same_origin(): void
{
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') return;
    $src = $_SERVER['HTTP_ORIGIN'] ?? $_SERVER['HTTP_REFERER'] ?? '';
    $host = parse_url($src, PHP_URL_HOST);
    $port = parse_url($src, PHP_URL_PORT);
    $hostport = $host ? $host . ($port ? ':' . $port : '') : '';
    if (!$src || !$host || strcasecmp($hostport, $_SERVER['HTTP_HOST'] ?? '') !== 0) { http_response_code(403); exit('Requisição bloqueada.'); }
}

// ---------- limite de tentativas (guardado em ficheiros, sobrevive entre pedidos) ----------
function rate_file(string $key): string
{
    $dir = STORAGE . '/cache';
    if (!is_dir($dir)) mkdir($dir, 0775, true);
    return $dir . '/rl-' . hash('sha256', $key) . '.json';
}
function rate_count(string $key, int $window): int
{
    $f = rate_file($key);
    $list = is_file($f) ? (json_decode((string) file_get_contents($f), true) ?: []) : [];
    $now = time();
    return count(array_filter($list, fn($t) => $now - $t < $window));
}
function rate_hit(string $key, int $window): void
{
    $f = rate_file($key);
    $list = is_file($f) ? (json_decode((string) file_get_contents($f), true) ?: []) : [];
    $now = time();
    $list = array_values(array_filter($list, fn($t) => $now - $t < $window));
    $list[] = $now;
    file_put_contents($f, json_encode($list), LOCK_EX);
}
function rate_clear(string $key): void { $f = rate_file($key); if (is_file($f)) @unlink($f); }
