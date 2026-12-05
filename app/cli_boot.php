<?php
// Arranque sem HTTP (linha de comandos): só configuração, base de dados e funções.
declare(strict_types=1);
define('APP_DIR', __DIR__);
define('PUBLIC_DIR', dirname(__DIR__) . '/public');
$CFG = ['base_url' => '', 'timezone' => 'America/Asuncion', 'trust_proxy' => false, 'cookie_secure' => false,
    'storage' => getenv('STORAGE_DIR') ?: dirname(__DIR__) . '/storage', 'mail' => ['enabled' => false], 'notify_email' => '', 'debug' => true];
$CFG['db'] = ['driver' => 'sqlite', 'path' => $CFG['storage'] . '/plataforma.db'];
foreach ([dirname(__DIR__) . '/config.local.php', APP_DIR . '/config.local.php'] as $f) if (is_file($f)) { $CFG = array_replace_recursive($CFG, require $f); break; }
define('STORAGE', rtrim($CFG['storage'], '/'));
define('UPLOADS', STORAGE . '/uploads');
date_default_timezone_set('UTC');
mb_internal_encoding('UTF-8');
foreach (['db', 'helpers', 'auth', 'files', 'data', 'mail'] as $m) require_once APP_DIR . "/$m.php";
if (!is_dir(STORAGE)) mkdir(STORAGE, 0775, true);
DB::connect($CFG['db']);
if (!is_file(STORAGE . '/schema.v1')) { install_schema(); if (!get_setting('platform_name')) set_setting('platform_name', 'Academia Unicert Global'); file_put_contents(STORAGE . '/schema.v1', date('c')); }
