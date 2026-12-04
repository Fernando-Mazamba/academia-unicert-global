'use strict';
// Registo automático de presença: o navegador envia um "ping" a cada 30 s enquanto a aba está visível.
const express = require('express');
const { db } = require('../lib/db');

const r = express.Router();
const TZ = process.env.TIMEZONE || 'America/Asuncion';
const dayOf = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));

function courseFromPath(p) {
  let m;
  if ((m = p.match(/^\/(?:aluno\/curso|forum\/curso|aluno\/prova)\/(\d+)/))) return +m[1];
  if ((m = p.match(/^\/aluno\/aula\/(\d+)/))) { const x = db.prepare('SELECT course_id FROM lessons WHERE id=?').get(+m[1]); return x ? x.course_id : 0; }
  if ((m = p.match(/^\/aluno\/exercicio\/(\d+)/))) { const x = db.prepare('SELECT course_id FROM assignments WHERE id=?').get(+m[1]); return x ? x.course_id : 0; }
  return 0;
}

r.post('/atividade', (req, res) => {
  const u = req.user;
  if (!u || u.role !== 'student') return res.status(204).end();
  const now = Date.now();
  const cid = courseFromPath(String((req.body || {}).path || '').slice(0, 200));
  const day = dayOf(now);
  const row = db.prepare('SELECT * FROM activity WHERE user_id=? AND day=? AND course_id=?').get(u.id, day, cid);
  if (!row) {
    db.prepare('INSERT INTO activity(user_id,day,course_id,seconds,visits,first_at,last_at) VALUES(?,?,?,?,1,?,?)').run(u.id, day, cid, 0, now, now);
    return res.status(204).end();
  }
  const gap = (now - row.last_at) / 1000;
  let add = 0, visit = 0;
  if (gap < 10) add = 0;                 // ignora pings em excesso
  else if (gap <= 90) add = Math.min(gap, 60); // sessão contínua
  else visit = 1;                          // voltou depois de uma pausa: nova visita
  db.prepare('UPDATE activity SET seconds=seconds+?, visits=visits+?, last_at=? WHERE user_id=? AND day=? AND course_id=?').run(Math.round(add), visit, now, u.id, day, cid);
  res.status(204).end();
});

module.exports = r;
