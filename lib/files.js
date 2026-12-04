'use strict';
const fs = require('fs');

// Tipos aceitos nos materiais. Confere a extensão E os primeiros bytes do arquivo.
const TYPES = {
  pdf:  { kind: 'pdf',   mime: 'application/pdf', inline: true },
  png:  { kind: 'image', mime: 'image/png', inline: true },
  jpg:  { kind: 'image', mime: 'image/jpeg', inline: true },
  jpeg: { kind: 'image', mime: 'image/jpeg', inline: true },
  gif:  { kind: 'image', mime: 'image/gif', inline: true },
  webp: { kind: 'image', mime: 'image/webp', inline: true },
  mp4:  { kind: 'video', mime: 'video/mp4', inline: true },
  webm: { kind: 'video', mime: 'video/webm', inline: true },
  mp3:  { kind: 'audio', mime: 'audio/mpeg', inline: true },
  docx: { kind: 'file',  mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', inline: false },
  pptx: { kind: 'file',  mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', inline: false },
  xlsx: { kind: 'file',  mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', inline: false },
  zip:  { kind: 'file',  mime: 'application/zip', inline: false },
};
const extOf = (name) => (String(name).toLowerCase().match(/\.([a-z0-9]{2,5})$/) || [])[1] || '';

function magicOk(ext, buf) {
  const hex = (n) => buf.slice(0, n).toString('hex');
  switch (ext) {
    case 'pdf': return buf.slice(0, 5).toString() === '%PDF-';
    case 'png': return hex(4) === '89504e47';
    case 'jpg': case 'jpeg': return hex(3) === 'ffd8ff';
    case 'gif': return buf.slice(0, 4).toString() === 'GIF8';
    case 'webp': return buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP';
    case 'mp4': return buf.slice(4, 8).toString() === 'ftyp';
    case 'webm': return hex(4) === '1a45dfa3';
    case 'mp3': return buf.slice(0, 3).toString() === 'ID3' || hex(2) === 'fffb' || hex(2) === 'fff3';
    case 'docx': case 'pptx': case 'xlsx': case 'zip': return hex(2) === '504b';
    default: return false;
  }
}

function inspect(file, originalName) {
  const ext = extOf(originalName);
  const t = TYPES[ext];
  if (!t) return null;
  const fd = fs.openSync(file, 'r');
  const head = Buffer.alloc(16);
  fs.readSync(fd, head, 0, 16, 0); fs.closeSync(fd);
  if (!magicOk(ext, head)) return null;
  return { ext, ...t };
}

const ACCEPT = Object.keys(TYPES).map((e) => '.' + e).join(',');
const typeFromStored = (stored) => TYPES[extOf(stored)] || TYPES.pdf;

const KIND_ICON = {
  pdf: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 13h6M9 17h6"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-8 8"/>',
  video: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9.500v5l4.500-2.500z"/>',
  audio: '<path d="M9 18V6l10-2v12"/><circle cx="6.500" cy="18" r="2.500"/><circle cx="16.500" cy="16" r="2.500"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
};
module.exports = { KIND_ICON, TYPES, inspect, extOf, ACCEPT, typeFromStored };
