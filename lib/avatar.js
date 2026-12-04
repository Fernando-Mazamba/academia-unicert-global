'use strict';
const { html, raw } = require('./views');

const PALETTE = [['#0B2E5C', '#fff'], ['#0B7A6E', '#fff'], ['#7A3E9D', '#fff'], ['#B4532A', '#fff'], ['#1F6FB2', '#fff'], ['#5B6B1F', '#fff'], ['#9B2C4D', '#fff']];
function initials(name) {
  const w = String(name || '?').trim().split(/\s+/).filter(Boolean);
  const a = (w[0] || '?')[0];
  const b = w.length > 1 ? w[w.length - 1][0] : '';
  return (a + b).toUpperCase();
}
function colorOf(name) {
  let h = 0;
  for (const c of String(name || '')) h = (h * 31 + c.codePointAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
// u: { id, name, photo }  size: 'sm' | 'md' | 'lg' | 'xl'
function avatar(u, size = 'md') {
  if (!u) return raw('');
  if (u.photo) {
    return html`<img class="av av-${size}" src="/foto/${u.id}?v=${String(u.photo).replace(/^foto-\d+-/, '').slice(0, 8)}" alt="" loading="lazy" width="40" height="40">`;
  }
  const [bg, fg] = colorOf(u.name);
  return html`<span class="av av-${size}" style="background:${bg};color:${fg}" aria-hidden="true">${initials(u.name)}</span>`;
}
module.exports = { avatar, initials };
