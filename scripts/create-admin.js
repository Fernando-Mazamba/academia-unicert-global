'use strict';
// Uso: node scripts/create-admin.js "Nome" email@dominio.com [senha]
const { db } = require('../lib/db');
const A = require('../lib/auth');
const [name, email, pw] = process.argv.slice(2);
if (!name || !email) { console.log('Uso: node scripts/create-admin.js "Nome" email@dominio.com [senha]'); process.exit(1); }
const password = pw || A.genPassword(14);
if (password.length < 8) { console.log('A senha precisa ter pelo menos 8 caracteres.'); process.exit(1); }
const ex = db.prepare('SELECT id FROM users WHERE email=?').get(email.toLowerCase());
if (ex) {
  db.prepare("UPDATE users SET name=?, password_hash=?, role='admin', active=1, must_change=0 WHERE id=?").run(name, A.hashPassword(password), ex.id);
  console.log('Administrador atualizado.');
} else {
  db.prepare("INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,'admin')").run(name, email.toLowerCase(), A.hashPassword(password));
  console.log('Administrador criado.');
}
console.log('E-mail:', email.toLowerCase());
console.log('Senha :', password);
