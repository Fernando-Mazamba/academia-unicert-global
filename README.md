# Academia Unicert Global

Plataforma de ensino online completa, em **português, espanhol e inglês** (botão PT · ES · EN em todas as páginas), para cursos **assíncronos**, **ao vivo** ou **híbridos**.

- **Formulário público de matrícula** (`/matricula`): o candidato escolhe os cursos e envia os dados; a equipe aprova e o acesso é criado.
- **Área do aluno** (login com e-mail e senha que a equipe entrega): cursos, aulas com vídeo, PDFs, aulas ao vivo com horário no fuso do aluno, exercícios práticos com correção, prova em HTML, notas, fórum e certificado.
- **Painel do administrador** (só a equipe, em português): pedidos de matrícula, alunos e senhas, cursos, aulas, PDFs, aulas ao vivo e presença, exercícios e correção de entregas, provas, notas (com CSV), pagamentos, resultados e configurações.

## Como funciona o dia a dia

1. **Criar o curso**: Painel > Cursos > Novo curso. Escolha a **modalidade** (assíncrono, ao vivo ou híbrido) e o idioma do curso; adicione aulas, PDFs e a prova.
2. **Aulas ao vivo** (opcional): no curso, "Aulas ao vivo". Informe data/hora, duração e o link da sala (Zoom, Meet, Teams). Depois da aula, cole o link da gravação e marque a **presença** dos alunos.
3. **Exercícios práticos** (opcional): no curso, "Exercícios práticos". O aluno envia texto e/ou arquivo (PDF, Word, Excel, PowerPoint, imagem, ZIP até 20 MB). Em Painel > **Entregas** você **aprova com nota** ou **devolve para refazer** com comentário.
4. **Publicar**: marque "Publicado".
5. **Matrícula**: divulgue o link `https://academia.unicertglobal.org/matricula` (ou `/matricula?curso=NÚMERO` para um curso específico). O candidato escolhe os cursos e preenche os dados, em PT, ES ou EN. O pedido aparece em Painel > **Matrículas**. Com o pagamento confirmado, clique em "Aprovar e liberar acesso": o sistema cria a conta, libera os cursos, registra o pagamento e mostra a mensagem pronta com endereço, e-mail e senha para enviar ao aluno. (Também pode criar alunos à mão em Alunos > Novo aluno.)
6. **Acompanhar**: "Notas e progresso" de cada curso (e CSV para Excel), resultados e fórum.
7. **Certificados**: **a plataforma não emite certificados**; vocês os fazem à parte. Quando o aluno cumpre todos os requisitos, o curso fica "concluído" (o aluno vê uma mensagem de parabéns) e ele entra em Painel > Resultados > **Alunos aptos ao certificado**, com a nota final e um CSV para usar na emissão.

## Regras de notas e certificado (baseadas em Moodle, Canvas, Thinkific e cursos de auditor líder)

O aluno fica **apto ao certificado** automaticamente quando o aluno cumpre **todos** os requisitos que o curso tem. O aluno vê essa lista na página do curso:

- concluir todas as aulas;
- ser aprovado nos exercícios **obrigatórios** (nota mínima por exercício);
- passar na prova final (nota mínima configurável);
- presença mínima nas aulas ao vivo (se o curso exigir, em %).

**Prova**: número máximo de tentativas, **qual nota vale** (melhor, última, primeira ou média), tempo limite (cronômetro; o servidor confere e dá 60 s de tolerância), espera entre tentativas, embaralhar questões e alternativas. O gabarito só aparece depois de aprovado. O administrador pode "zerar tentativas" de um aluno.

**Exercícios**: situações "não enviado", "aguardando correção", "aprovado" e "devolvido para refazer", com histórico de envios, comentário do instrutor e aviso de envio com atraso.

**Nota final do curso**: média ponderada entre prova e exercícios (peso da prova configurável, padrão 70/30). Aparece no boletim do aluno, no do administrador e na lista de aptos ao certificado.

Outras opções: aulas em **sequência** (só abre a próxima depois de concluir a anterior).

## Instalação (servidor Linux com Node.js)

Requisitos: Node.js 18 ou superior (testado no 22) e acesso a terminal (SSH).

```bash
# 1. envie a pasta para o servidor e entre nela
cd plataforma-cursos
npm install

# 2. crie o administrador (anote a senha que aparecer)
node scripts/create-admin.js "Seu Nome" voce@seudominio.com

# 3. (opcional) crie o catálogo inicial (23 cursos) como rascunho
node scripts/seed-demo.js

# 4. ligue o sistema
PORT=3000 TRUST_PROXY=1 COOKIE_SECURE=1 BASE_URL=https://cursos.seudominio.com node server.js
```

Entre em `https://cursos.seudominio.com/login` com o e-mail e a senha do administrador.

Se o `npm install` falhar ao compilar o `better-sqlite3`, instale as ferramentas de compilação (`apt install build-essential python3`) e rode de novo.

### Deixar rodando sempre (pm2)

```bash
npm install -g pm2
pm2 start server.js --name cursos --update-env
pm2 save && pm2 startup
```
Defina as variáveis de `.env.example` no ambiente do pm2 (arquivo `ecosystem.config.js` ou `pm2 start ... --env`).

### HTTPS com Nginx (obrigatório em produção, para proteger as senhas)

```nginx
server {
  server_name cursos.seudominio.com;
  client_max_body_size 520m;
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```
Depois: `certbot --nginx -d cursos.seudominio.com` para ativar o HTTPS gratuito.

O sistema também roda com Docker (`Dockerfile` incluído; guarde o volume `/data`).

### Hospedagem comum (cPanel)
Só serve se o painel tiver "Setup Node.js App". Nesse caso aponte o arquivo de entrada para `server.js` e defina as variáveis de ambiente por lá. Sem Node.js, use uma VPS barata.

## Backup

Tudo que importa fica na pasta `data/` (banco `plataforma.db` e PDFs em `uploads/`). Copie essa pasta com frequência. Para restaurar, coloque-a de volta no lugar.

## Configurações

| Variável | Para quê |
|---|---|
| `PORT` | Porta do sistema (padrão 3000) |
| `BASE_URL` | Endereço público, usado na mensagem de acesso e no certificado |
| `DATA_DIR` | Onde ficam o banco e os PDFs |
| `TRUST_PROXY=1` | Use atrás do Nginx |
| `COOKIE_SECURE=1` | Use com HTTPS |
| `TIMEZONE` | Fuso das datas (ex.: `Africa/Luanda`, `America/Asuncion`) |

Dentro do painel, em **Configurações**: nome da plataforma, contato de suporte e o texto de rodapé do certificado (por exemplo, a entidade certificadora parceira).

## Segurança já incluída

Senhas guardadas com hash (bcrypt); sessões por cookie protegido; bloqueio após tentativas de login erradas; proteção contra requisições vindas de outros sites; todo texto escapado contra injeção de HTML; arquivos verificados pelo conteúdo (PDF, imagem, vídeo etc. reais, até 500 MB) e entregues apenas a alunos matriculados; aluno bloqueado perde a sessão na hora.

## Limites desta versão (o que ela não faz)

- **Pagamento é registrado manualmente.** Não há cobrança automática por cartão nem Multicaixa; vocês confirmam o pagamento e liberam o aluno. Integrar um gateway é um passo futuro.
- **O painel do administrador está só em português** (a área do aluno e o certificado têm os 3 idiomas; o conteúdo dos cursos fica no idioma em que você escrever).
- **Aulas ao vivo acontecem no Zoom/Meet/Teams de vocês**; a plataforma agenda, mostra o link e registra a presença, mas não transmite vídeo.
- **Vídeos por link** (YouTube ou Vimeo "não listado", ou arquivo .mp4 hospedado em outro lugar). O sistema não hospeda vídeos.
- **Sem envio automático de e-mail.** A mensagem de acesso é copiada e enviada por vocês (WhatsApp ou e-mail).
- **Certificados não são emitidos pela plataforma.** Ela só informa quem está apto (com a nota final); o certificado, e o seu valor internacional, dependem da entidade que o emitir.
- **Direitos autorais:** normas ISO e outros PDFs pagos só devem ser enviados se vocês tiverem licença para distribuí-los aos alunos.

## Teste automático

Com o sistema rodando num banco vazio e um administrador `admin@teste.com` / `SenhaAdmin123`, o comando `node tests/smoke.js http://localhost:3000` executa o fluxo completo (idiomas, cursos, PDF, provas com tempo e tentativas, aulas ao vivo e presença, exercícios com envio e correção, notas, certificados, fórum e os bloqueios de segurança; cerca de 130 verificações). Não rode contra o banco de produção.


## Certificados e verificador público

A plataforma **não cria** o certificado (vocês o fazem à parte), mas registra e valida cada um:

1. Painel > **Certificados**: aparecem os alunos aptos. Clique em **Marcar como emitido** quando o certificado for entregue (ou use **Registrar manualmente** para quem concluiu fora da plataforma).
2. Cada certificado tem um **código** (ex.: `1DB8-729D-B751`) e um **QR code** (baixe em SVG ou PNG) para colocar no documento.
3. Qualquer pessoa abre `https://academia.unicertglobal.org/verificar`, digita o código ou escaneia o QR e vê: válido (titular, curso, carga horária, data), revogado ou não encontrado. Sem login.
4. Dá para **revogar** e reativar. Revogado não mostra o nome do titular.

Defina `BASE_URL` (ex.: `https://academia.unicertglobal.org`) para que o QR aponte para o endereço certo.

Testes: `node tests/smoke.js` (fluxo geral) e `node tests/smoke-content.js` (módulos, envio de arquivos, vídeo com Range, certificados e verificador). Rode contra um banco vazio.

## Foto de perfil, presença, tutor e matrícula (equipa)

- **Foto de perfil:** cada utilizador envia a sua foto em *Minha conta* (JPG/PNG/WebP, recorte quadrado automático, máx. 5 MB). Aparece na barra, no menu, no fórum e nas listas. Só o próprio, a equipa e colegas do mesmo curso a veem.
- **Presença na plataforma:** `Admin → Presença` mostra, por aluno, os dias com acesso e o tempo online (filtro por datas e curso, ficha dia a dia, CSV). O tempo conta enquanto a aba está aberta e visível (sinal a cada 30 s). A presença em aulas ao vivo continua a ser marcada em cada aula ao vivo.
- **Contactar o tutor:** o botão verde aparece para os alunos em todas as páginas. Por defeito usa o contacto da Unicert Global (WhatsApp +595 987 560 731, info@unicertglobal.org); pode mudar em `Admin → Configurações`.
- **Minhas aulas:** é a página inicial do aluno (cursos, progresso, retomar, próximas aulas ao vivo).
- **Nova matrícula:** `Admin → Matrículas → Nova matrícula` (aluno novo com WhatsApp, ou liberar cursos a aluno existente; regista o pagamento e gera o acesso).
- **Selos das normas:** as imagens em `public/seals/` são usadas nas capas dos cursos (pela etiqueta da capa, ex. "ISO 9001") e no ecrã de login. O mapa está em `lib/seals.js`.
- Testes: `DATA_DIR=<pasta> node tests/smoke-extras.js http://localhost:PORT`.

## Cópias de segurança, e-mail, recuperar senha, parados e certificado PDF

- **Cópias de segurança:** `scripts/backup.js` guarda um retrato comprimido do banco (últimos 30) e espelha os uploads. O `deploy.sh` já agenda isto todos os dias às 03:15 (`/var/backups/cursos`, log em `/var/log/cursos-backup.log`). Para enviar também a cópia para o Google Drive: instale `rclone`, configure um "remote" e defina `BACKUP_HOOK="rclone sync /var/backups/cursos gdrive:backups"`. **Restaurar:** `./scripts/restore.sh /var/backups/cursos/banco/plataforma-AAAAMMDD-HHMM.db.gz /var/backups/cursos/uploads`.
- **E-mail (opcional):** defina `SMTP_HOST`, `SMTP_PORT` (587), `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE=1` (porta 465) e `MAIL_FROM="Academia Unicert Global <info@unicertglobal.org>"` no serviço. Em *Configurações* há o estado do envio, o e-mail da equipa para avisos e um botão de teste. Sem SMTP tudo funciona na mesma, só que sem e-mails.
- **Recuperar senha:** "Esqueci a minha senha" no login (link de 1 h, uso único) e, na ficha do aluno, "Gerar link para o aluno criar a senha" (24 h), que funciona mesmo sem SMTP e pode ser enviado por WhatsApp.
- **Alunos parados:** *Presença* avisa quem não entra há 7+ dias, com botão de WhatsApp.
- **Certificados:** a plataforma NÃO emite o certificado. A equipa emite-o fora (com o seu modelo) e regista aqui o código, para o QR e o verificador público (`/verificar`) confirmarem a autenticidade.
- **Capas:** cursos sem selo usam ilustrações originais por categoria (`public/covers/`).
- Testes novos: `tests/smoke-mail.js` (precisa do servidor com `SMTP_HOST=127.0.0.1 SMTP_PORT=2599`) e `tests/smoke-extras.js` ampliado.
