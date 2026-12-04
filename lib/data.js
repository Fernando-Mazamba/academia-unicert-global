'use strict';
const crypto = require('crypto');
const { db } = require('./db');

function canAccessCourse(user, courseId) {
  if (!user) return false;
  const course = db.prepare('SELECT * FROM courses WHERE id=?').get(courseId);
  if (!course) return false;
  if (user.role === 'admin') return course;
  if (!course.published) return false;
  const e = db.prepare('SELECT 1 FROM enrollments WHERE user_id=? AND course_id=?').get(user.id, courseId);
  return e ? course : false;
}

const utcIso = (s) => (s ? String(s).replace(' ', 'T') + (String(s).includes('Z') ? '' : 'Z') : '');
const nowMs = () => Date.now();
const startMs = (s) => Date.parse(utcIso(s));

// ---------- Prova: nota final conforme o método (como no Moodle) ----------
function examGrade(userId, quiz) {
  if (!quiz) return { grade: null, n: 0, passed: false };
  const rows = db.prepare("SELECT score FROM attempts WHERE user_id=? AND quiz_id=? AND status='finished' ORDER BY id").all(userId, quiz.id).map((r) => r.score);
  if (!rows.length) return { grade: null, n: 0, passed: false };
  let g;
  if (quiz.grading_method === 'first') g = rows[0];
  else if (quiz.grading_method === 'last') g = rows[rows.length - 1];
  else if (quiz.grading_method === 'average') g = Math.round(rows.reduce((a, b) => a + b, 0) / rows.length);
  else g = Math.max(...rows);
  return { grade: g, n: rows.length, passed: g >= quiz.pass_score };
}

// ---------- Exercícios: situação por aluno ----------
function assignmentStates(userId, courseId) {
  const list = db.prepare('SELECT * FROM assignments WHERE course_id=? ORDER BY position,id').all(courseId);
  return list.map((a) => {
    const subs = db.prepare('SELECT * FROM submissions WHERE assignment_id=? AND user_id=? ORDER BY attempt_no').all(a.id, userId);
    const last = subs[subs.length - 1] || null;
    const approved = subs.filter((s) => s.status === 'approved').pop() || null;
    return { a, subs, last, approved, status: last ? last.status : 'none' };
  });
}

// ---------- Presença nas aulas ao vivo ----------
function attendanceInfo(userId, course) {
  const sessions = db.prepare('SELECT * FROM live_sessions WHERE course_id=? ORDER BY starts_at').all(course.id);
  const past = sessions.filter((s) => startMs(s.starts_at) + s.duration_min * 60000 <= nowMs());
  const att = new Set(db.prepare('SELECT session_id FROM attendance WHERE user_id=?').all(userId).map((x) => x.session_id));
  const attended = past.filter((s) => att.has(s.id)).length;
  const pct = past.length ? Math.round((attended / past.length) * 100) : 0;
  const required = course.min_attendance > 0 && sessions.length > 0;
  return { sessions, past, att, attended, pct, required, pending: past.length === 0, ok: !required || (past.length > 0 && pct >= course.min_attendance) };
}

// ---------- Situação completa do aluno no curso (fonte única para certificado e telas) ----------
function courseStatus(userId, courseId) {
  const course = db.prepare('SELECT * FROM courses WHERE id=?').get(courseId);
  const total = db.prepare('SELECT COUNT(*) n FROM lessons WHERE course_id=?').get(courseId).n;
  const done = db.prepare(`SELECT COUNT(*) n FROM progress p JOIN lessons l ON l.id=p.lesson_id WHERE p.user_id=? AND l.course_id=?`).get(userId, courseId).n;
  const quiz = db.prepare('SELECT * FROM quizzes WHERE course_id=?').get(courseId);
  const qCount = quiz ? db.prepare('SELECT COUNT(*) n FROM questions WHERE quiz_id=?').get(quiz.id).n : 0;
  const hasQuiz = !!quiz && qCount > 0;
  const exam = hasQuiz ? examGrade(userId, quiz) : { grade: null, n: 0, passed: false };
  const states = assignmentStates(userId, courseId);
  const required = states.filter((s) => s.a.required);
  const reqApproved = required.filter((s) => s.status === 'approved');
  const assignAvg = reqApproved.length === required.length && required.length
    ? Math.round(required.reduce((a, s) => a + s.approved.score, 0) / required.length) : null;
  const att = attendanceInfo(userId, course);

  const checklist = [
    { key: 'lessons', show: total > 0, ok: done === total, a: done, b: total },
    { key: 'exercises', show: required.length > 0, ok: reqApproved.length === required.length, a: reqApproved.length, b: required.length },
    { key: 'exam', show: hasQuiz, ok: exam.passed, grade: exam.grade, min: quiz ? quiz.pass_score : 0 },
    { key: 'attendance', show: att.required, ok: att.ok, pct: att.pct, pending: att.pending, min: course.min_attendance },
  ];
  const shown = checklist.filter((c) => c.show);
  const completed = shown.length > 0 && shown.every((c) => c.ok);

  // nota final: média ponderada entre prova e exercícios (só componentes que existem)
  let overall = null;
  const we = Math.min(100, Math.max(0, course.weight_exam));
  if (hasQuiz && exam.grade !== null && required.length && assignAvg !== null) overall = Math.round((exam.grade * we + assignAvg * (100 - we)) / 100);
  else if (hasQuiz && !required.length && exam.grade !== null) overall = exam.grade;
  else if (!hasQuiz && assignAvg !== null) overall = assignAvg;

  const items = shown.length;
  const itemsDone = shown.filter((c) => c.ok).length;
  const lessonPct = total ? Math.round((done / total) * 100) : 0;
  const frac = (c) => (c.key === 'lessons' ? (c.b ? c.a / c.b : 0) : c.key === 'exercises' ? c.a / c.b : c.key === 'attendance' ? Math.min(1, c.pct / Math.max(1, c.min)) : (c.ok ? 1 : 0));
  const pct = items ? Math.round((shown.reduce((a, c) => a + frac(c), 0) / items) * 100) : 0;
  return { course, total, done, lessonPct, pct, quiz, hasQuiz, exam, passed: exam.passed, states, required, assignAvg, att, checklist: shown, completed, overall, items, itemsDone };
}

// compatível com o restante do código
function courseProgress(userId, courseId) {
  const s = courseStatus(userId, courseId);
  return { total: s.total, done: s.done, pct: s.pct, quiz: s.quiz, hasQuiz: s.hasQuiz, passed: s.passed, completed: s.completed };
}

function newCode() {
  const raw = crypto.randomBytes(8).toString('hex').toUpperCase().slice(0, 12);
  return raw.replace(/(.{4})(.{4})(.{4})/, '$1-$2-$3');
}

function maybeIssueCertificate(userId, courseId) {
  const s = courseStatus(userId, courseId);
  if (!s.completed) return null;
  const have = db.prepare('SELECT * FROM certificates WHERE user_id=? AND course_id=?').get(userId, courseId);
  if (have) return have;
  const code = newCode();
  db.prepare('INSERT INTO certificates(user_id,course_id,code,final_grade) VALUES(?,?,?,?)').run(userId, courseId, code, s.overall);
  return db.prepare('SELECT * FROM certificates WHERE code=?').get(code);
}

const num = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
const colorOk = (c, d) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : d);

module.exports = { canAccessCourse, courseProgress, courseStatus, examGrade, assignmentStates, attendanceInfo, maybeIssueCertificate, num, colorOk, utcIso, startMs };
