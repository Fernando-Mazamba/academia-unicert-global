<?php
// Ponto de entrada único. O .htaccess envia para aqui tudo o que não seja um ficheiro real (como /static/...).
define('PUBLIC_DIR', __DIR__);
$app = getenv('ACADEMIA_APP');
foreach ([$app, __DIR__ . '/../app', __DIR__ . '/../academia_app', __DIR__ . '/app'] as $p) {
    if ($p && is_file($p . '/bootstrap.php')) { require $p . '/bootstrap.php'; exit; }
}
http_response_code(500);
echo 'Aplicação não encontrada.';
