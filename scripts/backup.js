'use strict';
// Cópia de segurança: (1) retrato do banco de dados, comprimido, guardando os últimos 30;
// (2) espelho incremental da pasta de uploads (materiais, fotos, entregas).
// Uso: DATA_DIR=... BACKUP_DIR=... node scripts/backup.js
// Opcional: BACKUP_HOOK="rclone sync /var/backups/cursos gdrive:backups" envia a cópia para outro lugar (ex.: Google Drive).
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execSync } = require('child_process');
const { db, UPLOAD_DIR } = require('../lib/db');

const KEEP = Number(process.env.BACKUP_KEEP) || 30;
const DEST = path.resolve(process.env.BACKUP_DIR || path.join(__dirname, '..', 'backups'));
const DB_DIR = path.join(DEST, 'banco');
fs.mkdirSync(DB_DIR, { recursive: true });

const pad = (n) => String(n).padStart(2, '0');
const d = new Date();
const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;

(async () => {
  const tmp = path.join(DB_DIR, `plataforma-${stamp}.db`);
  await db.backup(tmp); // retrato consistente, mesmo com a plataforma em uso
  const gz = tmp + '.gz';
  await new Promise((res, rej) => fs.createReadStream(tmp).pipe(zlib.createGzip({ level: 9 })).pipe(fs.createWriteStream(gz)).on('finish', res).on('error', rej));
  fs.unlinkSync(tmp);
  const files = fs.readdirSync(DB_DIR).filter((f) => /^plataforma-.*\.db\.gz$/.test(f)).sort();
  for (const f of files.slice(0, Math.max(0, files.length - KEEP))) fs.unlinkSync(path.join(DB_DIR, f));
  console.log(`[${d.toISOString()}] banco: ${path.basename(gz)} (${Math.round(fs.statSync(gz).size / 1024)} KB); guardadas ${Math.min(files.length, KEEP)}`);

  const up = path.join(DEST, 'uploads');
  fs.mkdirSync(up, { recursive: true });
  try { execSync(`rsync -a "${UPLOAD_DIR}/" "${up}/"`, { stdio: 'pipe' }); }
  catch (e) { execSync(`cp -ru "${UPLOAD_DIR}/." "${up}/"`, { stdio: 'pipe' }); }
  console.log(`uploads: espelho em ${up}`);

  if (process.env.BACKUP_HOOK) {
    execSync(process.env.BACKUP_HOOK, { stdio: 'inherit' });
    console.log('envio externo concluído');
  }
})().catch((e) => { console.error('ERRO na cópia de segurança:', e.message); process.exit(1); });
