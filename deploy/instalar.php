<?php
// Instalador de linha de comandos (uso único, via Cron do painel). A senha da base vem da variável ACAD_DBPASS.
$h = getenv('ACAD_HOME') ?: '/home/contine1';
$pass = getenv('ACAD_DBPASS');
if (!$pass) exit("Falta ACAD_DBPASS\n");
function cp($a, $b) { @mkdir($b, 0775, true); foreach (scandir($a) as $f) { if ($f == '.' || $f == '..') continue; is_dir("$a/$f") ? cp("$a/$f", "$b/$f") : copy("$a/$f", "$b/$f"); } }
$t = sys_get_temp_dir() . '/acad' . bin2hex(random_bytes(3)); mkdir($t);
$fh = fopen("$t/c.zip", 'wb'); $c = curl_init('https://github.com/Fernando-Mazamba/academia-unicert-global/archive/refs/heads/php.zip');
curl_setopt_array($c, [CURLOPT_FILE => $fh, CURLOPT_FOLLOWLOCATION => 1, CURLOPT_TIMEOUT => 120, CURLOPT_USERAGENT => 'inst']);
echo curl_exec($c) ? "download ok\n" : "ERRO download: " . curl_error($c) . "\n"; fclose($fh);
$z = new ZipArchive; if ($z->open("$t/c.zip") !== true) exit("zip invalido\n"); $z->extractTo("$t/x"); $z->close();
$top = glob("$t/x/*", GLOB_ONLYDIR)[0];
cp("$top/app", "$h/academia_app"); cp("$top/public", "$h/academia_publico"); @mkdir("$h/academia_storage", 0775, true);
$cfg = ['base_url' => 'https://academia.continentalconsulting.org', 'cookie_secure' => true, 'timezone' => 'America/Asuncion', 'storage' => "$h/academia_storage", 'public_dir' => "$h/academia_publico",
    'db' => ['driver' => 'mysql', 'host' => 'localhost', 'name' => 'contine1_academia', 'user' => 'contine1_acaduser', 'pass' => $pass], 'mail' => ['enabled' => false],
    'update' => ['repo' => 'Fernando-Mazamba/academia-unicert-global', 'branch' => 'php', 'token' => ''], 'debug' => false];
file_put_contents("$h/config.local.php", "<?php\nreturn " . var_export($cfg, true) . ";\n"); chmod("$h/config.local.php", 0600);
echo "config ok\n";
chdir("$h/academia_app");
require "$h/academia_app/cli_boot.php"; require "$h/academia_app/seed.php";
echo seed_catalog() . " cursos criados\n"; echo seed_portuguese() ? "Portugues criado\n" : "Portugues ja existia\n";
$em = 'info@unicertglobal.org';
if (!DB::one('SELECT id FROM users WHERE email=?', [$em])) {
    $pw = gen_password(14);
    DB::insert('users', ['name' => 'Administracao Unicert', 'email' => $em, 'password_hash' => hash_password($pw), 'role' => 'admin', 'created_at' => now_utc()]);
    echo "ADMIN $em SENHA $pw\n";
} else echo "admin ja existe\n";
echo "FIM\n";
