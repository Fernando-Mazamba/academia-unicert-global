<?php
// Utilidades do painel de administração.

const CURRENCIES = ['USD' => 'US$', 'AOA' => 'Kz', 'PYG' => 'Gs.', 'BRL' => 'R$', 'EUR' => '€'];

function admin_route(string $method, string $pattern, callable $fn): void
{
    route($method, $pattern, function ($a) use ($fn) { require_admin(); return $fn($a); });
}
function money($a, string $cur): string { return (CURRENCIES[$cur] ?? $cur) . ' ' . number_format((float) $a, 2, ',', '.'); }
function adm_back(string $to, string $msg, bool $ok = false): never { $ok ? redirect($to, $msg) : redirect($to, null, $msg); }

function record_payment(int $userId, ?int $courseId, array $b): bool
{
    $amount = (float) str_replace(',', '.', (string) ($b['amount'] ?? ''));
    if (!($amount > 0)) return false;
    $cur = isset(CURRENCIES[$b['currency'] ?? '']) ? $b['currency'] : 'USD';
    DB::insert('payments', ['user_id' => $userId, 'course_id' => $courseId, 'amount' => $amount, 'currency' => $cur,
        'method' => clip($b['method'] ?? '', 60), 'note' => clip($b['note'] ?? '', 200), 'created_at' => now_utc()]);
    return true;
}
function pay_fields(): string
{
    $cur = '';
    foreach (CURRENCIES as $k => $v) $cur .= '<option value="' . h($k) . '">' . h($k) . ' (' . h($v) . ')</option>';
    return '<div class="two"><div class="field"><label for="amount">Valor pago (opcional)</label><input id="amount" name="amount" type="text" inputmode="decimal" placeholder="100"></div>'
        . '<div class="field"><label for="currency">Moeda</label><select id="currency" name="currency">' . $cur . '</select></div>'
        . '<div class="field"><label for="method">Forma de pagamento</label><select id="method" name="method"><option>Transferência bancária</option><option>Multicaixa Express</option><option>Cartão</option><option>Dinheiro</option><option>Outro</option></select></div>'
        . '<div class="field"><label for="note">Observação</label><input id="note" name="note" type="text" maxlength="200"></div></div>';
}
function enroll_user(int $userId, int $courseId): void
{
    if (DB::one('SELECT 1 FROM courses WHERE id=?', [$courseId])) DB::insert('enrollments', ['user_id' => $userId, 'course_id' => $courseId, 'created_at' => now_utc()], true);
}
function post_ids(string $k): array { return array_values(array_filter(array_map('num', (array) ($_POST[$k] ?? [])))); }

function credentials_page(string $title, array $u, string $password, string $extra = ''): never
{
    $login = base_url() . '/login';
    $platform = get_setting('platform_name', 'Academia Unicert Global');
    $msg = "Olá, {$u['name']}!\nSeu acesso à plataforma $platform:\n\nEndereço: $login\nE-mail: {$u['email']}\nSenha: $password\n\nRecomendamos trocar a senha no primeiro acesso (menu com seu nome > Trocar senha).";
    ob_start(); ?>
    <div class="card stack"><h1><?= h($title) ?></h1>
      <div class="notice err">Esta senha aparece só agora. Copie e envie ao aluno; depois ela não pode ser vista de novo (só redefinida).</div>
      <div class="cred" id="cred"><?= h($msg) ?></div><?= $extra ?>
      <div class="row" style="justify-content:flex-start"><button class="btn primary" type="button" data-copy="cred">Copiar mensagem</button>
        <a class="btn" href="/admin/alunos/<?= (int) $u['id'] ?>">Ver aluno</a><a class="btn" href="/admin/alunos">Lista de alunos</a></div></div>
    <?php render(['title' => $title, 'active' => 'alunos', 'narrow' => true]);
}
