'use strict';
// Selos das normas (imagens enviadas pela equipa), associados à "etiqueta da capa" do curso.
const fs = require('fs');
const path = require('path');
const MAP = {
  'iso 9001': 'iso-9001', 'iso 14001': 'iso-14001', 'iso 45001': 'iso-45001', 'iso 22000': 'iso-22000', 'iso 27001': 'iso-27001',
  'iso 50001': 'iso-50001', 'iso 37001': 'iso-37001', 'iso 18788': 'iso-18788', 'iso 20000-1': 'iso-20000-1', 'iso/iec 15408': 'iso-iec-15408-1',
  'iso 29993': 'iso-29993', 'iso 21001': 'iso-21001', 'iso 41001': 'iso-41001', 'iso 26000': 'iso-26000', 'iso 13485': 'iso-13485',
  'iso 55001': 'iso-55001', 'bs en 13549': 'bs-en-13549', 'haccp': 'haccp',
  'iso/iec 18045': 'iso-iec-18045', 'iso/iec 15408-1': 'iso-iec-15408-1', 'iso/iec 15408-2': 'iso-iec-15408-2', 'iso/iec 15408-3': 'iso-iec-15408-3',
};
const DIR = path.join(__dirname, '..', 'public', 'seals');
function sealUrl(label) {
  const slug = MAP[String(label || '').trim().toLowerCase()];
  return slug && fs.existsSync(path.join(DIR, slug + '.webp')) ? `/static/seals/${slug}.webp` : null;
}
module.exports = { sealUrl, MAP };
