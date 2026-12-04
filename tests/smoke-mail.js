'use strict';
// Recuperar senha + e-mails. Inicia um servidor SMTP falso na porta 2599.
// Suba a plataforma com: SMTP_HOST=127.0.0.1 SMTP_PORT=2599 MAIL_FROM=teste@exemplo.com  e rode:
//   node tests/smoke-mail.js http://localhost:PORT   (admin admin@teste.com / SenhaAdmin123)
const net = require('net');
const BASE = process.argv[2] || 'http://localhost:3000';
const mails = [];
net.createServer((sock) => {
  let data = '', inData = false, cur = '';
  sock.write('220 sink ESMTP\r\n');
  sock.on('data', (b) => {
    data += b.toString();
    let i;
    while ((i = data.indexOf('\r\n')) >= 0) {
      const line = data.slice(0, i); data = data.slice(i + 2);
      if (inData) { if (line === '.') { inData = false; mails.push(cur); cur = ''; sock.write('250 ok\r\n'); } else cur += line + '\n'; continue; }
      const u = line.toUpperCase();
      if (u.startsWith('EHLO') || u.startsWith('HELO')) sock.write('250 sink\r\n');
      else if (u.startsWith('DATA')) { inData = true; sock.write('354 go\r\n'); }
      else if (u.startsWith('QUIT')) { sock.write('221 bye\r\n'); sock.end(); }
      else sock.write('250 ok\r\n');
    }
  });
}).listen(2599, '127.0.0.1');

let fails = 0;
const ok = (c, m) => { console.log((c ? 'ok    : ' : 'FALHOU: ') + m); if (!c) fails++; };
function client() {
  let cookie = '';
  const call = async (method, url, body) => {
    const headers = { Origin: BASE, Cookie: cookie };
    let payload;
    if (body) { payload = new URLSearchParams(body).toString(); headers['Content-Type'] = 'application/x-www-form-urlencoded'; }
    const r = await fetch(BASE + url, { method, headers, body: payload, redirect: 'manual' });
    (r.headers.getSetCookie() || []).forEach((c) => { const kv = c.split(';')[0]; if (!kv.endsWith('=')) cookie = (cookie ? cookie + '; ' : '') + kv; });
    return { status: r.status, loc: r.headers.get('location') || '', text: r.status === 200 ? await r.text() : '' };
  };
  return { get: (u) => call('GET', u), post: (u, b) => call('POST', u, b) };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const decode = (m) => m.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));

(async () => {
  const admin = client();
  let r = await admin.post('/login', { email: 'admin@teste.com', password: 'SenhaAdmin123' }); ok(r.status === 302, 'admin entra');
  r = await admin.post('/admin/configuracoes', { platform_name: 'Academia', notify_email: 'equipa@exemplo.com' }); ok(r.loc.includes('ok='), 'e-mail da equipa guardado');
  r = await admin.get('/admin/configuracoes'); ok(r.text.includes('configurado') && r.text.includes('teste-email'), 'configurações mostram SMTP ativo');
  r = await admin.post('/admin/configuracoes/teste-email', {}); await wait(400); ok(r.loc.includes('ok=') && mails.length === 1, 'e-mail de teste chega');
  r = await admin.post('/admin/cursos', { title: 'Curso Mail' }); const cid = (r.loc.match(/cursos\/(\d+)/) || [])[1];
  await admin.post('/admin/cursos/' + cid, { title: 'Curso Mail', category: 'Normas ISO', published: '1', modality: 'async', lang: 'pt', weight_exam: '70', min_attendance: '0', color1: '#3662A8', color2: '#5B84C4' });
  r = await admin.post('/admin/alunos', { name: 'Ana Mail', email: 'ana@teste.com', password: 'Inicial12345', course: cid, send_mail: '1' }); await wait(400);
  ok(r.status === 200 && r.text.includes('Acesso enviado por e-mail') && mails.some((m) => decode(m).includes('ana@teste.com') && decode(m).includes('Inicial12345')), 'matrícula envia o acesso por e-mail');
  // pedido público avisa a equipa
  const pub = client();
  r = await pub.post('/matricula', { name: 'Pedro Pedido', email: 'pedro@teste.com', phone: '+244900000000', country: 'Angola', course: cid, consent: '1' }); await wait(400);
  ok(r.loc.includes('enviada') && mails.some((m) => decode(m).includes('pedro@teste.com') && decode(m).includes('equipa@exemplo.com')), 'pedido novo avisa a equipa por e-mail');
  // recuperar senha
  const n0 = mails.length;
  r = await pub.post('/esqueci', { email: 'naoexiste@teste.com' }); const resp1 = r.loc; await wait(300); ok(mails.length === n0, 'e-mail inexistente não envia nada');
  r = await pub.post('/esqueci', { email: 'ana@teste.com' }); await wait(500); ok(r.loc === resp1 && mails.length === n0 + 1, 'mesma resposta e e-mail enviado ao aluno real');
  const link = (decode(mails[mails.length - 1]).match(/https?:\/\/[^\s]+\/redefinir\/[0-9a-f]+/) || [])[0]; ok(!!link, 'e-mail contém o link de redefinição');
  const path = link.replace(/^https?:\/\/[^/]+/, '');
  r = await pub.get(path); ok(r.status === 200 && r.text.includes('minlength'), 'link abre o formulário');
  r = await pub.post(path, { password: 'curta', password2: 'curta' }); ok(r.loc.includes('err='), 'senha curta recusada');
  r = await pub.post(path, { password: 'NovaSenha2026', password2: 'NovaSenha2026' }); ok(r.loc.includes('/login'), 'nova senha definida');
  r = await pub.get(path); ok(r.status === 302 && r.loc.includes('/esqueci'), 'o link só funciona uma vez');
  const ana = client(); r = await ana.post('/login', { email: 'ana@teste.com', password: 'NovaSenha2026' }); ok(r.status === 302 && !r.loc.includes('err'), 'aluno entra com a nova senha');
  r = await client().post('/login', { email: 'ana@teste.com', password: 'Inicial12345' }); ok(r.loc.includes('err='), 'senha antiga já não serve');
  r = await pub.get('/redefinir/' + 'a'.repeat(64)); ok(r.status === 302, 'token inventado é recusado');
  // link manual da equipa
  r = await admin.get('/admin/alunos'); const sid = (r.text.match(/\/admin\/alunos\/(\d+)"><strong>Ana Mail/) || [])[1];
  r = await admin.post(`/admin/alunos/${sid}/link-senha`, {}); ok(r.status === 200 && /redefinir\/[0-9a-f]{64}/.test(r.text), 'equipa gera link de senha');
  console.log(fails ? `\n${fails} FALHA(S)` : '\nTUDO CERTO'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
