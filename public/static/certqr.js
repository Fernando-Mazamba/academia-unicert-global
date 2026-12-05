// Gera o QR code do certificado no navegador (sem servidor) e permite baixar em SVG/PNG.
(function () {
  var box = document.querySelector('[data-qr]');
  if (!box || !window.QRCodeLib) return;
  var link = box.getAttribute('data-qr'), code = box.getAttribute('data-code') || 'certificado';
  window.QRCodeLib.toString(link, { type: 'svg', margin: 1, width: 260 }, function (err, svg) { if (!err) box.innerHTML = svg; });
  function save(blob, name) { var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
  var s = document.querySelector('[data-qr-svg]'), p = document.querySelector('[data-qr-png]');
  if (s) s.addEventListener('click', function () { window.QRCodeLib.toString(link, { type: 'svg', margin: 2, width: 600 }, function (e, svg) { if (!e) save(new Blob([svg], { type: 'image/svg+xml' }), 'qr-' + code + '.svg'); }); });
  if (p) p.addEventListener('click', function () { window.QRCodeLib.toCanvas(link, { margin: 2, width: 600 }, function (e, c) { if (!e) c.toBlob(function (b) { save(b, 'qr-' + code + '.png'); }); }); });
})();
