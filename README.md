# Academia Unicert Global (versão PHP)

Plataforma de cursos online em PHP 8 + MariaDB, pensada para hospedagem partilhada (sem Node.js nem SSH).
Endereço: https://academia.continentalconsulting.org

## O que tem
- Login de alunos (e-mail + senha dados pela equipa) e painel de administração
- Cursos com módulos, aulas, PDF/imagem/vídeo/áudio, provas HTML, exercícios práticos, aulas ao vivo, fórum
- Notas por pesquisa (prova + exercícios + presença), matrícula pública, verificador público de certificados
- Português / Español / English
- Os certificados **não** são emitidos aqui: a equipa emite fora e a plataforma só regista o código e o QR de verificação

## Estrutura
- `app/` código (rotas em `app/routes`, textos em `app/i18n.json`)
- `public/` pasta pública do subdomínio (`index.php`, `.htaccess`, `static/`)
- `config.local.php` configuração e senhas (fica fora do Git; veja `config.sample.php`)

## Comandos (linha de comandos ou tarefa agendada)
    php app/cli.php criar-admin "Nome" email@dominio.com [senha]
    php app/cli.php semear        # catálogo de cursos (rascunho) + curso de Língua Portuguesa
    php app/cli.php atualizar     # descarrega a última versão do GitHub

## Testes
    php -S 127.0.0.1:8081 -t public tests/router.php
    tests/smoke.sh http://127.0.0.1:8081 admin@email senha

## Instalação resumida (Hostever)
1. Painel: criar o subdomínio, o banco MariaDB e o utilizador.
2. Colocar `app/` em `~/academia_app`, `public/` em `~/academia_publico`, e `config.local.php` em `~/`.
3. `php ~/academia_app/cli.php criar-admin ...` e `semear` (a tabelas criam-se sozinhas no primeiro acesso).
4. Ativar HTTPS (Let's Encrypt) no painel e agendar `atualizar` e a cópia de segurança do banco.
