<?php
// Uso: php app/cli.php criar-admin "Nome" email [senha] | semear | atualizar [ramo]
require __DIR__ . '/cli_boot.php';
$cmd = $argv[1] ?? '';
if ($cmd === 'criar-admin') {
    [$name, $email] = [$argv[2] ?? '', strtolower($argv[3] ?? '')];
    if (!$name || !$email) exit("Uso: php app/cli.php criar-admin \"Nome\" email@dominio.com [senha]\n");
    $pw = $argv[4] ?? gen_password(14);
    if (strlen($pw) < 8) exit("A senha precisa ter pelo menos 8 caracteres.\n");
    $ex = DB::one('SELECT id FROM users WHERE email=?', [$email]);
    if ($ex) { DB::exec("UPDATE users SET name=?, password_hash=?, role='admin', active=1, must_change=0 WHERE id=?", [$name, hash_password($pw), $ex['id']]); echo "Administrador atualizado.\n"; }
    else { DB::insert('users', ['name' => $name, 'email' => $email, 'password_hash' => hash_password($pw), 'role' => 'admin', 'created_at' => now_utc()]); echo "Administrador criado.\n"; }
    echo "E-mail: $email\nSenha : $pw\n";
} elseif ($cmd === 'semear') {
    require __DIR__ . '/seed.php';
    echo seed_catalog() . " cursos do catálogo criados (rascunho).\n";
    echo seed_portuguese() ? "Curso de Língua Portuguesa criado (rascunho).\n" : "Curso de Língua Portuguesa já existia.\n";
} elseif ($cmd === 'atualizar') {
    require __DIR__ . '/update.php';
    exit(run_update($argv[2] ?? null) ? 0 : 1);
} else {
    echo "Comandos: criar-admin, semear, atualizar\n";
}
