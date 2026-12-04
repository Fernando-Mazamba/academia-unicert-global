'use strict';
// Teste de ponta a ponta. Uso: node tests/smoke.js http://localhost:3111
const BASE = process.argv[2] || 'http://localhost:3111';
const HOST = new URL(BASE).host;
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FALHOU:', m); } else console.log('ok    :', m); };

function client() {
  let sid = '';
  const call = async (method, path, { form, multipart, origin = BASE, noOrigin } = {}) => {
    const headers = {};
    if (sid) headers.cookie = 'sid=' + sid;
    if (!noOrigin) headers.origin = origin;
    let body;
    if (form) { headers['content-type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(form).toString(); }
    if (multipart) body = multipart;
    const res = await fetch(BASE + path, { method, headers, body, redirect: 'manual' });
    const sc = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const c of sc) { const m = c.match(/^sid=([^;]*)/); if (m) sid = m[1]; }
    const text = await res.text();
    return { status: res.status, loc: res.headers.get('location') || '', text, headers: res.headers };
  };
  return { get: (p) => call('GET', p), post: (p, form, o) => call('POST', p, { form, ...o }), multi: (p, fd) => call('POST', p, { multipart: fd }) };
}

(async () => {
  const admin = client(), st = client(), anon = client();
  let r = await anon.get('/login'); ok(r.status === 200 && r.text.includes('Entrar'), 'página de login abre');
  r = await anon.get('/aluno'); ok(r.status === 302 && r.loc === '/login', 'área do aluno exige login');
  r = await anon.get('/admin'); ok(r.status === 302, 'admin exige login');

  r = await anon.post('/login', { email: 'admin@teste.com', password: 'errada123' }); ok(r.loc.startsWith('/login?err='), 'login com senha errada é recusado');
  r = await anon.post('/login', { email: 'admin@teste.com', password: 'x' }, { noOrigin: true }); ok(r.status === 403, 'POST sem Origin é bloqueado (CSRF)');
  r = await anon.post('/login', { email: 'admin@teste.com', password: 'x' }, { origin: 'https://evil.example' }); ok(r.status === 403, 'POST de outro site é bloqueado (CSRF)');

  r = await admin.post('/login', { email: 'admin@teste.com', password: 'SenhaAdmin123' }); ok(r.loc === '/admin', 'admin entra');
  r = await admin.get('/admin'); ok(r.status === 200 && r.text.includes('Painel do administrador'), 'painel abre');

  // curso
  r = await admin.post('/admin/cursos', { title: 'Interpretação da ISO 9001' }); const cid = (r.loc.match(/cursos\/(\d+)/) || [])[1]; ok(!!cid, 'curso criado id=' + cid);
  r = await admin.post('/admin/cursos/' + cid, { title: 'Interpretação da ISO 9001', category: 'Normas ISO', price_text: 'US$ 25', published: '1', color1: '#0B3C5D', color2: '#1F6F9F', description: 'Descrição.' }); ok(r.loc.includes('ok='), 'curso salvo e publicado');
  r = await admin.post(`/admin/cursos/${cid}/aulas`, { title: 'Aula <script>alert(1)</script>', duration: '10:00', video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', body: '## Tema\n- ponto 1\nTexto' }); ok(r.loc.includes('ok='), 'aula 1 criada (com tentativa de XSS no título)');
  r = await admin.post(`/admin/cursos/${cid}/aulas`, { title: 'Aula 2', video_url: 'javascript:alert(1)' }); ok(r.loc.includes('err='), 'link de vídeo perigoso é recusado');
  r = await admin.post(`/admin/cursos/${cid}/aulas`, { title: 'Aula 2', duration: '08:00', video_url: 'https://vimeo.com/123456789' }); ok(r.loc.includes('ok='), 'aula 2 criada');

  // PDF
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF');
  let fd = new FormData(); fd.append('title', 'ISO 9001 - Requisitos'); fd.append('lesson_id', ''); fd.append('file', new Blob([pdf], { type: 'application/pdf' }), 'iso9001.pdf');
  r = await admin.multi(`/admin/cursos/${cid}/materiais`, fd); ok(r.loc.includes('ok='), 'PDF enviado');
  fd = new FormData(); fd.append('title', 'Falso'); fd.append('file', new Blob([Buffer.from('<html>nao sou pdf</html>')], { type: 'application/pdf' }), 'falso.pdf');
  r = await admin.multi(`/admin/cursos/${cid}/materiais`, fd); ok(r.loc.includes('err='), 'arquivo que não é PDF é recusado');
  fd = new FormData(); fd.append('title', 'Exe'); fd.append('file', new Blob([pdf], { type: 'application/pdf' }), 'virus.exe');
  r = await admin.multi(`/admin/cursos/${cid}/materiais`, fd); ok(r.loc.includes('err='), 'extensão diferente de .pdf é recusada');
  r = await admin.get('/admin/cursos/' + cid); const mid = (r.text.match(/\/arquivo\/(\d+)/) || [])[1]; ok(!!mid, 'PDF aparece no curso id=' + mid);

  // prova
  r = await admin.post(`/admin/cursos/${cid}/prova`, { title: 'Avaliação final', pass_score: '70', max_attempts: '0' }); ok(r.loc.includes('ok='), 'prova configurada');
  const qs = [['A cláusula 6 da ISO 9001:2015 trata de:', 'Contexto\nPlanejamento\nOperação', '2'], ['Quantos requisitos? (teste)', 'Um\nDois', '1'], ['Terceira?', 'A\nB\nC', '3']];
  for (const [text, options, correct] of qs) { r = await admin.post(`/admin/cursos/${cid}/prova/perguntas`, { text, options, correct }); ok(r.loc.includes('ok='), 'questão criada'); }
  r = await admin.post(`/admin/cursos/${cid}/prova/perguntas`, { text: 'x', options: 'só uma', correct: '1' }); ok(r.loc.includes('err='), 'questão inválida é recusada');

  // aluno
  r = await admin.post('/admin/alunos', { name: 'Maria Aluna', email: 'maria@teste.com', password: '', course: cid, amount: '25', currency: 'USD', method: 'Transferência bancária' });
  const pw = (r.text.match(/Senha: ([A-Za-z0-9]+)/) || [])[1]; ok(r.status === 200 && !!pw, 'aluno criado com senha gerada');
  r = await admin.post('/admin/alunos', { name: 'Dup', email: 'MARIA@teste.com' }); ok(r.loc.includes('err='), 'e-mail duplicado é recusado');
  r = await admin.get('/admin/pagamentos'); ok(r.text.includes('US$ 25'), 'pagamento registrado');

  r = await st.post('/login', { email: 'maria@teste.com', password: pw }); ok(r.loc === '/aluno', 'aluno entra com a senha gerada');
  r = await st.get('/aluno'); ok(r.text.includes('Interpretação da ISO 9001'), 'aluno vê o curso liberado');
  r = await st.get('/admin'); ok(r.status === 403, 'aluno não acessa o painel admin');
  r = await st.get('/admin/alunos'); ok(r.status === 403, 'aluno não acessa lista de alunos');
  r = await st.get('/aluno/curso/' + cid); ok(r.status === 200, 'aluno abre o curso');
  ok(!r.text.includes('<script>alert(1)</script>') && r.text.includes('&lt;script&gt;'), 'XSS no título da aula foi neutralizado');
  const lids = [...r.text.matchAll(/\/aluno\/aula\/(\d+)/g)].map((m) => m[1]).filter((v, i, a) => a.indexOf(v) === i); ok(lids.length === 2, 'duas aulas listadas');
  r = await st.get('/aluno/aula/' + lids[0]); ok(r.text.includes('youtube-nocookie.com/embed/dQw4w9WgXcQ'), 'vídeo do YouTube incorporado em modo privado');
  r = await st.get('/arquivo/' + mid); ok(r.status === 200 && r.headers.get('content-type') === 'application/pdf' && r.text.startsWith('%PDF-'), 'aluno matriculado baixa o PDF');
  r = await anon.get('/arquivo/' + mid); ok(r.status === 302, 'visitante não baixa o PDF');
  r = await st.get('/aluno/prova/' + cid); ok(r.status === 302 && r.loc.includes('err='), 'prova bloqueada antes de concluir as aulas');
  r = await st.post('/aluno/aula/' + lids[0] + '/concluir', {}); ok(r.loc === '/aluno/aula/' + lids[1], 'concluir aula 1 vai para a aula 2');
  r = await st.post('/aluno/aula/' + lids[1] + '/concluir', {}); ok(r.loc.includes('/aluno/curso/' + cid), 'concluir aula 2 volta ao curso');
  r = await st.get('/aluno/prova/' + cid); ok(r.status === 200 && r.text.includes('Iniciar a prova'), 'prova liberada após as aulas (tela de início)');
  const takeExam = async (cl, courseId, pick) => {
    let x = await cl.post(`/aluno/prova/${courseId}/iniciar`, {});
    if (!x.loc.includes('/prova/tentativa/')) return { start: x };
    const taid = x.loc.match(/tentativa\/(\d+)/)[1];
    x = await cl.get(x.loc);
    const ids = [...x.text.matchAll(/name="q(\d+)"/g)].map((m) => m[1]).filter((v, i, a) => a.indexOf(v) === i);
    return { taid, ids, page: x.text, sub: async (map) => cl.post('/aluno/prova/tentativa/' + taid, map) };
  };
  const E1 = await takeExam(st, cid);
  ok(E1.page.includes('Questão 1') && !/correct|"correta"/i.test(E1.page.replace(/Questão|corretas/g, '')), 'prova iniciada e HTML não revela as respostas');
  const qids = E1.ids;
  // as questões foram criadas na ordem; achar por texto: sem embaralhar a ordem original (shuffle desligado)
  r = await E1.sub({ ['q' + qids[0]]: '0', ['q' + qids[1]]: '0', ['q' + qids[2]]: '0' }); const att1 = r.loc.match(/resultado\/(\d+)/)[1];
  r = await st.get('/aluno/resultado/' + att1); ok(r.text.includes('Não atingiu') && r.text.includes('33%'), 'reprovado com 33%');
  ok(!r.text.includes('resposta correta'), 'reprovado não vê o gabarito');
  r = await st.post('/aluno/prova/tentativa/' + E1.taid, { ['q' + qids[0]]: '1' }); ok(r.loc.includes('/resultado/'), 'reenviar tentativa já finalizada só mostra o resultado');
  r = await st.get('/aluno/curso/' + cid); ok(!r.text.includes('Parabéns'), 'sem aviso de conclusão antes de ser aprovado');
  const E2 = await takeExam(st, cid);
  r = await E2.sub({ ['q' + E2.ids[0]]: '1', ['q' + E2.ids[1]]: '0', ['q' + E2.ids[2]]: '2' }); const att2 = r.loc.match(/resultado\/(\d+)/)[1];
  r = await st.get('/aluno/resultado/' + att2); ok(r.text.includes('Aprovado') && r.text.includes('100%'), 'aprovado com 100%');
  r = await st.get('/aluno/curso/' + cid); ok(r.text.includes('Parabéns') && !r.text.includes('/certificado/'), 'conclusão registrada, sem certificado emitido pela plataforma');
  r = await anon.get('/certificado/QUALQUER'); ok(r.status === 404, 'a plataforma não tem página de certificado');
  r = await admin.get('/admin/resultados'); ok(r.text.includes('Alunos aptos ao certificado') && r.text.includes('Maria Aluna'), 'admin vê a lista de aptos ao certificado');

  // fórum
  r = await st.post(`/forum/curso/${cid}/topicos`, { title: 'Dúvida <b>x</b>', body: 'Como faço?' }); const tid = (r.loc.match(/topico\/(\d+)/) || [])[1]; ok(!!tid, 'aluno cria tópico');
  r = await admin.post(`/forum/topico/${tid}/respostas`, { body: 'Resposta do instrutor' }); ok(r.loc.includes('/forum/topico/'), 'admin responde');
  r = await st.get('/forum/topico/' + tid); ok(r.text.includes('Resposta do instrutor') && r.text.includes('Equipe') && r.text.includes('&lt;b&gt;'), 'aluno vê resposta da equipe e HTML escapado');
  r = await st.post(`/forum/topico/${tid}/excluir`, {}); ok(r.status === 403, 'aluno não exclui tópico');

  // segundo aluno sem matrícula
  r = await admin.post('/admin/alunos', { name: 'Joao', email: 'joao@teste.com', password: 'senha-do-joao' }); ok(r.status === 200, 'aluno 2 sem cursos');
  const j = client(); r = await j.post('/login', { email: 'joao@teste.com', password: 'senha-do-joao' });
  r = await j.get('/aluno/curso/' + cid); ok(r.status === 404, 'aluno sem matrícula não acessa o curso');
  r = await j.get('/arquivo/' + mid); ok(r.status === 404, 'aluno sem matrícula não baixa o PDF');
  r = await j.get('/aluno/aula/' + lids[0]); ok(r.status === 404, 'aluno sem matrícula não abre a aula');
  r = await j.get(`/forum/curso/${cid}`); ok(r.status === 404, 'aluno sem matrícula não vê o fórum');

  // bloqueio e troca de senha
  r = await admin.get('/admin/alunos'); const jid = (r.text.match(/alunos\/(\d+)">\s*<strong>Joao/) || [])[1] || (r.text.match(/alunos\/(\d+)"><strong>Joao/) || [])[1];
  ok(!!jid, 'achou id do Joao');
  r = await admin.post('/admin/alunos/' + jid, { name: 'Joao', email: 'joao@teste.com' }); ok(r.loc.includes('ok='), 'admin bloqueia aluno (active desmarcado)');
  r = await j.get('/aluno'); ok(r.status === 302, 'sessão do aluno bloqueado cai');
  const j2 = client(); r = await j2.post('/login', { email: 'joao@teste.com', password: 'senha-do-joao' }); ok(r.loc.includes('err='), 'aluno bloqueado não consegue entrar');
  r = await st.post('/conta', { current: pw, password: 'novaSenha123', password2: 'novaSenha123' }); ok(r.loc.includes('ok='), 'aluno troca a própria senha');
  const st2 = client(); r = await st2.post('/login', { email: 'maria@teste.com', password: 'novaSenha123' }); ok(r.loc === '/aluno', 'login com a senha nova');


  // ================= IDIOMAS =================
  const withLang = async (l, p) => { const x = await fetch(BASE + p, { headers: { cookie: 'lang=' + l }, redirect: 'manual' }); return x.text(); };
  let rr = await fetch(BASE + '/idioma/en?volta=/login', { redirect: 'manual' });
  ok(rr.status === 302 && rr.headers.get('location') === '/login' && /lang=en/.test(rr.headers.get('set-cookie') || ''), 'botão de idioma grava o cookie e volta');
  rr = await fetch(BASE + '/idioma/es?volta=//evil.example', { redirect: 'manual' }); ok(rr.headers.get('location') === '/', 'redirecionamento externo no idioma é barrado');
  rr = await fetch(BASE + '/idioma/xx', { redirect: 'manual' }); ok(!/lang=xx/.test(rr.headers.get('set-cookie') || ''), 'idioma inválido não grava cookie');
  let t = await withLang('en', '/login'); ok(t.includes('<html lang="en">') && t.includes('Sign in') && t.includes('Academia Unicert Global'), 'login em inglês com a marca Academia Unicert Global');
  t = await withLang('es', '/login'); ok(t.includes('<html lang="es">') && t.includes('Iniciar sesión'), 'login em espanhol');
  t = await withLang('pt', '/login'); ok(t.includes('Entrar') && t.includes('>ES<') && t.includes('>EN<') && t.includes('>PT<'), 'login em português com seletor PT/ES/EN');
  rr = await fetch(BASE + '/login', { headers: { 'accept-language': 'en-US,en;q=0.9' } }); t = await rr.text(); ok(t.includes('Sign in'), 'idioma detectado pelo navegador');
  ok(!/Cursos gravados|cursos gravados/.test(t), 'plataforma não se apresenta como "cursos gravados"');

  // ================= CURSO 2: híbrido, exercícios, aula ao vivo, regras da prova =================
  r = await admin.post('/admin/cursos', { title: 'Auditor Interno ISO 9001' }); const c2 = (r.loc.match(/cursos\/(\d+)/) || [])[1]; ok(!!c2, 'curso 2 criado');
  const saveC2 = (extra) => admin.post('/admin/cursos/' + c2, Object.assign({ title: 'Auditor Interno ISO 9001', category: 'Auditoria', price_text: 'US$ 100', published: '1', modality: 'hybrid', lang: 'pt', weight_exam: '70', min_attendance: '100', color1: '#14532D', color2: '#1E7A44', description: 'Curso híbrido.' }, extra || {}));
  r = await saveC2({ sequential: '1' }); ok(r.loc.includes('ok='), 'curso 2 salvo: híbrido, presença 100%, aulas em sequência');
  await admin.post(`/admin/cursos/${c2}/aulas`, { title: 'C2 Aula 1' }); await admin.post(`/admin/cursos/${c2}/aulas`, { title: 'C2 Aula 2' });
  r = await admin.post(`/admin/cursos/${c2}/prova`, { title: 'Prova do auditor', pass_score: '70', max_attempts: '3', grading_method: 'highest', time_limit: '5', wait_hours: '0', shuffle: '1' }); ok(r.loc.includes('ok='), 'prova com limite de tempo, 3 tentativas e embaralhamento');
  for (const [text, options, correct] of [['P1', 'a\nb\nc', '1'], ['P2', 'a\nb\nc', '2'], ['P3', 'a\nb\nc', '3'], ['P4', 'a\nb', '2']]) await admin.post(`/admin/cursos/${c2}/prova/perguntas`, { text, options, correct });
  r = await admin.post(`/admin/cursos/${c2}/exercicios`, { title: 'Plano de auditoria', instructions: 'Monte um plano de auditoria.\n- escopo\n- critérios', pass_score: '60', required: '1', due_local: '2020-01-01T10:00', tzoffset: '0' }); ok(r.loc.includes('ok='), 'exercício obrigatório criado (com prazo vencido)');
  r = await admin.post(`/admin/cursos/${c2}/exercicios`, { title: 'Reflexão', instructions: 'Escreva uma reflexão.', pass_score: '50' }); ok(r.loc.includes('ok='), 'exercício opcional criado');
  r = await admin.post(`/admin/cursos/${c2}/exercicios`, { title: '', instructions: 'x' }); ok(r.loc.includes('err='), 'exercício sem título é recusado');
  r = await admin.get(`/admin/cursos/${c2}/exercicios`); const aids = [...r.text.matchAll(/\/admin\/exercicios\/(\d+)/g)].map((m) => m[1]).filter((v, i, a) => a.indexOf(v) === i); ok(aids.length === 2, 'dois exercícios listados');
  // aula ao vivo: uma já realizada (2020) e uma futura
  r = await admin.post(`/admin/cursos/${c2}/aovivo`, { title: 'Encontro 1', starts_local: '2020-03-10T19:00', tzoffset: '180', duration_min: '90', url: 'https://meet.example.com/abc' }); ok(r.loc.includes('ok='), 'aula ao vivo (passada) agendada');
  r = await admin.post(`/admin/cursos/${c2}/aovivo`, { title: 'Encontro 2', starts_local: '2099-03-10T19:00', tzoffset: '0', duration_min: '60', url: 'javascript:alert(1)' }); ok(r.loc.includes('err='), 'link perigoso na aula ao vivo é recusado');
  r = await admin.post(`/admin/cursos/${c2}/aovivo`, { title: 'Encontro 2', starts_local: '2099-03-10T19:00', tzoffset: '0', duration_min: '60', url: 'https://meet.example.com/xyz' }); ok(r.loc.includes('ok='), 'aula ao vivo (futura) agendada');
  r = await admin.get(`/admin/cursos/${c2}/aovivo`); ok(r.text.includes('2020-03-10 22:00:00 UTC'), 'horário local convertido para UTC (19:00 com +3h = 22:00 UTC)');
  const sids = [...r.text.matchAll(/\/admin\/aovivo\/(\d+)/g)].map((m) => m[1]).filter((v, i, a) => a.indexOf(v) === i);
  r = await admin.get('/admin/alunos'); const mid2 = (r.text.match(/alunos\/(\d+)"[^>]*>\s*<strong>Maria/) || r.text.match(/alunos\/(\d+)">Maria/) || [])[1];
  ok(!!mid2, 'achou id da Maria'); r = await admin.post(`/admin/alunos/${mid2}/matriculas`, { course: c2 }); ok(r.loc.includes('ok='), 'Maria matriculada no curso 2');
  const m = client(); r = await m.post('/login', { email: 'maria@teste.com', password: 'novaSenha123' });
  r = await m.get('/aluno/curso/' + c2); ok(r.status === 200 && r.text.includes('Híbrido') && r.text.includes('Aulas ao vivo') && r.text.includes('Exercícios práticos') && r.text.includes('https://meet.example.com/xyz'), 'aluno vê modalidade híbrida, aulas ao vivo e exercícios');
  ok(r.text.includes('Presença mínima nas aulas ao vivo: 100%') && r.text.includes('Ser aprovado nos exercícios obrigatórios'), 'checklist de requisitos do certificado aparece');
  const l2 = [...r.text.matchAll(/\/aluno\/aula\/(\d+)/g)].map((x) => x[1]).filter((v, i, a) => a.indexOf(v) === i);
  r = await m.get('/aluno/aula/' + l2[1]); ok(r.status === 302 && r.loc.includes('err='), 'aula 2 bloqueada até concluir a aula 1 (sequência)');
  r = await m.post('/aluno/aula/' + l2[1] + '/concluir', {}); ok(r.loc.includes('err='), 'concluir aula 2 antes da 1 é recusado');
  await m.post('/aluno/aula/' + l2[0] + '/concluir', {}); await m.post('/aluno/aula/' + l2[1] + '/concluir', {});
  // prova com regras
  const X1 = await takeExam(m, c2); ok(X1.page.includes('data-deadline') && X1.ids.length === 4, 'prova cronometrada com 4 questões embaralhadas');
  ok(!(await m.post('/aluno/prova/' + c2 + '/iniciar', {})).loc.includes('err='), 'iniciar de novo retoma a tentativa aberta');
  // gabarito pela lógica: P1=op0,P2=op1,P3=op2,P4=op1 (índices originais). Como embaralha, enviamos por texto da questão ao admin? usamos mapa pelo texto exibido
  const txt = X1.page; const byText = {}; for (const mm of txt.matchAll(/<p><strong>(P\d)<\/strong><\/p>[\s\S]*?(?=<fieldset|<button)/g)) byText[mm[1]] = mm[0];
  const qidOf = (name) => (byText[name].match(/name="q(\d+)"/) || [])[1];
  r = await X1.sub({ ['q' + qidOf('P1')]: '0', ['q' + qidOf('P2')]: '1', ['q' + qidOf('P3')]: '2', ['q' + qidOf('P4')]: '1' });
  r = await m.get(r.loc); ok(r.text.includes('100%') && r.text.includes('Aprovado'), 'prova embaralhada corrigida pelas alternativas originais (100%)');
  r = await m.get('/aluno/curso/' + c2); ok(!r.text.includes('Parabéns'), 'passou na prova mas sem conclusão: faltam exercícios e presença');
  // tempo esgotado: recua o início da tentativa no banco
  const { db } = require('../lib/db');
  const X2 = await takeExam(m, c2); db.prepare("UPDATE attempts SET created_at=datetime('now','-30 minutes') WHERE id=?").run(X2.taid);
  r = await m.post('/aluno/prova/tentativa/' + X2.taid, { ['q' + X2.ids[0]]: '0' }); r = await m.get(r.loc); ok(r.text.includes('Tempo esgotado'), 'envio depois do tempo limite é tratado como tempo esgotado');
  const X3 = await takeExam(m, c2); r = await m.post(`/aluno/prova/${c2}/iniciar`, {}); ok(!X3.start, 'terceira tentativa permitida');
  db.prepare("UPDATE attempts SET created_at=datetime('now','-30 minutes') WHERE id=?").run(X3.taid);
  r = await m.get('/aluno/prova/tentativa/' + X3.taid); ok(r.status === 302 && r.loc.includes('/resultado/'), 'abrir tentativa vencida a finaliza');
  r = await m.post(`/aluno/prova/${c2}/iniciar`, {}); ok(r.loc.includes('err='), 'limite de 3 tentativas respeitado');
  r = await m.get('/aluno/curso/' + c2 + '/notas'); ok(r.text.includes('Prova final') && r.text.includes('100%'), 'nota da prova = melhor nota (100%) mesmo com tentativas piores depois');
  // exercícios
  r = await m.get('/aluno/exercicio/' + aids[0]); ok(r.status === 200 && r.text.includes('Plano de auditoria') && r.text.includes('<li>escopo</li>'), 'aluno abre o exercício com instruções formatadas');
  r = await m.post('/aluno/exercicio/' + aids[0], { body: '' }); ok(r.loc.includes('err='), 'envio vazio é recusado');
  let f2 = new FormData(); f2.append('body', 'x'); f2.append('file', new Blob(['MZ'], { type: 'application/octet-stream' }), 'virus.exe');
  r = await m.multi('/aluno/exercicio/' + aids[0], f2); ok(r.loc.includes('err='), 'arquivo .exe no exercício é recusado');
  f2 = new FormData(); f2.append('body', 'Meu plano:\n- escopo X'); f2.append('file', new Blob([pdf], { type: 'application/pdf' }), 'plano.pdf');
  r = await m.multi('/aluno/exercicio/' + aids[0], f2); ok(r.loc.includes('ok='), 'exercício enviado com texto e PDF');
  r = await m.get('/aluno/exercicio/' + aids[0]); ok(r.text.includes('Enviado, aguardando correção') && r.text.includes('atraso') && !r.text.includes('Enviar exercício'), 'status "aguardando correção", marcado com atraso, sem reenvio');
  const subId = (r.text.match(/\/entrega\/(\d+)\/arquivo/) || [])[1]; ok(!!subId, 'arquivo da entrega listado');
  r = await m.get('/entrega/' + subId + '/arquivo'); ok(r.status === 200 && r.text.startsWith('%PDF-') && /attachment/.test(r.headers.get('content-disposition')), 'dono baixa a própria entrega (attachment)');
  r = await j.get('/entrega/' + subId + '/arquivo'); ok(r.status !== 200, 'outro aluno não baixa a entrega');
  r = await anon.get('/entrega/' + subId + '/arquivo'); ok(r.status === 302, 'visitante não baixa a entrega');
  r = await admin.get('/admin/entregas'); ok(r.text.includes('Maria Aluna') && r.text.includes('Plano de auditoria'), 'entrega aparece na fila do admin');
  r = await admin.get('/admin'); ok(/Entregas para corrigir/.test(r.text), 'painel mostra entregas para corrigir');
  r = await admin.post('/admin/entregas/' + subId + '/avaliar', { acao: 'approve', score: '50', feedback: 'fraco' }); ok(r.loc.includes('err='), 'aprovar abaixo da nota mínima é recusado');
  r = await admin.post('/admin/entregas/' + subId + '/avaliar', { acao: 'return', score: '', feedback: '' }); ok(r.loc.includes('err='), 'devolver exige comentário');
  r = await admin.post('/admin/entregas/' + subId + '/avaliar', { acao: 'return', score: '40', feedback: 'Faltou o critério de auditoria.' }); ok(r.loc.includes('ok='), 'admin devolve para refazer');
  r = await m.get('/aluno/exercicio/' + aids[0]); ok(r.text.includes('Devolvido para refazer') && r.text.includes('Faltou o critério') && r.text.includes('Enviar de novo'), 'aluno vê o comentário e pode reenviar');
  r = await m.post('/aluno/exercicio/' + aids[0], { body: 'Plano revisado com critérios.' }); ok(r.loc.includes('ok='), 'reenvio aceito');
  r = await m.get('/aluno/exercicio/' + aids[0]); const sub2 = [...r.text.matchAll(/Envio (\d)/g)].length; ok(sub2 >= 2 && r.text.includes('Envio 2'), 'histórico guarda os dois envios');
  r = await admin.get('/admin/exercicios/' + aids[0]); const subId2 = [...r.text.matchAll(/\/admin\/entregas\/(\d+)/g)].map((x) => x[1]).sort((a, b) => b - a)[0];
  r = await admin.post('/admin/entregas/' + subId + '/avaliar', { acao: 'approve', score: '90' }); ok(r.loc.includes('err='), 'envio antigo não pode mais ser corrigido');
  r = await admin.post('/admin/entregas/' + subId2 + '/avaliar', { acao: 'approve', score: '80', feedback: 'Bom.' }); ok(r.loc.includes('ok='), 'admin aprova o segundo envio com nota 80');
  r = await m.get('/aluno/curso/' + c2); ok(!r.text.includes('Parabéns'), 'ainda sem conclusão: falta a presença');
  r = await m.post('/aluno/exercicio/' + aids[0], { body: 'de novo' }); ok(r.loc.includes('err='), 'exercício aprovado não aceita novo envio');
  // presença
  r = await admin.post(`/admin/aovivo/${sids[0]}/presenca`, { u: mid2 }); ok(r.loc.includes('ok='), 'admin marca presença da Maria');
  r = await m.get('/aluno/curso/' + c2); ok(r.text.includes('Parabéns') && r.text.includes('Classificação final: 94%'), 'curso concluído ao cumprir todos os requisitos, com nota final 94% (70% prova 100 + 30% exercício 80)');
  r = await admin.get('/admin/resultados/aptos.csv'); ok(r.status === 200 && /text\/csv/.test(r.headers.get('content-type')) && r.text.includes('Maria Aluna') && r.text.includes('94'), 'CSV de aptos ao certificado com nota final');
  // notas
  r = await admin.get(`/admin/cursos/${c2}/notas`); ok(r.text.includes('Maria Aluna') && r.text.includes('94%'), 'boletim do admin mostra a nota final');
  r = await admin.get(`/admin/cursos/${c2}/notas.csv`); ok(r.status === 200 && /text\/csv/.test(r.headers.get('content-type')) && r.text.includes('Maria Aluna') && r.text.includes('Maria Aluna'), 'CSV de notas');
  r = await m.get('/aluno/curso/' + c2 + '/notas'); ok(r.text.includes('94%') && r.text.includes('Plano de auditoria'), 'aluno vê o próprio boletim');
  r = await j.get('/aluno/curso/' + c2 + '/notas'); ok(r.status === 404 || r.status === 302, 'quem não está matriculado não vê o boletim');
  r = await admin.post(`/admin/cursos/${c2}/alunos/${mid2}/zerar-tentativas`, {}); ok(r.loc.includes('ok='), 'admin zera tentativas da prova');
  r = await m.get('/aluno/prova/' + c2); ok(r.text.includes('Iniciar a prova'), 'aluno pode refazer após zerar');
  // wait_hours
  await admin.post(`/admin/cursos/${c2}/prova`, { title: 'Prova do auditor', pass_score: '70', max_attempts: '0', grading_method: 'last', time_limit: '0', wait_hours: '2', shuffle: '' });
  const W1 = await takeExam(m, c2); await W1.sub({ ['q' + W1.ids[0]]: '0' });
  r = await m.post(`/aluno/prova/${c2}/iniciar`, {}); ok(r.loc.includes('err='), 'espera mínima entre tentativas respeitada');
  // um curso não publicado não aparece
  r = await saveC2({ published: '' }); r = await m.get('/aluno/curso/' + c2); ok(r.status === 404, 'curso despublicado some para o aluno');
  r = await admin.post(`/admin/cursos/${c2}/excluir`, {}); ok(r.loc.includes('ok='), 'excluir curso remove também exercícios e entregas');

  // ================= FORMULÁRIO DE MATRÍCULA =================
  r = await anon.get('/matricula'); ok(r.status === 200 && r.text.includes('Formulário de matrícula') && r.text.includes('Interpretação da ISO 9001'), 'formulário público lista cursos publicados');
  rr = await fetch(BASE + '/matricula', { headers: { cookie: 'lang=en' } }); t = await rr.text(); ok(t.includes('Enrollment form'), 'formulário em inglês');
  r = await anon.post('/matricula', { name: 'Ana', email: 'x', phone: '1', country: '', course: cid, consent: '1' }); ok(r.loc.includes('err='), 'dados inválidos são recusados');
  r = await anon.post('/matricula', { name: 'Ana Candidata', email: 'ana@teste.com', phone: '+244900000000', country: 'Angola', consent: '1' }); ok(r.loc.includes('err='), 'sem curso é recusado');
  r = await anon.post('/matricula', { name: 'Ana Candidata', email: 'ana@teste.com', phone: '+244900000000', country: 'Angola', course: cid }); ok(r.loc.includes('err='), 'sem autorização é recusado');
  r = await anon.post('/matricula', { name: 'Ana Candidata', email: 'ana@teste.com', phone: '+244900000000', country: 'Angola', course: cid, consent: '1', message: '<b>oi</b>' }, {}); ok(r.loc === '/matricula/enviada', 'pedido de matrícula enviado');
  r = await anon.post('/matricula', { name: 'Robo', email: 'r@teste.com', phone: '123456', country: 'X', course: cid, consent: '1', website: 'http://spam' }); ok(r.loc === '/matricula/enviada', 'robô (honeypot) recebe sucesso falso');
  r = await anon.post('/matricula', { name: 'Ana', email: 'a@a.com', phone: '123456', country: 'X', course: cid, consent: '1' }, { origin: 'https://evil.example' }); ok(r.status === 403, 'formulário de outro site é bloqueado');
  r = await admin.get('/admin/matriculas'); ok(r.text.includes('Ana Candidata') && !r.text.includes('Robo'), 'admin vê só o pedido real');
  const rid = (r.text.match(/matriculas\/(\d+)"/) || [])[1]; ok(!!rid, 'achou o pedido');
  r = await admin.get('/admin/matriculas/' + rid); ok(r.text.includes('&lt;b&gt;oi') && r.text.includes('Aprovar e criar o acesso'), 'mensagem escapada e formulário de aprovação');
  r = await admin.post(`/admin/matriculas/${rid}/aprovar`, {}); ok(r.loc.includes('err='), 'aprovar sem curso é recusado');
  r = await admin.post(`/admin/matriculas/${rid}/aprovar`, { course: cid, amount: '25', currency: 'USD', method: 'Transferência bancária' });
  const apw = (r.text.match(/Senha: ([A-Za-z0-9]+)/) || [])[1]; ok(r.status === 200 && !!apw, 'aprovação cria o aluno e mostra a senha');
  const an = client(); r = await an.post('/login', { email: 'ana@teste.com', password: apw }); ok(r.loc.includes('/conta'), 'Ana entra e é obrigada a trocar a senha');
  r = await admin.post(`/admin/matriculas/${rid}/aprovar`, { course: cid }); ok(r.loc.includes('err='), 'pedido já tratado não aprova de novo');
  r = await anon.post('/matricula', { name: 'Ana Candidata', email: 'ana@teste.com', phone: '+244900000000', country: 'Angola', course: cid, consent: '1' });
  r = await admin.get('/admin/matriculas'); const rid2 = (r.text.match(/matriculas\/(\d+)"/) || [])[1];
  r = await admin.post(`/admin/matriculas/${rid2}/aprovar`, { course: cid }); ok(r.loc.includes('/admin/alunos/') && r.loc.includes('ok='), 'e-mail já existente: só libera os cursos na conta existente');
  r = await anon.post('/matricula', { name: 'Recusado', email: 'rec@teste.com', phone: '123456', country: 'X', course: cid, consent: '1' });
  r = await admin.get('/admin/matriculas'); const rid3 = (r.text.match(/matriculas\/(\d+)"/) || [])[1];
  r = await admin.post(`/admin/matriculas/${rid3}/recusar`, { admin_note: 'duplicado' }); ok(r.loc.includes('ok='), 'admin recusa pedido');
  r = await st.get('/admin/matriculas'); ok(r.status === 403, 'aluno não vê os pedidos de matrícula');
  r = await anon.get('/admin/matriculas'); ok(r.status === 302, 'visitante não vê os pedidos de matrícula');
  for (let i = 0; i < 6; i++) r = await anon.post('/matricula', { name: 'Spam ' + i, email: `s${i}@teste.com`, phone: '123456', country: 'X', course: cid, consent: '1' });
  ok(r.loc.includes('err='), 'limite de envios por hora contra spam');

  console.log(fails ? `\n${fails} FALHA(S)` : '\nTUDO CERTO');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
