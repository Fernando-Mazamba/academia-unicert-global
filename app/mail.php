<?php
// Envio de e-mail. Usa SMTP se estiver configurado; senão usa a função mail() do servidor.
// Nunca lança erro: devolve true/false.

function mail_enabled(): bool { return !empty($GLOBALS['CFG']['mail']['enabled']); }

function send_mail(string $to, string $subject, string $text): bool
{
    $m = $GLOBALS['CFG']['mail'] ?? [];
    if (empty($m['enabled']) || !$to || !email_ok($to)) return false;
    $from = $m['from'] ?? '';
    if (!$from) return false;
    try {
        return !empty($m['smtp_host']) ? smtp_send($m, $from, $to, $subject, $text) : native_mail($from, $to, $subject, $text);
    } catch (Throwable $e) {
        error_log('[mail] falhou: ' . $e->getMessage());
        return false;
    }
}
function mail_addr(string $from): string { return preg_match('/<([^>]+)>/', $from, $m) ? $m[1] : $from; }
function mail_headers(string $from, string $to, string $subject): string
{
    return "From: $from\r\nReply-To: " . mail_addr($from) . "\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: 8bit\r\n";
}
function native_mail(string $from, string $to, string $subject, string $text): bool
{
    return @mail($to, '=?UTF-8?B?' . base64_encode($subject) . '?=', $text, mail_headers($from, $to, $subject), '-f' . mail_addr($from));
}
function smtp_send(array $m, string $from, string $to, string $subject, string $text): bool
{
    $secure = !empty($m['smtp_secure']);
    $port = (int) ($m['smtp_port'] ?? ($secure ? 465 : 587));
    $fp = @stream_socket_client(($secure ? 'ssl://' : 'tcp://') . $m['smtp_host'] . ':' . $port, $en, $es, 15);
    if (!$fp) return false;
    stream_set_timeout($fp, 15);
    $read = function () use ($fp) { $o = ''; while (($l = fgets($fp, 515)) !== false) { $o .= $l; if (isset($l[3]) && $l[3] === ' ') break; } return $o; };
    $cmd = function (string $c, string $ok) use ($fp, $read) { fwrite($fp, $c . "\r\n"); $r = $read(); if (strpos($r, $ok) !== 0) throw new RuntimeException("SMTP: $c -> $r"); return $r; };
    $r = $read();
    if (strpos($r, '220') !== 0) throw new RuntimeException('SMTP greeting: ' . $r);
    $host = $_SERVER['HTTP_HOST'] ?? 'localhost';
    $cmd('EHLO ' . $host, '250');
    if (!$secure && ($m['smtp_starttls'] ?? true)) {
        $cmd('STARTTLS', '220');
        if (!stream_socket_enable_crypto($fp, true, STREAM_CRYPTO_METHOD_TLS_CLIENT)) throw new RuntimeException('TLS falhou');
        $cmd('EHLO ' . $host, '250');
    }
    if (!empty($m['smtp_user'])) {
        $cmd('AUTH LOGIN', '334'); $cmd(base64_encode($m['smtp_user']), '334'); $cmd(base64_encode($m['smtp_pass'] ?? ''), '235');
    }
    $cmd('MAIL FROM:<' . mail_addr($from) . '>', '250');
    $cmd('RCPT TO:<' . $to . '>', '250');
    $cmd('DATA', '354');
    $body = "To: $to\r\nSubject: =?UTF-8?B?" . base64_encode($subject) . "?=\r\nDate: " . date('r') . "\r\n" . mail_headers($from, $to, $subject) . "\r\n"
        . preg_replace('/^\./m', '..', str_replace(["\r\n", "\r", "\n"], "\r\n", $text));
    fwrite($fp, $body . "\r\n.\r\n");
    $r = $read();
    $cmd('QUIT', '221');
    fclose($fp);
    return strpos($r, '250') === 0;
}
