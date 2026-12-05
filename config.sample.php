<?php
// Copie para config.local.php (fora da pasta pública) e preencha. NÃO envie este ficheiro com senhas para o Git.
return [
    'base_url' => 'https://academia.continentalconsulting.org',
    'cookie_secure' => true,
    'timezone' => 'America/Asuncion',
    'storage' => '/home/UTILIZADOR/academia_storage',          // fora da pasta pública
    'public_dir' => '/home/UTILIZADOR/academia_publico',       // pasta do subdomínio
    'db' => ['driver' => 'mysql', 'host' => 'localhost', 'name' => 'UTILIZADOR_academia', 'user' => 'UTILIZADOR_acad', 'pass' => 'SENHA'],
    'mail' => ['enabled' => false],   // ou ['enabled'=>true,'from'=>'Academia <info@unicertglobal.org>','smtp_host'=>'...','smtp_port'=>465,'smtp_secure'=>'ssl','smtp_user'=>'...','smtp_pass'=>'...']
    'update' => ['repo' => 'Fernando-Mazamba/academia-unicert-global', 'branch' => 'php', 'token' => ''],
];
