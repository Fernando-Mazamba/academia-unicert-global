'use strict';
// Teste: módulos, envio de arquivos (PDF/imagem/vídeo), exibição ao aluno e verificador de certificados.
// Uso: node tests/smoke-content.js http://localhost:3111  (admin@teste.com / SenhaAdmin123)
const BASE = process.argv[2] || 'http://localhost:3111';
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FALHOU:', m); } else console.log('ok    :', m); };
function client() {
  let sid = '';
  const call = async (method, path, { form, multipart, headers: h = {} } = {}) => {
    const headers = { origin: BASE, ...h };
    if (sid) headers.cookie = 'sid=' + sid;
    let body;
    if (form) { headers['content-type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(form).toString(); }
    if (multipart) body = multipart;
    const res = await fetch(BASE + path, { method, headers, body, redirect: 'manual' });
    for (const c of (res.headers.getSetCookie ? res.headers.getSetCookie() : [])) { const m = c.match(/^sid=([^;]*)/); if (m) sid = m[1]; }
    const buf = Buffer.from(await res.arrayBuffer());
    return { status: res.status, loc: res.headers.get('location') || '', text: buf.toString('utf8'), buf, headers: res.headers };
  };
  return { get: (p, h) => call('GET', p, { headers: h }), post: (p, form) => call('POST', p, { form }), multi: (p, fd) => call('POST', p, { multipart: fd }) };
}
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000001e221bc330000000049454e44ae426082', 'hex');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF');
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(2000, 7)]);

(async () => {
  const admin = client(), st = client(), anon = client();
  let r = await admin.post('/login', { email: 'admin@teste.com', password: 'SenhaAdmin123' }); ok(r.loc === '/admin', 'admin entra');
  r = await admin.post('/admin/cursos', { title: 'Curso com módulos' }); const cid = (r.loc.match(/cursos\/(\d+)/) || [])[1]; ok(!!cid, 'curso criado');
  await admin.post('/admin/cursos/' + cid, { title: 'Curso com módulos', published: '1', color1: '#0B3C5D', color2: '#1F6F9F', modality: 'async', lang: 'pt', weight_exam: '70', min_attendance: '0' });

  // módulos
  r = await admin.post(`/admin/cursos/${cid}/modulos`, { title: 'Módulo 1 - Introdução' }); ok(r.loc.includes('ok='), 'módulo 1 criado');
  r = await admin.post(`/admin/cursos/${cid}/modulos`, { title: 'Módulo 2 - Requisitos' }); ok(r.loc.includes('ok='), 'módulo 2 criado');
  r = await admin.get(`/admin/cursos/${cid}/conteudo`); ok(r.status === 200 && r.text.includes('Montar curso') && r.text.includes('Módulo 2 - Requisitos'), 'montador de curso abre');
  const mids = [...r.text.matchAll(/\/admin\/modulos\/(\d+)\/aulas/g)].map((m) => m[1]); ok(mids.length === 2, 'dois módulos listados');
  r = await admin.post(`/admin/modulos/${mids[0]}/aulas`, { title: 'Aula 1.1' }); const l1 = (r.loc.match(/aulas\/(\d+)/) || [])[1]; ok(!!l1, 'aula criada dentro do módulo 1');
  r = await admin.post(`/admin/modulos/${mids[1]}/aulas`, { title: 'Aula 2.1' }); const l2 = (r.loc.match(/aulas\/(\d+)/) || [])[1]; ok(!!l2, 'aula criada dentro do módulo 2');
  r = await admin.post(`/admin/modulos/${mids[1]}/aulas`, { title: 'Aula 2.2' }); const l3 = (r.loc.match(/aulas\/(\d+)/) || [])[1];
  r = await admin.post(`/admin/aulas/${l3}/mover`, { dir: 'up' }); ok(r.status === 302, 'mover aula dentro do módulo');
  r = await admin.get(`/admin/aulas/${l1}`); ok(r.status === 200 && r.text.includes('Materiais da aula') && r.text.includes('data-dropzone'), 'página da aula com área de envio');

  // uploads
  let fd = new FormData(); fd.append('lesson_id', l1);
  fd.append('files', new Blob([PDF]), 'norma.pdf'); fd.append('files', new Blob([PNG]), 'esquema.png'); fd.append('files', new Blob([MP4]), 'aula.mp4');
  r = await admin.multi(`/admin/cursos/${cid}/arquivos`, fd); ok(r.loc.includes('ok=') && decodeURIComponent(r.loc).includes('3 arquivo'), 'PDF + imagem + vídeo enviados de uma vez');
  fd = new FormData(); fd.append('lesson_id', l1); fd.append('files', new Blob([Buffer.from('MZ evil')]), 'virus.exe'); r = await admin.multi(`/admin/cursos/${cid}/arquivos`, fd); ok(r.loc.includes('err='), '.exe é recusado');
  fd = new FormData(); fd.append('lesson_id', l1); fd.append('files', new Blob([Buffer.from('<script>alert(1)</script>')]), 'falso.png'); r = await admin.multi(`/admin/cursos/${cid}/arquivos`, fd); ok(r.loc.includes('err='), 'PNG falso é recusado (confere os bytes)');
  fd = new FormData(); fd.append('lesson_id', ''); fd.append('files', new Blob([PDF]), 'geral.pdf'); r = await admin.multi(`/admin/cursos/${cid}/arquivos`, fd); ok(r.loc.includes('ok='), 'material geral do curso enviado');
  r = await admin.get(`/admin/aulas/${l1}`); const ids = [...r.text.matchAll(/\/arquivo\/(\d+)/g)].map((m) => m[1]); const uniq = [...new Set(ids)]; ok(uniq.length === 3, 'três arquivos listados na aula');

  // aluno
  r = await admin.post('/admin/alunos', { name: 'Aluno Teste', email: 'aluno@teste.com', password: 'AlunoTeste123', course: cid });
  r = await admin.get('/admin/alunos'); const sid = (r.text.match(/\/admin\/alunos\/(\d+)"[^>]*>\s*(?:<strong>)?Aluno Teste/) || r.text.match(/alunos\/(\d+)[^]*?Aluno Teste/) || [])[1]; ok(!!sid, 'aluno criado e matriculado id=' + sid);
  r = await st.post('/login', { email: 'aluno@teste.com', password: 'AlunoTeste123' });
  r = await st.get(`/aluno/curso/${cid}`); ok(r.status === 200 && r.text.includes('Módulo 1 - Introdução') && r.text.includes('Módulo 2 - Requisitos') && r.text.includes('class="mod-head"'), 'aluno vê as aulas agrupadas por módulo');
  ok(r.text.includes('geral.pdf') || r.text.includes('geral'), 'aluno vê o material geral');
  r = await st.get(`/aluno/aula/${l1}`); ok(r.status === 200 && r.text.includes('<video controls') && r.text.includes('class="gallery"') && r.text.includes('norma'), 'aula mostra vídeo, imagem e PDF');
  const vid = [...r.text.matchAll(/<video[^>]*src="\/arquivo\/(\d+)"/g)].map((m) => m[1])[0];
  const img = [...r.text.matchAll(/<img src="\/arquivo\/(\d+)"/g)].map((m) => m[1])[0];
  r = await st.get('/arquivo/' + img); ok(r.status === 200 && r.headers.get('content-type') === 'image/png' && r.buf.equals(PNG), 'imagem servida com o tipo certo');
  r = await st.get('/arquivo/' + vid, { range: 'bytes=0-99' }); ok(r.status === 206 && r.buf.length === 100 && r.headers.get('content-type') === 'video/mp4', 'vídeo aceita Range (avançar/voltar)');
  r = await anon.get('/arquivo/' + vid); ok(r.status === 302, 'arquivo exige login');
  const other = client(); await admin.post('/admin/alunos', { name: 'Outro', email: 'outro@teste.com', password: 'OutroAluno123' }); await other.post('/login', { email: 'outro@teste.com', password: 'OutroAluno123' });
  r = await other.get('/arquivo/' + vid); ok(r.status === 404, 'aluno não matriculado não acessa o arquivo');
  r = await admin.post(`/admin/aulas/${l1}`, { title: 'Aula 1.1', module_id: mids[1], duration: '', video_url: '', body: '' }); ok(r.loc.includes('ok='), 'aula movida para outro módulo');

  // certificados
  r = await admin.get('/admin/certificados'); ok(r.status === 200 && r.text.includes('Registrar certificado manualmente'), 'tela de certificados abre');
  r = await admin.post('/admin/certificados/registrar', { user_id: sid, course_id: cid, issued_on: '2026-12-03', hours: '40 horas' }); const cert = (r.loc.match(/certificados\/(\d+)/) || [])[1]; ok(!!cert, 'certificado registrado');
  r = await admin.get('/admin/certificados/' + cert); const code = (r.text.match(/[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}/) || [])[0]; ok(!!code && r.text.includes('<svg'), 'código e QR gerados: ' + code);
  r = await anon.get('/verificar'); ok(r.status === 200 && r.text.includes('Verificar certificado'), 'verificador abre sem login');
  r = await anon.get('/verificar/' + code); ok(r.status === 200 && r.text.includes('Certificado válido') && r.text.includes('Aluno Teste') && r.text.includes('40 horas'), 'código válido mostra titular e curso');
  r = await anon.get('/verificar/' + code.toLowerCase().replace(/-/g, '')); ok(r.text.includes('Certificado válido'), 'aceita minúsculas e sem hífens');
  r = await anon.get('/verificar/AAAA-BBBB-CCCC'); ok(r.status === 200 && r.text.includes('não encontrado'), 'código inexistente é informado');
  r = await anon.post('/verificar', { code: ' ' + code + ' ' }); ok(r.loc === '/verificar/' + code, 'formulário redireciona para o código');
  r = await anon.get('/verificar/<script>'); ok(!r.text.includes('<script>alert') && r.text.includes('não encontrado'), 'entrada maliciosa não quebra a página');
  r = await anon.get(`/verificar/${code}/qr.svg`); ok(r.status === 200 && r.headers.get('content-type').includes('svg'), 'QR em SVG');
  r = await anon.get(`/verificar/${code}/qr.png`); ok(r.status === 200 && r.buf.slice(1, 4).toString() === 'PNG', 'QR em PNG');
  r = await anon.get('/admin/certificados'); ok(r.status === 302, 'gestão de certificados exige login de admin');
  r = await st.get('/admin/certificados'); ok(r.status !== 200, 'aluno não acessa gestão de certificados');
  r = await st.get(`/aluno/curso/${cid}`); ok(r.status === 200, 'curso do aluno segue abrindo');
  r = await admin.post(`/admin/certificados/${cert}/revogar`, {}); ok(r.loc.includes('ok='), 'certificado revogado');
  r = await anon.get('/verificar/' + code); ok(r.text.includes('Certificado revogado') && !r.text.includes('Aluno Teste'), 'revogado não mostra dados do titular');
  await admin.post(`/admin/certificados/${cert}/reativar`, {});
  r = await admin.get('/admin/certificados.csv'); ok(r.text.includes(code), 'CSV de emitidos');
  r = await admin.post(`/admin/modulos/${mids[0]}/excluir`, {}); ok(r.loc.includes('ok='), 'módulo excluído mantém as aulas');
  console.log(fails ? `\n${fails} FALHA(S)` : '\nTUDO CERTO');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
