<?php
// Funções de apoio: escape, idioma, datas, texto, componentes visuais e layout das páginas.

function h($s): string { return htmlspecialchars((string) ($s ?? ''), ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'); }
function clip($v, int $n): string
{
    $s = preg_replace('/[\x00-\x08\x0b\x0c\x0e-\x1f]/', '', (string) ($v ?? ''));
    return mb_substr(trim($s), 0, $n);
}
function num($v): ?int { return (is_string($v) || is_int($v)) && preg_match('/^[1-9][0-9]{0,15}$/', (string) $v) ? (int) $v : null; }
function color_ok($c, string $d): string { return preg_match('/^#[0-9a-f]{6}$/i', (string) $c) ? $c : $d; }
function email_ok(string $e): bool { return (bool) preg_match('/^[^\s@]+@[^\s@]+\.[^\s@]+$/', $e); }

// ---------- pedido ----------
function post(string $k, $def = '') { return $_POST[$k] ?? $def; }
function qs(string $k, $def = '') { return $_GET[$k] ?? $def; }
function client_ip(): string
{
    if (!empty($GLOBALS['CFG']['trust_proxy']) && !empty($_SERVER['HTTP_X_FORWARDED_FOR'])) return trim(explode(',', $_SERVER['HTTP_X_FORWARDED_FOR'])[0]);
    return $_SERVER['REMOTE_ADDR'] ?? '0.0.0.0';
}
function is_https(): bool
{
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https') || !empty($GLOBALS['CFG']['cookie_secure']);
}
function base_url(): string
{
    if (!empty($GLOBALS['CFG']['base_url'])) return rtrim($GLOBALS['CFG']['base_url'], '/');
    return (is_https() ? 'https' : 'http') . '://' . ($_SERVER['HTTP_HOST'] ?? 'localhost');
}
function redirect(string $to, ?string $ok = null, ?string $err = null): never
{
    if ($ok !== null || $err !== null) {
        $to .= (str_contains($to, '?') ? '&' : '?') . ($ok !== null ? 'ok=' . rawurlencode($ok) : 'err=' . rawurlencode($err));
    }
    header('Location: ' . $to, true, 302);
    exit;
}
function http_error(int $code, string $msg = ''): never
{
    http_response_code($code);
    $t = fn($k, $v = null) => t($k, $v);
    echo page(['title' => $t('err.generic'), 'narrow' => true, 'body' =>
        '<h1>' . h($code === 404 ? $t('err.404') : $t('err.generic')) . '</h1><p>' . h($msg) . '</p><p><a class="btn" href="/">' . h($t('err.home')) . '</a></p>']);
    exit;
}
function safe_back(string $v, string $def = '/'): string { return preg_match('#^/(?![/\\\\])#', $v) ? $v : $def; }

// ---------- idioma ----------
function lang(): string
{
    static $l = null;
    if ($l) return $l;
    if (isset($_COOKIE['lang']) && in_array($_COOKIE['lang'], ['pt', 'es', 'en'], true)) return $l = $_COOKIE['lang'];
    foreach (explode(',', strtolower($_SERVER['HTTP_ACCEPT_LANGUAGE'] ?? '')) as $part) {
        $c = substr(trim($part), 0, 2);
        if (in_array($c, ['pt', 'es', 'en'], true)) return $l = $c;
    }
    return $l = 'pt';
}
function i18n_dict(): array
{
    static $D = null;
    if ($D === null) $D = json_decode(file_get_contents(__DIR__ . '/i18n.json'), true) ?: [];
    return $D;
}
function t(string $key, ?array $vars = null): string
{
    $D = i18n_dict();
    $i = ['pt' => 0, 'es' => 1, 'en' => 2][lang()];
    $e = $D[$key] ?? null;
    $s = $e ? ($e[$i] ?? $e[0]) : $key;
    if ($vars) $s = preg_replace_callback('/\{(\w+)\}/', fn($m) => array_key_exists($m[1], $vars) ? (string) $vars[$m[1]] : $m[0], $s);
    return $s;
}

// ---------- datas (gravadas em UTC; mostradas no fuso configurado) ----------
function tz(): DateTimeZone { return new DateTimeZone($GLOBALS['CFG']['timezone'] ?? 'America/Asuncion'); }
function to_dt(?string $s): ?DateTime
{
    if (!$s) return null;
    try { return (new DateTime(str_contains($s, 'T') ? $s : str_replace(' ', 'T', $s) . 'Z', new DateTimeZone('UTC')))->setTimezone(tz()); }
    catch (Throwable $e) { return null; }
}
function fmt_date(?string $s): string { $d = to_dt($s); return $d ? $d->format('d/m/Y') : ''; }
function fmt_datetime(?string $s): string { $d = to_dt($s); return $d ? $d->format('d/m/Y H:i') : ''; }
function fmt_date_long(?string $s): string
{
    $d = to_dt($s);
    if (!$d) return '';
    $m = [
        'pt' => ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'],
        'es' => ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'],
        'en' => ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
    ][lang()][(int) $d->format('n') - 1];
    $day = $d->format('j'); $y = $d->format('Y');
    return lang() === 'en' ? "$m $day, $y" : (lang() === 'es' ? "$day de $m de $y" : "$day de $m de $y");
}
function utc_ms(string $s): int { $d = new DateTime(str_replace(' ', 'T', $s) . 'Z', new DateTimeZone('UTC')); return $d->getTimestamp() * 1000; }
function now_ms(): int { return (int) round(microtime(true) * 1000); }

// ---------- texto ----------
function rich_text(string $text): string
{
    $lines = explode("\n", str_replace("\r", '', $text));
    $out = ''; $list = null; $para = [];
    $flushP = function () use (&$out, &$para) { if ($para) { $out .= '<p>' . h(implode(' ', $para)) . '</p>'; $para = []; } };
    $flushL = function () use (&$out, &$list) { if ($list) { $out .= '<ul>' . implode('', array_map(fn($i) => '<li>' . h($i) . '</li>', $list)) . '</ul>'; $list = null; } };
    foreach ($lines as $ln) {
        if (preg_match('/^##\s+(.*)$/', $ln, $m)) { $flushP(); $flushL(); $out .= '<h3>' . h($m[1]) . '</h3>'; }
        elseif (preg_match('/^[-*]\s+(.*)$/', $ln, $m)) { $flushP(); $list[] = $m[1]; }
        elseif (trim($ln) === '') { $flushP(); $flushL(); }
        else { $flushL(); $para[] = trim($ln); }
    }
    $flushP(); $flushL();
    return $out;
}
function embed_for(string $url): ?array
{
    if ($url === '') return null;
    $u = parse_url($url);
    if (!$u || !in_array($u['scheme'] ?? '', ['http', 'https'], true) || empty($u['host'])) return null;
    $host = preg_replace('/^www\./', '', strtolower($u['host']));
    $path = $u['path'] ?? '';
    parse_str($u['query'] ?? '', $q);
    $m = null;
    if ($host === 'youtu.be') $m = ltrim($path, '/');
    elseif (str_ends_with($host, 'youtube.com')) {
        $m = $q['v'] ?? null;
        if (!$m && preg_match('#/(embed|shorts|live)/([\w-]{6,})#', $path, $x)) $m = $x[2];
    }
    if ($m && preg_match('/^[\w-]{6,}$/', $m)) return ['kind' => 'iframe', 'src' => 'https://www.youtube-nocookie.com/embed/' . $m];
    if ($host === 'vimeo.com' || $host === 'player.vimeo.com') {
        if (preg_match('/(\d{6,})/', $path, $x)) return ['kind' => 'iframe', 'src' => 'https://player.vimeo.com/video/' . $x[1] . (!empty($q['h']) ? '?h=' . rawurlencode($q['h']) : '')];
    }
    if (preg_match('/\.(mp4|webm|ogg)$/i', $path)) return ['kind' => 'video', 'src' => $url];
    return ['kind' => 'link', 'src' => $url];
}

// ---------- componentes ----------
function bar(int $pct): string
{
    return '<span class="bar" role="progressbar" aria-valuenow="' . $pct . '" aria-valuemin="0" aria-valuemax="100"><span style="width:' . $pct . '%"></span></span>';
}
function seal_url(?string $label): ?string
{
    static $MAP = [
        'iso 9001' => 'iso-9001', 'iso 14001' => 'iso-14001', 'iso 45001' => 'iso-45001', 'iso 22000' => 'iso-22000', 'iso 27001' => 'iso-27001',
        'iso 50001' => 'iso-50001', 'iso 37001' => 'iso-37001', 'iso 18788' => 'iso-18788', 'iso 20000-1' => 'iso-20000-1', 'iso/iec 15408' => 'iso-iec-15408-1',
        'iso 29993' => 'iso-29993', 'iso 21001' => 'iso-21001', 'iso 41001' => 'iso-41001', 'iso 26000' => 'iso-26000', 'iso 13485' => 'iso-13485',
        'iso 55001' => 'iso-55001', 'bs en 13549' => 'bs-en-13549', 'haccp' => 'haccp', 'iso/iec 18045' => 'iso-iec-18045',
        'iso/iec 15408-1' => 'iso-iec-15408-1', 'iso/iec 15408-2' => 'iso-iec-15408-2', 'iso/iec 15408-3' => 'iso-iec-15408-3',
    ];
    $slug = $MAP[strtolower(trim((string) $label))] ?? null;
    return $slug && is_file(PUBLIC_DIR . '/static/seals/' . $slug . '.webp') ? "/static/seals/$slug.webp" : null;
}
function art_url(?string $category): string
{
    $c = mb_strtolower((string) $category);
    $f = str_contains($c, 'audit') ? 'auditoria' : (str_contains($c, 'saúde') || str_contains($c, 'saude') ? 'saude' : (str_contains($c, 'alimento') ? 'alimentos' : 'normas'));
    return "/static/covers/$f.svg";
}
function cover(array $c, string $cls = ''): string
{
    $seal = seal_url($c['cover_label'] ?? '');
    $art = !$seal ? art_url($c['category'] ?? '') : null;
    return '<span class="cover ' . h($cls) . ' ' . ($seal || $art ? 'has-seal' : '') . ' ' . ($art ? 'has-art' : '') . '" style="background:' . h($c['color1']) . '">'
        . '<span class="circle" style="background:' . h($c['color2']) . '"></span>'
        . '<img class="seal" src="' . h($seal ?: $art) . '" alt="" loading="lazy" width="160" height="160">'
        . '<span class="cat">' . h($c['category']) . '</span>'
        . (!empty($c['cover_label']) ? '<span class="lbl">' . h($c['cover_label']) . '</span>' : '') . '</span>';
}
function initials(string $name): string
{
    $w = preg_split('/\s+/', trim($name), -1, PREG_SPLIT_NO_EMPTY) ?: ['?'];
    $a = mb_substr($w[0], 0, 1); $b = count($w) > 1 ? mb_substr($w[count($w) - 1], 0, 1) : '';
    return mb_strtoupper($a . $b);
}
function avatar(?array $u, string $size = 'md'): string
{
    if (!$u) return '';
    if (!empty($u['photo'])) {
        $v = substr(preg_replace('/^foto-\d+-/', '', (string) $u['photo']), 0, 8);
        return '<img class="av av-' . h($size) . '" src="/foto/' . (int) $u['id'] . '?v=' . h($v) . '" alt="" loading="lazy" width="40" height="40">';
    }
    static $PAL = [['#0B2E5C', '#fff'], ['#0B7A6E', '#fff'], ['#7A3E9D', '#fff'], ['#B4532A', '#fff'], ['#1F6FB2', '#fff'], ['#5B6B1F', '#fff'], ['#9B2C4D', '#fff']];
    $hh = 0;
    foreach (mb_str_split((string) $u['name']) as $ch) $hh = ($hh * 31 + mb_ord($ch)) & 0xFFFFFFFF;
    [$bg, $fg] = $PAL[$hh % count($PAL)];
    return '<span class="av av-' . h($size) . '" style="background:' . $bg . ';color:' . $fg . '" aria-hidden="true">' . h(initials((string) $u['name'])) . '</span>';
}
function icon(string $k): string
{
    static $I = [
        'painel' => '<path d="M3 12l9-8 9 8"/><path d="M5 10v10h14V10"/>',
        'matriculas' => '<path d="M4 4h16v16H4z"/><path d="M8 9h8M8 13h8M8 17h5"/>',
        'alunos' => '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M16 4.7a3.5 3.5 0 010 6.6M18.5 14.8c1.7.7 2.7 2.4 3 5.2"/>',
        'cursos' => '<path d="M3 5.5C5.5 4 9 4 12 6c3-2 6.5-2 9-.5V19c-2.500-1.500-6-1.500-9 .5-3-2-6.500-2-9-.5z"/><path d="M12 6v13.500"/>',
        'entregas' => '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 20h16"/>',
        'pagamentos' => '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18M7 15h3"/>',
        'certificados' => '<circle cx="12" cy="9" r="5"/><path d="M9 13.500L7.500 21 12 18.500 16.500 21 15 13.500"/>',
        'presenca' => '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
        'resultados' => '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
        'config' => '<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 00-.1-1.300l2-1.500-2-3.400-2.300.9a7 7 0 00-2.200-1.300L14 3h-4l-.4 2.400a7 7 0 00-2.200 1.300l-2.300-.9-2 3.400 2 1.500a7 7 0 000 2.600l-2 1.500 2 3.400 2.300-.9a7 7 0 002.200 1.300L10 21h4l.4-2.400a7 7 0 002.200-1.300l2.300.9 2-3.400-2-1.500c.1-.4.100-.9.100-1.300z"/>',
        'aluno' => '<circle cx="12" cy="8" r="4"/><path d="M4 21c.8-4.300 4-6.500 8-6.500s7.200 2.200 8 6.500"/>',
    ];
    return '<svg viewBox="0 0 24 24" aria-hidden="true">' . ($I[$k] ?? $I['cursos']) . '</svg>';
}

// ---------- tutor ----------
function tutor(string $k): string
{
    static $D = ['tutor_name' => 'Unicert Global', 'tutor_whatsapp' => '595987560731', 'tutor_phone' => '+595 987 560 731', 'tutor_email' => 'info@unicertglobal.org'];
    return get_setting($k, $D[$k] ?? '');
}

// ---------- layout ----------
function page(array $o): string
{
    $u = $GLOBALS['USER'] ?? null;
    $title = $o['title'] ?? ''; $body = $o['body'] ?? ''; $active = $o['active'] ?? '';
    $narrow = !empty($o['narrow']); $auth = !empty($o['auth']); $wide = !empty($o['wide']);
    $name = get_setting('platform_name', 'Academia Unicert Global');
    $lang = lang();
    $isAdmin = $u && $u['role'] === 'admin';

    $flash = '';
    if (!empty($_GET['ok'])) $flash .= '<div class="notice ok" role="status">' . h($_GET['ok']) . '</div>';
    if (!empty($_GET['err'])) $flash .= '<div class="notice err" role="alert">' . h($_GET['err']) . '</div>';

    $back = rawurlencode($_SERVER['REQUEST_URI'] ?? '/');
    $langs = '<div class="langs" role="group" aria-label="Language">';
    foreach (['pt', 'es', 'en'] as $c) {
        $langs .= '<a href="/idioma/' . $c . '?volta=' . $back . '" class="' . ($lang === $c ? 'on' : '') . '" lang="' . $c . '" hreflang="' . $c . '"' . ($lang === $c ? ' aria-current="true"' : '') . '>' . strtoupper($c) . '</a>';
    }
    $langs .= '</div>';
    $themeBtn = '<button class="theme-btn" type="button" data-theme-toggle aria-label="Tema claro/escuro" title="Tema claro/escuro"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="moon" d="M20 14.5A8 8 0 019.500 4 8 8 0 1020 14.500z"/><g class="sun"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.500 1.500M17.500 17.500L19 19M19 5l-1.500 1.500M6.500 17.500L5 19"/></g></svg></button>';
    $mark = '<span class="mark" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11.500V16c0 1.500 2.700 3 6 3s6-1.500 6-3v-4.500"/></svg></span>';

    $head = '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#0B2E5C">'
        . '<link rel="icon" type="image/svg+xml" href="/static/favicon.svg"><meta name="robots" content="noindex">'
        . '<title>' . h($title) . ' · ' . h($name) . '</title>'
        . '<link rel="preconnect" href="https://fonts.googleapis.com">'
        . '<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,700&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">'
        . '<link rel="stylesheet" href="/static/style.css"><script src="/static/theme.js"></script>';

    $tutorBox = '';
    if ($u && $u['role'] === 'student') {
        $tn = tutor('tutor_name'); $tw = preg_replace('/\D/', '', tutor('tutor_whatsapp')); $te = tutor('tutor_email'); $tp = tutor('tutor_phone');
        if ($tn || $tw || $te || $tp) {
            $msg = rawurlencode(t('tutor.msg', ['name' => $u['name']]));
            $tutorBox = '<details class="tutor"><summary><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a8 8 0 01-11.700 7L4 20l1.200-4.600A8 8 0 1121 12z"/></svg><span>' . h(t('tutor.btn')) . '</span></summary>'
                . '<div class="tutor-pop"><strong>' . h(t('tutor.title')) . '</strong>'
                . ($tn ? '<p class="tutor-name">' . h($tn) . '</p>' : '')
                . ($tp || $tw ? '<p class="tutor-num">' . h($tp ?: '+' . $tw) . '</p>' : '')
                . ($tw ? '<a class="btn primary" href="https://wa.me/' . h($tw) . '?text=' . $msg . '" target="_blank" rel="noopener">' . h(t('tutor.wa')) . '</a>' : '')
                . ($tp || $tw ? '<a class="btn" href="tel:+' . h(preg_replace('/\D/', '', $tp ?: $tw)) . '">' . h(t('tutor.call')) . '</a>' : '')
                . ($te ? '<a class="btn" href="mailto:' . h($te) . '">' . h(t('tutor.mail')) . '</a>' : '')
                . '</div></details>';
        }
    }
    $tail = $tutorBox . '<script src="/static/app.js" defer></script>';
    $support = get_setting('support_contact', '');
    $foot = '<footer class="foot"><span>' . h($name) . '</span>' . ($support ? ' · ' . h(t('foot.support')) . ': ' . h($support) : '') . '</footer>';
    $skip = '<a class="skip" href="#main">' . h(t('nav.skip')) . '</a>';

    if ($auth) {
        $seals = '';
        foreach (['iso-9001', 'iso-14001', 'iso-45001', 'iso-27001', 'iso-22000', 'iso-50001'] as $x)
            $seals .= '<img src="/static/seals/' . $x . '.webp" alt="' . h(strtoupper(str_replace('-', ' ', $x))) . '" width="60" height="60" loading="lazy">';
        return '<!doctype html><html lang="' . $lang . '"><head>' . $head . '</head><body class="auth">' . $skip
            . '<aside class="auth-hero"><a class="brand" href="/login">' . $mark . '<span>' . h($name) . '</span></a><div>'
            . '<h2>' . h(t('brand.hero')) . '</h2><p>' . h(t('brand.tagline')) . '</p><div class="seal-row">' . $seals . '</div>'
            . '<ul class="feats"><li><i>●</i>' . h(t('brand.f1')) . '</li><li><i>●</i>' . h(t('brand.f2')) . '</li><li><i>●</i>' . h(t('brand.f3')) . '</li></ul></div>'
            . '<small style="color:#9DB4D0;position:relative;z-index:1">© ' . date('Y') . ' ' . h($name) . '</small></aside>'
            . '<div class="auth-main"><div style="display:flex;align-items:center;gap:8px;justify-content:flex-end">' . $langs . $themeBtn . '</div>'
            . '<main id="main" class="auth-card ' . ($wide ? 'wide' : '') . '">' . $flash . $body . '</main></div>' . $tail . '</body></html>';
    }

    if ($isAdmin) {
        $links = [['/admin', 'Painel', 'painel'], ['/admin/matriculas', 'Matrículas', 'matriculas'], ['/admin/alunos', 'Alunos', 'alunos'], ['/admin/cursos', 'Cursos', 'cursos'], ['/admin/entregas', 'Entregas', 'entregas'], ['/admin/pagamentos', 'Pagamentos', 'pagamentos'], ['/admin/presenca', 'Presença', 'presenca'], ['/admin/resultados', 'Resultados', 'resultados'], ['/admin/certificados', 'Certificados', 'certificados'], ['/admin/configuracoes', 'Configurações', 'config']];
        $nav = '';
        foreach ($links as [$href, $label, $key])
            $nav .= '<a class="item ' . ($active === $key ? 'on' : '') . '" href="' . $href . '"' . ($active === $key ? ' aria-current="page"' : '') . '>' . icon($key) . '<span>' . h($label) . '</span></a>';
        return '<!doctype html><html lang="' . $lang . '"><head>' . $head . '</head><body class="has-side">' . $skip
            . '<aside class="side-nav" id="side" aria-label="Admin"><a class="brand" href="/admin">' . $mark . '<span>' . h($name) . '</span></a><span class="tag">Gestão</span>' . $nav
            . '<span class="tag">Atalhos</span><a class="item ' . ($active === 'aluno' ? 'on' : '') . '" href="/aluno">' . icon('aluno') . '<span>Ver como aluno</span></a>'
            . '<a class="who" href="/conta">' . avatar($u, 'md') . '<span><strong>' . h($u['name']) . '</strong>' . h($u['email']) . '</span></a></aside>'
            . '<div class="scrim" data-menu-toggle></div><header class="top"><button class="menu-btn" type="button" data-menu-toggle aria-label="Menu" aria-controls="side"><svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>'
            . '<a class="brand" href="/admin">' . $mark . '<span>' . h($name) . '</span></a>' . $langs . $themeBtn
            . '<nav aria-label="Conta"><a href="/conta" class="me ' . ($active === 'conta' ? 'on' : '') . '">' . avatar($u, 'sm') . '<span>' . h(explode(' ', $u['name'])[0]) . '</span></a>'
            . '<form method="post" action="/sair" class="inline"><button class="linkbtn" type="submit">' . h(t('nav.logout')) . '</button></form></nav></header>'
            . '<main id="main" class="wrap ' . ($narrow ? 'narrow' : '') . '">' . $flash . $body . '</main>' . $foot . $tail . '</body></html>';
    }

    $nav = '';
    if ($u) {
        $nav = '<nav aria-label="Principal"><a href="/aluno" class="' . ($active === 'cursos' ? 'on' : '') . '">' . h(t('nav.courses')) . '</a>'
            . '<a href="/conta" class="me ' . ($active === 'conta' ? 'on' : '') . '">' . avatar($u, 'sm') . '<span>' . h(explode(' ', $u['name'])[0]) . '</span></a>'
            . '<form method="post" action="/sair" class="inline"><button class="linkbtn" type="submit">' . h(t('nav.logout')) . '</button></form></nav>';
    }
    return '<!doctype html><html lang="' . $lang . '"><head>' . $head . '</head><body' . ($u && $u['role'] === 'student' ? ' data-track' : '') . '>' . $skip
        . '<header class="top"><a class="brand" href="' . ($u ? '/aluno' : '/login') . '">' . $mark . '<span>' . h($name) . '</span></a>' . $langs . $themeBtn . $nav . '</header>'
        . '<main id="main" class="wrap ' . ($narrow ? 'narrow' : '') . '">' . $flash . $body . '</main>' . $foot . $tail . '</body></html>';
}

/** Atalho: captura o HTML escrito entre ob_start() e render(). */
function render(array $o): never
{
    $o['body'] = $o['body'] ?? ob_get_clean();
    echo page($o);
    exit;
}
