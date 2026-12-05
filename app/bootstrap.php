<?php
// Arranque: configuração, base de dados, cabeçalhos de segurança, idioma, sessão e router.
declare(strict_types=1);

define('APP_DIR', __DIR__);
if (!defined('PUBLIC_DIR')) define('PUBLIC_DIR', dirname(__DIR__) . '/public');

$CFG = [
    'base_url' => getenv('BASE_URL') ?: '',
    'timezone' => getenv('TIMEZONE') ?: 'America/Asuncion',
    'trust_proxy' => (bool) getenv('TRUST_PROXY'),
    'cookie_secure' => getenv('COOKIE_SECURE') === '1',
    'storage' => getenv('STORAGE_DIR') ?: dirname(__DIR__) . '/storage',
    'db' => ['driver' => 'sqlite', 'path' => (getenv('STORAGE_DIR') ?: dirname(__DIR__) . '/storage') . '/plataforma.db'],
    'mail' => ['enabled' => false],
    'notify_email' => getenv('NOTIFY_EMAIL') ?: '',
    'debug' => getenv('APP_DEBUG') === '1',
];
// config.local.php (fora do Git) sobrepõe tudo: dados da base MariaDB, e-mail, etc.
foreach ([dirname(__DIR__) . '/config.local.php', APP_DIR . '/config.local.php'] as $f) {
    if (is_file($f)) { $CFG = array_replace_recursive($CFG, require $f); break; }
}
define('STORAGE', rtrim($CFG['storage'], '/'));
define('UPLOADS', STORAGE . '/uploads');
date_default_timezone_set('UTC');
mb_internal_encoding('UTF-8');

foreach (['db', 'helpers', 'auth', 'files', 'data', 'mail'] as $m) require_once APP_DIR . "/$m.php";

ini_set('display_errors', $CFG['debug'] ? '1' : '0');
set_exception_handler(function (Throwable $e) {
    error_log('[academia] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
    if (!headers_sent()) http_response_code(500);
    while (ob_get_level()) ob_end_clean();
    echo $GLOBALS['CFG']['debug'] ? '<pre>' . h((string) $e) . '</pre>' : page(['title' => t('err.generic'), 'narrow' => true, 'body' => '<h1>' . h(t('err.generic')) . '</h1><p>' . h(t('err.500')) . '</p><p><a class="btn" href="/">' . h(t('err.home')) . '</a></p>']);
});

if (!is_dir(STORAGE)) @mkdir(STORAGE, 0775, true);
DB::connect($CFG['db']);
$flag = STORAGE . '/schema.v1';
if (!is_file($flag)) {
    install_schema();
    if (!get_setting('platform_name')) set_setting('platform_name', 'Academia Unicert Global');
    @file_put_contents($flag, date('c'));
}

// ---------- cabeçalhos de segurança ----------
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: SAMEORIGIN');
header('Referrer-Policy: strict-origin-when-cross-origin');
header("Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; media-src 'self' https:; frame-src https://www.youtube-nocookie.com https://player.vimeo.com; form-action 'self'; base-uri 'self'");
header_remove('X-Powered-By');

// ---------- router ----------
$ROUTES = [];
function route(string $method, string $pattern, callable $fn): void
{
    $re = '#^' . preg_replace('/\{(\w+)\}/', '(?P<$1>[^/]+)', $pattern) . '/?$#';
    $GLOBALS['ROUTES'][] = [$method, $re, $fn];
}
function dispatch(): void
{
    $method = $_SERVER['REQUEST_METHOD'];
    $path = rawurldecode(parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) ?: '/');
    foreach ($GLOBALS['ROUTES'] as [$m, $re, $fn]) {
        if (($m === $method || ($m === 'GET' && $method === 'HEAD')) && preg_match($re, $path, $mm)) {
            $args = array_filter($mm, 'is_string', ARRAY_FILTER_USE_KEY);
            $fn($args);
            return;
        }
    }
    http_error(404, t('err.page'));
}

load_user();
check_same_origin();

foreach (glob(APP_DIR . '/routes/*.php') as $f) require_once $f;
dispatch();
