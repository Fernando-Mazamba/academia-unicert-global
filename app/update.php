<?php
// Atualização automática: descarrega o código do GitHub (zip) e copia para o servidor.
// config.local.php:  'update' => ['repo' => 'dono/repositorio', 'branch' => 'main', 'token' => '']   (token só se o repositório for privado)
// Opcional: 'public_dir' => '/home/utilizador/academia_publico'  (por defeito: pasta irmã "academia_publico")

function http_get_file(string $url, string $dest, string $token = ''): bool
{
    $headers = ['User-Agent: academia-updater', 'Accept: application/vnd.github+json'];
    if ($token !== '') $headers[] = 'Authorization: Bearer ' . $token;
    if (function_exists('curl_init')) {
        $fh = fopen($dest, 'wb');
        $ch = curl_init($url);
        curl_setopt_array($ch, [CURLOPT_FILE => $fh, CURLOPT_FOLLOWLOCATION => true, CURLOPT_HTTPHEADER => $headers, CURLOPT_TIMEOUT => 120, CURLOPT_FAILONERROR => true]);
        $ok = curl_exec($ch); $err = curl_error($ch); curl_close($ch); fclose($fh);
        if (!$ok) echo "Falha no download: $err\n";
        return (bool) $ok;
    }
    $ctx = stream_context_create(['http' => ['header' => implode("\r\n", $headers), 'timeout' => 120, 'follow_location' => 1]]);
    $data = @file_get_contents($url, false, $ctx);
    if ($data === false) { echo "Falha no download.\n"; return false; }
    return file_put_contents($dest, $data) !== false;
}
function copy_tree(string $from, string $to, array $skip = []): int
{
    $n = 0;
    if (!is_dir($to)) mkdir($to, 0775, true);
    foreach (new DirectoryIterator($from) as $f) {
        if ($f->isDot() || in_array($f->getFilename(), $skip, true)) continue;
        $dst = $to . '/' . $f->getFilename();
        if ($f->isDir()) $n += copy_tree($f->getPathname(), $dst, $skip);
        else { copy($f->getPathname(), $dst); $n++; }
    }
    return $n;
}
function rm_tree(string $d): void
{
    if (!is_dir($d)) return;
    foreach (new DirectoryIterator($d) as $f) { if ($f->isDot()) continue; $f->isDir() ? rm_tree($f->getPathname()) : @unlink($f->getPathname()); }
    @rmdir($d);
}
function run_update(?string $branch = null): bool
{
    global $CFG;
    $u = $CFG['update'] ?? [];
    if (empty($u['repo'])) { echo "Configure 'update' => ['repo' => 'dono/repositorio'] em config.local.php.\n"; return false; }
    if (!class_exists('ZipArchive')) { echo "Falta a extensão zip do PHP.\n"; return false; }
    $branch = $branch ?: ($u['branch'] ?? 'main');
    $tmp = sys_get_temp_dir() . '/academia-upd-' . bin2hex(random_bytes(4));
    mkdir($tmp, 0775, true);
    $zip = $tmp . '/code.zip';
    $url = !empty($u['token']) ? "https://api.github.com/repos/{$u['repo']}/zipball/" . rawurlencode($branch) : "https://github.com/{$u['repo']}/archive/refs/heads/" . rawurlencode($branch) . '.zip';
    echo "A descarregar {$u['repo']}@$branch ...\n";
    if (!http_get_file($url, $zip, $u['token'] ?? '')) { rm_tree($tmp); return false; }
    $z = new ZipArchive();
    if ($z->open($zip) !== true) { echo "Zip inválido.\n"; rm_tree($tmp); return false; }
    $z->extractTo($tmp . '/x'); $z->close();
    $top = glob($tmp . '/x/*', GLOB_ONLYDIR)[0] ?? null;
    if (!$top || !is_dir($top . '/app') || !is_dir($top . '/public')) { echo "Estrutura inesperada (faltam app/ e public/).\n"; rm_tree($tmp); return false; }
    $pub = $CFG['public_dir'] ?? dirname(APP_DIR) . '/academia_publico';
    $a = copy_tree($top . '/app', APP_DIR, ['config.local.php']);
    $b = copy_tree($top . '/public', $pub);
    rm_tree($tmp);
    @unlink(STORAGE . '/schema.check');
    echo "Atualizado: $a ficheiros da aplicação, $b ficheiros públicos ($pub).\n";
    return true;
}
