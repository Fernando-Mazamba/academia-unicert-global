'use strict';
// Foto de perfil, presença (tempo online), botão do tutor e formulário de nova matrícula.
// Uso: DATA_DIR=<pasta do servidor> node tests/smoke-extras.js http://localhost:PORT  (admin admin@teste.com / SenhaAdmin123)
const fs = require('fs');
const zlib = require('zlib');
const BASE = process.argv[2] || 'http://localhost:3000';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'ok    : ' : 'FALHOU: ') + m); if (!c) fails++; };
function client() {
  let cookie = '';
  const call = async (method, url, body, extra = {}) => {
    const headers = Object.assign({ Origin: BASE, Cookie: cookie }, extra);
    let payload = body;
    if (body && !(body instanceof FormData)) { payload = new URLSearchParams(body).toString(); headers['Content-Type'] = 'application/x-www-form-urlencoded'; }
    const r = await fetch(BASE + url, { method, headers, body: payload, redirect: 'manual' });
    (r.headers.getSetCookie() || []).forEach((c) => { const kv = c.split(';')[0]; if (kv.endsWith('=')) cookie = cookie.replace(new RegExp(kv.split('=')[0] + '=[^;]*;? ?'), ''); else cookie = (cookie ? cookie + '; ' : '') + kv; });
    return { status: r.status, loc: r.headers.get('location') || '', text: r.status === 200 ? await r.text() : '', type: r.headers.get('content-type') || '', buf: r };
  };
  return { get: (u) => call('GET', u), post: (u, b, e) => call('POST', u, b, e), cookie: () => cookie };
}
function png() {
  const crc = (b) => { let c, x = ~0; for (const v of b) { c = (x ^ v) & 255; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; x = (x >>> 8) ^ c; } return ~x >>> 0; };
  const ch = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(4, 0); ihdr.writeUInt32BE(4, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.concat(Array.from({ length: 4 }, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(12, 120)])));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ch('IHDR', ihdr), ch('IDAT', zlib.deflateSync(raw)), ch('IEND', Buffer.alloc(0))]);
}
(async () => {
  const admin = client();
  let r = await admin.post('/login', { email: 'admin@teste.com', password: 'SenhaAdmin123' }); ok(r.status === 302, 'admin entra');
  // tutor
  r = await admin.post('/admin/configuracoes', { platform_name: 'Academia Unicert Global', support_contact: '', tutor_name: 'Tutor Teste', tutor_whatsapp: '+595 981 123-456', tutor_phone: '+595 981 123 456', tutor_email: 'tutor@exemplo.com' }); ok(r.loc.includes('ok='), 'dados do tutor salvos');
  // nova matrícula (aluno novo)
  r = await admin.post('/admin/cursos', { title: 'Curso Extras' }); const cid = (r.loc.match(/cursos\/(\d+)/) || [])[1];
  await admin.post('/admin/cursos/' + cid, { title: 'Curso Extras', category: 'Normas ISO', published: '1', modality: 'async', lang: 'pt', weight_exam: '70', min_attendance: '0', color1: '#3662A8', color2: '#5B84C4', cover_label: 'ISO 9001' });
  r = await admin.get('/admin/matriculas/nova'); ok(r.status === 200 && r.text.includes('Aluno já cadastrado'), 'formulário de nova matrícula abre');
  r = await admin.post('/admin/alunos', { name: 'Extra Aluno', email: 'extra@teste.com', password: 'Aluno12345', phone: '+244 900 111 222', course: cid });
  ok(r.status === 200 && r.text.includes('extra@teste.com'), 'matrícula de aluno novo cria o acesso');
  r = await admin.get('/admin/alunos'); const sid = (r.text.match(/\/admin\/alunos\/(\d+)"><strong>Extra Aluno/) || [])[1]; ok(!!sid, 'aluno aparece na lista');
  r = await admin.post('/admin/matriculas/nova', { student: sid, course: cid }); ok(r.loc.includes('ok='), 'liberar curso a aluno existente');
  r = await admin.post('/admin/matriculas/nova', { student: sid }); ok(r.loc.includes('err='), 'sem curso é recusado');
  // aluno
  const s = client();
  r = await s.post('/login', { email: 'extra@teste.com', password: 'Aluno12345' }); ok(r.status === 302, 'aluno entra');
  r = await s.get('/aluno'); ok(r.text.includes('Minhas aulas') && r.text.includes('Contactar o tutor') && r.text.includes('wa.me/595981123456'), 'aluno vê "Minhas aulas" e o botão do tutor com WhatsApp');
  ok(r.text.includes('/static/seals/iso-9001.webp'), 'capa do curso usa o selo da norma');
  // foto
  const fd = (name, buf, type) => { const f = new FormData(); f.append('photo', new Blob([buf], { type }), name); return f; };
  r = await s.post('/conta/foto', fd('x.png', Buffer.from('<script>alert(1)</script>'), 'image/png')); ok(r.loc.includes('err='), 'ficheiro falso com extensão .png é recusado');
  r = await s.post('/conta/foto', fd('foto.png', png(), 'image/png')); ok(r.loc.includes('ok='), 'foto de perfil enviada');
  r = await s.get('/foto/' + sid); ok(r.status === 200 && r.type.includes('image/png'), 'o aluno vê a própria foto');
  const anon = client(); r = await anon.get('/foto/' + sid); ok(r.status === 302, 'visitante não vê fotos');
  r = await s.post('/conta/foto/remover', {}); r = await s.get('/foto/' + sid); ok(r.status === 404, 'foto removida');
  // presença
  r = await s.post('/atividade', { path: '/aluno/curso/' + cid }); ok(r.status === 204, 'sinal de presença aceito');
  await new Promise((res) => setTimeout(res, 11000));
  r = await s.post('/atividade', { path: '/aluno/curso/' + cid }); ok(r.status === 204, 'segundo sinal aceito');
  r = await admin.get('/admin/presenca'); ok(r.text.includes('Extra Aluno'), 'presença lista o aluno');
  r = await admin.get('/admin/presenca/' + sid); ok(r.text.includes('Curso Extras'), 'detalhe por dia e por curso');
  r = await admin.get('/admin/presenca.csv'); ok(r.text.includes('extra@teste.com'), 'CSV de presença');
  r = await s.get('/admin/presenca'); ok(r.status !== 200, 'aluno não acessa a presença da equipe');
  // alerta de parados (aluno que nunca entrou)
  await admin.post('/admin/alunos', { name: 'Parado Silva', email: 'parado@teste.com', password: 'Aluno12345', phone: '+595 981 000 111', course: cid });
  r = await admin.get('/admin/presenca'); ok(r.text.includes('sem entrar há 7 dias') && r.text.includes('Parado Silva') && r.text.includes('wa.me/595981000111'), 'alerta de alunos parados com WhatsApp');
  r = await admin.get('/admin/presenca?parados=1'); ok(r.text.includes('Parado Silva') && !r.text.includes('Extra Aluno'), 'filtro "só parados"');
  // certificado em PDF
  r = await admin.post('/admin/certificados/registrar', { user_id: sid, course_id: cid, hours: '20 horas', issued_on: '2026-12-04' }); ok(r.loc.includes('/admin/certificados/'), 'certificado registado');
  r = await admin.get('/admin/certificados'); const certId = (r.text.match(/\/certificado\/(\d+)\/pdf/) || [])[1]; ok(!!certId, 'lista tem botão PDF');
  const pdf = await fetch(BASE + '/certificado/' + certId + '/pdf', { headers: { Cookie: s.cookie() } }); const pb = Buffer.from(await pdf.arrayBuffer());
  ok(pdf.status === 200 && pdf.headers.get('content-type') === 'application/pdf' && pb.slice(0, 5).toString() === '%PDF-' && pb.length > 10000, 'aluno dono baixa o certificado em PDF');
  r = await s.get('/aluno/curso/' + cid); ok(r.text.includes('/certificado/' + certId + '/pdf'), 'botão de PDF na página do curso');
  const o2 = client(); await o2.post('/login', { email: 'parado@teste.com', password: 'Aluno12345' }); r = await o2.get('/certificado/' + certId + '/pdf'); ok(r.status === 404, 'outro aluno não baixa o certificado');
  r = await anon.get('/certificado/' + certId + '/pdf'); ok(r.status === 302, 'visitante não baixa o certificado');
  console.log(fails ? `\n${fails} FALHA(S)` : '\nTUDO CERTO');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
