<?php
// Tipos de ficheiro aceites nos materiais: confere a extensão E os primeiros bytes.

function file_types(): array
{
    return [
        'pdf' => ['kind' => 'pdf', 'mime' => 'application/pdf', 'inline' => true],
        'png' => ['kind' => 'image', 'mime' => 'image/png', 'inline' => true],
        'jpg' => ['kind' => 'image', 'mime' => 'image/jpeg', 'inline' => true],
        'jpeg' => ['kind' => 'image', 'mime' => 'image/jpeg', 'inline' => true],
        'gif' => ['kind' => 'image', 'mime' => 'image/gif', 'inline' => true],
        'webp' => ['kind' => 'image', 'mime' => 'image/webp', 'inline' => true],
        'mp4' => ['kind' => 'video', 'mime' => 'video/mp4', 'inline' => true],
        'webm' => ['kind' => 'video', 'mime' => 'video/webm', 'inline' => true],
        'mp3' => ['kind' => 'audio', 'mime' => 'audio/mpeg', 'inline' => true],
        'docx' => ['kind' => 'file', 'mime' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'inline' => false],
        'pptx' => ['kind' => 'file', 'mime' => 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'inline' => false],
        'xlsx' => ['kind' => 'file', 'mime' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'inline' => false],
        'zip' => ['kind' => 'file', 'mime' => 'application/zip', 'inline' => false],
    ];
}
function ext_of(string $name): string { return preg_match('/\.([a-z0-9]{2,5})$/', strtolower($name), $m) ? $m[1] : ''; }
function file_accept(): string { return implode(',', array_map(fn($e) => '.' . $e, array_keys(file_types()))); }
function type_from_stored(string $stored): array { return file_types()[ext_of($stored)] ?? file_types()['pdf']; }

function magic_ok(string $ext, string $b): bool
{
    switch ($ext) {
        case 'pdf': return substr($b, 0, 5) === '%PDF-';
        case 'png': return bin2hex(substr($b, 0, 4)) === '89504e47';
        case 'jpg': case 'jpeg': return bin2hex(substr($b, 0, 3)) === 'ffd8ff';
        case 'gif': return substr($b, 0, 4) === 'GIF8';
        case 'webp': return substr($b, 0, 4) === 'RIFF' && substr($b, 8, 4) === 'WEBP';
        case 'mp4': return substr($b, 4, 4) === 'ftyp';
        case 'webm': return bin2hex(substr($b, 0, 4)) === '1a45dfa3';
        case 'mp3': return substr($b, 0, 3) === 'ID3' || in_array(bin2hex(substr($b, 0, 2)), ['fffb', 'fff3'], true);
        case 'docx': case 'pptx': case 'xlsx': case 'zip': return bin2hex(substr($b, 0, 2)) === '504b';
    }
    return false;
}
/** Devolve ['ext'=>..,'kind'=>..,'mime'=>..,'inline'=>..] ou null se o ficheiro não for aceite. */
function inspect_file(string $path, string $originalName): ?array
{
    $ext = ext_of($originalName);
    $t = file_types()[$ext] ?? null;
    if (!$t) return null;
    $fh = fopen($path, 'rb');
    if (!$fh) return null;
    $head = fread($fh, 16);
    fclose($fh);
    return magic_ok($ext, (string) $head) ? ['ext' => $ext] + $t : null;
}
/**
 * Recebe um upload (campo $field), valida e grava em storage/uploads com nome aleatório.
 * Devolve ['stored','original','size','type'=>[..]] ou string com o código do erro: 'none' | 'big' | 'type'.
 */
function save_upload(string $field, int $maxBytes, ?array $allowExt = null, string $prefix = ''): array|string
{
    $f = $_FILES[$field] ?? null;
    if (!$f || ($f['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE) return 'none';
    if ($f['error'] === UPLOAD_ERR_INI_SIZE || $f['error'] === UPLOAD_ERR_FORM_SIZE || $f['size'] > $maxBytes) return 'big';
    if ($f['error'] !== UPLOAD_ERR_OK || !is_uploaded_file($f['tmp_name'])) return 'none';
    $T = inspect_file($f['tmp_name'], $f['name']);
    if (!$T || ($allowExt && !in_array($T['ext'], $allowExt, true))) return 'type';
    $stored = $prefix . bin2hex(random_bytes(16)) . '.' . ($T['ext'] === 'jpeg' ? 'jpg' : $T['ext']);
    if (!is_dir(UPLOADS)) mkdir(UPLOADS, 0775, true);
    if (!move_uploaded_file($f['tmp_name'], UPLOADS . '/' . $stored)) return 'none';
    return ['stored' => $stored, 'original' => clip(basename($f['name']), 180), 'size' => (int) $f['size'], 'type' => $T];
}
function delete_upload(?string $name): void { if ($name) @unlink(UPLOADS . '/' . basename($name)); }
/** Envia um ficheiro com suporte a pedidos Range (para avançar/voltar em vídeos). */
function send_file(string $file, string $mime, string $disposition, string $filename): never
{
    $size = filesize($file);
    $start = 0; $end = $size - 1;
    header('Content-Type: ' . $mime);
    header('X-Content-Type-Options: nosniff');
    header('Cache-Control: private, no-store');
    header('Accept-Ranges: bytes');
    header('Content-Disposition: ' . $disposition . '; filename="' . preg_replace('/[^\w.\- ]+/', '_', $filename) . '"');
    if (!empty($_SERVER['HTTP_RANGE']) && preg_match('/bytes=(\d*)-(\d*)/', $_SERVER['HTTP_RANGE'], $m)) {
        if ($m[1] !== '') { $start = (int) $m[1]; if ($m[2] !== '') $end = min((int) $m[2], $size - 1); }
        elseif ($m[2] !== '') { $start = max(0, $size - (int) $m[2]); }
        if ($start > $end || $start >= $size) { http_response_code(416); header("Content-Range: bytes */$size"); exit; }
        http_response_code(206);
        header("Content-Range: bytes $start-$end/$size");
    }
    header('Content-Length: ' . ($end - $start + 1));
    $fh = fopen($file, 'rb');
    fseek($fh, $start);
    $left = $end - $start + 1;
    while ($left > 0 && !feof($fh)) {
        $chunk = fread($fh, min(8192, $left));
        echo $chunk; $left -= strlen($chunk);
        if (connection_aborted()) break;
    }
    fclose($fh);
    exit;
}
